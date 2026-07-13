import { describe, it, expect } from "vitest";
import { I18nConfig } from "@open-i18n/spec";
import createFreeTierLocalizer from "../free-tier";
import { checkPlaceholders } from "./placeholder-validation";
import { collectTerms, checkTerms, selectRelevantTerms } from "./terminology";

/**
 * Live integration test against real OpenRouter free models.
 *
 * Skipped unless BOTH env vars are set:
 *   RUN_LIVE_OR=1 OPENROUTER_API_KEY=sk-or-... pnpm vitest run live.spec.ts
 *
 * Free models are shared, best-effort capacity: a failure here can mean the
 * models are saturated right now, not that the code is broken. Each run
 * consumes a handful of requests from the account's daily free quota.
 */
const runLive =
  process.env.RUN_LIVE_OR === "1" && !!process.env.OPENROUTER_API_KEY;

const provider = {
  id: "openrouter",
  prompt: "Translate from {source} to {target}.",
  models: {
    default: [
      "deepseek/deepseek-chat:free",
      "meta-llama/llama-3.3-70b-instruct:free",
    ],
    finalFallback: "openrouter/free",
  },
  rateLimit: { requestsPerMinute: 20 },
} as NonNullable<I18nConfig["provider"]>;

const sourceData: Record<string, string> = {
  greeting: "Hello, {{name}}!",
  cart: "You have %d items in <b>your cart</b>",
  welcome: "Welcome to {app}",
  farewell: "Goodbye and see you soon",
  cta: "Click <a href=\"https://example.com\">here</a> to continue",
  progress: "Step {current} of {total}",
};

describe.skipIf(!runLive)("free-tier localizer (live OpenRouter)", () => {
  it.each(["es", "fr"])(
    "translates to %s preserving every placeholder",
    async (targetLocale) => {
      const localizer = createFreeTierLocalizer(provider as any);
      const result = await localizer.localize({
        sourceLocale: "en",
        sourceData,
        processableData: sourceData,
        targetLocale,
        targetData: {},
        hints: {},
      });

      // Free-tier semantics allow individual keys to be skipped under
      // saturation, but a healthy chain should translate most of them.
      const keys = Object.keys(result);
      expect(keys.length).toBeGreaterThan(0);
      expect(Object.keys(sourceData)).toEqual(expect.arrayContaining(keys));

      for (const key of keys) {
        const translation = result[key];
        expect(typeof translation).toBe("string");
        expect(translation.length).toBeGreaterThan(0);
        expect(checkPlaceholders(sourceData[key], translation)).toEqual([]);
      }
    },
    120_000,
  );
});

// A provider with brand voice + an enforced per-locale term. If the model
// honors the term, it appears in the output; if not, the chain carries until
// one does (or the key is left out) — so any key we DO get back must contain
// the required term.
const brandProvider = {
  ...provider,
  brandVoice: {
    instructions: "Warm, concise, and confident. Speak directly to the user.",
    formality: "informal",
  },
  terminology: {
    terms: [
      {
        source: "wallet",
        targets: { es: "billetera", fr: "portefeuille" },
        enforce: true,
        note: "the in-app wallet",
      },
    ],
  },
} as NonNullable<I18nConfig["provider"]>;

const brandData: Record<string, string> = {
  openWallet: "Open your wallet to get started",
  addFunds: "Add funds to your wallet in seconds",
};

describe.skipIf(!runLive)("brand voice + enforced terminology (live)", () => {
  it.each(["es", "fr"])(
    "applies the enforced term for %s",
    async (targetLocale) => {
      const localizer = createFreeTierLocalizer(brandProvider as any);
      const result = await localizer.localize({
        sourceLocale: "en",
        sourceData: brandData,
        processableData: brandData,
        targetLocale,
        targetData: {},
        hints: {},
      });

      const terms = collectTerms(brandProvider);
      const { enforced } = selectRelevantTerms(
        Object.values(brandData),
        terms,
        targetLocale,
      );

      // Every returned key must satisfy the enforced term (that's the guarantee).
      for (const [key, translation] of Object.entries(result)) {
        expect(checkTerms(brandData[key], translation as string, enforced)).toEqual(
          [],
        );
      }
    },
    120_000,
  );
});
