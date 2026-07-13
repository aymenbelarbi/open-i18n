import { generateText, LanguageModel } from "ai";
import chalk from "chalk";
import { I18nConfig } from "@open-i18n/spec";
import { LocalizerInput, LocalizerProgressFn } from "./_base";
import _ from "lodash";
import { extractLocalizedData } from "../utils/model-response";
// Shared prompt composition — same builder the free-tier engine and the
// single-model `run` path use, so voice/terminology work here too.
import { buildMessages } from "../localizer/free-tier/messages";
import {
  collectTerms,
  selectRelevantTerms,
  checkTerms,
} from "../localizer/free-tier/terminology";
import {
  resolveBrandVoice,
  resolveStyleExamples,
} from "../localizer/free-tier/brand-voice";

type ModelSettings = {
  temperature?: number;
};

const MAX_TERMS_PER_BATCH = 40;
const MAX_STYLE_EXAMPLES = 4;

export function createBasicTranslator(
  model: LanguageModel,
  provider: NonNullable<I18nConfig["provider"]>,
  settings: ModelSettings = {},
) {
  const allTerms = collectTerms(provider);

  return async (input: LocalizerInput, onProgress: LocalizerProgressFn) => {
    const chunks = extractPayloadChunks(input.processableData);

    const subResults: Record<string, any>[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const result = await doJob({
        ...input,
        processableData: chunk,
      });
      subResults.push(result);
      onProgress((i / chunks.length) * 100, chunk, result);
    }

    const result = _.merge({}, ...subResults);

    return result;
  };

  async function doJob(input: LocalizerInput) {
    if (!Object.keys(input.processableData).length) {
      return input.processableData;
    }

    const voice = resolveBrandVoice(provider.brandVoice, input.targetLocale);
    const styleExamples = resolveStyleExamples(
      provider.brandVoice,
      input.targetLocale,
      MAX_STYLE_EXAMPLES,
    );
    const selection = selectRelevantTerms(
      Object.values(input.processableData).map((v) =>
        typeof v === "string" ? v : JSON.stringify(v),
      ),
      allTerms,
      input.targetLocale,
      { max: MAX_TERMS_PER_BATCH },
    );

    const response = await generateText({
      model,
      ...settings,
      messages: buildMessages({
        sourceLocale: input.sourceLocale,
        targetLocale: input.targetLocale,
        data: input.processableData,
        terms: selection.injected,
        voice,
        styleExamples,
      }),
    });

    const result = extractLocalizedData(response.text);

    // No fallback chain here — warn on enforced-term misses instead of carrying.
    if (selection.enforced.length > 0) {
      for (const [key, sourceValue] of Object.entries(input.processableData)) {
        const candidate = result[key];
        if (typeof sourceValue !== "string" || typeof candidate !== "string") {
          continue;
        }
        const violations = checkTerms(sourceValue, candidate, selection.enforced);
        if (violations.length > 0) {
          console.warn(
            chalk.dim(
              `Required term(s) ${violations.join(", ")} not applied in "${key}". ` +
                `Use the free-tier model chain (provider.models) to enforce terms.`,
            ),
          );
        }
      }
    }

    return result;
  }
}

/**
 * Extract payload chunks based on the ideal chunk size
 * @param payload - The payload to be chunked
 * @returns An array of payload chunks
 */
function extractPayloadChunks(
  payload: Record<string, string>,
): Record<string, string>[] {
  const idealBatchItemSize = 250;
  const batchSize = 25;
  const result: Record<string, string>[] = [];
  let currentChunk: Record<string, string> = {};
  let currentChunkItemCount = 0;

  const payloadEntries = Object.entries(payload);
  for (let i = 0; i < payloadEntries.length; i++) {
    const [key, value] = payloadEntries[i];
    currentChunk[key] = value;
    currentChunkItemCount++;

    const currentChunkSize = countWordsInRecord(currentChunk);
    if (
      currentChunkSize > idealBatchItemSize ||
      currentChunkItemCount >= batchSize ||
      i === payloadEntries.length - 1
    ) {
      result.push(currentChunk);
      currentChunk = {};
      currentChunkItemCount = 0;
    }
  }

  return result;
}

/**
 * Count words in a record or array
 * @param payload - The payload to count words in
 * @returns The total number of words
 */
function countWordsInRecord(
  payload: any | Record<string, any> | Array<any>,
): number {
  if (Array.isArray(payload)) {
    return payload.reduce((acc, item) => acc + countWordsInRecord(item), 0);
  } else if (typeof payload === "object" && payload !== null) {
    return Object.values(payload).reduce(
      (acc: number, item) => acc + countWordsInRecord(item),
      0,
    );
  } else if (typeof payload === "string") {
    return payload.trim().split(/\s+/).filter(Boolean).length;
  } else {
    return 0;
  }
}
