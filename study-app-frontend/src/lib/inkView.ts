// Pen smoothing and the scratch pad's camera geometry, kept free of the DOM so
// the math that decides where ink lands and how it is drawn can be tested.
//
// Three coordinate spaces are in play:
//   world: where strokes are stored (paper units, see ScratchPad.tsx). The
//          pad is infinite: any value, negative included.
//   page:  world * scale, the CSS px the canvases draw in
//   view:  CSS px in the pad's box, (world - camera) * scale
// Strokes never change when the view pans, zooms or resizes; only the camera
// does.

// ── Pen smoothing ───────────────────────────────────────────────────────────

// A speed-adaptive low-pass filter (the "1 euro" filter, Casiez et al. 2012).
// Digitizer noise is a fraction of a pixel; at writing speed it is invisible,
// but when the pen moves slowly the samples are only a pixel or two apart and
// that noise turns the line into a wobble. So the filter smooths hard when the
// pen is slow and barely at all when it is fast, where smoothing would show
// as lag and rounded corners instead. Units are CSS pixels and milliseconds.
export type InkFilter = { x: number; y: number; dx: number; dy: number; t: number };

const MIN_CUTOFF_HZ = 3;
// How fast the cutoff rises with pen speed, in Hz per CSS px/s.
const SPEED_CUTOFF = 0.1;
// The speed estimate gets its own, heavier smoothing: raw differences between
// samples a few milliseconds apart are mostly noise.
const DERIVATIVE_CUTOFF_HZ = 1;
// Assumed sample gap when a timestamp is missing or repeats (240 Hz pen).
const FALLBACK_DT_S = 1 / 240;

export function createInkFilter(x: number, y: number, t: number): InkFilter {
  return { x, y, dx: 0, dy: 0, t };
}

function smoothing(cutoffHz: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dt);
}

export function filterInk(f: InkFilter, x: number, y: number, t: number): [number, number] {
  const gap = (t - f.t) / 1000;
  // Clamped above so a pause does not read as a crawl, and below for
  // coalesced samples that share a timestamp.
  const dt = gap > 0 ? Math.min(0.05, Math.max(1 / 1000, gap)) : FALLBACK_DT_S;
  if (t > f.t) f.t = t;
  const ad = smoothing(DERIVATIVE_CUTOFF_HZ, dt);
  f.dx += ad * ((x - f.x) / dt - f.dx);
  f.dy += ad * ((y - f.y) / dt - f.dy);
  const a = smoothing(MIN_CUTOFF_HZ + SPEED_CUTOFF * Math.hypot(f.dx, f.dy), dt);
  f.x += a * (x - f.x);
  f.y += a * (y - f.y);
  return [f.x, f.y];
}

type Sample = { clientX: number; clientY: number; timeStamp: number };

// Filters one event's batch of coalesced samples. Some browsers stamp every
// sample in a batch with the same time; read literally, that is one long gap
// then several instant ones, and the filter lurches once per frame (a visible
// kink every few pixels). Such a batch is spread evenly over the time since
// the last sample instead.
export function filterInkBatch(f: InkFilter, samples: Sample[]): [number, number][] {
  const n = samples.length;
  let spaced = true;
  let prev = f.t;
  for (const s of samples) {
    if (s.timeStamp - prev < 0.5) spaced = false;
    prev = s.timeStamp;
  }
  const start = f.t;
  const last = samples[n - 1]?.timeStamp ?? start;
  const end = last > start ? last : start + n * FALLBACK_DT_S * 1000;
  return samples.map((s, i) =>
    filterInk(f, s.clientX, s.clientY, spaced ? s.timeStamp : start + ((end - start) * (i + 1)) / n),
  );
}

// ── Camera ──────────────────────────────────────────────────────────────────

// The world point at the view's top-left and the CSS px per world unit.
export type Camera = { x: number; y: number; scale: number };

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

// CSS px per world unit at 100%. A wide pad draws ink at a FIXED inkScale and
// simply shows more of the world, so resizing it never changes the size of
// anything; a pad narrower than the base width fits that width instead
// (phones), so a page written on a laptop still reads at 100% there.
export function baseScale(viewW: number, baseWidth: number, inkScale: number): number {
  return Math.max(0.01, Math.min(inkScale, viewW / baseWidth));
}

// A view point (CSS px inside the pad's box) as a world point.
export function toWorld(cam: Camera, vx: number, vy: number): [number, number] {
  return [cam.x + vx / cam.scale, cam.y + vy / cam.scale];
}

// The camera at `scale` that shows world point (wx, wy) at view point (ax, ay).
// Zooming keeps the point under the pointer, the fingers or the view centre.
export function anchorCamera(scale: number, wx: number, wy: number, ax: number, ay: number): Camera {
  return { x: wx - ax / scale, y: wy - ay / scale, scale };
}

