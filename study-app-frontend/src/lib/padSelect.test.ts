import { describe, expect, it } from "vitest";

import { pickStrokeAt, selectInShape, windingContains, type SelStroke } from "./padSelect";

const options = { scale: 1, halfWidth: () => 1 };
const stroke = (points: number[], extra: Partial<SelStroke> = {}): SelStroke => ({ points, ...extra });

// A 100 x 100 square loop at the origin.
const square = (x0 = 0, y0 = 0, size = 100) => ({
  mode: "lasso" as const,
  points: [x0, y0, x0 + size, y0, x0 + size, y0 + size, x0, y0 + size, x0, y0],
});

describe("windingContains", () => {
  it("counts both lobes of a loop that crosses itself", () => {
    // A figure of eight: lobes at the left and right.
    const eight = [0, 0, 100, 100, 100, 0, 0, 100];
    expect(windingContains(80, 50, eight)).toBe(true);
    expect(windingContains(20, 50, eight)).toBe(true);
    expect(windingContains(50, 10, eight)).toBe(false);
  });
});

describe("selectInShape", () => {
  it("picks a stroke that is wholly inside", () => {
    const inside = stroke([20, 20, 60, 60]);
    expect(selectInShape([inside], square(), options)).toEqual([inside]);
  });

  it("picks a long straight stroke with only two stored points when its middle is inside", () => {
    // The old rule counted points: both ends are outside, so it was never picked.
    const line = stroke([-200, 50, 300, 50]);
    expect(selectInShape([line], square(), options)).toEqual([line]);
  });

  it("picks a shape the loop only cuts into, without wrapping it", () => {
    const box = stroke([60, 60, 300, 60, 300, 300, 60, 300, 60, 60]);
    expect(selectInShape([box], square(0, 0, 200), options)).toEqual([box]);
    expect(selectInShape([box], square(0, 0, 200), { ...options, wrap: true })).toEqual([]);
  });

  it("leaves alone a stroke the loop barely grazes", () => {
    const grazed = stroke([50, 95, 50, 400]); // 5 units inside a 305 unit line
    expect(selectInShape([grazed], square(), options)).toEqual([]);
  });

  it("leaves alone a stroke that is outside, including by bounding box overlap", () => {
    const diagonalOutside = stroke([-50, 150, 150, 350]);
    expect(selectInShape([diagonalOutside], square(), options)).toEqual([]);
  });

  it("wrap mode needs the stroke almost entirely inside", () => {
    const half = stroke([50, 50, 150, 50]);
    const whole = stroke([10, 10, 90, 90]);
    expect(selectInShape([half, whole], square(), { ...options, wrap: true })).toEqual([whole]);
    expect(selectInShape([half, whole], square(), options)).toEqual([half, whole]);
  });

  it("picks a dot only when it is inside", () => {
    const dotIn = stroke([50, 50, 50.1, 50]);
    const dotOut = stroke([150, 50, 150.1, 50]);
    expect(selectInShape([dotIn, dotOut], square(), options)).toEqual([dotIn]);
  });

  it("treats a box like a loop of its four corners, whichever way it was dragged", () => {
    const a = stroke([20, 20, 40, 40]);
    const b = stroke([200, 200, 240, 240]);
    expect(selectInShape([a, b], { mode: "box", points: [100, 100, 0, 0] }, options)).toEqual([a]);
  });

  it("selects what a scribble crosses when it encloses no area", () => {
    const hit = stroke([50, -50, 50, 50]);
    const miss = stroke([200, -50, 200, 50]);
    const drag = { mode: "lasso" as const, points: [0, 0, 100, 0] };
    expect(selectInShape([hit, miss], drag, options)).toEqual([hit]);
  });

  it("a scribble reaches a thick highlighter band by its edge", () => {
    const band = stroke([0, 10, 100, 10], { h: 1 });
    const drag = { mode: "lasso" as const, points: [0, 0, 100, 0] };
    expect(selectInShape([band], drag, { ...options, halfWidth: () => 8 })).toEqual([band]);
  });

  it("keeps the order of the strokes it was given", () => {
    const a = stroke([10, 10, 30, 30]);
    const b = stroke([40, 40, 60, 60]);
    expect(selectInShape([a, b], square(), options)).toEqual([a, b]);
  });

  it("scales its pixel thresholds with the zoom", () => {
    // 3 logical units is 9 screen px at scale 3, enough to count; at scale 1 it is not.
    const clipped = stroke([50, 97, 50, 112]);
    expect(selectInShape([clipped], square(), { ...options, scale: 1 })).toEqual([]);
    expect(selectInShape([clipped], square(), { ...options, scale: 3 })).toEqual([clipped]);
  });
});

