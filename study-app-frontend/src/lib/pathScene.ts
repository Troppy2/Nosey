// Geometry for the path page's pixel scene (design preview v4). One grid cell is one art
// pixel; the SVG scales the whole grid, so every position here is in cells.
// Pure: the landscape and every placement come from the fight summary alone.
import type { PTFightSummary } from "./types";

export const SCENE_W = 160;
export const SCENE_H = 52;
export const SIGN_X = 14;
export const YARN_X = 150;
const FIRST_STONE = 44;
const LAST_STONE = 132;

/** The road's centre row at column x: a slow wave across the scene. */
export function roadY(x: number): number {
  return 39 + Math.round(1.6 * Math.sin(x / 22));
}

/** One stone per round, spread evenly between the sign and the yarn. */
export function stoneXs(rounds: number): number[] {
  if (rounds <= 1) return [Math.round((FIRST_STONE + LAST_STONE) / 2)];
  const step = (LAST_STONE - FIRST_STONE) / (rounds - 1);
  return Array.from({ length: rounds }, (_, i) => Math.round(FIRST_STONE + i * step));
}

export type StoneState = "won" | "now" | "next";

export function stoneStates(fight: Pick<PTFightSummary, "rounds" | "rounds_won" | "defeated">): StoneState[] {
  return Array.from({ length: fight.rounds }, (_, i) =>
    fight.defeated || i < fight.rounds_won ? "won" : i === fight.rounds_won ? "now" : "next",
  );
}

/** Where Kojo stands: by the sign before the lesson, at the yarn once the enemy is
 * beaten, otherwise just before the stone of the round being fought. */
export function kojoX(fight: Pick<PTFightSummary, "rounds" | "rounds_won" | "defeated">, watched: boolean): number {
  if (fight.defeated) return YARN_X - 14;
  if (!watched && fight.rounds_won === 0) return SIGN_X + 14;
  const stones = stoneXs(fight.rounds);
  return stones[Math.min(fight.rounds_won, stones.length - 1)] - 14;
}

/** The enemy waits just past the stone of the current round; gone once beaten. */
export function enemyX(fight: Pick<PTFightSummary, "rounds" | "rounds_won" | "defeated">): number | null {
  if (fight.defeated) return null;
  const stones = stoneXs(fight.rounds);
  return stones[Math.min(fight.rounds_won, stones.length - 1)] + 9;
}

/** Phone crop: a window around Kojo and the enemy, as an SVG viewBox. */
export function phoneViewBox(kojo: number): string {
  const width = 58;
  const left = Math.max(0, Math.min(SCENE_W - width, kojo - 16));
  return `${left} 14 ${width} 38`;
}

const SUN = { x: 104, y: 9 };

/** The landscape as rows of palette characters (see PixelSprite TONES). Built once. */
function buildLandscape(): string[] {
  const g: string[][] = Array.from({ length: SCENE_H }, (_, y) =>
    Array<string>(SCENE_W).fill(y >= 17 ? "3" : y >= 9 ? "2" : "1"),
  );
  const put = (x: number, y: number, c: string) => {
    if (x >= 0 && x < SCENE_W && y >= 0 && y < SCENE_H) g[y][x] = c;
  };
  for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 22) put(SUN.x + x, SUN.y + y, "U");
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const r = dx && dy ? 6 : 8;
    put(SUN.x + dx * r, SUN.y + dy * r, "U");
    put(SUN.x + dx * (r + 1), SUN.y + dy * (r + 1), "U");
  }
  for (let x = 0; x < SCENE_W; x++) {
    const far = 22 + Math.round(3 * Math.sin(x / 15) + 1.5 * Math.sin(x / 6.5));
    const mid = 29 + Math.round(2.5 * Math.sin(x / 11 + 2));
    for (let y = far; y < SCENE_H; y++) g[y][x] = "L";
    for (let y = mid; y < SCENE_H; y++) g[y][x] = "M";
    for (let y = 45; y < SCENE_H; y++) g[y][x] = "G";
    if (x % 2 === 0) put(x, 44, "G");
  }
  for (let x = 4; x < SCENE_W - 4; x++) {
    const c = roadY(x);
    for (let y = c - 3; y <= c + 2; y++) put(x, y, "R");
    put(x, c - 3, "E");
    put(x, c + 2, "E");
  }
  return g.map((row) => row.join(""));
}

let landscape: string[] | null = null;
export function sceneLandscape(): string[] {
  landscape ??= buildLandscape();
  return landscape;
}

/** Decoration that never moves: [sprite, centre x, foot row]. */
export const SCENERY: readonly [string, number, number][] = [
  ["scene-cloud", 64, 7],
  ["scene-cloud", 136, 12],
  ["scene-cloud", 84, 14],
  ["scene-tree", 56, 33],
  ["scene-tree", 98, 32],
  ["scene-tree", 142, 33],
  ["scene-flower-lilac", 8, 50],
  ["scene-flower-white", 24, 50],
  ["scene-tuft", 40, 50],
  ["scene-flower-pink", 58, 50],
  ["scene-flower-white", 76, 50],
  ["scene-tuft", 98, 50],
  ["scene-flower-lilac", 104, 50],
  ["scene-flower-white", 124, 50],
  ["scene-flower-pink", 146, 50],
  ["scene-flower-lilac", 154, 50],
];
