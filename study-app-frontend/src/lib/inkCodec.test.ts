import { describe, expect, it } from "vitest";
import { decodeInk, decodePoints, encodeInk, encodePoints, type InkStroke } from "./inkCodec";

// Deterministic, so a failure reproduces.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

// Handwriting-like: small steps at tenth-of-a-unit precision.
function scribble(rand: () => number, n: number, x0: number, y0: number): number[] {
  const pts: number[] = [];
  let x = x0;
  let y = y0;
  for (let i = 0; i < n; i++) {
    x = Math.round((x + (rand() - 0.5) * 12) * 10) / 10;
    y = Math.round((y + (rand() - 0.5) * 12) * 10) / 10;
    pts.push(x, y);
  }
  return pts;
}

describe("ink codec", () => {
  it("round-trips points exactly, negatives and far coordinates included", () => {
    const pts = [0, 0, 12.3, -45.6, -100000.1, 250000.9, 0.1, 0.1];
    expect(decodePoints(encodePoints(pts))).toEqual(pts);
  });

  it("keeps each stroke's look", () => {
    const strokes: InkStroke[] = [
      { points: [1, 2, 3, 4] },
      { points: [5, 6, 7, 8], c: "#1d4ed8", w: 4 },
      { points: [0, 0, 300, 0], c: "#ffe14d", h: 1 },
      { points: [0, 0, 10, 10, 20, 0], p: 1 },
    ];
    expect(decodeInk(encodeInk(strokes))).toEqual(strokes);
  });

  it("still reads version 1", () => {
    const v1 = JSON.stringify({ version: 1, strokes: [{ points: [1.5, 2.5, 3, 4], c: "#c62828" }] });
    expect(decodeInk(v1)).toEqual([{ points: [1.5, 2.5, 3, 4], c: "#c62828" }]);
  });

  it("is about a third the size of version 1 for handwriting", () => {
    const rand = rng(7);
    const strokes: InkStroke[] = Array.from({ length: 200 }, (_, i) => ({ points: scribble(rand, 40, 40 + i * 3, 60 + i * 5) }));
    const v1 = JSON.stringify({ version: 1, strokes }).length;
    const v2 = encodeInk(strokes).length;
    expect(decodeInk(encodeInk(strokes))).toEqual(strokes);
    expect(v2 * 2.5).toBeLessThan(v1);
  });

  it("refuses what it cannot read instead of throwing", () => {
    expect(decodeInk(null)).toBeNull();
    expect(decodeInk("not json")).toBeNull();
    expect(decodeInk(JSON.stringify({ version: 3, strokes: [] }))).toBeNull();
    expect(decodePoints("AB!")).toBeNull();
    // An unfinished value (a continuation letter at the end).
    expect(decodePoints("A" + "g")).toBeNull();
    // A broken stroke is dropped, the rest of the page kept.
    const raw = JSON.stringify({ version: 2, strokes: [{ d: "?" }, { d: encodePoints([1, 1, 2, 2]) }] });
    expect(decodeInk(raw)).toEqual([{ points: [1, 1, 2, 2] }]);
  });
});
