import { describe, expect, it } from "vitest";
import { caseCounts, fightClock, fightEditorUrl, hpBlocks, levelProgress, roundElapsed, roundLabel } from "./trailFight";

const states = (blocks: ReturnType<typeof hpBlocks>) => blocks.map((b) => b.state[0]).join("");

describe("hpBlocks", () => {
  it("is full at the start, two blocks per round with gaps between rounds", () => {
    const blocks = hpBlocks(5, 0);
    expect(states(blocks)).toBe("ffffffffff");
    expect(blocks.map((b) => b.gap)).toEqual([false, false, true, false, true, false, true, false, true, false]);
  });
  it("empties won rounds from the right and shows the running round's hit", () => {
    expect(states(hpBlocks(5, 1))).toBe("ffffffffgg");
    expect(states(hpBlocks(5, 1, 60))).toBe("fffffffhgg");
    expect(states(hpBlocks(5, 1, 40))).toBe("ffffffffgg");
  });
  it("never shows a wrong Submit as a won round", () => {
    expect(states(hpBlocks(2, 0, 100))).toBe("fffh");
  });
  it("is empty once every round is won", () => {
    expect(states(hpBlocks(3, 3, 80))).toBe("gggggg");
  });
});

describe("fightClock", () => {
  it("counts down, then up in overtime", () => {
    expect(fightClock(0, 900)).toEqual({ text: "15:00", over: false });
    expect(fightClock(200, 900)).toEqual({ text: "11:40", over: false });
    expect(fightClock(1030, 900)).toEqual({ text: "+2:10", over: true });
  });
});

describe("round helpers", () => {
  it("labels rounds 1-based and caps at the last", () => {
    expect(roundLabel({ round_index: 1, rounds: 5 })).toBe("2/5");
    expect(roundLabel({ round_index: 5, rounds: 5 })).toBe("5/5");
  });
  it("reads elapsed time from the server stamp", () => {
    const now = Date.parse("2026-11-28T10:00:30Z");
    expect(roundElapsed({ round_started_at: "2026-11-28T10:00:00Z" }, now)).toBe(30);
    expect(roundElapsed({ round_started_at: null }, now)).toBe(0);
  });
  it("counts cases a Submit passed", () => {
    expect(caseCounts({ ok: false, cases: [{ passed: true }, { passed: false }, { passed: true }] })).toEqual({ passed: 2, total: 3 });
    expect(caseCounts({ ok: false })).toEqual({ passed: 0, total: 1 });
    expect(caseCounts(null)).toEqual({ passed: 0, total: 1 });
  });
  it("level progress is a clamped percent", () => {
    expect(levelProgress(225, 150, 300)).toBe(50);
    expect(levelProgress(10, 50, 150)).toBe(0);
  });
  it("builds the editor URL for the round's problem", () => {
    expect(
      fightEditorUrl({ id: 7, subtopic_slug: "fixed-window", problem: { slug: "two-sum", difficulty: "Easy", time_limit_s: 900, source: "real" } }),
    ).toBe("/leetcode?problem=two-sum&trailFight=7&trailPath=fixed-window");
    expect(fightEditorUrl({ id: 7, subtopic_slug: "x", problem: null })).toBeNull();
  });
});
