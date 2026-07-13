import Z from "zod";
import { localeCodeSchema } from "./locales";
import { bucketTypeSchema } from "./formats";

// common
export const localeSchema = Z.object({
  source: localeCodeSchema.describe(
    "Primary source locale code of your content (e.g. 'en', 'en-US', 'pt_BR', or 'pt-rBR'). Must be one of the supported locale codes – either a short ISO-639 language code or a full locale identifier using '-', '_' or Android '-r' notation.",
  ),
  targets: Z.array(localeCodeSchema).describe(
    "List of target locale codes to translate to.",
  ),
}).describe("Locale configuration block.");

// factories
type ConfigDefinition<
  T extends Z.ZodRawShape,
  _P extends Z.ZodRawShape = any,
> = {
  schema: Z.ZodObject<T>;
  defaultValue: Z.infer<Z.ZodObject<T>>;
  parse: (rawConfig: unknown) => Z.infer<Z.ZodObject<T>>;
};
const createConfigDefinition = <
  T extends Z.ZodRawShape,
  _P extends Z.ZodRawShape = any,
>(
  definition: ConfigDefinition<T, _P>,
) => definition;

type ConfigDefinitionExtensionParams<
  T extends Z.ZodRawShape,
  P extends Z.ZodRawShape,
> = {
  createSchema: (baseSchema: Z.ZodObject<P>) => Z.ZodObject<T>;
  createDefaultValue: (
    baseDefaultValue: Z.infer<Z.ZodObject<P>>,
  ) => Z.infer<Z.ZodObject<T>>;
  createUpgrader: (
    config: Z.infer<Z.ZodObject<P>>,
    schema: Z.ZodObject<T>,
    defaultValue: Z.infer<Z.ZodObject<T>>,
  ) => Z.infer<Z.ZodObject<T>>;
};
const extendConfigDefinition = <
  T extends Z.ZodRawShape,
  P extends Z.ZodRawShape,
>(
  definition: ConfigDefinition<P, any>,
  params: ConfigDefinitionExtensionParams<T, P>,
) => {
  const schema = params.createSchema(definition.schema);
  const defaultValue = params.createDefaultValue(definition.defaultValue);
  const upgrader = (config: Z.infer<Z.ZodObject<P>>) =>
    params.createUpgrader(config, schema, defaultValue);

  return createConfigDefinition({
    schema,
    defaultValue,
    parse: (rawConfig) => {
      const safeResult = schema.safeParse(rawConfig);
      if (safeResult.success) {
        return safeResult.data;
      }

      const localeErrors = safeResult.error.issues
        .filter((issue) => issue.message.includes("Invalid locale code"))
        .map((issue) => {
          let unsupportedLocale = "";
          const path = issue.path;

          const config = rawConfig as { locale?: { [key: string]: any } };

          if (config.locale) {
            unsupportedLocale = path.reduce<any>((acc, key) => {
              if (acc && typeof acc === "object" && key in acc) {
                return acc[key];
              }
              return acc;
            }, config.locale);
          }

          return `Unsupported locale: ${unsupportedLocale}`;
        });

      if (localeErrors.length > 0) {
        throw new Error(`\n${localeErrors.join("\n")}`);
      }

      const baseConfig = definition.parse(rawConfig);
      const result = upgrader(baseConfig);
      return result;
    },
  });
};

// any -> v0
const configV0Schema = Z.object({
  version: Z.union([Z.number(), Z.string()])
    .default(0)
    .describe("The version number of the schema."),
});
export const configV0Definition = createConfigDefinition({
  schema: configV0Schema,
  defaultValue: { version: 0 },
  parse: (rawConfig) => {
    return configV0Schema.parse(rawConfig);
  },
});

