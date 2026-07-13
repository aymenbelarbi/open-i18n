// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import { generateText, LanguageModel, ModelMessage } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import chalk from "chalk";
import { I18nConfig } from "@open-i18n/spec";
import { extractLocalizedData } from "../../utils/model-response";
import { packItems, BatchItem, Batch, DEFAULT_PACK_OPTIONS } from "./batching";
import {
  createRateLimiter,
  DailyCapExceededError,
  RateLimiter,
} from "./rate-limiter";
import { checkPlaceholders } from "./placeholder-validation";
import { resolveChain } from "./chain";
import { classifyError } from "./errors";
import { buildMessages } from "./messages";
import {
  collectTerms,
  selectRelevantTerms,
  checkTerms,
  ResolvedTerm,
} from "./terminology";
import {
  resolveBrandVoice,
  resolveStyleExamples,
  ResolvedVoice,
  StyleExample,
} from "./brand-voice";

// Cap the terminology injected into any single prompt, protecting the free
// model's limited attention/context on batches that touch many terms.
const MAX_TERMS_PER_BATCH = 40;
const MAX_STYLE_EXAMPLES = 4;

// Why a key ended up untranslated, for the end-of-run rollup.
type RejectReason = "placeholder" | "term-enforcement" | "omitted";

export type FreeTierProvider = NonNullable<I18nConfig["provider"]> & {
  models: NonNullable<NonNullable<I18nConfig["provider"]>["models"]>;
};

export type EngineInput = {
  sourceLocale: string;
  targetLocale: string;
  processableData: Record<string, any>;
  hints?: Record<string, string[]>;
};

export type EngineProgressFn = (
  progress: number,
  sourceChunk: Record<string, string>,
  processedChunk: Record<string, string>,
) => void;

export type CallModelFn = (
  modelId: string,
  messages: ModelMessage[],
) => Promise<string>;

export type EngineOptions = {
  /** Injectable for tests; defaults to AI SDK generateText via OpenRouter. */
  callModel?: CallModelFn;
  /** Injectable for tests; defaults to a process-wide shared limiter. */
  limiter?: RateLimiter;
  /** Injectable for tests; defaults to exponential backoff with jitter. */
  sleep?: (ms: number) => Promise<void>;
  /** Retries of the same model on transient errors before advancing. */
  maxRetriesPerModel?: number;
  /** Injectable for tests; caps terminology injected into a single prompt. */
  maxTermsPerBatch?: number;
  log?: (message: string) => void;
};

const DEFAULT_MAX_RETRIES_PER_MODEL = 2;

// One limiter per process: createProcessor() is invoked once per
// file/locale pair, but free-tier pacing must hold across the whole run.
let sharedLimiter: RateLimiter | undefined;
function getSharedRateLimiter(provider: FreeTierProvider): RateLimiter {
  if (!sharedLimiter) {
    sharedLimiter = createRateLimiter({
      requestsPerMinute: provider.rateLimit?.requestsPerMinute ?? 20,
      dailyRequestCap: provider.rateLimit?.dailyRequestCap ?? 0,
    });
  }
  return sharedLimiter;
}

/** Test-only: drop the process-wide limiter so specs are independent. */
export function resetSharedRateLimiter() {
  sharedLimiter = undefined;
}

function createDefaultCallModel(provider: FreeTierProvider): CallModelFn {
  const apiKeyEnv = provider.apiKeyEnv ?? "OPENROUTER_API_KEY";
  const openrouter = createOpenRouter({
    apiKey: process.env[apiKeyEnv],
    ...(provider.baseUrl && { baseURL: provider.baseUrl }),
  });
  const modelCache = new Map<string, LanguageModel>();
  const temperature = provider.settings?.temperature ?? 0.1;

  return async (modelId, messages) => {
    let model = modelCache.get(modelId);
    if (!model) {
      model = openrouter.languageModel(modelId);
      modelCache.set(modelId, model);
    }
    const { text } = await generateText({ model, temperature, messages });
    return text;
  };
}

