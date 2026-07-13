import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createMistral } from "@ai-sdk/mistral";
import { I18nConfig } from "@open-i18n/spec";
import chalk from "chalk";
import dedent from "dedent";
import { ILocalizer, LocalizerData } from "./_types";
import { LanguageModel, generateText } from "ai";
import { colors } from "../constants";
import { extractLocalizedData } from "../utils/model-response";
import { createOllama } from "ollama-ai-provider-v2";
// Shared, provider-agnostic prompt composition — the single source of prompt
// truth used by both the free-tier engine and this single-model path.
import { buildMessages } from "./free-tier/messages";
import {
  collectTerms,
  selectRelevantTerms,
  checkTerms,
} from "./free-tier/terminology";
import {
  resolveBrandVoice,
  resolveStyleExamples,
} from "./free-tier/brand-voice";

const MAX_TERMS_PER_BATCH = 40;
const MAX_STYLE_EXAMPLES = 4;

export default function createExplicitLocalizer(
  provider: NonNullable<I18nConfig["provider"]>,
): ILocalizer {
  const settings = provider.settings || {};
  const modelId = provider.model;
  if (!modelId) {
    throw new Error(
      dedent`
        Your ${chalk.italic("provider")} config is missing a ${chalk.dim(
          "model",
        )}.

        To fix this issue:
        1. Set ${chalk.dim("provider.model")} in your i18n.json, or
        2. For ${chalk.dim(
          "openrouter",
        )}, configure ${chalk.dim("provider.models")} chains instead.
      `,
    );
  }

  switch (provider.id) {
    default:
      throw new Error(
        dedent`
          You're trying to use unsupported provider: ${chalk.dim(provider.id)}.

          To fix this issue:
          1. Switch to one of the supported providers, or
          2. Remove the ${chalk.italic(
            "provider",
          )} node from your i18n.json configuration to use ${chalk.hex(
            colors.green,
          )("free OpenRouter models")} (requires OPENROUTER_API_KEY)
        `,
      );
    case "openai":
      return createAiSdkLocalizer({
        factory: (params) => createOpenAI(params).languageModel(modelId),
        id: provider.id,
        provider,
        apiKeyName: "OPENAI_API_KEY",
        baseUrl: provider.baseUrl,
        settings,
      });
    case "anthropic":
      return createAiSdkLocalizer({
        factory: (params) =>
          createAnthropic(params).languageModel(modelId),
        id: provider.id,
        provider,
        apiKeyName: "ANTHROPIC_API_KEY",
        baseUrl: provider.baseUrl,
        settings,
      });
    case "google":
      return createAiSdkLocalizer({
        factory: (params) =>
          createGoogleGenerativeAI(params).languageModel(modelId),
        id: provider.id,
        provider,
        apiKeyName: "GOOGLE_API_KEY",
        baseUrl: provider.baseUrl,
        settings,
      });
    case "openrouter":
      return createAiSdkLocalizer({
        factory: (params) =>
          createOpenRouter(params).languageModel(modelId),
        id: provider.id,
        provider,
        apiKeyName: "OPENROUTER_API_KEY",
        baseUrl: provider.baseUrl,
        settings,
      });
    case "ollama":
      return createAiSdkLocalizer({
        factory: (_params) => createOllama().languageModel(modelId),
        id: provider.id,
        provider,
        skipAuth: true,
        settings,
      });
    case "mistral":
      return createAiSdkLocalizer({
        factory: (params) =>
          createMistral(params).languageModel(modelId),
        id: provider.id,
        provider,
        apiKeyName: "MISTRAL_API_KEY",
        baseUrl: provider.baseUrl,
        settings,
      });
  }
}

function createAiSdkLocalizer(params: {
  factory: (params: { apiKey?: string; baseUrl?: string }) => LanguageModel;
  id: NonNullable<I18nConfig["provider"]>["id"];
  provider: NonNullable<I18nConfig["provider"]>;
  apiKeyName?: string;
  baseUrl?: string;
  skipAuth?: boolean;
  settings?: { temperature?: number };
}): ILocalizer {
  const allTerms = collectTerms(params.provider);
  const skipAuth = params.skipAuth === true;

  const apiKey = process.env[params?.apiKeyName ?? ""];
  if (!skipAuth && (!apiKey || !params.apiKeyName)) {
    throw new Error(
      dedent`
        You're trying to use raw ${chalk.dim(params.id)} API for translation. ${
          params.apiKeyName
            ? `However, ${chalk.dim(
                params.apiKeyName,
              )} environment variable is not set.`
            : "However, that provider is unavailable."
        }

        To fix this issue:
        1. ${
          params.apiKeyName
            ? `Set ${chalk.dim(
                params.apiKeyName,
              )} in your environment variables`
            : "Set the environment variable for your provider (if required)"
        }, or
        2. Remove the ${chalk.italic(
          "provider",
        )} node from your i18n.json configuration to use ${chalk.hex(
          colors.green,
        )("free OpenRouter models")} (requires OPENROUTER_API_KEY)
      `,
    );
  }

  const model = params.factory(
    skipAuth ? {} : { apiKey, baseUrl: params.baseUrl },
  );

  return {
    id: params.id,
    checkAuth: async () => {
      // For BYOK providers, auth check is not meaningful
      // Configuration validation happens in validateSettings
      return { authenticated: true, username: "anonymous" };
    },
    validateSettings: async () => {
      try {
        await generateText({
          model,
          ...params.settings,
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
    localize: async (input: LocalizerData) => {
      const voice = resolveBrandVoice(
        params.provider.brandVoice,
        input.targetLocale,
      );
      const styleExamples = resolveStyleExamples(
        params.provider.brandVoice,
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

      const messages = buildMessages({
        sourceLocale: input.sourceLocale,
        targetLocale: input.targetLocale,
        data: input.processableData,
        terms: selection.injected,
        voice,
        styleExamples,
        hints: input.hints,
      });

      const response = await generateText({
        model,
        ...params.settings,
        messages,
      });

      const result = extractLocalizedData(response.text);

      // Single-model providers have no fallback chain, so enforced terms can't
      // be retried — surface violations as a warning instead of carrying.
      if (selection.enforced.length > 0) {
        for (const [key, sourceValue] of Object.entries(
          input.processableData,
        )) {
          const candidate = result[key];
          if (typeof sourceValue !== "string" || typeof candidate !== "string") {
            continue;
          }
          const violations = checkTerms(
            sourceValue,
            candidate,
            selection.enforced,
          );
          if (violations.length > 0) {
            console.warn(
              chalk.dim(
                `Required term(s) ${violations.join(", ")} not applied in "${key}". ` +
                  `Single-model providers can't retry — use the free-tier model chain (provider.models) to enforce terms.`,
              ),
            );
          }
        }
      }

      return result;
    },
  };
}
