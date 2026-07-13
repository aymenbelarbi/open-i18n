import { describe, it, expect } from "vitest";
import {
  parseI18nConfig,
  defaultConfig,
  LATEST_CONFIG_DEFINITION,
} from "./config";

// Helper function to create a v0 config
const createV0Config = () => ({
  version: 0,
});

// Helper function to create a v1 config
const createV1Config = () => ({
  version: 1,
  locale: {
    source: "en",
    targets: ["es"],
  },
  buckets: {
    "src/ui/[locale]/.json": "json",
    "src/blog/[locale]/*.md": "markdown",
  },
});

// Helper function to create a v1.1 config
const createV1_1Config = () => ({
  version: 1.1,
  locale: {
    source: "en",
    targets: ["es", "fr", "pt-PT", "pt_BR"],
  },
  buckets: {
    json: {
      include: ["src/ui/[locale]/.json"],
    },
    markdown: {
      include: ["src/blog/[locale]/*.md"],
      exclude: ["src/blog/[locale]/drafts.md"],
    },
  },
});

const createV1_2Config = () => ({
  ...createV1_1Config(),
  version: 1.2,
});

const createV1_3Config = () => ({
  ...createV1_2Config(),
  version: 1.3,
});

const createV1_4Config = () => ({
  ...createV1_3Config(),
  version: 1.4,
  $schema: "https://raw.githubusercontent.com/aymenbelarbi/open-i18n/main/i18n.schema.json",
});

const createInvalidLocaleConfig = () => ({
  version: 1,
  locale: {
    source: "bbbb",
    targets: ["es", "aaaa"],
  },
  buckets: {
    "src/ui/[locale]/.json": "json",
    "src/blog/[locale]/*.md": "markdown",
  },
});

