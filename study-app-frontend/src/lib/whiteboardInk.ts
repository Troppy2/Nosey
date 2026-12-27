import type { WalkFrame, WalkInk } from "./types";

// Turns the frames of a planned whiteboard (services/whiteboard_layout.py) into one
// pen: every shape is a stroke, and writing (the Caveat handwriting face) appears from
// left to right under the pen, one thing after the other at the speed of a hand.

/** Board units per second (the board is 100 wide): brisk, still readable as writing. */
const PEN_SPEED = 62;
const LIFT = 0.05;
/** Moving on to the next thing on the board, not just the next letter. */
const MOVE = 0.16;
const ERASE = 0.35;
/** How much a spoken line may slow the pen down to fill the time. */
const MAX_STRETCH = 1.7;

export type PenStroke = {
  d: string;
  color: WalkInk;
  width: number;
  /** A highlighter: see-through, with this tip. */
  marker?: "round" | "butt";
  /** Seconds from the start of the frame, at natural pen speed. */
  start: number;
  dur: number;
  points: number[];
  /** Frame that rubs this out. */
  until?: number;
  /** Writing: `points` is then the path of the pen across it. */
  text?: Writing;
};
export type Writing = { value: string; x: number; y: number; fontSize: number; width: number };
export type BoardFrame = { strokes: PenStroke[]; inkTime: number; clear: boolean };

function lengthOf(points: number[]): number {
  let sum = 0;
  for (let i = 2; i < points.length; i += 2) sum += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return sum;
}

const round = (v: number) => Math.round(v * 100) / 100;

export function toPath(points: number[]): string {
  if (points.length < 4) return "";
  if (points.length > 36) return smoothPath(points);
  let d = `M${round(points[0])} ${round(points[1])}`;
  for (let i = 2; i < points.length; i += 2) d += `L${round(points[i])} ${round(points[i + 1])}`;
  return d;
}

