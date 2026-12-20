/**
 * Which strokes a lasso or box picks up, and which one a tap picks.
 *
 * The rules follow what the production note and whiteboard tools settled on:
 * - A selection is about what the pen touched, not what it wrapped. GoodNotes
 *   picks anything the loop touches, Excalidraw and tldraw default to
 *   "overlap", and Samsung Notes has a "select partially" switch. Making people
 *   enclose a whole shape is the thing people complain about.
 * - Touching alone is too eager (a loop that grazes the line above grabs it),
 *   so a stroke needs a real share of itself inside: a few pixels, or a tenth
 *   of its length, whichever is more. That share is measured along the stroke,
 *   not by counting stored points (a simplified straight line has two).
 * - Holding Ctrl, Cmd or Alt flips to wrap mode (tldraw's modifier): only
 *   strokes that are almost entirely inside.
 * - A loop is judged with the nonzero winding rule, so a loop that crosses
 *   itself still counts everything it went around.
 * - The shape does not have to be a circle or closed (Samsung Notes): the end
 *   is joined to the start, and a thin drag that holds nothing (a quick
 *   scratch, a straight line) selects whatever its path crosses (tldraw's scribble brush, GoodNotes' "touch it").
 * - A tap picks the nearest stroke by its drawn edge, preferring pen ink over
 *   a highlighter band lying under it.
 *
 * Pure functions; nothing here knows about the canvas.
 */

export type SelStroke = { points: number[]; h?: 1 | number };
export type SelectShape = { mode: "lasso" | "box"; points: number[] };

export type SelectOptions<S extends SelStroke> = {
  /** Screen pixels per logical unit. Thresholds below are in screen pixels. */
  scale: number;
  /** Only pick strokes that are almost entirely inside. */
  wrap?: boolean;
  /** Half of the stroke's drawn width, in logical units. */
  halfWidth: (stroke: S) => number;
};

/** A stroke needs at least this many screen px of itself inside the shape. */
const MIN_INSIDE_PX = 6;
/** ...or this share of its own length, whichever is larger (but never more than half). */
const MIN_INSIDE_SHARE = 0.12;
/** Wrap mode: this share of a stroke must be inside. */
const WRAP_SHARE = 0.9;
/** How finely a stroke is walked, in screen px. */
const SAMPLE_PX = 3;
const MAX_SAMPLES_PER_STROKE = 400;
/** Holding nothing and thinner than this on average (screen px): a scratch, not a loop. */
const THIN_SHAPE_PX = 10;
/** How close a scribble path must pass to a stroke's edge, in screen px. */
const SCRIBBLE_REACH_PX = 5;
/** A tap's reach from a stroke's drawn edge, in screen px (finger, then pen or mouse). */
export const TAP_REACH_PX = 10;
export const TAP_REACH_TOUCH_PX = 18;
/** How much farther a highlighter band counts as, so ink on top of it wins a tap. */
const HIGHLIGHT_TAP_PENALTY_PX = 8;

type Box = { minX: number; minY: number; maxX: number; maxY: number };

function boxOf(points: number[]): Box | null {
  if (points.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function boxesTouch(a: Box, b: Box, pad: number): boolean {
  return a.minX - pad <= b.maxX && a.maxX + pad >= b.minX && a.minY - pad <= b.maxY && a.maxY + pad >= b.minY;
}

/** Nonzero winding: a loop that crosses itself still counts both of its lobes. */
export function windingContains(x: number, y: number, poly: number[]): boolean {
  let winding = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2];
    const yi = poly[i * 2 + 1];
    const xj = poly[j * 2];
    const yj = poly[j * 2 + 1];
    // Edge from j to i.
    const side = (xi - xj) * (y - yj) - (x - xj) * (yi - yj);
    if (yj <= y) {
      if (yi > y && side > 0) winding++;
    } else if (yi <= y && side < 0) {
      winding--;
    }
  }
  return winding !== 0;
}

export function polygonArea(poly: number[]): number {
  let sum = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    sum += poly[j * 2] * poly[i * 2 + 1] - poly[i * 2] * poly[j * 2 + 1];
  }
  return Math.abs(sum) / 2;
}

function pathLength(points: number[]): number {
  let len = 0;
  for (let i = 2; i + 1 < points.length; i += 2) len += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return len;
}

export function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Shortest distance between two segments (zero when they cross). */
function segmentDistance(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    distanceToSegment(ax, ay, cx, cy, dx, dy),
    distanceToSegment(bx, by, cx, cy, dx, dy),
    distanceToSegment(cx, cy, ax, ay, bx, by),
    distanceToSegment(dx, dy, ax, ay, bx, by),
  );
}

/** The region a shape drags out, as a polygon (a box is its four corners). */
function regionPolygon(shape: SelectShape): number[] {
  const p = shape.points;
  if (shape.mode === "box") {
    const x0 = p[0];
    const y0 = p[1];
    const x1 = p[p.length - 2];
    const y1 = p[p.length - 1];
    return [x0, y0, x1, y0, x1, y1, x0, y1];
  }
  return p;
}

