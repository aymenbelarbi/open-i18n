import { describe, it, expect } from "vitest";
import { I18nConfig } from "@open-i18n/spec";
import createLocalizer from "./index";

const chainProvider = {
  id: "openrouter",
  prompt: "Translate from {source} to {target}.",
  models: {
    default: ["deepseek/deepseek-chat:free"],
  },
} as NonNullable<I18nConfig["provider"]>;

const singleModelProvider = {
  id: "openrouter",
  model: "meta-llama/llama-3.3-70b-instruct:free",
  prompt: "Translate from {source} to {target}.",
} as NonNullable<I18nConfig["provider"]>;

describe("createLocalizer", () => {
  it("selects the free-tier localizer when an openrouter provider has model chains", () => {
    const localizer = createLocalizer(chainProvider);
    expect(localizer.id).toBe("openrouter");
    // The free-tier localizer has no estimate (hosted-only feature).
    expect(localizer.estimate).toBeUndefined();
  });

  it("keeps routing a plain single-model openrouter provider to the explicit localizer", () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    try {
      const localizer = createLocalizer(singleModelProvider);
      expect(localizer.id).toBe("openrouter");
    } finally {
      delete process.env.OPENROUTER_API_KEY;
    }
  });

  it("selects the pseudo localizer for 'pseudo'", () => {
    expect(createLocalizer("pseudo").id).toBe("pseudo");
  });

  it("reports missing API key from the free-tier localizer's checkAuth", async () => {
    delete process.env.OPENROUTER_API_KEY;
    const localizer = createLocalizer(chainProvider);
    const auth = await localizer.checkAuth();
    expect(auth.authenticated).toBe(false);
    expect(auth.error).toContain("OPENROUTER_API_KEY");
  });

  it("honors a custom apiKeyEnv in checkAuth", async () => {
    const provider = {
      ...chainProvider,
      apiKeyEnv: "MY_CUSTOM_KEY",
    } as NonNullable<I18nConfig["provider"]>;
    process.env.MY_CUSTOM_KEY = "test-key";
    try {
      const localizer = createLocalizer(provider);
      const auth = await localizer.checkAuth();
      expect(auth.authenticated).toBe(true);
    } finally {
      delete process.env.MY_CUSTOM_KEY;
    }
  });
});
