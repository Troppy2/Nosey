// Pattern Trails fight display helpers (spec-pattern-trails-rpg.md). Pure: the server
// decides hearts, rounds and XP; these only turn what it sent into what the HUD shows.
import { scopeKey } from "./api";
import type { PTFight, PTFightSubmitResult, PTRewards } from "./types";

/** Blocks per round on the enemy's HP bar (5 rounds = 10 blocks, as in the preview). */
export const BLOCKS_PER_ROUND = 2;

export type HpBlock = { state: "full" | "hit" | "gone"; gap: boolean };

/**
 * The enemy's HP: each round owns BLOCKS_PER_ROUND blocks, emptied when the round is
 * won. The running round shows its best Submit as a hit (half the cases = one block).
 */
export function hpBlocks(rounds: number, roundIndex: number, bestPct = 0): HpBlock[] {
  const total = Math.max(0, rounds) * BLOCKS_PER_ROUND;
  const won = Math.min(total, Math.max(0, roundIndex) * BLOCKS_PER_ROUND);
  // A wrong Submit can never empty the round's slice: only Accepted wins it.
  const hits = won < total ? Math.floor((Math.max(0, Math.min(99, bestPct)) / 100) * BLOCKS_PER_ROUND) : 0;
  const left = total - won - hits;
  // The bar empties from the right: full, then the running round's hit, then gone.
  return Array.from({ length: total }, (_, i) => ({
    state: i < left ? "full" : i < left + hits ? "hit" : "gone",
    gap: i > 0 && i % BLOCKS_PER_ROUND === 0,
  }));
}

/** Remaining time as "m:ss", or "+m:ss" past the limit (running over never costs a heart). */
export function fightClock(elapsedS: number, limitS: number): { text: string; over: boolean } {
  const left = Math.round(limitS - elapsedS);
  const s = Math.abs(left);
  const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return left >= 0 ? { text, over: false } : { text: `+${text}`, over: true };
}

/** Seconds since the round started, from the server's stamp (survives a reload). */
export function roundElapsed(fight: Pick<PTFight, "round_started_at">, now = Date.now()): number {
  if (!fight.round_started_at) return 0;
  const started = Date.parse(fight.round_started_at);
  return Number.isFinite(started) ? Math.max(0, (now - started) / 1000) : 0;
}

/** Time spent away from a round (hidden tab, left, laptop asleep), saved per round so a
    reload keeps excluding it. The server stamps the round start; the editor sends the
    active seconds on Submit (user, 2026-11-29). */
const awayKey = (fightId: number, round: number) => scopeKey(`nosey_pt_round_away_${fightId}_${round}`);

export function roundAwayMs(fightId: number, round: number): number {
  try {
    const value = Number(localStorage.getItem(awayKey(fightId, round)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function addRoundAway(fightId: number, round: number, ms: number): void {
  try {
    localStorage.setItem(awayKey(fightId, round), String(roundAwayMs(fightId, round) + ms));
  } catch {
    /* Storage blocked: this visit still excludes it. */
  }
}

/** "Round 2/5", 1-based for people. */
export function roundLabel(fight: Pick<PTFight, "round_index" | "rounds">): string {
  return `${Math.min(fight.round_index + 1, fight.rounds)}/${fight.rounds}`;
}

export function roundsLeft(fight: Pick<PTFight, "round_index" | "rounds">): number {
  return Math.max(0, fight.rounds - fight.round_index);
}

/** Cases the runner saw on a Submit (the run's case list; an error with no cases = 0 of 1). */
export function caseCounts(result: { ok: boolean; cases?: Array<{ passed: boolean }> } | null): {
  passed: number;
  total: number;
} {
  const cases = result?.cases ?? [];
  if (!cases.length) return { passed: result?.ok ? 1 : 0, total: 1 };
  return { passed: cases.filter((c) => c.passed).length, total: cases.length };
}

export const HELPER_NAMES: Record<string, string> = {
  "extra-time": "Extra time",
  "second-chance": "Second chance",
  "skip-the-wait": "Skip the wait",
};

/** Short, plain lines for what a Submit did (copy rules: say what happened). */
export function submitHeadline(res: PTFightSubmitResult, roundNumber: number): string {
  switch (res.result) {
    case "defeated":
      return `${res.fight.enemy.name} defeated!`;
    case "round_won":
      return `Round ${roundNumber} won`;
    case "retreat":
      return `${res.fight.fighter.name} retreats`;
    default:
      return res.shield_used ? "Second chance used" : "Not yet";
  }
}

export function levelProgress(xp: number, start: number, next: number): number {
  const span = Math.max(1, next - start);
  return Math.max(0, Math.min(100, Math.round(((xp - start) / span) * 100)));
}

export function rewardLines(rewards: PTRewards): string[] {
  const out: string[] = [];
  for (const [key, n] of Object.entries(rewards.helpers)) out.push(`${HELPER_NAMES[key] ?? key}${n > 1 ? ` x${n}` : ""}`);
  return out;
}

// Editor URL for a fight round: /leetcode?problem=<slug>&trailFight=<id>&trailPath=<path>
export function fightEditorUrl(fight: Pick<PTFight, "id" | "subtopic_slug" | "problem">): string | null {
  if (!fight.problem) return null;
  const q = new URLSearchParams({
    problem: fight.problem.slug,
    trailFight: String(fight.id),
    trailPath: fight.subtopic_slug,
  });
  return `/leetcode?${q.toString()}`;
}
