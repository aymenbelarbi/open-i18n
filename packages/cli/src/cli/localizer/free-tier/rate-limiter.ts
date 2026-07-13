// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

export type RateLimiter = {
  /**
   * Resolves when a request slot is available. Gates every call *before*
   * it is made — on the OpenRouter free tier failed requests still burn
   * daily quota, so pacing must happen client-side, pre-flight.
   */
  acquire: () => Promise<void>;
  /** Requests granted so far in this process. */
  requestCount: () => number;
};

export class DailyCapExceededError extends Error {
  constructor(cap: number) {
    super(
      `Daily request cap of ${cap} reached. Stopping cleanly — already-translated keys are saved, ` +
        `and the remaining keys will be picked up by the next run (delta translation).`,
    );
    this.name = "DailyCapExceededError";
  }
}

export type RateLimiterOptions = {
  requestsPerMinute?: number;
  /** 0 (default) disables the cap. */
  dailyRequestCap?: number;
  /** Injectable clock/sleep for tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sliding-window limiter: at most requestsPerMinute grants in any 60s window.
 * Throws DailyCapExceededError once dailyRequestCap grants have been made.
 */
export function createRateLimiter(
  options: RateLimiterOptions = {},
): RateLimiter {
  const rpm = options.requestsPerMinute ?? 20;
  const dailyCap = options.dailyRequestCap ?? 0;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;

  const WINDOW_MS = 60_000;
  const grants: number[] = [];
  let total = 0;
  // Serialize acquirers so concurrent callers queue instead of racing the window.
  let tail: Promise<void> = Promise.resolve();

  const acquireSerialized = async () => {
    if (dailyCap > 0 && total >= dailyCap) {
      throw new DailyCapExceededError(dailyCap);
    }

    for (;;) {
      const cutoff = now() - WINDOW_MS;
      while (grants.length > 0 && grants[0] <= cutoff) {
        grants.shift();
      }
      if (grants.length < rpm) {
        break;
      }
      const waitMs = grants[0] + WINDOW_MS - now();
      await sleep(Math.max(waitMs, 1));
    }

    grants.push(now());
    total++;
  };

  return {
    acquire: () => {
      const result = tail.then(acquireSerialized);
      // Keep the chain alive even when an acquire rejects (daily cap).
      tail = result.catch(() => {});
      return result;
    },
    requestCount: () => total,
  };
}
