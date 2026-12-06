// Lays pasted text out as pen strokes for the scratch pad, using the
// single-stroke glyphs in penFont.ts (Latin) and penSymbols.ts (Greek, math).
// Drawn as written: brackets, Greek letters and math symbols keep their own
// shapes, superscript and subscript digits sit raised or lowered, and accents
// (vector arrow, hat, bar) go over the letter before them. Only characters
// with no glyph at all are written out ("sqrt" stays possible for ASCII) or
// drawn as "?".

import { PEN_FONT_SPACE_ADVANCE, PEN_GLYPHS } from "./penFont";
import { PEN_SYMBOLS } from "./penSymbols";

// About what an empty pad holds: ~7.5 strokes and ~50 points per word against
// the pad's 1,500-stroke and 180K-character limits, with room left for working.
export const PASTE_TEXT_MAX_WORDS = 150;
// So 150 "words" of one long run of characters cannot slip past the word cap.
export const PASTE_TEXT_MAX_CHARS = 1200;

// Font units (cap height is 21): baseline-to-baseline distance between lines.
const LINE_HEIGHT = 40;

function glyphOf(ch: string): readonly [number, string] | undefined {
  return PEN_GLYPHS[ch] ?? PEN_SYMBOLS[ch];
}

// Raised and lowered characters: drawn as their base character, smaller.
const SUPERSCRIPTS: Readonly<Record<string, string>> = {
  "\u2070": "0", "\u00b9": "1", "\u00b2": "2", "\u00b3": "3", "\u2074": "4",
  "\u2075": "5", "\u2076": "6", "\u2077": "7", "\u2078": "8", "\u2079": "9",
  "\u207a": "+", "\u207b": "-", "\u207c": "=", "\u207d": "(", "\u207e": ")",
  "\u207f": "n", "\u2071": "i", "\u1d40": "T",
  "\u02e3": "x", "\u02b8": "y", "\u02b2": "j", "\u1d4f": "k", "\u1d50": "m", "\u1d57": "t", "\u1d9c": "c", "\u1d43": "a", "\u1d47": "b", "\u1d48": "d", "\u1d49": "e", "\u1da0": "f", "\u1d4d": "g", "\u02b0": "h", "\u02e1": "l", "\u1d52": "o", "\u1d56": "p", "\u02b3": "r", "\u02e2": "s", "\u1d58": "u", "\u1d5b": "v", "\u02b7": "w", "\u1dbb": "z", "\u1d2c": "A", "\u1d2e": "B", "\u1d30": "D", "\u1d31": "E", "\u1d33": "G", "\u1d34": "H", "\u1d35": "I", "\u1d36": "J", "\u1d37": "K", "\u1d38": "L", "\u1d39": "M", "\u1d3a": "N", "\u1d3c": "O", "\u1d3e": "P", "\u1d3f": "R", "\u1d41": "U", "\u1d42": "W",
};
const SUBSCRIPTS: Readonly<Record<string, string>> = {
  "\u2080": "0", "\u2081": "1", "\u2082": "2", "\u2083": "3", "\u2084": "4",
  "\u2085": "5", "\u2086": "6", "\u2087": "7", "\u2088": "8", "\u2089": "9",
  "\u208a": "+", "\u208b": "-", "\u208c": "=", "\u208d": "(", "\u208e": ")",
  "\u2090": "a", "\u2091": "e", "\u2092": "o", "\u2093": "x", "\u2095": "h",
  "\u2096": "k", "\u2097": "l", "\u2098": "m", "\u2099": "n", "\u209a": "p",
  "\u209b": "s", "\u209c": "t", "\u1d62": "i", "\u2c7c": "j",
};
const SCRIPT_SCALE = 0.62;

