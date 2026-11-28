import { describe, expect, it } from "vitest";
import { SCENE_H, SCENE_W, YARN_X, enemyX, kojoX, phoneViewBox, sceneLandscape, stoneStates, stoneXs } from "./pathScene";

const fight = (rounds: number, rounds_won: number, defeated = false) => ({ rounds, rounds_won, defeated });

describe("pathScene", () => {
  it("spreads one stone per round, left to right, inside the road", () => {
    for (const n of [1, 2, 5, 8]) {
      const xs = stoneXs(n);
      expect(xs).toHaveLength(n);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      expect(xs[0]).toBeGreaterThan(20);
      expect(xs[xs.length - 1]).toBeLessThan(YARN_X);
    }
  });

  it("marks won, current and upcoming stones", () => {
    expect(stoneStates(fight(5, 2))).toEqual(["won", "won", "now", "next", "next"]);
    expect(stoneStates(fight(3, 0, true))).toEqual(["won", "won", "won"]);
  });

  it("walks Kojo up the road and drops the enemy once beaten", () => {
    const start = kojoX(fight(5, 0), false);
    const mid = kojoX(fight(5, 2), true);
    expect(mid).toBeGreaterThan(start);
    expect(kojoX(fight(5, 5, true), true)).toBeGreaterThan(mid);
    expect(enemyX(fight(5, 2))!).toBeGreaterThan(mid);
    expect(enemyX(fight(5, 5, true))).toBeNull();
  });

  it("keeps the phone crop inside the scene", () => {
    for (const x of [0, 80, 200]) {
      const [left, , width] = phoneViewBox(x).split(" ").map(Number);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(SCENE_W);
    }
  });

  it("builds a full landscape grid", () => {
    const rows = sceneLandscape();
    expect(rows).toHaveLength(SCENE_H);
    expect(rows.every((r) => r.length === SCENE_W)).toBe(true);
  });
});
