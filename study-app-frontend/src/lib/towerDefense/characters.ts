// Drawn characters for Tower Defense: the 14 x 12 grid, the palette, templates and the
// editor's pure drawing operations. Limits match services/tower_defense/registry.py.

import { ANCHORS, SPRITES } from "../../components/trails/rpg/sprites";
import type { TDPins } from "../types";

export const CHAR_COLS = 14;
export const CHAR_ROWS = 12;
export const MAX_CHARACTERS = 3;
export const NAME_MAX = 24;
/** Pins may sit off the grid (a hat floats above the head). */
export const PIN_X: readonly [number, number] = [-4, CHAR_COLS + 3];
export const PIN_Y: readonly [number, number] = [-6, CHAR_ROWS + 3];

export const EMPTY = ".";

/** One swatch per tone the editor offers (duplicate palette keys left out). */
export const PALETTE: readonly { ch: string; name: string }[] = [
  { ch: "k", name: "Ink" },
  { ch: "#", name: "Dark green" },
  { ch: "D", name: "Moss" },
  { ch: "m", name: "Leaf" },
  { ch: "l", name: "Light green" },
  { ch: "w", name: "Pale green" },
  { ch: "W", name: "White" },
  { ch: "s", name: "Stone" },
  { ch: "y", name: "Yarn" },
  { ch: "c", name: "Amber" },
  { ch: "r", name: "Red" },
  { ch: "o", name: "Pink" },
  { ch: "p", name: "Lilac" },
  { ch: "P", name: "Violet" },
  { ch: "I", name: "Blue" },
  { ch: "i", name: "Water" },
  { ch: "g", name: "Bright green" },
];

export type Grid = string[];
export type PinName = keyof TDPins;

export function blankGrid(): Grid {
  return Array.from({ length: CHAR_ROWS }, () => EMPTY.repeat(CHAR_COLS));
}

export function isBlank(grid: Grid): boolean {
  return grid.every((row) => /^\.*$/.test(row));
}

/** Fit any sprite into the grid: pad or crop, bottom-aligned so feet stay on the floor. */
export function fitGrid(rows: readonly string[]): Grid {
  const out = blankGrid();
  const offset = CHAR_ROWS - rows.length;
  rows.forEach((row, y) => {
    const ty = y + offset;
    if (ty < 0 || ty >= CHAR_ROWS) return;
    out[ty] = (row + EMPTY.repeat(CHAR_COLS)).slice(0, CHAR_COLS).replace(/[^.#dDmlbwWkenrycIispPog]/g, EMPTY);
  });
  return out;
}

export type Template = { key: string; name: string; grid: Grid; pins: TDPins };

/** Kojo, Pip, Quill and Moss as starting points, with pins worked out from their fight anchors. */
export function templates(): Template[] {
  const out: Template[] = [];
  for (const [key, name] of [["kojo", "Kojo"], ["pip", "Pip"], ["quill", "Quill"], ["moss", "Moss"]] as const) {
    const art = SPRITES[key];
    const a = ANCHORS[key];
    if (!art || !a) continue;
    const drop = CHAR_ROWS - art.length;
    out.push({
      key,
      name,
      grid: fitGrid(art),
      pins: {
        head: [a.head[0], a.head[1] - 2 + drop],
        neck: [a.neck[0], a.neck[1] + drop],
        paw: [a.neck[0] + 3, a.neck[1] + 3 + drop],
      },
    });
  }
  out.push({ key: "blank", name: "Blank", grid: blankGrid(), pins: { head: [7, 0], neck: [6, 6], paw: [10, 8] } });
  return out;
}

function setCell(grid: Grid, x: number, y: number, ch: string): void {
  if (x < 0 || y < 0 || x >= CHAR_COLS || y >= CHAR_ROWS) return;
  const row = grid[y];
  if (row[x] === ch) return;
  grid[y] = row.slice(0, x) + ch + row.slice(x + 1);
}

/** Paint one cell (and its mirror across the middle when `mirror`). Returns a new grid. */
export function paint(grid: Grid, x: number, y: number, ch: string, mirror = false): Grid {
  const next = [...grid];
  setCell(next, x, y, ch);
  if (mirror) setCell(next, CHAR_COLS - 1 - x, y, ch);
  return next;
}

/** Flood fill the 4-connected area of the colour under (x, y). Returns a new grid. */
export function fill(grid: Grid, x: number, y: number, ch: string): Grid {
  if (x < 0 || y < 0 || x >= CHAR_COLS || y >= CHAR_ROWS) return grid;
  const from = grid[y][x];
  if (from === ch) return grid;
  const next = [...grid];
  const stack: [number, number][] = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    if (cx < 0 || cy < 0 || cx >= CHAR_COLS || cy >= CHAR_ROWS || next[cy][cx] !== from) continue;
    setCell(next, cx, cy, ch);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return next;
}

export function clampPin(x: number, y: number): [number, number] {
  return [Math.min(PIN_X[1], Math.max(PIN_X[0], x)), Math.min(PIN_Y[1], Math.max(PIN_Y[0], y))];
}

/** What is wrong with a character before saving, or null. Same rules as the server. */
export function problem(name: string, grid: Grid): string | null {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return "Give your character a name.";
  if (clean.length > NAME_MAX) return `Names are at most ${NAME_MAX} characters.`;
  if (isBlank(grid)) return "Draw something first.";
  return null;
}