// Combining marks drawn over the character before them, as polylines around
// (0, 0) = the middle of that character's top. Anything not listed is dropped.
const MARKS: Readonly<Record<string, string>> = {
  "\u20d7": "-6,0 6,0|3,-3 6,0 3,3", // vector arrow
  "\u20d1": "-6,0 6,0|3,-3 6,0", // harpoon
  "\u0302": "-4,2 0,-2 4,2", // hat (unit vectors)
  "\u0304": "-5,0 5,0", // bar
  "\u0305": "-6,0 6,0", // overline
  "\u0303": "-5,1 -3,-1 0,0 3,1 5,-1", // tilde
  "\u0307": "0,-1 -1,0 0,1 1,0 0,-1", // dot (derivative)
  "\u0308": "-3,-1 -4,0 -3,1 -2,0 -3,-1|3,-1 2,0 3,1 4,0 3,-1", // two dots
  "\u0301": "-1,2 2,-2", // acute
  "\u0300": "-2,-2 1,2", // grave
  "\u030c": "-4,-2 0,2 4,-2", // caron
};
// Letters with nothing above the x-height: their marks sit lower.
const SHORT_LETTERS = /^[acemnorsuvwxz\u03b1\u03b3\u03b5\u03b9\u03ba\u03bd\u03c0\u03c1\u03c3\u03c4\u03c5\u03c7\u03c9]$/;

// Characters with no glyph of their own, written as ones that have one.
// Escapes, not literal characters, so this file stays plain ASCII.
const FALLBACKS: Readonly<Record<string, string>> = {
  "\u00a0": " ", "\t": "  ", "\u2009": " ", "\u200a": " ", "\u202f": " ",
  "\u200b": "", "\u200c": "", "\u200d": "", "\ufeff": "", "\u00ad": "",
  "\u2018": "'", "\u2019": "'", "\u201a": "'",
  "\u201c": "\"", "\u201d": "\"", "\u201e": "\"",
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2212": "-",
  "\u2022": "\u00b7", "\u2215": "/", "\u2044": "/", "\u2026": "...",
  "\u2329": "\u27e8", "\u232a": "\u27e9", "\u3008": "\u27e8", "\u3009": "\u27e9",
  "\u2223": "|", "\u2224": "\u2225", "\u2016": "\u2225", "\u2217": "*", "\u2236": ":",
  "\u2192": "\u2192", "\u27f6": "\u2192", "\u27f5": "\u2190", "\u27f9": "\u21d2",
  "\u2205": "\u2205", "\u2300": "\u2205", "\u03d6": "\u03c0", "\u03f1": "\u03c1",
  "\u03c2": "\u03c3", "\u2206": "\u0394", "\u2126": "\u03a9", "\u00b5": "\u03bc",
  "\u2264": "\u2264", "\u2a7d": "\u2264", "\u2a7e": "\u2265", "\u2266": "\u2264", "\u2267": "\u2265",
  "\u2245": "\u2248", "\u2243": "\u2248", "\u223c": "~",
  "\u221b": "\u221a", "\u221c": "\u221a",
};

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function drawable(ch: string): boolean {
  return ch === "\n" || ch === " " || Boolean(glyphOf(ch)) || ch in SUPERSCRIPTS || ch in SUBSCRIPTS || ch in MARKS;
}

// Text the font can draw: a character with a glyph is kept as is, others go
// through FALLBACKS, then Unicode compatibility forms (math italic x -> x,
// R with double struck -> R, e with an accent -> e plus a drawable accent),
// and anything left becomes "?". replaced counts those.
export function normalizeForPen(text: string): { text: string; replaced: number } {
  let replaced = 0;
  let out = "";
  const unified = text.replace(/\r\n?/g, "\n");
  for (const raw of unified) {
    if (drawable(raw)) {
      out += raw;
      continue;
    }
    const mapped = FALLBACKS[raw] ?? raw.normalize("NFKD");
    for (const ch of mapped) {
      if (drawable(ch)) {
        out += ch;
      } else if (/^[\u0300-\u036f\u20d0-\u20ff]$/.test(ch)) {
        // A combining mark with no drawing: dropped, the letter stays.
      } else {
        out += "?";
        replaced += 1;
      }
    }
  }
  return { text: out, replaced };
}

// One drawn character: its glyph, scale and vertical shift (font units).
type Piece = { glyph: readonly [number, string]; scale: number; dy: number; advance: number };

const HYPHEN: readonly [number, string] = [8, "4,13 12,13"];
const isLetter = (ch: string | undefined) => !!ch && /^\p{L}$/u.test(ch);

