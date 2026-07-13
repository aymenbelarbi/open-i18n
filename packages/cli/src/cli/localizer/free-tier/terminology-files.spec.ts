import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { I18nConfig } from "@open-i18n/spec";
import {
  parseCsv,
  parseTermCsv,
  parseTermJson,
  resolveProviderResources,
} from "./terminology-files";

type Provider = NonNullable<I18nConfig["provider"]>;

describe("parseCsv", () => {
  it("parses quoted fields, escaped quotes, and CRLF", () => {
    const text = 'a,b\r\n"x,y","he said ""hi"""\r\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b"],
      ["x,y", 'he said "hi"'],
    ]);
  });
});

describe("parseTermCsv", () => {
  it("maps locale columns to per-locale targets and reads attributes", () => {
    const csv = [
      "source,es,fr,enforce,note",
      "Wallet,Billetera,Portefeuille,true,the app wallet",
      "Dashboard,Panel,,,",
    ].join("\n");
    const terms = parseTermCsv(csv);
    expect(terms[0]).toEqual({
      source: "Wallet",
      targets: { es: "Billetera", fr: "Portefeuille" },
      enforce: true,
      note: "the app wallet",
    });
    expect(terms[1]).toEqual({ source: "Dashboard", targets: { es: "Panel" } });
  });

  it("supports a flat 'target' column", () => {
    const terms = parseTermCsv("source,target\nAcme,Acme");
    expect(terms[0]).toEqual({ source: "Acme", target: "Acme" });
  });

  it("throws without a source column", () => {
    expect(() => parseTermCsv("term,es\nx,y")).toThrow(/source/);
  });
});

describe("parseTermJson", () => {
  it("accepts an array and a { terms } wrapper", () => {
    expect(parseTermJson('[{"source":"A","target":"a"}]', "f.json")).toEqual([
      { source: "A", target: "a" },
    ]);
    expect(
      parseTermJson('{"terms":[{"source":"B"}]}', "f.json"),
    ).toEqual([{ source: "B" }]);
  });

  it("throws on invalid JSON", () => {
    expect(() => parseTermJson("{bad", "f.json")).toThrow(/Invalid JSON/);
  });
});

describe("resolveProviderResources", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-i18n-termfiles-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const provider = (overrides: Partial<Provider>): Provider =>
    ({ id: "openrouter", models: { default: ["m"] }, ...overrides }) as Provider;

  it("returns the provider unchanged when no files are referenced", () => {
    const p = provider({ terminology: { terms: [{ source: "A" }] } });
    expect(resolveProviderResources(p, dir)).toBe(p);
  });

  it("merges file terms before inline terms (inline wins on conflict)", () => {
    fs.writeFileSync(
      path.join(dir, "glossary.csv"),
      "source,es\nWallet,FromFile\nDashboard,Panel",
    );
    const p = provider({
      terminology: {
        files: ["glossary.csv"],
        terms: [{ source: "Wallet", targets: { es: "FromInline" } }],
      },
    });
    const resolved = resolveProviderResources(p, dir);
    const terms = resolved.terminology!.terms!;
    // file terms first, inline appended (collectTerms later-wins → inline wins)
    expect(terms.map((t) => t.source)).toEqual([
      "Wallet",
      "Dashboard",
      "Wallet",
    ]);
    expect(terms.at(-1)).toEqual({
      source: "Wallet",
      targets: { es: "FromInline" },
    });
  });

  it("appends a voice-guide file to instructions", () => {
    fs.writeFileSync(path.join(dir, "voice.md"), "Always be playful.");
    const p = provider({
      brandVoice: { instructions: "Be concise.", file: "voice.md" },
    });
    const resolved = resolveProviderResources(p, dir);
    expect(resolved.brandVoice!.instructions).toBe(
      "Be concise.\n\nAlways be playful.",
    );
  });

  it("throws a clear error for a missing file", () => {
    const p = provider({ terminology: { files: ["nope.csv"] } });
    expect(() => resolveProviderResources(p, dir)).toThrow(/not found/);
  });

  it("loads JSON term files by extension", () => {
    fs.writeFileSync(
      path.join(dir, "terms.json"),
      JSON.stringify([{ source: "Acme", target: "Acme", enforce: true }]),
    );
    const p = provider({ terminology: { files: ["terms.json"] } });
    const resolved = resolveProviderResources(p, dir);
    expect(resolved.terminology!.terms).toEqual([
      { source: "Acme", target: "Acme", enforce: true },
    ]);
  });
});