// v0 -> v1
export const configV1Definition = extendConfigDefinition(configV0Definition, {
  createSchema: (baseSchema) =>
    baseSchema.extend({
      locale: localeSchema,
      buckets: Z.record(Z.string(), bucketTypeSchema)
        .default({})
        .describe(
          "Mapping of source file paths (glob patterns) to bucket types.",
        )
        .optional(),
    }),
  createDefaultValue: () => ({
    version: 1,
    locale: {
      source: "en" as const,
      targets: ["es" as const],
    },
    buckets: {},
  }),
  createUpgrader: () => ({
    version: 1,
    locale: {
      source: "en" as const,
      targets: ["es" as const],
    },
    buckets: {},
  }),
});

// v1 -> v1.1
export const configV1_1Definition = extendConfigDefinition(configV1Definition, {
  createSchema: (baseSchema) =>
    baseSchema.extend({
      buckets: Z.partialRecord(
        bucketTypeSchema,
        Z.object({
          include: Z.array(Z.string())
            .default([])
            .describe(
              "File paths or glob patterns (including ** for recursive matching) to include for this bucket.",
            ),
          exclude: Z.array(Z.string())
            .optional()
            .describe(
              "File paths or glob patterns (including ** for recursive matching) to exclude from this bucket.",
            ),
        }),
      ).default({}),
    }),
  createDefaultValue: (baseDefaultValue) => ({
    ...baseDefaultValue,
    version: 1.1,
    buckets: {},
  }),
  createUpgrader: (oldConfig, schema) => {
    const upgradedConfig: Z.infer<typeof schema> = {
      ...oldConfig,
      version: 1.1,
      buckets: {},
    };

    // Transform buckets from v1 to v1.1 format
    if (oldConfig.buckets) {
      for (const [bucketPath, bucketType] of Object.entries(
        oldConfig.buckets,
      )) {
        if (!upgradedConfig.buckets[bucketType]) {
          upgradedConfig.buckets[bucketType] = {
            include: [],
          };
        }
        upgradedConfig.buckets[bucketType]?.include.push(bucketPath);
      }
    }

    return upgradedConfig;
  },
});

// v1.1 -> v1.2
// Changes: Add "extraSource" optional field to the locale node of the config
export const configV1_2Definition = extendConfigDefinition(
  configV1_1Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        locale: localeSchema.extend({
          extraSource: localeCodeSchema
            .optional()
            .describe(
              "Optional extra source locale code used as fallback during translation.",
            ),
        }),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.2,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.2,
    }),
  },
);

// v1.2 -> v1.3
// Changes: Support both string paths and {path, delimiter} objects in bucket include/exclude arrays
export const bucketItemSchema = Z.object({
  path: Z.string().describe("Path pattern containing a [locale] placeholder."),
  delimiter: Z.union([Z.literal("-"), Z.literal("_"), Z.literal(null)])
    .optional()
    .describe(
      "Delimiter that replaces the [locale] placeholder in the path (default: no delimiter).",
    ),
}).describe(
  "Bucket path item. Either a string path or an object specifying path and delimiter.",
);
export type BucketItem = Z.infer<typeof bucketItemSchema>;

// Define a base bucket value schema that can be reused and extended
export const bucketValueSchemaV1_3 = Z.object({
  include: Z.array(Z.union([Z.string(), bucketItemSchema]))
    .default([])
    .describe(
      "Glob patterns or bucket items (supports ** for recursive matching) to include for this bucket.",
    ),
  exclude: Z.array(Z.union([Z.string(), bucketItemSchema]))
    .optional()
    .describe(
      "Glob patterns or bucket items (supports ** for recursive matching) to exclude from this bucket.",
    ),
  injectLocale: Z.array(Z.string())
    .optional()
    .describe(
      "Keys within files where the current locale should be injected or removed.",
    ),
  keyColumn: Z.string()
    .optional()
    .describe(
      "CSV buckets only: name of the column to use as the unique row identifier. Defaults to the first column in the CSV header.",
    ),
}).describe("Configuration options for a translation bucket.");

export const configV1_3Definition = extendConfigDefinition(
  configV1_2Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        buckets: Z.partialRecord(
          bucketTypeSchema,
          bucketValueSchemaV1_3,
        ).default({}),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.3,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.3,
    }),
  },
);