// Moved so the page offset (x * scale) is a whole CSS pixel: the canvases sit
// on whole pixels, and a fractional offset would resample the ink soft.
export function snapCamera(cam: Camera): Camera {
  return { ...cam, x: Math.round(cam.x * cam.scale) / cam.scale, y: Math.round(cam.y * cam.scale) / cam.scale };
}

// The zoom and camera that show all of `bounds`, centred, with `padPx` of
// room on every side, zoomed no further in than `maxZoom`.
export function fitCamera(
  bounds: Box,
  viewW: number,
  viewH: number,
  base: number,
  limits: { minZoom: number; maxZoom: number; padPx: number },
): { zoom: number; cam: Camera } {
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const roomW = Math.max(1, viewW - 2 * limits.padPx);
  const roomH = Math.max(1, viewH - 2 * limits.padPx);
  const zoom = Math.min(limits.maxZoom, Math.max(limits.minZoom, Math.min(roomW / bw, roomH / bh) / base));
  const scale = base * zoom;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return { zoom, cam: anchorCamera(scale, cx, cy, viewW / 2, viewH / 2) };
}

// ── Canvas window ───────────────────────────────────────────────────────────

// The part of the page the canvases cover, in page CSS px, and their backing
// pixels per CSS px: the view plus a margin, so a pan has room to run before
// the canvases are moved and repainted. Kept under the pixel budget (iOS
// Safari refuses a canvas over 16.7M) by lowering the density, never by
// covering less than the view.
export type CanvasWindow = { ox: number; oy: number; w: number; h: number; density: number };

export function viewWindow(
  cam: Camera,
  viewW: number,
  viewH: number,
  dpr: number,
  maxPixels: number,
  margin: number,
): CanvasWindow {
  const w = Math.max(1, Math.ceil(viewW) + 2 * margin);
  const h = Math.max(1, Math.ceil(viewH) + 2 * margin);
  // Whole CSS pixels, so the canvas sits on the pixel grid and is not resampled.
  const ox = Math.round(cam.x * cam.scale) - margin;
  const oy = Math.round(cam.y * cam.scale) - margin;
  return { ox, oy, w, h, density: Math.min(dpr, Math.sqrt(maxPixels / (w * h))) };
}

// True when the view (page px at the window's scale) has come within `slack`
// CSS px of a window edge, or past it, so the window should be moved first.
export function windowNeedsMove(
  win: CanvasWindow,
  viewW: number,
  viewH: number,
  left: number,
  top: number,
  slack: number,
): boolean {
  return (
    left - win.ox < slack ||
    win.ox + win.w - (left + viewW) < slack ||
    top - win.oy < slack ||
    win.oy + win.h - (top + viewH) < slack
  );
}

// ── Culling ─────────────────────────────────────────────────────────────────

// Each stroke's box, computed once: strokes are never mutated (every edit
// makes a new object), so the object is a safe key. At the pad's stroke cap
// (1500) a linear test of cached boxes takes microseconds; the cost worth
// cutting is drawing strokes nobody can see.
const boxCache = new WeakMap<object, Box>();

export function strokeBox(stroke: { points: number[] }): Box | null {
  const cached = boxCache.get(stroke);
  if (cached) return cached;
  const p = stroke.points;
  if (p.length < 2) return null;
  let minX = p[0];
  let minY = p[1];
  let maxX = p[0];
  let maxY = p[1];
  for (let i = 2; i < p.length; i += 2) {
    if (p[i] < minX) minX = p[i];
    else if (p[i] > maxX) maxX = p[i];
    if (p[i + 1] < minY) minY = p[i + 1];
    else if (p[i + 1] > maxY) maxY = p[i + 1];
  }
  const box = { minX, minY, maxX, maxY };
  boxCache.set(stroke, box);
  return box;
}

// The strokes whose box meets `rect` (world units), in their original order
// so highlights still go under ink. With `minPx`, a stroke smaller than that
// on screen at `scale` is skipped too: zoomed far out, a dot is invisible.
export function visibleStrokes<T extends { points: number[] }>(list: T[], rect: Box, scale = 1, minPx = 0): T[] {
  const out: T[] = [];
  for (const stroke of list) {
    const b = strokeBox(stroke);
    if (!b || b.maxX < rect.minX || b.minX > rect.maxX || b.maxY < rect.minY || b.minY > rect.maxY) continue;
    if (minPx > 0 && (b.maxX - b.minX) * scale < minPx && (b.maxY - b.minY) * scale < minPx) continue;
    out.push(stroke);
  }
  return out;
}
