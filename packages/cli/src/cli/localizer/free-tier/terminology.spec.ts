import { describe, it, expect } from "vitest";
import { I18nConfig } from "@open-i18n/spec";
import {
  collectTerms,
  resolveTargetTerm,
  selectRelevantTerms,
  checkTerms,
  termAppears,
} from "./terminology";

type Provider = NonNullable<I18nConfig["provider"]>;

describe("collectTerms", () => {
  it("returns [] when no terminology sources are configured", () => {
    expect(collectTerms(undefined)).toEqual([]);
    expect(collectTerms({ id: "openrouter", prompt: "" } as Provider)).toEqual(
      [],
    );
  });

  it("merges glossary (advisory), terminology.terms, and DNT (enforced)", () => {
    const terms = collectTerms({
      id: "openrouter",
      prompt: "",
      glossary: { Dashboard: "Panel" },
      terminology: {
        terms: [
          { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        ],
      },
      doNotTranslate: ["Acme"],
    } as Provider);

    const bySource = Object.fromEntries(terms.map((t) => [t.source, t]));
    expect(bySource.Dashboard).toMatchObject({
      target: "Panel",
      enforce: false,
    });
    expect(bySource.Wallet).toMatchObject({ enforce: true });
    expect(bySource.Acme).toMatchObject({
      target: "Acme",
      enforce: true,
      caseSensitive: true,
    });
  });
});

describe("resolveTargetTerm", () => {
  it("prefers exact locale, then base language, then the flat target", () => {
    const term = {
      source: "Wallet",
      target: "Wallet",
      targets: { "pt-BR": "Carteira BR", pt: "Carteira" },
      caseSensitive: false,
      enforce: true,
    };
    expect(resolveTargetTerm(term, "pt-BR")).toBe("Carteira BR");
    expect(resolveTargetTerm(term, "pt-PT")).toBe("Carteira");
    expect(resolveTargetTerm({ ...term, targets: undefined }, "de")).toBe(
      "Wallet",
    );
  });
});

describe("termAppears", () => {
  const term = (source: string, caseSensitive = false) => ({
    source,
    caseSensitive,
    enforce: false,
  });

  it("matches whole words, not substrings, for Latin terms", () => {
    expect(termAppears("open the cat door", term("cat"))).toBe(true);
    expect(termAppears("browse the category", term("cat"))).toBe(false);
  });

  it("is case-insensitive by default and case-sensitive when asked", () => {
    expect(termAppears("The WALLET is here", term("wallet"))).toBe(true);
    expect(termAppears("the wallet", term("Wallet", true))).toBe(false);
  });

  it("matches CJK terms as substrings (no ASCII word boundary)", () => {
    expect(termAppears("这是钱包应用", term("钱包"))).toBe(true);
  });
});

describe("selectRelevantTerms", () => {
  const terms = collectTerms({
    id: "openrouter",
    prompt: "",
    terminology: {
      terms: [
        { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        { source: "Dashboard", target: "Panel" },
        { source: "Invoice", target: "Factura" },
      ],
    },
  } as Provider);

  it("returns only terms whose source appears in the batch", () => {
    const { injected } = selectRelevantTerms(
      ["Open your Wallet", "Go to the Dashboard"],
      terms,
      "es",
    );
    expect(injected.map((t) => t.source).sort()).toEqual([
      "Dashboard",
      "Wallet",
    ]);
    expect(injected.find((t) => t.source === "Wallet")?.target).toBe(
      "Billetera",
    );
  });

  it("caps the injected set and reports truncation", () => {
    const { injected, truncated } = selectRelevantTerms(
      ["Wallet Dashboard Invoice"],
      terms,
      "es",
      { max: 2 },
    );
    expect(injected).toHaveLength(2);
    expect(truncated).toBe(1);
  });

  it("keeps enforced terms in the injected set under a tight cap", () => {
    // Wallet is enforced; the two advisory terms come first in config order.
    const { injected } = selectRelevantTerms(
      ["Invoice Dashboard Wallet"],
      terms,
      "es",
      { max: 1 },
    );
    expect(injected.map((t) => t.source)).toEqual(["Wallet"]);
  });

  it("enforces every matched enforced term regardless of the cap", () => {
    const many = collectTerms({
      id: "openrouter",
      prompt: "",
      terminology: {
        terms: [
          { source: "Alpha", target: "A" },
          { source: "Beta", target: "B" },
          { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        ],
      },
    } as Provider);
    const { injected, enforced } = selectRelevantTerms(
      ["Alpha Beta Wallet"],
      many,
      "es",
      { max: 1 },
    );
    expect(injected).toHaveLength(1);
    // Even though only 1 term is injected, the enforced Wallet term is returned
    // for verification.
    expect(enforced.map((t) => t.source)).toEqual(["Wallet"]);
  });
});

describe("checkTerms", () => {
  const wallet = {
    source: "Wallet",
    target: "Billetera",
    caseSensitive: false,
    enforce: true,
  };

  it("flags an enforced term whose required target is missing", () => {
    expect(checkTerms("Open your Wallet", "Abre tu Cartera", [wallet])).toEqual(
      ["Wallet"],
    );
  });

  it("passes when the required target is present", () => {
    expect(
      checkTerms("Open your Wallet", "Abre tu Billetera", [wallet]),
    ).toEqual([]);
  });

  it("ignores terms whose source is absent from the string", () => {
    expect(checkTerms("Go to Dashboard", "Ir al Panel", [wallet])).toEqual([]);
  });

  it("never flags advisory (non-enforced) terms", () => {
    const advisory = { ...wallet, enforce: false };
    expect(
      checkTerms("Open your Wallet", "Abre tu Cartera", [advisory]),
    ).toEqual([]);
  });

  it("enforces do-not-translate terms verbatim", () => {
    const acme = {
      source: "Acme",
      target: "Acme",
      caseSensitive: true,
      enforce: true,
    };
    expect(
      checkTerms("Powered by Acme", "Desarrollado por Acme", [acme]),
    ).toEqual([]);
    expect(
      checkTerms("Powered by Acme", "Desarrollado por Acmé", [acme]),
    ).toEqual(["Acme"]);
  });
});
