import { describe, it, expect, vi } from "vitest";
import { ModelMessage } from "ai";
import { createFreeTierEngine, FreeTierProvider, CallModelFn } from "./engine";
import { createRateLimiter } from "./rate-limiter";

const makeProvider = (
  overrides: Partial<FreeTierProvider> = {},
): FreeTierProvider =>
  ({
    id: "openrouter",
    prompt: "Translate from {source} to {target}.",
    models: {
      default: ["model-1", "model-2"],
      finalFallback: "openrouter/free",
    },
    ...overrides,
  }) as FreeTierProvider;

const instantLimiter = () =>
  createRateLimiter({
    requestsPerMinute: 10_000,
    now: () => 0,
    sleep: async () => {},
  });

const noSleep = async () => {};

/** Extracts the pending data a callModel invocation was asked to translate. */
const dataOf = (messages: ModelMessage[]): Record<string, string> =>
  JSON.parse(messages[messages.length - 1].content as string).data;

describe("createFreeTierEngine", () => {
  it("returns {} for empty input without calling any model", async () => {
    const callModel = vi.fn<CallModelFn>();
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: {},
    });

    expect(result).toEqual({});
    expect(callModel).not.toHaveBeenCalled();
  });

  it("translates everything with the first model when it cooperates", async () => {
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha", b: "Beta" },
    });

    expect(result).toEqual({ a: "ES:Alpha", b: "ES:Beta" });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(callModel.mock.calls[0][0]).toBe("model-1");
  });

  it("carries a key the first model omits to the next model", async () => {
    const callModel = vi.fn<CallModelFn>(async (model, messages) => {
      const data = dataOf(messages);
      if (model === "model-1") {
        const { b, ...rest } = data;
        return JSON.stringify(
          Object.fromEntries(
            Object.entries(rest).map(([k, v]) => [k, `ES:${v}`]),
          ),
        );
      }
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES2:${v}`]),
        ),
      );
    });
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha", b: "Beta" },
    });

    expect(result).toEqual({ a: "ES:Alpha", b: "ES2:Beta" });
    // Second model only received the leftover key.
    expect(dataOf(callModel.mock.calls[1][1])).toEqual({ b: "Beta" });
  });

  it("carries a key whose placeholders broke to the next model", async () => {
    const callModel = vi.fn<CallModelFn>(async (model, messages) => {
      const data = dataOf(messages);
      if (model === "model-1") {
        // Drops the {{name}} placeholder.
        return JSON.stringify({ greeting: "Hola!" });
      }
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [
            k,
            (v as string).replace("Hello", "Hola"),
          ]),
        ),
      );
    });
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { greeting: "Hello, {{name}}!" },
    });

    expect(result).toEqual({ greeting: "Hola, {{name}}!" });
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("carries a key that misses an enforced term to the next model", async () => {
    const provider = makeProvider({
      terminology: {
        terms: [
          { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        ],
      },
    });
    const callModel = vi.fn<CallModelFn>(async (model) => {
      if (model === "model-1") {
        return JSON.stringify({ label: "Abre tu Cartera" }); // wrong term
      }
      return JSON.stringify({ label: "Abre tu Billetera" }); // correct
    });
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { label: "Open your Wallet" },
    });

    expect(result).toEqual({ label: "Abre tu Billetera" });
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("does not enforce advisory terms (no carry)", async () => {
    const provider = makeProvider({
      terminology: {
        terms: [{ source: "Wallet", targets: { es: "Billetera" } }], // enforce omitted
      },
    });
    const callModel = vi.fn<CallModelFn>(async () =>
      JSON.stringify({ label: "Abre tu Cartera" }),
    );
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { label: "Open your Wallet" },
    });

    expect(result).toEqual({ label: "Abre tu Cartera" });
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it("omits a key whose enforced term no model satisfies", async () => {
    const provider = makeProvider({
      terminology: {
        terms: [
          { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        ],
      },
    });
    const callModel = vi.fn<CallModelFn>(async () =>
      JSON.stringify({ label: "Abre tu Cartera" }),
    );
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { label: "Open your Wallet" },
    });

    expect(result).toEqual({});
    expect(callModel).toHaveBeenCalledTimes(3); // whole chain tried
  });

  it("enforces a term even when it is truncated from the prompt", async () => {
    // Cap injection at 0 so no term reaches the prompt; enforcement must still
    // verify the enforced term and carry on a miss.
    const provider = makeProvider({
      terminology: {
        terms: [
          { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        ],
      },
    });
    const callModel = vi.fn<CallModelFn>(async (model) =>
      model === "model-1"
        ? JSON.stringify({ label: "Abre tu Cartera" }) // wrong term
        : JSON.stringify({ label: "Abre tu Billetera" }),
    );
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      maxTermsPerBatch: 0,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { label: "Open your Wallet" },
    });

    expect(result).toEqual({ label: "Abre tu Billetera" });
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("emits a per-locale summary with an untranslated breakdown", async () => {
    const provider = makeProvider({
      terminology: {
        terms: [
          { source: "Wallet", targets: { es: "Billetera" }, enforce: true },
        ],
      },
    });
    const log = vi.fn();
    const callModel = vi.fn<CallModelFn>(async () =>
      JSON.stringify({ a: "Traducido", b: "Abre tu Cartera" }),
    );
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log,
    });

    await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Translated fine", b: "Open your Wallet" },
    });

    const summary = log.mock.calls
      .map(([m]) => m as string)
      .find((m) => m.includes("translated;"));
    expect(summary).toContain("es: 1/2 translated");
    expect(summary).toContain("term-enforcement: 1");
  });

  it("omits (not throws) a key no model can satisfy", async () => {
    const callModel = vi.fn<CallModelFn>(async () =>
      // Every model in the chain keeps breaking the placeholder.
      JSON.stringify({ greeting: "Hola!" }),
    );
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { greeting: "Hello, {{name}}!", plain: "Hi" },
    });

    expect(result).toEqual({});
    // Whole chain tried: model-1, model-2, openrouter/free.
    expect(callModel).toHaveBeenCalledTimes(3);
  });

  it("retries the same model on 429 then succeeds", async () => {
    let calls = 0;
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      calls++;
      if (calls === 1) {
        throw Object.assign(new Error("rate limited"), { statusCode: 429 });
      }
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const sleep = vi.fn(async () => {});
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha" },
    });

    expect(result).toEqual({ a: "ES:Alpha" });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(callModel.mock.calls.every(([model]) => model === "model-1")).toBe(
      true,
    );
  });

  it("advances the chain on 404 without retrying the dead model", async () => {
    const callModel = vi.fn<CallModelFn>(async (model, messages) => {
      if (model === "model-1") {
        throw Object.assign(new Error("No endpoints found"), {
          statusCode: 404,
        });
      }
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha" },
    });

    expect(result).toEqual({ a: "ES:Alpha" });
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(callModel.mock.calls[0][0]).toBe("model-1");
    expect(callModel.mock.calls[1][0]).toBe("model-2");
  });

  it("throws a fatal error on 401 without trying other models", async () => {
    const callModel = vi.fn<CallModelFn>(async () => {
      throw Object.assign(new Error("unauthorized"), { statusCode: 401 });
    });
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    await expect(
      localize({
        sourceLocale: "en",
        targetLocale: "es",
        processableData: { a: "Alpha" },
      }),
    ).rejects.toThrow(/Authentication failed/);
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it("advances the chain when a model returns unparseable output", async () => {
    const callModel = vi.fn<CallModelFn>(async (model, messages) => {
      if (model === "model-1") {
        return "I'm sorry, I can't help with that.";
      }
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const localize = createFreeTierEngine(makeProvider(), {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha" },
    });

    expect(result).toEqual({ a: "ES:Alpha" });
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("uses the per-locale chain override", async () => {
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `JA:${v}`]),
        ),
      );
    });
    const provider = makeProvider({
      models: {
        default: ["model-1"],
        byLanguage: { ja: ["qwen-free"] },
        finalFallback: "openrouter/free",
      },
    });
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    await localize({
      sourceLocale: "en",
      targetLocale: "ja",
      processableData: { a: "Alpha" },
    });

    expect(callModel.mock.calls[0][0]).toBe("qwen-free");
  });

  it("fires onProgress once per batch with cumulative percent", async () => {
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const provider = makeProvider({
      batch: { maxKeysPerRequest: 1 },
    });
    const onProgress = vi.fn();
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    await localize(
      {
        sourceLocale: "en",
        targetLocale: "es",
        processableData: { a: "Alpha", b: "Beta" },
      },
      onProgress,
    );

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls[0][0]).toBe(50);
    expect(onProgress.mock.calls[1][0]).toBe(100);
  });

  it("respects the tightest per-model key cap across the chain", async () => {
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      const data = dataOf(messages);
      expect(Object.keys(data).length).toBeLessThanOrEqual(1);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const provider = makeProvider({
      batch: {
        maxKeysPerRequest: 40,
        perModelMaxKeys: { "model-2": 1 },
      },
    });
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log: () => {},
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha", b: "Beta" },
    });

    expect(result).toEqual({ a: "ES:Alpha", b: "ES:Beta" });
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("emits one debug pacing line per request when OPEN_I18N_DEBUG=1", async () => {
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const log = vi.fn();
    const provider = makeProvider({ batch: { maxKeysPerRequest: 1 } });
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter: instantLimiter(),
      sleep: noSleep,
      log,
    });

    process.env.OPEN_I18N_DEBUG = "1";
    try {
      await localize({
        sourceLocale: "en",
        targetLocale: "es",
        processableData: { a: "Alpha", b: "Beta" },
      });
    } finally {
      delete process.env.OPEN_I18N_DEBUG;
    }

    const debugLines = log.mock.calls
      .map(([m]) => m as string)
      .filter((m) => m.startsWith("[free-tier]"));
    expect(debugLines).toHaveLength(2);
    expect(debugLines[0]).toContain("model=model-1");
    expect(debugLines[0]).toContain("target=es");
    // ISO timestamp present for pacing verification.
    expect(debugLines[0]).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  it("stops cleanly and returns partial output when the daily cap is hit", async () => {
    const callModel = vi.fn<CallModelFn>(async (_model, messages) => {
      const data = dataOf(messages);
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, `ES:${v}`]),
        ),
      );
    });
    const limiter = createRateLimiter({
      requestsPerMinute: 10_000,
      dailyRequestCap: 1,
      now: () => 0,
      sleep: async () => {},
    });
    const provider = makeProvider({ batch: { maxKeysPerRequest: 1 } });
    const log = vi.fn();
    const localize = createFreeTierEngine(provider, {
      callModel,
      limiter,
      sleep: noSleep,
      log,
    });

    const result = await localize({
      sourceLocale: "en",
      targetLocale: "es",
      processableData: { a: "Alpha", b: "Beta" },
    });

    // First batch translated, second stopped by the cap — not thrown.
    expect(result).toEqual({ a: "ES:Alpha" });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("Daily request cap"),
    );
  });
});
