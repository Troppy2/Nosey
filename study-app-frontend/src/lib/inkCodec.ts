// The scratch pad's saved format. Version 1 stored every stroke as a JSON
// array of coordinates ("points": [12.3, 45.6, ...]), about six characters a
// value. Version 2 packs the same points into a string: tenths of a unit as
// integers, the first point absolute and every later one as the change from
// the one before, each written as a zigzag varint in a 64-letter alphabet.
// Handwriting moves a few units between samples, so most values take two
// letters: about a third the size, which lets the same 200k column hold about
// three times the ink. v1 still loads; saves write v2.
//
// Only the save format changes. In memory a drawing is still
// { version: 1, strokes: [{ points }] }, so nothing that draws, erases or
// exports ink needs to know about this file.

export type InkStroke = { points: number[]; c?: string; w?: number; h?: 1; p?: 1 };

type PackedStroke = { d: string; c?: string; w?: number; h?: 1; p?: 1 };

// JSON-safe without escaping. A letter's index below 32 ends a value; 32 and
// up carries 5 more bits and says another letter follows.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const INDEX = new Map(Array.from(ALPHABET, (ch, i) => [ch, i]));

// Coordinates are kept to a tenth of a unit (COORD_PRECISION in ScratchPad.tsx).
const PRECISION = 10;

function pushVarint(out: string[], value: number) {
  // Zigzag without bit operators, which would wrap past 2^31.
  let n = value >= 0 ? value * 2 : -value * 2 - 1;
  while (n >= 32) {
    out.push(ALPHABET[32 + (n % 32)]);
    n = Math.floor(n / 32);
  }
  out.push(ALPHABET[n]);
}

export function encodePoints(points: number[]): string {
  const out: string[] = [];
  let px = 0;
  let py = 0;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = Math.round((Number.isFinite(points[i]) ? points[i] : 0) * PRECISION);
    const y = Math.round((Number.isFinite(points[i + 1]) ? points[i + 1] : 0) * PRECISION);
    pushVarint(out, x - px);
    pushVarint(out, y - py);
    px = x;
    py = y;
  }
  return out.join("");
}

// null when the string is not a whole number of points in this alphabet.
export function decodePoints(d: string): number[] | null {
  const values: number[] = [];
  let n = 0;
  let mul = 1;
  let open = false;
  for (const ch of d) {
    const k = INDEX.get(ch);
    if (k === undefined) return null;
    if (k >= 32) {
      n += (k - 32) * mul;
      mul *= 32;
      open = true;
    } else {
      n += k * mul;
      values.push(n % 2 === 0 ? n / 2 : -(n + 1) / 2);
      n = 0;
      mul = 1;
      open = false;
    }
  }
  if (open || values.length % 2 !== 0) return null;
  const points: number[] = new Array(values.length);
  let x = 0;
  let y = 0;
  for (let i = 0; i < values.length; i += 2) {
    x += values[i];
    y += values[i + 1];
    points[i] = x / PRECISION;
    points[i + 1] = y / PRECISION;
  }
  return points;
}

function look(stroke: { c?: unknown; w?: unknown; h?: unknown; p?: unknown }): Omit<InkStroke, "points"> {
  const out: Omit<InkStroke, "points"> = {};
  if (typeof stroke.c === "string") out.c = stroke.c;
  if (typeof stroke.w === "number" && Number.isFinite(stroke.w)) out.w = stroke.w;
  if (stroke.h === 1) out.h = 1;
  if (stroke.p === 1) out.p = 1;
  return out;
}

// The drawing as the string that is saved.
export function encodeInk(strokes: InkStroke[]): string {
  const packed: PackedStroke[] = strokes.map((stroke) => ({ d: encodePoints(stroke.points), ...look(stroke) }));
  return JSON.stringify({ version: 2, strokes: packed });
}

// A saved drawing, either version. null when it is neither: corrupt or from
// some other format. A stroke that does not decode is dropped, not the page.
export function decodeInk(raw: string | null | undefined): InkStroke[] | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const { version, strokes } = parsed as { version?: unknown; strokes?: unknown };
  if (!Array.isArray(strokes)) return null;
  if (version === 1) {
    return strokes.filter(
      (s): s is InkStroke => !!s && typeof s === "object" && Array.isArray((s as InkStroke).points),
    );
  }
  if (version !== 2) return null;
  const out: InkStroke[] = [];
  for (const s of strokes) {
    if (!s || typeof s !== "object" || typeof (s as PackedStroke).d !== "string") continue;
    const points = decodePoints((s as PackedStroke).d);
    if (points && points.length >= 2) out.push({ points, ...look(s as PackedStroke) });
  }
  return out;
}
