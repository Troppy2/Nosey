import { describe, expect, it } from "vitest";
import {
  anchorCamera,
  baseScale,
  createInkFilter,
  filterInk,
  filterInkBatch,
  fitCamera,
  snapCamera,
  strokeBox,
  toWorld,
  viewWindow,
  visibleStrokes,
  windowNeedsMove,
} from "./inkView";

// Deterministic noise, so a failure reproduces.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const rms = (values: number[]) => Math.sqrt(values.reduce((a, v) => a + v * v, 0) / values.length);

describe("pen smoothing", () => {
  it("takes most of the digitizer jitter out of a slow line", () => {
    const rand = rng(7);
    const f = createInkFilter(0, 100, 0);
    const rawNoise: number[] = [];
    const outNoise: number[] = [];
    // 30 px/s at 240 Hz, +-0.6 px of noise across the line.
    for (let i = 1; i <= 480; i++) {
      const t = (i * 1000) / 240;
      const noise = (rand() - 0.5) * 1.2;
      const [, y] = filterInk(f, (30 * t) / 1000, 100 + noise, t);
      if (i > 40) {
        rawNoise.push(noise);
        outNoise.push(y - 100);
      }
    }
    expect(rms(outNoise)).toBeLessThan(rms(rawNoise) * 0.4);
  });

  it("barely lags a fast stroke", () => {
    const f = createInkFilter(0, 0, 0);
    let x = 0;
    let fx = 0;
    // 800 px/s, steady state after a quarter second.
    for (let i = 1; i <= 60; i++) {
      const t = (i * 1000) / 240;
      x = (800 * t) / 1000;
      [fx] = filterInk(f, x, 0, t);
    }
    expect(x - fx).toBeLessThan(3);
  });

  it("treats a batch stamped with one shared time like evenly spaced samples", () => {
    const spaced = createInkFilter(0, 0, 0);
    const shared = createInkFilter(0, 0, 0);
    let a: [number, number][] = [];
    let b: [number, number][] = [];
    // 4 samples per 16 ms frame, at 200 px/s along a gentle curve.
    for (let frame = 1; frame <= 30; frame++) {
      const batch = [1, 2, 3, 4].map((k) => {
        const t = (frame - 1) * 16 + k * 4;
        return { clientX: t * 0.2, clientY: Math.sin(t / 100) * 20, timeStamp: t };
      });
      a = filterInkBatch(spaced, batch);
      b = filterInkBatch(shared, batch.map((s) => ({ ...s, timeStamp: frame * 16 })));
    }
    expect(Math.hypot(a[3][0] - b[3][0], a[3][1] - b[3][1])).toBeLessThan(0.05);
  });

  it("stays finite when samples share a timestamp", () => {
    const f = createInkFilter(0, 0, 5);
    for (let i = 0; i < 10; i++) {
      const [x, y] = filterInk(f, i, i, 5);
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
  });
});

describe("camera", () => {
  it("keeps the ink scale fixed on a wide pad and fits a narrow one", () => {
    for (const viewW of [760, 937.5, 1999]) expect(baseScale(viewW, 1000, 0.75)).toBe(0.75);
    expect(baseScale(600, 1000, 0.75)).toBeCloseTo(0.6);
  });

  it("maps a view point to the world, negative coordinates included", () => {
    const cam = { x: -500, y: -200, scale: 2 };
    expect(toWorld(cam, 0, 0)).toEqual([-500, -200]);
    expect(toWorld(cam, 100, 50)).toEqual([-450, -175]);
  });

  it("keeps the anchored world point under the anchor at any zoom", () => {
    for (const scale of [0.075, 0.75, 6]) {
      const cam = anchorCamera(scale, 400, -300, 450, 250);
      const [wx, wy] = toWorld(cam, 450, 250);
      expect(wx).toBeCloseTo(400, 8);
      expect(wy).toBeCloseTo(-300, 8);
    }
  });

  it("snaps the page offset to whole pixels", () => {
    const cam = snapCamera({ x: 10.37, y: -3.71, scale: 0.75 });
    expect(Number.isInteger(Math.round(cam.x * 0.75 * 1e9) / 1e9)).toBe(true);
    expect(Number.isInteger(Math.round(cam.y * 0.75 * 1e9) / 1e9)).toBe(true);
  });

  it("fits ink centred, capped at 100%", () => {
    const limits = { minZoom: 0.1, maxZoom: 1, padPx: 40 };
    const small = fitCamera({ minX: 0, minY: 0, maxX: 100, maxY: 50 }, 1000, 700, 0.75, limits);
    expect(small.zoom).toBe(1);
    const far = fitCamera({ minX: -4000, minY: 0, maxX: 4000, maxY: 2000 }, 1000, 700, 0.75, limits);
    expect(far.zoom).toBeCloseTo(920 / 8000 / 0.75, 8);
    const [cx, cy] = toWorld(far.cam, 500, 350);
    expect(cx).toBeCloseTo(0, 6);
    expect(cy).toBeCloseTo(1000, 6);
  });
});

describe("canvas window", () => {
  const MAX = 16_000_000;

  it("covers the view and a margin, anywhere in the world", () => {
    const cam = { x: -2000, y: 900, scale: 0.75 };
    const win = viewWindow(cam, 1000, 700, 2, MAX, 256);
    const left = cam.x * cam.scale;
    const top = cam.y * cam.scale;
    expect(win.density).toBe(2);
    expect(win.w * win.h * win.density ** 2).toBeLessThanOrEqual(MAX * 1.0001);
    expect(win.ox).toBeLessThanOrEqual(left);
    expect(win.ox + win.w).toBeGreaterThanOrEqual(left + 1000);
    expect(win.oy).toBeLessThanOrEqual(top);
    expect(win.oy + win.h).toBeGreaterThanOrEqual(top + 700);
    expect(windowNeedsMove(win, 1000, 700, left, top, 128)).toBe(false);
    expect(windowNeedsMove(win, 1000, 700, left, top + 200, 128)).toBe(true);
    expect(windowNeedsMove(win, 1000, 700, left - 200, top, 128)).toBe(true);
  });

  it("lowers the density rather than covering less than the view", () => {
    const win = viewWindow({ x: 0, y: 0, scale: 1 }, 3000, 2000, 3, MAX, 256);
    expect(win.w).toBe(3512);
    expect(win.w * win.h * win.density ** 2).toBeLessThanOrEqual(MAX * 1.0001);
  });
});

describe("culling", () => {
  const a = { points: [0, 0, 10, 10] };
  const b = { points: [500, 500, 520, 530] };
  const dot = { points: [100, 100, 100.1, 100] };

  it("keeps only strokes that meet the view, in order", () => {
    expect(visibleStrokes([a, b, dot], { minX: -5, minY: -5, maxX: 200, maxY: 200 })).toEqual([a, dot]);
    expect(visibleStrokes([b, a], { minX: 0, minY: 0, maxX: 600, maxY: 600 })).toEqual([b, a]);
  });

  it("drops strokes too small to see when zoomed far out", () => {
    expect(visibleStrokes([a, dot], { minX: -5, minY: -5, maxX: 200, maxY: 200 }, 0.04, 0.5)).toEqual([]);
    expect(visibleStrokes([a, dot], { minX: -5, minY: -5, maxX: 200, maxY: 200 }, 0.1, 0.5)).toEqual([a]);
  });

  it("caches a stroke's box", () => {
    expect(strokeBox(b)).toBe(strokeBox(b));
    expect(strokeBox(b)).toEqual({ minX: 500, minY: 500, maxX: 520, maxY: 530 });
  });
});
