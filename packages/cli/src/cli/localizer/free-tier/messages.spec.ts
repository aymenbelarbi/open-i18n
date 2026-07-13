import { describe, it, expect } from "vitest";
import { buildMessages } from "./messages";

describe("buildMessages", () => {
  const base = {
    sourceLocale: "en",
    targetLocale: "es",
    data: { title: "Hello, {{name}}!" },
  };

  it("builds system + few-shots + payload", () => {
    const messages = buildMessages(base);

    expect(messages[0].role).toBe("system");
    // 1 system + 2 few-shot pairs + 1 payload
    expect(messages).toHaveLength(6);
    expect(messages[messages.length - 1].role).toBe("user");

    const payload = JSON.parse(messages[messages.length - 1].content as string);
    expect(payload).toEqual({
      sourceLocale: "en",
      targetLocale: "es",
      data: { title: "Hello, {{name}}!" },
    });
  });

  it("mentions locales, placeholders and JSON-only output in the system prompt", () => {
    const system = buildMessages(base)[0].content as string;
    expect(system).toContain("en");
    expect(system).toContain("es");
    expect(system).toContain("VERBATIM");
    expect(system).toContain("ONLY a JSON object");
  });

  it("renders resolved terminology into the system prompt", () => {
    const system = buildMessages({
      ...base,
      terms: [
        {
          source: "Dashboard",
          target: "Panel",
          caseSensitive: false,
          enforce: false,
        },
        {
          source: "Acme",
          target: "Acme",
          caseSensitive: true,
          enforce: true,
          note: "brand name",
        },
      ],
    })[0].content as string;

    expect(system).toContain('"Dashboard" -> "Panel"');
    expect(system).toContain('keep "Acme" verbatim');
    expect(system).toContain("brand name");
  });

  it("folds brand voice and formality into the system prompt", () => {
    const system = buildMessages({
      ...base,
      voice: {
        instructions: "Warm and concise.",
        formality: "Use an informal register (tú).",
      },
    })[0].content as string;

    expect(system).toContain("Voice & style");
    expect(system).toContain("Warm and concise.");
    expect(system).toContain("informal register");
  });

  it("appends style examples as extra few-shot turns", () => {
    const messages = buildMessages({
      ...base,
      styleExamples: [{ source: "Get started", target: "Empieza ya" }],
    });
    // 1 system + 2 built-in few-shot pairs + 1 style pair + 1 payload = 8
    expect(messages).toHaveLength(8);
    const assistantTurns = messages.filter((m) => m.role === "assistant");
    expect(
      assistantTurns.some((m) =>
        (m.content as string).includes("Empieza ya"),
      ),
    ).toBe(true);
  });

  it("includes hints in the user payload only when present", () => {
    const withHints = buildMessages({
      ...base,
      hints: { title: ["Page header"] },
    });
    const payload = JSON.parse(
      withHints[withHints.length - 1].content as string,
    );
    expect(payload.hints).toEqual({ title: ["Page header"] });

    const withoutHints = buildMessages({ ...base, hints: {} });
    const payload2 = JSON.parse(
      withoutHints[withoutHints.length - 1].content as string,
    );
    expect(payload2).not.toHaveProperty("hints");
  });
});