describe("I18n Config Parser", () => {
  it("should upgrade v0 config to latest version", () => {
    const v0Config = createV0Config();
    const result = parseI18nConfig(v0Config);

    expect(result["$schema"]).toBeDefined();
    expect(result.version).toBe(LATEST_CONFIG_DEFINITION.defaultValue.version);
    expect(result.locale).toEqual(defaultConfig.locale);
    expect(result.buckets).toEqual({});
  });

  it("should upgrade v1 config to latest version", () => {
    const v1Config = createV1Config();
    const result = parseI18nConfig(v1Config);

    expect(result["$schema"]).toBeDefined();
    expect(result.version).toBe(LATEST_CONFIG_DEFINITION.defaultValue.version);
    expect(result.locale).toEqual(v1Config.locale);
    expect(result.buckets).toEqual({
      json: {
        include: ["src/ui/[locale]/.json"],
      },
      markdown: {
        include: ["src/blog/[locale]/*.md"],
      },
    });
  });

  it("should handle empty config and use defaults", () => {
    const emptyConfig = {};
    const result = parseI18nConfig(emptyConfig);

    expect(result).toEqual(defaultConfig);
  });

  it("should ignore extra fields in the config", () => {
    const configWithExtra = {
      ...createV1_4Config(),
      extraField: "should be ignored",
    };
    const result = parseI18nConfig(configWithExtra);

    expect(result).not.toHaveProperty("extraField");
    expect(result).toEqual(createV1_4Config());
  });

  it("should parse config with dev.usePseudotranslator", () => {
    const configWithDev = {
      ...createV1_4Config(),
      version: "1.14",
      dev: {
        usePseudotranslator: true,
      },
    };
    const result = parseI18nConfig(configWithDev);

    expect(result.dev?.usePseudotranslator).toBe(true);
    expect(result.version).toBe("1.14");
  });

  it("should parse config without dev field", () => {
    const configWithoutDev = {
      ...createV1_4Config(),
      version: "1.14",
    };
    const result = parseI18nConfig(configWithoutDev);

    expect(result.dev).toBeUndefined();
  });

  it("should parse a v1.15 provider config unchanged (model still accepted)", () => {
    const configWithProvider = {
      ...createV1_4Config(),
      version: "1.15",
      provider: {
        id: "openrouter",
        model: "meta-llama/llama-3.3-70b-instruct:free",
        prompt: "Translate from {source} to {target}.",
      },
    };
    const result = parseI18nConfig(configWithProvider);

    expect(result.provider).toEqual(configWithProvider.provider);
    expect(result.version).toBe("1.15");
  });

  it("should parse a v1.16 provider config with model chains and no single model", () => {
    const configWithChains = {
      ...createV1_4Config(),
      version: "1.16",
      provider: {
        id: "openrouter",
        prompt: "Translate from {source} to {target}.",
        models: {
          default: ["deepseek/deepseek-chat:free"],
          byLanguage: {
            ja: ["qwen/qwen-2.5-72b-instruct:free"],
          },
          finalFallback: "openrouter/free",
        },
        rateLimit: { requestsPerMinute: 20, dailyRequestCap: 0 },
        batch: { maxKeysPerRequest: 40, maxCharsPerRequest: 8000 },
        glossary: { "Acme Corp": "Acme Corp" },
        doNotTranslate: ["Acme"],
        placeholderPatterns: ["\\[\\[.*?\\]\\]"],
        apiKeyEnv: "OPENROUTER_API_KEY",
      },
    };
    const result = parseI18nConfig(configWithChains);

    expect(result.provider).toEqual(configWithChains.provider);
    expect(result.version).toBe("1.16");
  });

  it("should parse a v1.17 provider config with brand voice and terminology", () => {
    const configWithBrand = {
      ...createV1_4Config(),
      version: "1.17",
      provider: {
        id: "openrouter",
        prompt: "Translate from {source} to {target}.",
        models: { default: ["deepseek/deepseek-chat:free"] },
        brandVoice: {
          instructions: "Warm, concise, confident.",
          byLanguage: { de: "Use Sie-form." },
          formality: { es: "informal", ja: "formal" },
          examples: [
            { source: "Get started", target: "Empieza ya", locale: "es" },
          ],
        },
        terminology: {
          terms: [
            {
              source: "Wallet",
              targets: { es: "Billetera", fr: "Portefeuille" },
              enforce: true,
              note: "the in-app wallet",
            },
            { source: "Dashboard", target: "Panel", caseSensitive: false },
          ],
        },
      },
    };
    const result = parseI18nConfig(configWithBrand);

    expect(result.provider).toEqual(configWithBrand.provider);
    expect(result.version).toBe("1.17");
  });

  it("should parse a v1.18 provider config without a prompt", () => {
    const configNoPrompt = {
      ...createV1_4Config(),
      version: "1.18",
      provider: {
        id: "openrouter",
        models: { default: ["deepseek/deepseek-chat:free"] },
      },
    };
    const result = parseI18nConfig(configNoPrompt);

    expect(result.provider).toEqual(configNoPrompt.provider);
    expect(result.provider?.prompt).toBeUndefined();
    expect(result.version).toBe("1.18");
  });

  it("should parse a v1.19 provider config with external term/voice files", () => {
    const configWithFiles = {
      ...createV1_4Config(),
      version: "1.19",
      provider: {
        id: "openrouter",
        models: { default: ["deepseek/deepseek-chat:free"] },
        brandVoice: { file: "i18n/voice.md" },
        terminology: { files: ["i18n/glossary.csv"] },
      },
    };
    const result = parseI18nConfig(configWithFiles);
    expect(result.provider).toEqual(configWithFiles.provider);
    expect(result.version).toBe("1.19");
  });

  it("should have latest config version 1.19", () => {
    expect(LATEST_CONFIG_DEFINITION.defaultValue.version).toBe("1.19");
  });

  it("should throw an error for unsupported locales", () => {
    const invalidLocaleConfig = createInvalidLocaleConfig();
    expect(() => parseI18nConfig(invalidLocaleConfig)).toThrow(
      `\nUnsupported locale: ${invalidLocaleConfig.locale.source}\nUnsupported locale: ${invalidLocaleConfig.locale.targets[1]}`,
    );
  });
});