/** Many points mean a round shape: curve through the midpoints so no corner shows. */
function smoothPath(p: number[]): string {
  let d = `M${round(p[0])} ${round(p[1])}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    d += `Q${round(p[i])} ${round(p[i + 1])} ${round((p[i] + p[i + 2]) / 2)} ${round((p[i + 1] + p[i + 3]) / 2)}`;
  }
  return `${d}L${round(p[p.length - 2])} ${round(p[p.length - 1])}`;
}

/** A ruler-straight line looks printed. Bends each long segment by a hair; corners stay put. */
export function handDrawn(points: number[], seed: number): number[] {
  const out = [points[0], points[1]];
  for (let i = 2; i < points.length; i += 2) {
    const [x0, y0, x1, y1] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.min(12, Math.floor(len / 2.5));
    if (steps > 1) {
      const bend = Math.min(0.13, len * 0.008) * (Math.sin(seed * 12.9 + i * 4.1) > 0 ? 1 : -1);
      const phase = Math.sin(seed * 7.7 + i) * 0.6;
      for (let k = 1; k < steps; k++) {
        const f = k / steps;
        const off = bend * Math.sin(Math.PI * f) + 0.03 * Math.sin(f * 9 + phase * 5);
        out.push(x0 + (x1 - x0) * f - ((y1 - y0) / len) * off, y0 + (y1 - y0) * f + ((x1 - x0) / len) * off);
      }
    }
    out.push(x1, y1);
  }
  return out;
}

// Caveat's letter widths, in ems, rounded up so writing never leaves its room.
function advance(ch: string): number {
  if (/[mwMW@%]/.test(ch)) return 0.68;
  if (/[ilj1.,:;|!'()[\]]/.test(ch)) return 0.32;
  if (ch === " ") return 0.26;
  return /[A-Z=+<>_-]/.test(ch) ? 0.56 : 0.47;
}
/** Caveat runs small: this makes its capitals the height the layout asked for. */
const EM = 1.75;
const LETTERS_PER_SECOND = 9;

/** The board's writing, placed on its baseline and made smaller only if its room is tight. */
export function writeLabel(label: WalkFrame["labels"][number]): Writing {
  const size = label.size ?? 3;
  const ems = Array.from(label.text).reduce((sum, ch) => sum + advance(ch), 0);
  let fontSize = size * EM;
  if (label.w && ems * fontSize > label.w) fontSize = label.w / ems;
  const width = ems * fontSize;
  // Squeezed text keeps its middle on the line it was meant for.
  const lift = label.align === "middle" ? (size - fontSize / EM) / 2 : 0;
  return { value: label.text, x: label.x, y: label.y - lift, fontSize, width };
}

/** The pen moves up and down as it crosses a word. */
function penAcross(ink: Writing, align: string | undefined): number[] {
  const left = ink.x - (align === "middle" ? ink.width / 2 : align === "end" ? ink.width : 0);
  const steps = Math.max(2, ink.value.length * 2);
  const points: number[] = [];
  for (let k = 0; k <= steps; k++) points.push(left + (ink.width * k) / steps, ink.y - (k % 2) * ink.fontSize * 0.4);
  return points;
}

export function inkFrame(frame: WalkFrame): BoardFrame {
  const parts = [
    ...frame.strokes.map((stroke) => ({ o: stroke.o ?? 0, stroke, label: undefined })),
    ...frame.labels.map((label) => ({ o: label.o ?? 0, stroke: undefined, label })),
  ].sort((a, b) => a.o - b.o);
  const strokes: PenStroke[] = [];
  let t = 0;
  for (const { o, stroke, label } of parts) {
    if (stroke) {
      if (stroke.points.length < 4) continue;
      // A highlighter is one steady swipe; a wobble that wide would look like a mistake.
      const points = stroke.w ? stroke.points : handDrawn(stroke.points, o);
      // Long straight lines are drawn faster than small shapes.
      const len = lengthOf(points);
      const dur = Math.max(0.06, len / (PEN_SPEED * (1 + Math.min(1.5, len / 40))));
      strokes.push({ d: toPath(stroke.points.length > 36 ? stroke.points : points), points, color: stroke.color, width: stroke.w ?? 0.36, marker: stroke.w ? stroke.cap ?? "butt" : undefined, start: t, dur, until: stroke.until });
      t += dur + LIFT;
    } else if (label) {
      const text = writeLabel(label);
      const dur = Math.max(0.12, label.text.length / LETTERS_PER_SECOND);
      strokes.push({ d: "", points: penAcross(text, label.align), color: label.color, width: 0, start: t, dur, until: label.until, text });
      t += dur + MOVE;
    }
  }
  return { strokes, inkTime: t, clear: frame.clear === true };
}

const cache = new WeakMap<WalkFrame[], BoardFrame[]>();
export function inkFrames(frames: WalkFrame[]): BoardFrame[] {
  let made = cache.get(frames);
  if (!made) {
    made = frames.map(inkFrame);
    cache.set(frames, made);
  }
  return made;
}

/** A planned board, as opposed to the raw strokes older videos and lectures carry. */
export function isPlannedBoard(frames: WalkFrame[]): boolean {
  return frames.some((f) => f.labels.some((l) => l.size !== undefined));
}

export type Pen = { eraseLeft: number; time: number; at: [number, number] | null };

/** Where the pen is `local` seconds into a frame that lasts `dur`. */
export function penAt(board: BoardFrame[], current: number, local: number, dur: number): Pen {
  const frame = board[current];
  const erases = current > 0 && (frame.clear || board.slice(0, current).some((f) => f.strokes.some((s) => s.until === current)));
  const wait = erases ? ERASE : 0;
  // Draw along with the words when there is time, faster than natural when there is not.
  const room = Math.max(0.2, dur * 0.82 - wait);
  const pace = frame.inkTime > 0 ? Math.min(MAX_STRETCH, room / frame.inkTime) : 1;
  const time = Math.max(0, local - wait) / pace;
  let at: [number, number] | null = null;
  if (local > wait && time < frame.inkTime) {
    const s = frame.strokes.find((stroke) => time < stroke.start + stroke.dur) ?? null;
    if (s) at = pointAlong(s.points, Math.max(0, (time - s.start) / s.dur));
  }
  return { eraseLeft: erases ? Math.max(0, 1 - local / ERASE) : 0, time, at };
}

export function pointAlong(points: number[], fraction: number): [number, number] {
  let left = lengthOf(points) * Math.min(1, fraction);
  for (let i = 2; i < points.length; i += 2) {
    const [x0, y0, x1, y1] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (left <= len && len > 0) return [x0 + ((x1 - x0) * left) / len, y0 + ((y1 - y0) * left) / len];
    left -= len;
  }
  return [points[points.length - 2], points[points.length - 1]];
}

/** The least time a frame needs on screen for its ink to be followed. */
export function boardSeconds(frames: WalkFrame[], index: number): number {
  const made = inkFrames(frames)[index];
  // A big opening board is drawn faster than natural rather than in a long silence.
  return ERASE + Math.min(made.inkTime * 0.75, 10) / 0.82 + 0.5;
}
