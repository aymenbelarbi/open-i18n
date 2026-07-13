import { describe, it, expect } from "vitest";
import { classifyError } from "./errors";

const errorWithStatus = (statusCode: number, message = "boom") =>
  Object.assign(new Error(message), { statusCode });

describe("classifyError", () => {
  it("classifies 429 as retry-same", () => {
    expect(classifyError(errorWithStatus(429)).action).toBe("retry-same");
  });

  it("classifies 5xx as retry-same", () => {
    expect(classifyError(errorWithStatus(500)).action).toBe("retry-same");
    expect(classifyError(errorWithStatus(503)).action).toBe("retry-same");
  });

  it("classifies timeouts and network errors as retry-same", () => {
    expect(classifyError(new Error("Request timed out")).action).toBe(
      "retry-same",
    );
    expect(classifyError(new Error("fetch failed")).action).toBe("retry-same");
    expect(classifyError(new Error("ECONNRESET")).action).toBe("retry-same");
  });

  it("classifies 404 (model rot) as advance-chain", () => {
    expect(classifyError(errorWithStatus(404)).action).toBe("advance-chain");
    expect(
      classifyError(new Error("No endpoints found for this model")).action,
    ).toBe("advance-chain");
  });

  it("classifies 401/403 as fatal", () => {
    expect(classifyError(errorWithStatus(401)).action).toBe("fatal");
    expect(classifyError(errorWithStatus(403)).action).toBe("fatal");
  });

  it("classifies 402 (credits) as fatal", () => {
    expect(classifyError(errorWithStatus(402)).action).toBe("fatal");
  });

  it("classifies unknown errors as advance-chain", () => {
    expect(classifyError(new Error("something odd")).action).toBe(
      "advance-chain",
    );
  });

  it("finds nested status codes (AI SDK error shapes)", () => {
    const err = new Error("wrapper");
    (err as any).lastError = { statusCode: 429 };
    expect(classifyError(err).action).toBe("retry-same");

    const err2 = new Error("wrapper");
    (err2 as any).cause = { statusCode: 402 };
    expect(classifyError(err2).action).toBe("fatal");
  });
});
