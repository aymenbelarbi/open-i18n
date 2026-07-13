// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import { I18nConfig } from "@open-i18n/spec";
import chalk from "chalk";
import dedent from "dedent";
import { generateText } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { ILocalizer, LocalizerData } from "./_types";
import { createFreeTierEngine, FreeTierProvider } from "./free-tier/engine";
import { resolveChain } from "./free-tier/chain";

export function isFreeTierProvider(
  provider: I18nConfig["provider"] | "pseudo" | null | undefined,
): provider is FreeTierProvider {
  return (
    !!provider &&
    provider !== "pseudo" &&
    provider.id === "openrouter" &&
    !!provider.models
  );
}

/**
 * Free-tier OpenRouter localizer: per-language model fallback chains under a
 * shared rate limiter, with batching, placeholder validation, glossary and
 * do-not-translate support. Selected when an "openrouter" provider carries a
 * "models" chain config; a plain { id, model } provider keeps routing to the
 * single-model explicit localizer.
 */
export default function createFreeTierLocalizer(
  provider: FreeTierProvider,
): ILocalizer {
  const apiKeyEnv = provider.apiKeyEnv ?? "OPENROUTER_API_KEY";
  const engine = createFreeTierEngine(provider);

  return {
    id: "openrouter",
    checkAuth: async () => {
      if (!process.env[apiKeyEnv]) {
        return {
          authenticated: false,
          error: dedent`
            You're using the free-tier ${chalk.dim(
              "openrouter",
            )} provider, but ${chalk.dim(apiKeyEnv)} is not set.

            To fix this issue, set ${chalk.dim(
              apiKeyEnv,
            )} in your environment variables.
          `,
        };
      }
      return { authenticated: true, username: "anonymous" };
    },
    validateSettings: async () => {
      try {
        const chain = resolveChain(provider.models, "es");
        const openrouter = createOpenRouter({
          apiKey: process.env[apiKeyEnv],
          ...(provider.baseUrl && { baseURL: provider.baseUrl }),
        });
        await generateText({
          model: openrouter.languageModel(chain[0]),
          temperature: provider.settings?.temperature ?? 0.1,
          messages: [
            { role: "system", content: "You are an echo server" },
            { role: "user", content: "OK" },
            { role: "assistant", content: "OK" },
            { role: "user", content: "OK" },
          ],
        });
        return { valid: true };
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        return { valid: false, error: errorMessage };
      }
    },
    localize: async (input: LocalizerData, onProgress) => {
      if (!Object.keys(input.processableData).length) {
        return input.processableData;
      }

      return engine(
        {
          sourceLocale: input.sourceLocale,
          targetLocale: input.targetLocale,
          processableData: input.processableData,
          hints: input.hints,
        },
        onProgress,
      );
    },
  };
}
