// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import { I18nConfig } from "@open-i18n/spec";

type Provider = NonNullable<I18nConfig["provider"]>;

/**
 * A terminology entry normalized from the various config sources
 * (`terminology.terms`, the legacy flat `glossary`, and `doNotTranslate`).
 */
export type Term = {
  source: string;
  /** Single required target for every locale. */
  target?: string;
  /** Per-locale required targets (take precedence over `target`). */
  targets?: Record<string, string>;
  caseSensitive: boolean;
  /** Verify the required target survives in the output and carry on failure. */
  enforce: boolean;
  note?: string;
};

/** A term resolved for one target locale, ready for the prompt / enforcement. */
export type ResolvedTerm = {
  source: string;
  /** Required target term for this locale, or undefined if none applies. */
  target?: string;
  caseSensitive: boolean;
  enforce: boolean;
  note?: string;
};

/**
 * Merge every terminology source into one normalized list. Precedence when a
 * source term repeats: `doNotTranslate` (verbatim, enforced) > explicit
 * `terminology.terms` > legacy flat `glossary` (advisory).
 */
export function collectTerms(provider: Provider | undefined): Term[] {
  if (!provider) {
    return [];
  }

  const byKey = new Map<string, Term>();
  const keyOf = (source: string, caseSensitive: boolean) =>
    caseSensitive ? `cs:${source}` : `ci:${source.toLowerCase()}`;

  // Legacy flat glossary — advisory, all-locale.
  for (const [source, target] of Object.entries(provider.glossary ?? {})) {
    byKey.set(keyOf(source, false), {
      source,
      target,
      caseSensitive: false,
      enforce: false,
    });
  }

  // Explicit terminology entries.
  for (const term of provider.terminology?.terms ?? []) {
    const caseSensitive = term.caseSensitive ?? false;
    byKey.set(keyOf(term.source, caseSensitive), {
      source: term.source,
      target: term.target,
      targets: term.targets,
      caseSensitive,
      enforce: term.enforce ?? false,
      note: term.note,
    });
  }

  // Do-not-translate — verbatim, enforced, case-sensitive by nature.
  for (const source of provider.doNotTranslate ?? []) {
    byKey.set(keyOf(source, true), {
      source,
      target: source,
      caseSensitive: true,
      enforce: true,
    });
  }

  return [...byKey.values()];
}

/** The required target term for a given locale (exact locale, then base language). */
export function resolveTargetTerm(
  term: Term,
  targetLocale: string,
): string | undefined {
  if (term.targets) {
    const base = targetLocale.split(/[-_]/)[0];
    return term.targets[targetLocale] ?? term.targets[base] ?? term.target;
  }
  return term.target;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A source term is "present" if it appears as a whole word (Latin scripts) or
// as a substring (scripts without ASCII word boundaries, e.g. CJK, which the
// \b-style guards below simply don't constrain). We only add word-boundary
// guards on sides where the term itself starts/ends with an ASCII word char.
function buildMatcher(source: string, caseSensitive: boolean): RegExp {
  const flags = caseSensitive ? "u" : "iu";
  const escaped = escapeRegExp(source);
  const startsWord = /^[A-Za-z0-9_]/.test(source);
  const endsWord = /[A-Za-z0-9_]$/.test(source);
  const prefix = startsWord ? "(?<![A-Za-z0-9_])" : "";
  const suffix = endsWord ? "(?![A-Za-z0-9_])" : "";
  return new RegExp(`${prefix}${escaped}${suffix}`, flags);
}

/** Whether a term's source appears in `text`. */
export function termAppears(text: string, term: Term): boolean {
  return buildMatcher(term.source, term.caseSensitive).test(text);
}

export type SelectOptions = { max?: number };

export type SelectionResult = {
  /** Terms to inject into the prompt: capped at `max`, enforced terms first. */
  injected: ResolvedTerm[];
  /**
   * Every matched enforced term with a required target, regardless of the
   * injection cap — so enforcement (checkTerms) is never weakened by truncation.
   */
  enforced: ResolvedTerm[];
  /** How many matched terms were dropped from the injected (prompt) set. */
  truncated: number;
};

/**
 * Select the terms relevant to a batch: only those whose source appears in the
 * batch's source values, resolved for `targetLocale`. The injected (prompt) set
 * is capped and lists enforced terms first, so truncation never silently drops
 * an enforced term from the prompt; enforcement always sees the full matched
 * enforced set independent of the cap.
 */
export function selectRelevantTerms(
  sourceValues: string[],
  terms: Term[],
  targetLocale: string,
  options: SelectOptions = {},
): SelectionResult {
  const haystack = sourceValues.filter((v) => typeof v === "string").join("\n");
  const matched: ResolvedTerm[] = [];
  for (const term of terms) {
    if (!termAppears(haystack, term)) {
      continue;
    }
    matched.push({
      source: term.source,
      target: resolveTargetTerm(term, targetLocale),
      caseSensitive: term.caseSensitive,
      enforce: term.enforce,
      note: term.note,
    });
  }

  // Enforced terms first so a cap keeps them; stable within each group.
  const ordered = [
    ...matched.filter((t) => t.enforce),
    ...matched.filter((t) => !t.enforce),
  ];

  const max = options.max;
  const injected =
    max !== undefined && ordered.length > max
      ? ordered.slice(0, max)
      : ordered;
  const truncated = ordered.length - injected.length;

  const enforced = matched.filter((t) => t.enforce && !!t.target);

  return { injected, enforced, truncated };
}

/**
 * Verify enforced terms in one translation. For every enforced term whose
 * source appears in `source` and that has a required target, the target must
 * appear in `translation`. Returns the source terms whose required target is
 * missing — a non-empty result means the key should be rejected and carried
 * to the next model (mirrors placeholder validation).
 *
 * Enforcement is opt-in per term precisely so it is only applied to invariant
 * terms (brand/product names, acronyms) that do not inflect — inflecting common
 * nouns should stay advisory to avoid false rejections.
 */
export function checkTerms(
  source: string,
  translation: string,
  terms: ResolvedTerm[],
): string[] {
  const violations: string[] = [];
  for (const term of terms) {
    if (!term.enforce || !term.target) {
      continue;
    }
    const sourcePresent = buildMatcher(term.source, term.caseSensitive).test(
      source,
    );
    if (!sourcePresent) {
      continue;
    }
    const targetPresent = buildMatcher(term.target, term.caseSensitive).test(
      translation,
    );
    if (!targetPresent) {
      violations.push(term.source);
    }
  }
  return violations;
}
