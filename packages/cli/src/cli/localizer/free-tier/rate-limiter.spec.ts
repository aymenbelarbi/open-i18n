import { describe, it, expect } from "vitest";
import { createRateLimiter, DailyCapExceededError } from "./rate-limiter";

/**
 * Deterministic fake clock: sleep() advances virtual time instantly, so the
 * tests exercise the real waiting math without real delays.
 */
function fakeClock() {
  let time = 0;
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe("createRateLimiter", () => {
  it("grants the first N requests immediately", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      requestsPerMinute: 3,
      now: clock.now,
      sleep: clock.sleep,
    });

    for (let i = 0; i < 3; i++) {
      await limiter.acquire();
    }
    expect(clock.now()).toBe(0);
    expect(limiter.requestCount()).toBe(3);
  });

  it("makes the (N+1)th acquire wait for the window to slide", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      requestsPerMinute: 2,
      now: clock.now,
      sleep: clock.sleep,
    });

    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();

    // Third grant had to wait until the first grant (t=0) left the 60s window.
    expect(clock.now()).toBeGreaterThanOrEqual(60_000);
  });

  it("does not wait when the window has already slid", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      requestsPerMinute: 2,
      now: clock.now,
      sleep: clock.sleep,
    });

    await limiter.acquire();
    await limiter.acquire();
    clock.advance(61_000);
    const before = clock.now();
    await limiter.acquire();
    expect(clock.now()).toBe(before);
  });

  it("throws DailyCapExceededError once the daily cap is reached", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      requestsPerMinute: 100,
      dailyRequestCap: 2,
      now: clock.now,
      sleep: clock.sleep,
    });

    await limiter.acquire();
    await limiter.acquire();
    await expect(limiter.acquire()).rejects.toThrow(DailyCapExceededError);
    // The limiter keeps rejecting (and stays usable) after the cap.
    await expect(limiter.acquire()).rejects.toThrow(DailyCapExceededError);
    expect(limiter.requestCount()).toBe(2);
  });

  it("treats dailyRequestCap 0 as no cap", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      requestsPerMinute: 1000,
      dailyRequestCap: 0,
      now: clock.now,
      sleep: clock.sleep,
    });

    for (let i = 0; i < 50; i++) {
      await limiter.acquire();
    }
    expect(limiter.requestCount()).toBe(50);
  });
});
