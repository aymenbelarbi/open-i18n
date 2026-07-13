// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import dedent from "dedent";
import type { ModelMessage } from "ai";
import type { ResolvedTerm } from "./terminology";
import type { ResolvedVoice, StyleExample } from "./brand-voice";

export type BuildMessagesParams = {
  sourceLocale: string;
  targetLocale: string;
  data: Record<string, string>;
  /** Terms relevant to this batch, already resolved for the target locale. */
  terms?: ResolvedTerm[];
  /** Brand voice resolved for the target locale. */
  voice?: ResolvedVoice;
  /** Golden translations to inject as extra few-shot examples. */
  styleExamples?: StyleExample[];
  hints?: Record<string, string[]>;
};

/**
 * Few-shot examples measurably improve JSON compliance on free models, which
 * often ignore response_format. Mirrors the shape used by explicit.ts.
 */
const FEW_SHOTS: Array<[Record<string, any>, Record<string, any>]> = [
  [
    {
      sourceLocale: "en",
      targetLocale: "es",
      data: {
        greeting: "Hello, {{name}}!",
        message: "Hello, world!",
      },
    },
    {
      greeting: "¡Hola, {{name}}!",
      message: "¡Hola, mundo!",
    },
  ],
  [
    {
      sourceLocale: "en",
      targetLocale: "es",
      data: {
        spring: "Spring",
      },
      hints: {
        spring: ["A source of water"],
      },
    },
    {
      spring: "Manantial",
    },
  ],
];

function renderTermLine(term: ResolvedTerm): string {
  const src = JSON.stringify(term.source);
  const noteSuffix = term.note ? ` (${term.note})` : "";
  if (!term.target) {
    return `${src}${noteSuffix}`;
  }
  if (term.target === term.source) {
    return `keep ${src} verbatim${noteSuffix}`;
  }
  return `${src} -> ${JSON.stringify(term.target)}${noteSuffix}`;
}

/**
 * Compose the layered system prompt: base translate instruction, then optional
 * brand voice / formality, then the batch-relevant terminology, then the fixed
 * placeholder and JSON-only rules. Brand-voice `styleExamples` are appended to
 * the built-in few-shots to anchor tone.
 */
export function buildMessages(params: BuildMessagesParams): ModelMessage[] {
  const { sourceLocale, targetLocale, data, terms, voice, hints } = params;

  const relevantTerms = terms ?? [];
  const styleExamples = params.styleExamples ?? [];

  const voiceSection =
    voice?.instructions || voice?.formality
      ? dedent`

        Voice & style:
        ${[voice.instructions, voice.formality].filter(Boolean).join(" ")}
      `
      : "";

  const terminologySection =
    relevantTerms.length > 0
      ? dedent`

        Terminology — apply these EXACTLY wherever the source term appears:
        ${relevantTerms.map((t) => `- ${renderTermLine(t)}`).join("\n")}
      `
      : "";

  const systemPrompt =
    dedent`
    You are a professional localization engine. Translate every value in the user's JSON payload from ${sourceLocale} to ${targetLocale}.
  ` +
    voiceSection +
    terminologySection +
    dedent`

    Strict rules:
    1. Preserve every placeholder VERBATIM: {name}, {{count}}, %s, %1$s, ICU expressions like {count, plural, one {...} other {...}}, and HTML tags like <b>...</b>. Never add, remove, reorder, or translate placeholders or tags.
    2. Do not translate code, URLs, or email addresses.

    If the payload includes a "hints" object, use each key's hints as disambiguation context for that key only.

    Respond with ONLY a JSON object mapping each id to its ${targetLocale} translation. No prose, no explanations, no markdown code fences.
  `;

  const styleShots: ModelMessage[] = styleExamples.flatMap((ex) => [
    {
      role: "user",
      content: JSON.stringify({
        sourceLocale,
        targetLocale,
        data: { example: ex.source },
      }),
    },
    { role: "assistant", content: JSON.stringify({ example: ex.target }) },
  ]);

  const hasHints = hints && Object.keys(hints).length > 0;
  const payload = {
    sourceLocale,
    targetLocale,
    data,
    ...(hasHints && { hints }),
  };

  return [
    { role: "system", content: systemPrompt },
    ...FEW_SHOTS.flatMap(
      ([userShot, assistantShot]) =>
        [
          { role: "user", content: JSON.stringify(userShot) },
          { role: "assistant", content: JSON.stringify(assistantShot) },
        ] as ModelMessage[],
    ),
    ...styleShots,
    { role: "user", content: JSON.stringify(payload) },
  ];
}
