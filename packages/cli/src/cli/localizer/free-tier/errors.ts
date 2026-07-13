// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import dedent from "dedent";

/**
 * What to do after a model call fails:
 * - retry-same: transient (429/5xx/timeout/network) — back off, retry the
 *   same model up to the per-model retry cap, then advance the chain.
 * - advance-chain: this model won't recover (deprecated, or it ignored the
 *   JSON format — it will do it again) — move to the next model immediately.
 * - fatal: no model can fix this (bad key, negative credits) — abort the run
 *   with an actionable message.
 */
export type ErrorAction = "retry-same" | "advance-chain" | "fatal";

export type ClassifiedError = {
  action: ErrorAction;
  reason: string;
};

function extractStatusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const err = error as Record<string, any>;
  const candidates = [
    err.statusCode,
    err.status,
    err.response?.status,
    err.data?.statusCode,
    err.lastError?.statusCode,
    err.cause?.statusCode,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "number") {
      return candidate;
    }
  }
  return undefined;
}

export function classifyError(error: unknown): ClassifiedError {
  const status = extractStatusCode(error);
  const message =
    error instanceof Error ? error.message : String(error ?? "unknown error");
  const lowerMessage = message.toLowerCase();

  if (status === 401 || status === 403) {
    return {
      action: "fatal",
      reason: dedent`
        Authentication failed (${status}). Check that your OpenRouter API key is set and valid.
      `,
    };
  }

  if (status === 402 || lowerMessage.includes("insufficient credits")) {
    return {
      action: "fatal",
      reason: dedent`
        OpenRouter reports a negative credit balance (402). Add credits to bring the account to at least $0.
      `,
    };
  }

  if (
    status === 404 ||
    lowerMessage.includes("no endpoints found") ||
    lowerMessage.includes("no allowed providers")
  ) {
    return {
      action: "advance-chain",
      reason: `Model unavailable (deprecated or rotated out): ${message}`,
    };
  }

  if (status === 429) {
    return {
      action: "retry-same",
      reason: `Rate limited (429): ${message}`,
    };
  }

  if (status !== undefined && status >= 500 && status < 600) {
    return {
      action: "retry-same",
      reason: `Server error (${status}): ${message}`,
    };
  }

  if (
    lowerMessage.includes("timeout") ||
    lowerMessage.includes("timed out") ||
    lowerMessage.includes("fetch failed") ||
    lowerMessage.includes("network") ||
    lowerMessage.includes("econnreset") ||
    lowerMessage.includes("socket hang up")
  ) {
    return {
      action: "retry-same",
      reason: `Network error: ${message}`,
    };
  }

  // Unknown errors (including unparseable model output) advance the chain:
  // retrying the same model would most likely reproduce the failure and
  // burn daily quota for nothing.
  return {
    action: "advance-chain",
    reason: message,
  };
}