describe("a quick, rough lasso", () => {
  it("works with a loop of only six points", () => {
    // A fast square-ish flick: four corners, one overshoot, and the way back.
    const flick = { mode: "lasso" as const, points: [-10, -10, 110, -5, 115, 110, -5, 105, -12, 40, -10, -10] };
    const a = stroke([20, 20, 60, 60]);
    const line = stroke([-200, 50, 300, 50]);
    const outside = stroke([300, 300, 340, 340]);
    expect(selectInShape([a, line, outside], flick, options)).toEqual([a, line]);
  });

  it("works with a three point triangle", () => {
    const tri = { mode: "lasso" as const, points: [0, 0, 120, 0, 0, 120] };
    const a = stroke([10, 10, 40, 30]);
    expect(selectInShape([a], tri, options)).toEqual([a]);
  });

  it("does not need the loop to close: a C shaped drag is closed for you", () => {
    const c = { mode: "lasso" as const, points: [100, 0, 0, 0, 0, 100, 100, 100] };
    const a = stroke([20, 20, 60, 60]);
    expect(selectInShape([a], c, options)).toEqual([a]);
  });

  it("picks a line of handwriting from a thin loop that is not a circle", () => {
    // 600 wide, 14 tall: far too thin to count as "a circle", and it holds the whole line.
    const text = stroke([20, 106, 40, 100, 60, 108, 80, 102]);
    const loop = { mode: "lasso" as const, points: [0, 94, 600, 94, 600, 114, 0, 114] };
    expect(selectInShape([text], loop, options)).toEqual([text]);
  });

  it("falls back to what the path crosses only when the loop holds nothing", () => {
    const crossed = stroke([300, 200, 300, 400]);
    const held = stroke([20, 20, 60, 60]);
    const loop = { mode: "lasso" as const, points: [0, 0, 100, 0, 100, 100, 0, 100, 0, 0] };
    // The path along x=0 does not touch `crossed`; the loop holds `held`.
    expect(selectInShape([held, crossed], loop, options)).toEqual([held]);
    // Nothing held and the path passes through `crossed`: it is picked.
    const empty = { mode: "lasso" as const, points: [200, 300, 400, 300, 400, 320, 200, 320] };
    expect(selectInShape([held, crossed], empty, options)).toEqual([crossed]);
  });

  it("wrap mode never falls back to crossing", () => {
    const crossed = stroke([300, 200, 300, 400]);
    const empty = { mode: "lasso" as const, points: [200, 300, 400, 300, 400, 320, 200, 320] };
    expect(selectInShape([crossed], empty, { ...options, wrap: true })).toEqual([]);
  });

  it("a quick two point scratch across strokes picks them", () => {
    const a = stroke([50, -30, 50, 30]);
    const b = stroke([80, -30, 80, 30]);
    expect(selectInShape([a, b], { mode: "lasso", points: [0, 0, 120, 0] }, options)).toEqual([a, b]);
  });
});

describe("pickStrokeAt", () => {
  it("picks the nearest stroke by its drawn edge", () => {
    const near = stroke([0, 5, 100, 5]);
    const far = stroke([0, 9, 100, 9]);
    expect(pickStrokeAt([far, near], 50, 0, options)).toBe(near);
  });

  it("returns null when nothing is within reach", () => {
    expect(pickStrokeAt([stroke([0, 100, 100, 100])], 50, 0, options)).toBeNull();
  });

  it("lets ink on top of a highlighter win, but a highlighter alone is still picked", () => {
    const band = stroke([0, 0, 100, 0], { h: 1 });
    const ink = stroke([0, 3, 100, 3]);
    expect(pickStrokeAt([band, ink], 50, 0, { ...options, halfWidth: (s) => (s.h ? 8 : 1) })).toBe(ink);
    expect(pickStrokeAt([band], 50, 0, { ...options, halfWidth: () => 8 })).toBe(band);
  });

  it("reaches farther for a finger than for a pen", () => {
    const s = stroke([0, 15, 100, 15]);
    expect(pickStrokeAt([s], 50, 0, { ...options, halfWidth: () => 0 })).toBeNull();
    expect(pickStrokeAt([s], 50, 0, { ...options, halfWidth: () => 0, coarse: true })).toBe(s);
  });

  it("picks the upper stroke when two are equally near", () => {
    const under = stroke([0, 4, 100, 4]);
    const over = stroke([0, 4, 100, 4]);
    expect(pickStrokeAt([under, over], 50, 0, options)).toBe(over);
  });
});
