import { describe, it, expect } from "vitest";
import { packItems, BatchItem } from "./batching";

const item = (key: string, length: number): BatchItem => ({
  key,
  text: "x".repeat(length),
});

describe("packItems", () => {
  it("returns [] for empty input", () => {
    expect(packItems([])).toEqual([]);
  });

  it("splits at maxKeys", () => {
    const items = Array.from({ length: 5 }, (_, i) => item(`k${i}`, 10));
    const batches = packItems(items, { maxKeys: 2 });

    expect(batches.map((b) => b.items.length)).toEqual([2, 2, 1]);
    expect(batches.flatMap((b) => b.items.map((i) => i.key))).toEqual([
      "k0",
      "k1",
      "k2",
      "k3",
      "k4",
    ]);
  });

  it("splits at maxChars", () => {
    const items = [item("a", 60), item("b", 60), item("c", 60)];
    const batches = packItems(items, { maxChars: 100 });

    expect(batches.map((b) => b.items.map((i) => i.key))).toEqual([
      ["a"],
      ["b"],
      ["c"],
    ]);
  });

  it("emits an oversize item alone, flagged", () => {
    const items = [item("small", 10), item("huge", 5000), item("tail", 10)];
    const batches = packItems(items, { oversizeItemChars: 4000 });

    expect(batches).toHaveLength(3);
    expect(batches[0].items.map((i) => i.key)).toEqual(["small"]);
    expect(batches[0].oversize).toBe(false);
    expect(batches[1].items.map((i) => i.key)).toEqual(["huge"]);
    expect(batches[1].oversize).toBe(true);
    expect(batches[2].items.map((i) => i.key)).toEqual(["tail"]);
  });

  it("packs everything into one batch when under all limits", () => {
    const items = [item("a", 10), item("b", 10)];
    const batches = packItems(items);

    expect(batches).toHaveLength(1);
    expect(batches[0].items).toHaveLength(2);
    expect(batches[0].chars).toBe(20);
  });
});