const configSchema =
  "https://raw.githubusercontent.com/aymenbelarbi/open-i18n/main/i18n.schema.json";

// v1.3 -> v1.4
// Changes: Add $schema to the config
export const configV1_4Definition = extendConfigDefinition(
  configV1_3Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        $schema: Z.string().default(configSchema),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.4,
      $schema: configSchema,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.4,
      $schema: configSchema,
    }),
  },
);

// v1.4 -> v1.5
// Changes: add "provider" field to the config
const providerSchema = Z.object({
  id: Z.enum([
    "openai",
    "anthropic",
    "google",
    "ollama",
    "openrouter",
    "mistral",
  ]).describe("Identifier of the translation provider service."),
  model: Z.string().describe("Model name to use for translations."),
  prompt: Z.string().describe(
    "Prompt template used when requesting translations.",
  ),
  baseUrl: Z.string()
    .optional()
    .describe("Custom base URL for the provider API (optional)."),
}).describe("Configuration for the machine-translation provider.");
export const configV1_5Definition = extendConfigDefinition(
  configV1_4Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        provider: providerSchema.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.5,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.5,
    }),
  },
);

// v1.5 -> v1.6
// Changes: Add "lockedKeys" string array to bucket config
export const bucketValueSchemaV1_6 = bucketValueSchemaV1_3.extend({
  lockedKeys: Z.array(Z.string())
    .optional()
    .describe(
      "Keys that must remain unchanged and should never be overwritten by translations.",
    ),
});

export const configV1_6Definition = extendConfigDefinition(
  configV1_5Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        buckets: Z.partialRecord(
          bucketTypeSchema,
          bucketValueSchemaV1_6,
        ).default({}),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.6,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.6,
    }),
  },
);

// Changes: Add "lockedPatterns" string array of regex patterns to bucket config
export const bucketValueSchemaV1_7 = bucketValueSchemaV1_6.extend({
  lockedPatterns: Z.array(Z.string())
    .optional()
    .describe(
      "Regular expression patterns whose matched content should remain locked during translation.",
    ),
});

export const configV1_7Definition = extendConfigDefinition(
  configV1_6Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        buckets: Z.partialRecord(
          bucketTypeSchema,
          bucketValueSchemaV1_7,
        ).default({}),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.7,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.7,
    }),
  },
);

// v1.7 -> v1.8
// Changes: Add "ignoredKeys" string array to bucket config
export const bucketValueSchemaV1_8 = bucketValueSchemaV1_7.extend({
  ignoredKeys: Z.array(Z.string())
    .optional()
    .describe(
      "Keys that should be completely ignored by translation processes.",
    ),
});

export const configV1_8Definition = extendConfigDefinition(
  configV1_7Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        buckets: Z.partialRecord(
          bucketTypeSchema,
          bucketValueSchemaV1_8,
        ).default({}),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.8,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.8,
    }),
  },
);

// v1.8 -> v1.9
// Changes: Add "formatter" field to top-level config
export const configV1_9Definition = extendConfigDefinition(
  configV1_8Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        formatter: Z.enum(["prettier", "biome"])
          .optional()
          .describe(
            "Code formatter to use for all buckets. Defaults to 'prettier' if not specified and a prettier config is found.",
          ),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: 1.9,
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: 1.9,
    }),
  },
);

// v1.9 -> v1.10
// Changes: Add "settings" field to provider config for model-specific parameters
const modelSettingsSchema = Z.object({
  temperature: Z.number()
    .min(0)
    .max(2)
    .optional()
    .describe(
      "Controls randomness in model outputs (0=deterministic, 2=very random). Some models like GPT-5 require temperature=1.",
    ),
})
  .optional()
  .describe("Model-specific settings for translation requests.");

const providerSchemaV1_10 = Z.object({
  id: Z.enum([
    "openai",
    "anthropic",
    "google",
    "ollama",
    "openrouter",
    "mistral",
  ]).describe("Identifier of the translation provider service."),
  model: Z.string().describe("Model name to use for translations."),
  prompt: Z.string().describe(
    "Prompt template used when requesting translations.",
  ),
  baseUrl: Z.string()
    .optional()
    .describe("Custom base URL for the provider API (optional)."),
  settings: modelSettingsSchema,
}).describe("Configuration for the machine-translation provider.");