/** How much of a stroke's length lies inside, and its whole length. */
function insideLength(points: number[], contains: (x: number, y: number) => boolean, region: Box, scale: number) {
  if (points.length < 4) {
    const inside = points.length >= 2 && contains(points[0], points[1]);
    return { inside: inside ? 1 : 0, total: 1 };
  }
  let total = 0;
  for (let i = 0; i + 3 < points.length; i += 2) total += Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
  if (total === 0) {
    return { inside: contains(points[0], points[1]) ? 1 : 0, total: 1 };
  }
  const step = Math.max(SAMPLE_PX / scale, total / MAX_SAMPLES_PER_STROKE);
  let inside = 0;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const x1 = points[i];
    const y1 = points[i + 1];
    const x2 = points[i + 2];
    const y2 = points[i + 3];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len === 0) continue;
    // A segment wholly outside the shape's bounds cannot be inside it.
    if (Math.max(x1, x2) < region.minX || Math.min(x1, x2) > region.maxX || Math.max(y1, y2) < region.minY || Math.min(y1, y2) > region.maxY) {
      continue;
    }
    const pieces = Math.max(1, Math.ceil(len / step));
    const piece = len / pieces;
    for (let k = 0; k < pieces; k++) {
      const t = (k + 0.5) / pieces;
      if (contains(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) inside += piece;
    }
  }
  return { inside, total };
}

/** True when a path passes within `reach` of any segment of `points`. */
function pathTouches(path: number[], points: number[], reach: number): boolean {
  if (points.length < 4) {
    for (let i = 0; i + 3 < path.length; i += 2) {
      if (distanceToSegment(points[0], points[1], path[i], path[i + 1], path[i + 2], path[i + 3]) <= reach) return true;
    }
    return false;
  }
  for (let i = 0; i + 3 < points.length; i += 2) {
    for (let j = 0; j + 3 < path.length; j += 2) {
      if (segmentDistance(points[i], points[i + 1], points[i + 2], points[i + 3], path[j], path[j + 1], path[j + 2], path[j + 3]) <= reach) return true;
    }
  }
  return false;
}

/** Drops path points closer than `gap` to the last kept one, so a long drag stays cheap to test against. */
function thin(points: number[], gap: number): number[] {
  if (points.length <= 4) return points;
  const out = [points[0], points[1]];
  for (let i = 2; i + 1 < points.length; i += 2) {
    if (Math.hypot(points[i] - out[out.length - 2], points[i + 1] - out[out.length - 1]) >= gap) out.push(points[i], points[i + 1]);
  }
  const lx = points[points.length - 2];
  const ly = points[points.length - 1];
  if (out[out.length - 2] !== lx || out[out.length - 1] !== ly) out.push(lx, ly);
  return out;
}

/** The strokes a lasso or box picks up. Order of `strokes` is kept. */
export function selectInShape<S extends SelStroke>(strokes: S[], shape: SelectShape, options: SelectOptions<S>): S[] {
  const { scale } = options;
  if (shape.points.length < 4) return [];
  const polygon = regionPolygon(shape);
  const region = boxOf(polygon);
  if (!region) return [];

  const contains =
    shape.mode === "box"
      ? (x: number, y: number) => x >= region.minX && x <= region.maxX && y >= region.minY && y <= region.maxY
      : (x: number, y: number) => windingContains(x, y, polygon);
  const picked = strokes.filter((stroke) => {
    const box = boxOf(stroke.points);
    if (!box || !boxesTouch(box, region, options.halfWidth(stroke))) return false;
    const { inside, total } = insideLength(stroke.points, contains, region, scale);
    if (inside <= 0) return false;
    if (options.wrap) return inside >= total * WRAP_SHARE;
    const need = Math.min(total * 0.5, Math.max(MIN_INSIDE_PX / scale, total * MIN_INSIDE_SHARE));
    return inside >= need;
  });
  // Any shape works, like Samsung Notes: it does not have to be a circle, a
  // loop, or even closed. When what was drawn holds nothing and is too thin to
  // be a loop (a quick scratch, a straight drag) it picks what its path
  // crosses instead. A real loop around empty space still picks nothing.
  if (picked.length || shape.mode === "box" || options.wrap) return picked;
  if (polygonArea(polygon) >= pathLength(shape.points) * (THIN_SHAPE_PX / scale)) return picked;
  const path = thin(shape.points, 2 / scale);
  return strokes.filter((stroke) => {
    const reach = options.halfWidth(stroke) + SCRIBBLE_REACH_PX / scale;
    const box = boxOf(stroke.points);
    return !!box && boxesTouch(box, region, reach) && pathTouches(path, stroke.points, reach);
  });
}

/** The stroke a tap at (x, y) picks, or null. Nearest drawn edge wins; ink beats a highlighter; later beats earlier. */
export function pickStrokeAt<S extends SelStroke>(strokes: S[], x: number, y: number, options: SelectOptions<S> & { coarse?: boolean }): S | null {
  const { scale } = options;
  const reach = (options.coarse ? TAP_REACH_TOUCH_PX : TAP_REACH_PX) / scale;
  let best: S | null = null;
  let bestScore = Infinity;
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i];
    const pts = stroke.points;
    let dist = Infinity;
    if (pts.length < 4) {
      if (pts.length >= 2) dist = Math.hypot(pts[0] - x, pts[1] - y);
    } else {
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const d = distanceToSegment(x, y, pts[k], pts[k + 1], pts[k + 2], pts[k + 3]);
        if (d < dist) dist = d;
      }
    }
    const edge = Math.max(0, dist - options.halfWidth(stroke));
    if (edge > reach) continue;
    const score = edge + (stroke.h ? HIGHLIGHT_TAP_PENALTY_PX / scale : 0);
    // Strict less-than while walking from the top: on a tie the upper stroke stays.
    if (score < bestScore) {
      best = stroke;
      bestScore = score;
    }
  }
  return best;
}
