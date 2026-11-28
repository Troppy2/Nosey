// The Pattern Trails scene backdrop as pixel art. The trail layout (trailLayout.ts)
// stays the source of truth: this samples the same curve onto a coarse grid, so the
// stops, signs and Kojo's walk line up with the pixel road exactly. Pure; one row of
// palette characters per grid row (tones in PixelSprite TONES).
import { kojoPoint, signSide, type TrailLayout } from "./trailLayout";

/** Scene units per art pixel. */
export const CELL = 8;

export type Decor = { sprite: string; x: number; y: number; kind: "cloud" | "tree" | "flower" };

export type PixelBackdrop = {
  cols: number;
  rows: number;
  /** Sky, sun, hills, mountain and the road. */
  grid: string[];
  /** Sun rays, drawn as their own layer so they can twinkle. */
  rays: string[];
  /** Sprites placed in scene units (top left), drawn at CELL scale. */
  decor: Decor[];
  /** Flag on the summit, in grid cells; null off the wide map. */
  flag: { x: number; y: number } | null;
};

const wave = (x: number, a: number, b: number, phase = 0) => Math.sin(x / a + phase) * b;

export function pixelBackdrop(layout: TrailLayout, variant: "path" | "map"): PixelBackdrop {
  const { width: w, height: h, orientation, points } = layout;
  const horizontal = orientation === "horizontal";
  const cols = Math.ceil(w / CELL);
  const rows = Math.ceil(h / CELL);
  const g: string[][] = [];
  const skyBreak = horizontal ? 0.62 : 0.3;
  for (let y = 0; y < rows; y++) {
    const f = (y * CELL) / (h * skyBreak);
    g.push(Array<string>(cols).fill(f < 0.33 ? "1" : f < 0.66 ? "2" : "3"));
  }
  const put = (x: number, y: number, c: string) => {
    if (x >= 0 && x < cols && y >= 0 && y < rows) g[y][x] = c;
  };
  const rays: string[][] = Array.from({ length: rows }, () => Array<string>(cols).fill("."));

  // Sun, clear of the title card (top left) and the counter (top right).
  const sun = horizontal ? { x: variant === "map" ? 170 : w * 0.65, y: 88 } : { x: w - 70, y: 70 };
  const sx = Math.round(sun.x / CELL);
  const sy = Math.round(sun.y / CELL);
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 17) put(sx + x, sy + y, "U");
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const r = dx && dy ? 5 : 6;
    for (const k of [r, r + 1]) {
      const x = sx + dx * k;
      const y = sy + dy * k;
      if (x >= 0 && x < cols && y >= 0 && y < rows) rays[y][x] = "U";
    }
  }

  // Three hills, each a wavy top line filled down to the bottom.
  const tops: ((x: number) => number)[] = horizontal
    ? [
        (x) => h * 0.44 + wave(x, 140, 18) + wave(x, 52, 6),
        (x) => h * 0.56 + wave(x, 110, 16, 2),
        (x) => h * 0.7 + wave(x, 160, 12, 4),
      ]
    : [(x) => 220 + wave(x, 70, 16), (x) => 295 + wave(x, 60, 14, 2), (x) => 375 + wave(x, 80, 12, 4)];
  const hillTone = ["w", "L", "M"];
  for (let c = 0; c < cols; c++) {
    const x = c * CELL + CELL / 2;
    tops.forEach((top, i) => {
      for (let y = Math.max(0, Math.round(top(x) / CELL)); y < rows; y++) g[y][c] = hillTone[i];
    });
  }

  // The summit mountain on the wide map: a stepped triangle with a snow cap.
  let flag: PixelBackdrop["flag"] = null;
  if (variant === "map" && horizontal && points.length) {
    const p = points[points.length - 1];
    const baseY = Math.round((p.y + 34) / CELL);
    const peakX = Math.round(p.x / CELL);
    const height = Math.round(190 / CELL);
    for (let k = 0; k <= height; k++) {
      const half = Math.round((k / height) * (110 / CELL));
      const y = baseY - height + k;
      for (let x = peakX - half; x <= peakX + half; x++) put(x, y, k < 5 ? "W" : "D");
    }
    flag = { x: peakX, y: baseY - height };
  }

  // The road: every cell near the curve is dirt, then a one-cell edge round it.
  const half = horizontal ? 20 : 15;
  const road = new Set<number>();
  for (let d = 0; layout.total > 0 && d <= layout.total; d += 4) {
    const p = kojoPoint(layout, d);
    const r = Math.ceil(half / CELL);
    const cx = Math.floor(p.x / CELL);
    const cy = Math.floor(p.y / CELL);
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const dx = x * CELL + CELL / 2 - p.x;
        const dy = y * CELL + CELL / 2 - p.y;
        if (x >= 0 && x < cols && y >= 0 && y < rows && dx * dx + dy * dy <= half * half) road.add(y * cols + x);
      }
    }
  }
  for (const i of road) {
    const x = i % cols;
    const y = (i - x) / cols;
    g[y][x] = "R";
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && !road.has(ny * cols + nx)) g[ny][nx] = "E";
    }
  }

  // Decoration in scene units.
  const decor: Decor[] = [];
  // About one cloud per 500 units of sky, alternating high and low.
  const clouds = Math.max(2, Math.round(w / 500));
  for (let i = 0; i < clouds; i++) {
    const y = horizontal ? (i % 2 ? 128 : 48) : i % 2 ? 112 : 36;
    decor.push({ sprite: "scene-cloud", x: (i * w) / clouds, y, kind: "cloud" });
  }
  if (horizontal) {
    points
      .filter((_, i) => signSide(layout, i) === "below")
      .slice(0, layout.linear ? undefined : 3)
      .forEach((p) => decor.push({ sprite: "scene-tree", x: p.x + 14, y: h * 0.4 - 40, kind: "tree" }));
  }
  const tones = ["scene-flower-pink", "scene-flower-white", "scene-flower-gold", "scene-flower-lilac"];
  if (horizontal) {
    points.forEach((p, i) => {
      if (signSide(layout, i) === "above") decor.push({ sprite: tones[i % 4], x: p.x - 4, y: h - 52, kind: "flower" });
    });
    decor.push({ sprite: "scene-flower-pink", x: 20, y: h - 44, kind: "flower" });
    decor.push({ sprite: "scene-flower-lilac", x: w - 36, y: h - 50, kind: "flower" });
  } else {
    points.forEach((p, i) => {
      if (i > 0) decor.push({ sprite: tones[i % 4], x: signSide(layout, i) === "right" ? 24 : w - 44, y: p.y + 56, kind: "flower" });
    });
  }

  return { cols, rows, grid: g.map((r) => r.join("")), rays: rays.map((r) => r.join("")), decor, flag };
}
