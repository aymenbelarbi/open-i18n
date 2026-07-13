// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import { I18nConfig } from "@open-i18n/spec";

type Provider = NonNullable<I18nConfig["provider"]>;
type BrandVoice = NonNullable<Provider["brandVoice"]>;
type Formality = "informal" | "formal" | "neutral";

/** Brand voice resolved for one target locale, ready to fold into the prompt. */
export type ResolvedVoice = {
  /** Combined freeform instructions (global + per-locale override). */
  instructions?: string;
  /** Concrete register guidance derived from `formality`. */
  formality?: string;
};

export type StyleExample = { source: string; target: string };

// Register guidance for the target language. Phrased generically so it stays
// correct for any locale — it does not name unrelated languages.
const FORMALITY_GUIDANCE: Record<Formality, string> = {
  informal:
    "Use an informal, friendly register: address the reader casually, using the familiar second-person form where the target language distinguishes one.",
  formal:
    "Use a formal, respectful register: address the reader politely, using the formal/honorific second-person form where the target language distinguishes one.",
  neutral:
    "Use a neutral register that avoids overly casual or overly formal phrasing.",
};

function resolveFormality(
  formality: BrandVoice["formality"],
  targetLocale: string,
): Formality | undefined {
  if (!formality) {
    return undefined;
  }
  if (typeof formality === "string") {
    return formality;
  }
  const base = targetLocale.split(/[-_]/)[0];
  return formality[targetLocale] ?? formality[base];
}

/**
 * Resolve brand voice for a target locale: merge global `instructions` with the
 * per-locale override and map `formality` to concrete guidance. Returns an
 * empty object when no voice is configured (so callers add nothing to the prompt).
 */
export function resolveBrandVoice(
  brandVoice: BrandVoice | undefined,
  targetLocale: string,
): ResolvedVoice {
  if (!brandVoice) {
    return {};
  }

  const base = targetLocale.split(/[-_]/)[0];
  const localeInstructions =
    brandVoice.byLanguage?.[targetLocale] ?? brandVoice.byLanguage?.[base];
  const instructions = [brandVoice.instructions, localeInstructions]
    .filter((s): s is string => !!s && s.trim().length > 0)
    .join(" ");

  const formality = resolveFormality(brandVoice.formality, targetLocale);

  return {
    instructions: instructions.length > 0 ? instructions : undefined,
    formality: formality ? FORMALITY_GUIDANCE[formality] : undefined,
  };
}

/**
 * Golden translations that apply to `targetLocale` (exact locale, base
 * language, or no locale = every locale), returned as source/target pairs to
 * inject as few-shot examples. Optionally capped.
 */
export function resolveStyleExamples(
  brandVoice: BrandVoice | undefined,
  targetLocale: string,
  max?: number,
): StyleExample[] {
  if (!brandVoice?.examples) {
    return [];
  }
  const base = targetLocale.split(/[-_]/)[0];
  const matched = brandVoice.examples.filter(
    (ex) =>
      !ex.locale ||
      ex.locale === targetLocale ||
      ex.locale.split(/[-_]/)[0] === base,
  );
  const pairs = matched.map((ex) => ({ source: ex.source, target: ex.target }));
  return max !== undefined ? pairs.slice(0, max) : pairs;
}
