// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import { I18nConfig } from "@open-i18n/spec";

// Seed chains for the free-tier OpenRouter preset — used when a project has
// no provider node in i18n.json and by `init --provider openrouter-free`.
// These are configuration, not code: free models rotate, so users are
// expected to edit them in i18n.json. The openrouter/free final fallback
// keeps the chain working when named models rot.
const CJK_SEED_CHAIN = [
  "qwen/qwen-2.5-72b-instruct:free",
  "deepseek/deepseek-chat:free",
  "meta-llama/llama-3.3-70b-instruct:free",
];

export const OPENROUTER_FREE_PRESET: NonNullable<I18nConfig["provider"]> = {
  id: "openrouter" as const,
  prompt: "Translate from {source} to {target}.",
  models: {
    default: [
      "deepseek/deepseek-chat:free",
      "meta-llama/llama-3.3-70b-instruct:free",
    ],
    byLanguage: {
      ja: CJK_SEED_CHAIN,
      zh: CJK_SEED_CHAIN,
      ko: CJK_SEED_CHAIN,
    },
    finalFallback: "openrouter/free",
  },
  rateLimit: {
    requestsPerMinute: 20,
  },
};
