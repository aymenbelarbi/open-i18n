import { describe, it, expect, vi, beforeEach } from "vitest";
import { I18nConfig } from "@open-i18n/spec";

// Mock the AI SDK so no network/model is needed; capture the messages built.
const generateText = vi.fn();
vi.mock("ai", () => ({
  generateText: (args: any) => generateText(args),
}));

import createExplicitLocalizer from "./explicit";

type Provider = NonNullable<I18nConfig["provider"]>;

// Ollama is the one provider that skips the API-key check, so it's the easiest
// to exercise the shared prompt path without env setup.
const ollamaProvider = (overrides: Partial<Provider> = {}): Provider =>
  ({
    id: "ollama",
    model: "llama3",
    ...overrides,
  }) as Provider;

const lastMessages = () => generateText.mock.calls.at(-1)![0].messages;
const systemContent = () =>
  lastMessages().find((m: any) => m.role === "system").content as string;

beforeEach(() => generateText.mockReset());

describe("single-model localizer (explicit) with shared prompt", () => {
  it("injects brand voice and relevant terms into the system prompt", async () => {
    generateText.mockResolvedValue({ text: JSON.stringify({ a: "Hola" }) });
    const localizer = createExplicitLocalizer(
      ollamaProvider({
        brandVoice: { instructions: "Warm and concise." },
        terminology: { terms: [{ source: "Wallet", target: "Billetera" }] },
      }),
    );

    await localizer.localize({
      sourceLocale: "en",
      sourceData: {},
      processableData: { a: "Open your Wallet" },
      targetLocale: "es",
      targetData: {},
      hints: {},
    });

    const system = systemContent();
    expect(system).toContain("Voice & style");
    expect(system).toContain("Warm and concise.");
    expect(system).toContain('"Wallet" -> "Billetera"');
  });

  it("warns (does not throw) when an enforced term is missing", async () => {
    generateText.mockResolvedValue({
      text: JSON.stringify({ a: "Abre tu Cartera" }),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const localizer = createExplicitLocalizer(
      ollamaProvider({
        terminology: {
          terms: [
            { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
          ],
        },
      }),
    );

    const result = await localizer.localize({
      sourceLocale: "en",
      sourceData: {},
      processableData: { a: "Open your Wallet" },
      targetLocale: "es",
      targetData: {},
      hints: {},
    });

    expect(result).toEqual({ a: "Abre tu Cartera" }); // not dropped
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Wallet"),
    );
    warn.mockRestore();
  });
});