export const configV1_10Definition = extendConfigDefinition(
  configV1_9Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        provider: providerSchemaV1_10.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.10",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.10",
    }),
  },
);

// v1.10 -> v1.11
// Changes: Add "vNext" field (legacy upstream provider config; kept for config compatibility)
export const configV1_11Definition = extendConfigDefinition(
  configV1_10Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        vNext: Z.string().optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.11",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.11",
    }),
  },
);

// v1.11 -> v1.12
// Changes: Add "preservedKeys" string array to bucket config
export const bucketValueSchemaV1_12 = bucketValueSchemaV1_8.extend({
  preservedKeys: Z.array(Z.string())
    .optional()
    .describe(
      "Keys that are added to targets using source values as placeholders, but once present, are never overwritten by the CLI.",
    ),
});

export const configV1_12Definition = extendConfigDefinition(
  configV1_11Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        buckets: Z.partialRecord(
          bucketTypeSchema,
          bucketValueSchemaV1_12,
        ).default({}),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.12",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.12",
    }),
  },
);

// v1.12 -> v1.13
// Changes: Add "localizableKeys" string array to bucket config
export const bucketValueSchemaV1_13 = bucketValueSchemaV1_12.extend({
  localizableKeys: Z.array(Z.string())
    .optional()
    .describe(
      "Keys whose values should always be sent for translation, even if they would normally be skipped as untranslatable (e.g. pure numbers, URLs, dates). Use this to force-translate values that have custom glossary rules.",
    ),
});

export const configV1_13Definition = extendConfigDefinition(
  configV1_12Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        buckets: Z.partialRecord(
          bucketTypeSchema,
          bucketValueSchemaV1_13,
        ).default({}),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.13",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.13",
    }),
  },
);

// v1.13 -> v1.14
// Changes: Add "dev" field for development-specific settings
const devSettingsSchema = Z.object({
  usePseudotranslator: Z.boolean()
    .optional()
    .describe(
      "Use pseudotranslator instead of real translation provider. Useful for testing i18n without API calls.",
    ),
}).describe("Development-specific settings.");

export const configV1_14Definition = extendConfigDefinition(
  configV1_13Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        dev: devSettingsSchema.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.14",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.14",
    }),
  },
);

// v1.14 -> v1.15
// Changes: Add "engineId" field, deprecate "vNext"
export const configV1_15Definition = extendConfigDefinition(
  configV1_14Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        engineId: Z.string().optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.15",
    }),
    createUpgrader: (oldConfig) => {
      const { vNext, ...rest } = oldConfig as any;
      return {
        ...rest,
        version: "1.15",
        ...(vNext && !rest.engineId ? { engineId: vNext } : {}),
      };
    },
  },
);

// v1.15 -> v1.16
// Changes: extend "provider" with free-tier model chains, rate limiting,
// batching, glossary, do-not-translate, and placeholder validation settings;
// "model" becomes optional when "models" chains are configured.
const providerModelsSchema = Z.object({
  default: Z.array(Z.string())
    .min(1)
    .describe("Ordered model chain tried first for every target locale."),
  byLanguage: Z.record(Z.string(), Z.array(Z.string()).min(1))
    .optional()
    .describe(
      "Per-locale model chain overrides (locale code → ordered model list).",
    ),
  finalFallback: Z.string()
    .optional()
    .describe(
      "Model appended as the last element of every chain (default: 'openrouter/free').",
    ),
}).describe("Per-language model fallback chains.");

const providerRateLimitSchema = Z.object({
  requestsPerMinute: Z.number()
    .int()
    .positive()
    .optional()
    .describe("Client-side request pacing cap (default: 20)."),
  dailyRequestCap: Z.number()
    .int()
    .nonnegative()
    .optional()
    .describe(
      "Stop cleanly after this many requests in one run; 0 disables the cap (default: 0).",
    ),
}).describe("Client-side rate limiting for free-tier providers.");