function pieceFor(chars: string[], i: number): Piece | null {
  const ch = chars[i];
  if (ch === " ") return null;
  // "-" inside a word is a hyphen, not a minus sign.
  if (ch === "-" && isLetter(chars[i - 1]) && isLetter(chars[i + 1])) {
    return { glyph: HYPHEN, scale: 1, dy: 0, advance: HYPHEN[0] * 2 };
  }
  const sup = SUPERSCRIPTS[ch];
  const sub = SUBSCRIPTS[ch];
  const base = sup ?? sub;
  if (base) {
    const glyph = glyphOf(base);
    if (!glyph) return null;
    // Superscripts hang from the cap line, subscripts sit across the baseline.
    const dy = sup ? -3 : 22 - 22 * SCRIPT_SCALE + 5;
    return { glyph, scale: SCRIPT_SCALE, dy, advance: glyph[0] * 2 * SCRIPT_SCALE };
  }
  const glyph = glyphOf(ch);
  return glyph ? { glyph, scale: 1, dy: 0, advance: glyph[0] * 2 } : null;
}

function advance(chars: string[], i: number): number {
  const ch = chars[i];
  if (ch === " ") return PEN_FONT_SPACE_ADVANCE;
  if (ch in MARKS) return 0;
  return pieceFor(chars, i)?.advance ?? PEN_FONT_SPACE_ADVANCE;
}

// The polylines of one piece, placed at (x, y), in font units.
function pieceStrokes(piece: Piece, x: number, y: number): number[][] {
  return piece.glyph[1].split("|").map((polyline) => {
    const points: number[] = [];
    for (const pair of polyline.split(" ")) {
      const [px, py] = pair.split(",");
      points.push(x + Number(px) * piece.scale, y + piece.dy + Number(py) * piece.scale);
    }
    return points;
  });
}

function markStrokes(mark: string, cx: number, top: number): number[][] {
  return mark.split("|").map((polyline) => {
    const points: number[] = [];
    for (const pair of polyline.split(" ")) {
      const [px, py] = pair.split(",");
      points.push(cx + Number(px), top + Number(py));
    }
    return points;
  });
}

export type InkText = {
  strokes: number[][];
  width: number;
  height: number;
};

// Wraps the text to maxWidth (in output units) and returns its strokes scaled
// by scale, top-left at (0, 0). A word wider than a line is split by letter;
// blank lines are kept.
export function layoutTextAsInk(text: string, maxWidth: number, scale: number): InkText {
  const lineWidth = Math.max(PEN_FONT_SPACE_ADVANCE * 4, maxWidth / scale);
  const strokes: number[][] = [];
  let widest = 0;
  let line = 0;

  for (const paragraph of text.split("\n")) {
    let x = 0;
    const words = paragraph.split(" ");
    words.forEach((word, index) => {
      const chars = Array.from(word);
      const space = index === 0 ? 0 : PEN_FONT_SPACE_ADVANCE;
      let width = 0;
      for (let i = 0; i < chars.length; i++) width += advance(chars, i);
      if (x > 0 && x + space + width > lineWidth) {
        line += 1;
        x = 0;
      } else {
        x += space;
      }
      // Where the last drawn character sits, for a combining mark after it.
      let last: { x: number; width: number; ch: string } | null = null;
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        const mark = MARKS[ch];
        if (mark) {
          if (last) {
            const top = (SHORT_LETTERS.test(last.ch) ? 4 : -3) + line * LINE_HEIGHT;
            strokes.push(...markStrokes(mark, last.x + last.width / 2, top));
          }
          continue;
        }
        const step = advance(chars, i);
        if (x > 0 && x + step > lineWidth) {
          line += 1;
          x = 0;
        }
        const piece = pieceFor(chars, i);
        if (piece) strokes.push(...pieceStrokes(piece, x, line * LINE_HEIGHT));
        last = { x, width: step, ch };
        x += step;
        widest = Math.max(widest, x);
      }
    });
    line += 1;
  }

  return {
    strokes: strokes.map((points) => points.map((v) => v * scale)),
    width: widest * scale,
    height: line * LINE_HEIGHT * scale,
  };
}
