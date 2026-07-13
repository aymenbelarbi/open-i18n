import { describe, it, expect } from "vitest";
import { resolveChain, DEFAULT_FINAL_FALLBACK } from "./chain";

describe("resolveChain", () => {
  const models = {
    default: ["model-a", "model-b"],
    byLanguage: {
      ja: ["qwen-free"],
      "pt-BR": ["pt-specialist"],
    },
    finalFallback: "openrouter/free",
  };

  it("uses the default chain for an unknown locale", () => {
    expect(resolveChain(models, "es")).toEqual([
      "model-a",
      "model-b",
      "openrouter/free",
    ]);
  });

  it("uses the byLanguage override when present", () => {
    expect(resolveChain(models, "ja")).toEqual(["qwen-free", "openrouter/free"]);
  });

  it("matches a full locale override exactly", () => {
    expect(resolveChain(models, "pt-BR")).toEqual([
      "pt-specialist",
      "openrouter/free",
    ]);
  });

  it("falls back to the base language for a regional locale", () => {
    expect(resolveChain(models, "ja-JP")).toEqual([
      "qwen-free",
      "openrouter/free",
    ]);
  });

  it("appends the default final fallback when none is configured", () => {
    expect(resolveChain({ default: ["m1"] }, "fr")).toEqual([
      "m1",
      DEFAULT_FINAL_FALLBACK,
    ]);
  });

  it("dedupes while preserving order", () => {
    expect(
      resolveChain(
        {
          default: ["m1", "m2", "m1"],
          finalFallback: "m2",
        },
        "de",
      ),
    ).toEqual(["m1", "m2"]);
  });
});
