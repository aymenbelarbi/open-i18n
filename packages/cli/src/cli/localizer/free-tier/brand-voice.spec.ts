import { describe, it, expect } from "vitest";
import { resolveBrandVoice, resolveStyleExamples } from "./brand-voice";

describe("resolveBrandVoice", () => {
  it("returns an empty object when nothing is configured", () => {
    expect(resolveBrandVoice(undefined, "es")).toEqual({});
  });

  it("merges global instructions with the per-locale override", () => {
    const voice = resolveBrandVoice(
      {
        instructions: "Warm and concise.",
        byLanguage: { de: "Use Sie-form." },
      },
      "de",
    );
    expect(voice.instructions).toBe("Warm and concise. Use Sie-form.");
  });

  it("falls back to the base language for a regional locale override", () => {
    const voice = resolveBrandVoice(
      { byLanguage: { pt: "Use Brazilian spelling." } },
      "pt-BR",
    );
    expect(voice.instructions).toBe("Use Brazilian spelling.");
  });

  it("maps a single formality value to concrete guidance", () => {
    const voice = resolveBrandVoice({ formality: "formal" }, "es");
    expect(voice.formality).toMatch(/formal/i);
    expect(voice.formality).toMatch(/honorific|polite/i);
  });

  it("does not name unrelated languages in formality guidance", () => {
    const voice = resolveBrandVoice({ formality: "informal" }, "ar");
    expect(voice.formality).not.toMatch(/spanish|german|japanese|french/i);
  });

  it("resolves per-locale formality maps", () => {
    const brand = { formality: { es: "informal", ja: "formal" } as const };
    expect(resolveBrandVoice(brand, "es").formality).toMatch(/informal/i);
    expect(resolveBrandVoice(brand, "ja").formality).toMatch(/formal/i);
    expect(resolveBrandVoice(brand, "de").formality).toBeUndefined();
  });
});

describe("resolveStyleExamples", () => {
  const brand = {
    examples: [
      { source: "Get started", target: "Empieza ya", locale: "es" },
      { source: "Welcome", target: "Bienvenue", locale: "fr" },
      { source: "Save", target: "Save*", locale: undefined },
    ],
  };

  it("returns examples for the locale plus locale-agnostic ones", () => {
    const es = resolveStyleExamples(brand, "es");
    expect(es.map((e) => e.target).sort()).toEqual(["Empieza ya", "Save*"]);
  });

  it("matches the base language for regional locales", () => {
    const es = resolveStyleExamples(brand, "es-MX");
    expect(es.some((e) => e.target === "Empieza ya")).toBe(true);
  });

  it("returns [] when no examples are configured", () => {
    expect(resolveStyleExamples(undefined, "es")).toEqual([]);
    expect(resolveStyleExamples({}, "es")).toEqual([]);
  });

  it("caps the number of examples", () => {
    expect(resolveStyleExamples(brand, "es", 1)).toHaveLength(1);
  });
});
