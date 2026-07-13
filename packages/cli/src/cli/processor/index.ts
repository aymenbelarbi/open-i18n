import { I18nConfig } from "@open-i18n/spec";
import chalk from "chalk";
import dedent from "dedent";
import { LocalizerFn } from "./_base";
import { createBasicTranslator } from "./basic";
import createFreeTierLocalizer, {
  isFreeTierProvider,
} from "../localizer/free-tier";
import { OPENROUTER_FREE_PRESET } from "../localizer/free-tier/preset";
import { resolveProviderResources } from "../localizer/free-tier/terminology-files";
import { createOpenAI } from "@ai-sdk/openai";
import { colors } from "../constants";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createMistral } from "@ai-sdk/mistral";
import { createOllama } from "ollama-ai-provider-v2";

export default function createProcessor(
  provider: I18nConfig["provider"],
): LocalizerFn {
  // Zero-config default: translate with free OpenRouter models. Inline any
  // external terminology/voice files (relative to i18n.json) before use.
  const effectiveProvider = resolveProviderResources(
    provider ?? OPENROUTER_FREE_PRESET,
  );

  if (isFreeTierProvider(effectiveProvider)) {
    const localizer = createFreeTierLocalizer(effectiveProvider);
    const result: LocalizerFn = (input, onProgress) =>
      localizer.localize({ ...input, hints: {} }, onProgress);
    return result;
  } else {
    const model = getPureModelProvider(effectiveProvider);
    const settings = effectiveProvider.settings || {};
    const result = createBasicTranslator(model, effectiveProvider!, settings);
    return result;
  }
}

function getPureModelProvider(provider: I18nConfig["provider"]) {
  const createMissingKeyErrorMessage = (
    providerId: string,
    envVar?: string,
  ) => dedent`
  You're trying to use raw ${chalk.dim(providerId)} API for translation. ${
    envVar
      ? `However, ${chalk.dim(envVar)} environment variable is not set.`
      : "However, that provider is unavailable."
  }

  To fix this issue:
  1. ${
    envVar
      ? `Set ${chalk.dim(envVar)} in your environment variables`
      : "Set the environment variable for your provider (if required)"
  }, or
  2. Remove the ${chalk.italic(
    "provider",
  )} node from your i18n.json configuration to use ${chalk.hex(
    colors.green,
  )("free OpenRouter models")} (requires OPENROUTER_API_KEY)
`;

  const createUnsupportedProviderErrorMessage = (providerId?: string) =>
    dedent`
  You're trying to use unsupported provider: ${chalk.dim(providerId)}.

  To fix this issue:
  1. Switch to one of the supported providers, or
  2. Remove the ${chalk.italic(
    "provider",
  )} node from your i18n.json configuration to use ${chalk.hex(
    colors.green,
  )("free OpenRouter models")} (requires OPENROUTER_API_KEY)
  `;

  const modelId = provider?.model;
  if (!modelId) {
    throw new Error(
      dedent`
  Your ${chalk.italic("provider")} config is missing a ${chalk.dim("model")}.

  To fix this issue:
  1. Set ${chalk.dim("provider.model")} in your i18n.json, or
  2. For ${chalk.dim("openrouter")}, configure ${chalk.dim(
    "provider.models",
  )} chains instead.
  `,
    );
  }

  switch (provider?.id) {
    case "openai": {
      if (!process.env.OPENAI_API_KEY) {
        throw new Error(
          createMissingKeyErrorMessage("OpenAI", "OPENAI_API_KEY"),
        );
      }
      return createOpenAI({
        apiKey: process.env.OPENAI_API_KEY,
        baseURL: provider.baseUrl,
      })(modelId);
    }
    case "anthropic": {
      if (!process.env.ANTHROPIC_API_KEY) {
        throw new Error(
          createMissingKeyErrorMessage("Anthropic", "ANTHROPIC_API_KEY"),
        );
      }
      return createAnthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
      })(modelId);
    }
    case "google": {
      if (!process.env.GOOGLE_API_KEY) {
        throw new Error(
          createMissingKeyErrorMessage("Google", "GOOGLE_API_KEY"),
        );
      }
      return createGoogleGenerativeAI({
        apiKey: process.env.GOOGLE_API_KEY,
      })(modelId);
    }
    case "openrouter": {
      if (!process.env.OPENROUTER_API_KEY) {
        throw new Error(
          createMissingKeyErrorMessage("OpenRouter", "OPENROUTER_API_KEY"),
        );
      }
      return createOpenRouter({
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: provider.baseUrl,
      })(modelId);
    }
    case "ollama": {
      // No API key check needed for Ollama
      return createOllama()(modelId);
    }
    case "mistral": {
      if (!process.env.MISTRAL_API_KEY) {
        throw new Error(
          createMissingKeyErrorMessage("Mistral", "MISTRAL_API_KEY"),
        );
      }
      return createMistral({
        apiKey: process.env.MISTRAL_API_KEY,
        baseURL: provider.baseUrl,
      })(modelId);
    }
    default: {
      throw new Error(createUnsupportedProviderErrorMessage(provider?.id));
    }
  }
}