const providerBatchSchema = Z.object({
  maxKeysPerRequest: Z.number()
    .int()
    .positive()
    .optional()
    .describe("Maximum keys packed into a single request (default: 40)."),
  maxCharsPerRequest: Z.number()
    .int()
    .positive()
    .optional()
    .describe(
      "Maximum total source characters packed into a single request (default: 8000).",
    ),
  perModelMaxKeys: Z.record(Z.string(), Z.number().int().positive())
    .optional()
    .describe("Per-model overrides for maxKeysPerRequest (model id → cap)."),
  oversizeItemChars: Z.number()
    .int()
    .positive()
    .optional()
    .describe(
      "A single item at or above this many characters is sent alone in its own request (default: 4000).",
    ),
}).describe("Request batching settings.");

const providerSchemaV1_16 = Z.object({
  id: Z.enum([
    "openai",
    "anthropic",
    "google",
    "ollama",
    "openrouter",
    "mistral",
  ]).describe("Identifier of the translation provider service."),
  model: Z.string()
    .optional()
    .describe(
      "Model name to use for translations. Optional when 'models' chains are configured.",
    ),
  prompt: Z.string().describe(
    "Prompt template used when requesting translations.",
  ),
  baseUrl: Z.string()
    .optional()
    .describe("Custom base URL for the provider API (optional)."),
  settings: modelSettingsSchema,
  models: providerModelsSchema.optional(),
  rateLimit: providerRateLimitSchema.optional(),
  batch: providerBatchSchema.optional(),
  glossary: Z.record(Z.string(), Z.string())
    .optional()
    .describe(
      "Required term mappings (source term → exact target term) enforced via the prompt.",
    ),
  doNotTranslate: Z.array(Z.string())
    .optional()
    .describe("Terms that must be copied verbatim into every translation."),
  placeholderPatterns: Z.array(Z.string())
    .optional()
    .describe(
      "Additional regex patterns (as strings) treated as placeholders that must survive translation unchanged.",
    ),
  apiKeyEnv: Z.string()
    .optional()
    .describe(
      "Environment variable holding the provider API key (default: OPENROUTER_API_KEY for openrouter).",
    ),
}).describe("Configuration for the machine-translation provider.");

export const configV1_16Definition = extendConfigDefinition(
  configV1_15Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        provider: providerSchemaV1_16.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.16",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.16",
    }),
  },
);

// v1.16 -> v1.17
// Changes: extend "provider" with optional brand-voice guidance and a richer
// per-locale terminology base, so translations can be steered on-brand and
// hold required domain terms. Both are additive and fully optional.
const formalitySchema = Z.enum(["informal", "formal", "neutral"]);

const brandVoiceSchema = Z.object({
  instructions: Z.string()
    .optional()
    .describe(
      "Freeform voice/tone/style guidance applied to every target locale (e.g. 'Warm, concise, confident. Never use exclamation marks.').",
    ),
  byLanguage: Z.record(Z.string(), Z.string())
    .optional()
    .describe(
      "Per-locale voice overrides (locale code → additional guidance), merged on top of 'instructions'.",
    ),
  formality: Z.union([formalitySchema, Z.record(Z.string(), formalitySchema)])
    .optional()
    .describe(
      "Register to use: a single value for all locales, or a per-locale map. Maps to concrete guidance (e.g. Spanish tú vs usted, German du vs Sie).",
    ),
  examples: Z.array(
    Z.object({
      source: Z.string().describe("Source-locale text."),
      target: Z.string().describe("On-brand translation of that text."),
      locale: Z.string()
        .optional()
        .describe(
          "Locale this example applies to; omit to apply it to every target locale.",
        ),
    }),
  )
    .optional()
    .describe(
      "Golden translations injected as few-shot examples to anchor the brand voice.",
    ),
}).describe("Optional brand-voice guidance for on-brand translations.");