function itemText(value: any): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function backoffMs(attempt: number): number {
  return 1000 * 2 ** attempt + Math.random() * 250;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Decide whether a model's candidate for a key should be accepted, skipped
 * (the model didn't produce it, or produced a non-string for a string source —
 * it stays pending for the next model), or rejected (broken placeholder or
 * missing enforced term — it is carried to the next model with a reason).
 */
type CandidateVerdict =
  | { kind: "accept" }
  | { kind: "skip" }
  | { kind: "reject"; reason: RejectReason; detail: string };

function classifyCandidate(args: {
  sourceValue: any;
  candidate: any;
  provider: FreeTierProvider;
  enforcedTerms: ResolvedTerm[];
}): CandidateVerdict {
  const { sourceValue, candidate, provider, enforcedTerms } = args;

  if (candidate === undefined) {
    return { kind: "skip" };
  }
  if (typeof sourceValue === "string") {
    if (typeof candidate !== "string") {
      return { kind: "skip" };
    }
    const broken = checkPlaceholders(
      sourceValue,
      candidate,
      provider.placeholderPatterns ?? [],
    );
    if (broken.length > 0) {
      return {
        kind: "reject",
        reason: "placeholder",
        detail: broken.join(", "),
      };
    }
    if (enforcedTerms.length > 0) {
      const termViolations = checkTerms(sourceValue, candidate, enforcedTerms);
      if (termViolations.length > 0) {
        return {
          kind: "reject",
          reason: "term-enforcement",
          detail: termViolations.join(", "),
        };
      }
    }
  }
  return { kind: "accept" };
}

type TranslateBatchArgs = {
  batch: Batch;
  chain: string[];
  provider: FreeTierProvider;
  allTerms: ResolvedTerm[];
  voice: ResolvedVoice;
  styleExamples: StyleExample[];
  maxTermsPerBatch: number;
  callModel: CallModelFn;
  limiter: RateLimiter;
  sleep: (ms: number) => Promise<void>;
  maxRetriesPerModel: number;
  log: (message: string) => void;
  input: EngineInput;
};

type TranslateBatchResult = {
  batchOut: Record<string, any>;
  rejectReason: Map<string, RejectReason>;
  batchSource: Record<string, any>;
  dailyCapExceeded: boolean;
};

/**
 * Walk one batch down the model chain: pace each call, retry transient errors
 * on the same model, advance the chain on fatal/format failures, and validate
 * every returned key. Keys a model omits or rejects are carried to the next
 * model; keys no model satisfies are left pending (recorded as "omitted" by
 * the caller). Returns the translated subset plus per-key reject reasons.
 */
async function translateBatch(
  args: TranslateBatchArgs,
): Promise<TranslateBatchResult> {
  const {
    batch,
    chain,
    provider,
    allTerms,
    voice,
    styleExamples,
    maxTermsPerBatch,
    callModel,
    limiter,
    sleep,
    maxRetriesPerModel,
    log,
    input,
  } = args;

  const pending = new Map<string, any>(
    batch.items.map((item) => [item.key, input.processableData[item.key]]),
  );
  const batchSource = Object.fromEntries(pending);
  const batchOut: Record<string, any> = {};
  const rejectReason = new Map<string, RejectReason>();

  // Terms whose source appears anywhere in this batch, resolved for locale.
  // `injected` is capped (enforced-first) for the prompt; `enforced` is the
  // full matched enforced set, so the cap never weakens verification.
  const selection = selectRelevantTerms(
    [...pending.values()].map(itemText),
    allTerms,
    input.targetLocale,
    { max: maxTermsPerBatch },
  );
  const relevantTerms: ResolvedTerm[] = selection.injected;
  const enforcedTerms = selection.enforced;
  if (selection.truncated > 0) {
    log(
      `Batch matched more terms than the ${maxTermsPerBatch}-term prompt cap; ${selection.truncated} advisory term(s) omitted from this request (enforced terms are still verified).`,
    );
  }

  try {
    for (const modelId of chain) {
      if (pending.size === 0) {
        break;
      }

      const hints = Object.fromEntries(
        Object.entries(input.hints ?? {}).filter(([key]) => pending.has(key)),
      );
      const messages = buildMessages({
        sourceLocale: input.sourceLocale,
        targetLocale: input.targetLocale,
        data: Object.fromEntries(
          [...pending.entries()].map(([k, v]) => [k, itemText(v)]),
        ),
        terms: relevantTerms,
        voice,
        styleExamples,
        hints,
      });

      let responseText: string | undefined;
      for (let attempt = 0; attempt <= maxRetriesPerModel; attempt++) {
        await limiter.acquire();
        if (process.env.OPEN_I18N_DEBUG === "1") {
          // Request-pacing audit trail: timestamps let users verify the
          // per-minute cap is respected (doc: free-tier verification).
          log(
            `[free-tier] ${new Date().toISOString()} request#${limiter.requestCount()} model=${modelId} keys=${pending.size} target=${input.targetLocale}`,
          );
        }
        try {
          responseText = await callModel(modelId, messages);
          break;
        } catch (error) {
          const classified = classifyError(error);
          if (classified.action === "fatal") {
            throw new Error(classified.reason);
          }
          if (classified.action === "advance-chain") {
            log(`Skipping model ${modelId}: ${classified.reason}`);
            responseText = undefined;
            break;
          }
          // retry-same
          if (attempt < maxRetriesPerModel) {
            await sleep(backoffMs(attempt));
          } else {
            log(
              `Model ${modelId} still failing after ${
                maxRetriesPerModel + 1
              } attempts (${classified.reason}); advancing chain.`,
            );
            responseText = undefined;
          }
        }
      }

      if (responseText === undefined) {
        continue;
      }

      let parsed: Record<string, any>;
      try {
        parsed = extractLocalizedData(responseText);
      } catch (error) {
        // The model ignored the JSON format; it will likely do it again,
        // so advance the chain instead of retrying the same model.
        log(`Model ${modelId} returned unparseable output; advancing chain.`);
        continue;
      }

      for (const [key, sourceValue] of [...pending.entries()]) {
        const candidate = parsed[key];
        const verdict = classifyCandidate({
          sourceValue,
          candidate,
          provider,
          enforcedTerms,
        });
        if (verdict.kind === "skip") {
          continue;
        }
        if (verdict.kind === "accept") {
          batchOut[key] = candidate;
          pending.delete(key);
          rejectReason.delete(key);
          continue;
        }
        // rejected: carry the key to the next model in the chain.
        log(
          `Model ${modelId} ${
            verdict.reason === "placeholder"
              ? `broke placeholder(s) ${verdict.detail}`
              : `missed required term(s) ${verdict.detail}`
          } in "${key}"; carrying key to next model.`,
        );
        rejectReason.set(key, verdict.reason);
      }
    }
  } catch (error) {
    if (error instanceof DailyCapExceededError) {
      log(error.message);
      return { batchOut, rejectReason, batchSource, dailyCapExceeded: true };
    }
    throw error;
  }

  // Any key still pending after the whole chain: a model returned it but it
  // was rejected → keep that reason; a model never produced it → "omitted".
  for (const key of pending.keys()) {
    if (!rejectReason.has(key)) {
      rejectReason.set(key, "omitted");
    }
  }

  return { batchOut, rejectReason, batchSource, dailyCapExceeded: false };
}

/** Log the per-locale rollup of translated vs. untranslated (with reasons). */
function buildRejectSummary(args: {
  targetLocale: string;
  translated: number;
  totalKeys: number;
  rejectReason: Map<string, RejectReason>;
  log: (message: string) => void;
}): void {
  const { targetLocale, translated, totalKeys, rejectReason, log } = args;

  if (translated >= totalKeys) {
    log(`${targetLocale}: ${translated}/${totalKeys} translated.`);
    return;
  }

  const counts: Record<RejectReason, number> = {
    placeholder: 0,
    "term-enforcement": 0,
    omitted: 0,
  };
  for (const reason of rejectReason.values()) {
    counts[reason]++;
  }
  const breakdown = (Object.keys(counts) as RejectReason[])
    .filter((r) => counts[r] > 0)
    .map((r) => `${r}: ${counts[r]}`)
    .join(", ");
  log(
    `${targetLocale}: ${translated}/${totalKeys} translated; ${
      totalKeys - translated
    } untranslated (${breakdown}). The next run retries them.`,
  );
}

/**
 * Translate one file's delta-filtered keys into one target locale by walking
 * a per-locale model chain under a shared rate limiter. Keys a model omits,
 * or whose placeholders it breaks, are carried to the next model in the
 * chain; keys no model can satisfy are left untranslated so the delta
 * processor retries them on the next run.
 */
export function createFreeTierEngine(
  provider: FreeTierProvider,
  options: EngineOptions = {},
) {
  const callModel = options.callModel ?? createDefaultCallModel(provider);
  const limiter = options.limiter ?? getSharedRateLimiter(provider);
  const sleep = options.sleep ?? defaultSleep;
  const maxRetriesPerModel =
    options.maxRetriesPerModel ?? DEFAULT_MAX_RETRIES_PER_MODEL;
  const maxTermsPerBatch = options.maxTermsPerBatch ?? MAX_TERMS_PER_BATCH;
  const log =
    options.log ?? ((message: string) => console.warn(chalk.dim(message)));

  return async function localize(
    input: EngineInput,
    onProgress?: EngineProgressFn,
  ): Promise<Record<string, any>> {
    const entries = Object.entries(input.processableData);
    if (entries.length === 0) {
      return {};
    }

    const chain = resolveChain(provider.models, input.targetLocale);

    // Terminology + brand voice are resolved once for this locale; only the
    // batch-relevant subset of terms is injected per request.
    const allTerms = collectTerms(provider);
    const voice = resolveBrandVoice(provider.brandVoice, input.targetLocale);
    const styleExamples = resolveStyleExamples(
      provider.brandVoice,
      input.targetLocale,
      MAX_STYLE_EXAMPLES,
    );

    const batchConfig = provider.batch ?? {};
    const defaultMaxKeys =
      batchConfig.maxKeysPerRequest ?? DEFAULT_PACK_OPTIONS.maxKeys;
    // A batch travels the whole chain, so it must fit the tightest key cap
    // of any model it may reach.
    const maxKeys = Math.min(
      ...chain.map(
        (modelId) => batchConfig.perModelMaxKeys?.[modelId] ?? defaultMaxKeys,
      ),
    );

    const items: BatchItem[] = entries.map(([key, value]) => ({
      key,
      text: itemText(value),
    }));
    const batches = packItems(items, {
      maxKeys,
      maxChars: batchConfig.maxCharsPerRequest ?? DEFAULT_PACK_OPTIONS.maxChars,
      oversizeItemChars:
        batchConfig.oversizeItemChars ?? DEFAULT_PACK_OPTIONS.oversizeItemChars,
    });

    const out: Record<string, any> = {};
    // Why each still-untranslated key failed, for the end-of-run rollup.
    const rejectReason = new Map<string, RejectReason>();
    const totalKeys = entries.length;

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const result = await translateBatch({
        batch: batches[batchIndex],
        chain,
        provider,
        allTerms,
        voice,
        styleExamples,
        maxTermsPerBatch,
        callModel,
        limiter,
        sleep,
        maxRetriesPerModel,
        log,
        input,
      });

      Object.assign(out, result.batchOut);
      for (const [key, reason] of result.rejectReason) {
        rejectReason.set(key, reason);
      }

      // A daily cap stops the whole run cleanly; return what we have so far.
      if (result.dailyCapExceeded) {
        return out;
      }

      onProgress?.(
        Math.round(((batchIndex + 1) / batches.length) * 100),
        result.batchSource,
        result.batchOut,
      );
    }

    buildRejectSummary({
      targetLocale: input.targetLocale,
      translated: Object.keys(out).length,
      totalKeys,
      rejectReason,
      log,
    });

    return out;
  };
}
