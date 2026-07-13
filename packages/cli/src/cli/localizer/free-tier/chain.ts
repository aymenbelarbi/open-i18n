// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

export type ModelChainConfig = {
  default: string[];
  byLanguage?: Record<string, string[]>;
  finalFallback?: string;
};

export const DEFAULT_FINAL_FALLBACK = "openrouter/free";

/**
 * Resolve the ordered model chain for a target locale: the per-language
 * override (exact locale, then its base language) or the default chain,
 * with the final fallback appended and duplicates removed. The fallback is
 * an auto-router across currently-available free models, so a chain keeps
 * working even after its named models rot.
 */
export function resolveChain(
  models: ModelChainConfig,
  targetLocale: string,
): string[] {
  const byLanguage = models.byLanguage ?? {};
  const baseLanguage = targetLocale.split(/[-_]/)[0];
  const preferred =
    byLanguage[targetLocale] ?? byLanguage[baseLanguage] ?? models.default;

  const chain = [
    ...preferred,
    models.finalFallback ?? DEFAULT_FINAL_FALLBACK,
  ];

  return [...new Set(chain)];
}