const terminologyTermSchema = Z.object({
  source: Z.string().describe("Term as it appears in the source locale."),
  target: Z.string()
    .optional()
    .describe(
      "Required target term for every locale. Use 'targets' for per-locale terms.",
    ),
  targets: Z.record(Z.string(), Z.string())
    .optional()
    .describe("Per-locale required target terms (locale code → term)."),
  caseSensitive: Z.boolean()
    .optional()
    .describe("Match the source term case-sensitively (default: false)."),
  enforce: Z.boolean()
    .optional()
    .describe(
      "When true, the required target term is verified in the output and the key is retried on the next model if it is missing. Best for invariant terms (brand/product names, acronyms). Default: false (prompt guidance only).",
    ),
  note: Z.string()
    .optional()
    .describe("Disambiguation context passed to the model for this term."),
}).describe("A single terminology entry.");

const terminologySchema = Z.object({
  terms: Z.array(terminologyTermSchema)
    .optional()
    .describe("Terminology entries, matched against source text per batch."),
}).describe("Optional terminology base for consistent, on-brand terms.");

const providerSchemaV1_17 = providerSchemaV1_16.extend({
  brandVoice: brandVoiceSchema.optional(),
  terminology: terminologySchema.optional(),
});

export const configV1_17Definition = extendConfigDefinition(
  configV1_16Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        provider: providerSchemaV1_17.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.17",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.17",
    }),
  },
);

// v1.17 -> v1.18
// Changes: `provider.prompt` becomes optional. The prompt is now built
// internally from the base instruction plus brand voice and terminology, so a
// custom `prompt` is no longer required (and is ignored by the translators).
const providerSchemaV1_18 = providerSchemaV1_17.extend({
  prompt: Z.string()
    .optional()
    .describe(
      "Deprecated and optional: the translation prompt is now composed internally from the source/target locales, brand voice, and terminology.",
    ),
});

export const configV1_18Definition = extendConfigDefinition(
  configV1_17Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        provider: providerSchemaV1_18.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.18",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.18",
    }),
  },
);

// v1.18 -> v1.19
// Changes: terminology and brand voice can be sourced from external files
// (relative to i18n.json), so large technical dictionaries and long-form voice
// guides live outside the config. Both additions are optional.
const brandVoiceSchemaV1_19 = brandVoiceSchema.extend({
  file: Z.string()
    .optional()
    .describe(
      "Path (relative to i18n.json) to a text/markdown voice guide; its contents are appended to 'instructions'.",
    ),
});

const terminologySchemaV1_19 = terminologySchema.extend({
  files: Z.array(Z.string())
    .optional()
    .describe(
      "Paths (relative to i18n.json) to CSV or JSON term files, merged with inline 'terms' (inline entries win on conflict).",
    ),
});

const providerSchemaV1_19 = providerSchemaV1_18.extend({
  brandVoice: brandVoiceSchemaV1_19.optional(),
  terminology: terminologySchemaV1_19.optional(),
});

export const configV1_19Definition = extendConfigDefinition(
  configV1_18Definition,
  {
    createSchema: (baseSchema) =>
      baseSchema.extend({
        provider: providerSchemaV1_19.optional(),
      }),
    createDefaultValue: (baseDefaultValue) => ({
      ...baseDefaultValue,
      version: "1.19",
    }),
    createUpgrader: (oldConfig) => ({
      ...oldConfig,
      version: "1.19",
    }),
  },
);

// exports
export const LATEST_CONFIG_DEFINITION = configV1_19Definition;

export type I18nConfig = Z.infer<(typeof LATEST_CONFIG_DEFINITION)["schema"]>;

export function parseI18nConfig(rawConfig: unknown) {
  try {
    const result = LATEST_CONFIG_DEFINITION.parse(rawConfig);
    return result;
  } catch (error: any) {
    throw new Error(`Failed to parse config: ${error.message}`);
  }
}

export const defaultConfig = LATEST_CONFIG_DEFINITION.defaultValue;
