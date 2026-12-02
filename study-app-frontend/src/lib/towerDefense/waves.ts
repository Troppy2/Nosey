// Wave plans: who comes, how tough and how fast they spawn. Deterministic per
// (seed, wave) so a test can pin a wave down. Timed, never tied to answers.

import {
  BOSS_EVERY,
  BOSS_HP,
  BOSSES,
  BREATHER_EVERY,
  HP_GROWTH,
  MONSTERS,
  type MonsterDef,
} from "./catalog";

export type Spawn = {
  /** Monster key, or a boss key when `boss`. */
  key: string;
  boss: boolean;
  hp: number;
  /** Seconds after the wave starts. */
  at: number;
  /** Which road (boards with two roads alternate). */
  path: number;
};

export type WavePlan = {
  wave: number;
  boss: boolean;
  breather: boolean;
  spawns: Spawn[];
};

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hpScale(wave: number): number {
  return Math.pow(HP_GROWTH, Math.max(0, wave - 1));
}

export function isBossWave(wave: number): boolean {
  return wave > 0 && wave % BOSS_EVERY === 0;
}

export function bossFor(wave: number): { key: string; name: string } {
  const index = Math.max(0, Math.floor(wave / BOSS_EVERY) - 1) % BOSSES.length;
  return BOSSES[index];
}

function pool(wave: number): MonsterDef[] {
  return MONSTERS.filter((m) => m.from <= wave);
}

/** The wave's monsters in spawn order. */
export function planWave(wave: number, seed: number, roads = 1): WavePlan {
  const rand = rng(seed * 7919 + wave * 104729);
  const boss = isBossWave(wave);
  const breather = !boss && wave % BREATHER_EVERY === 0;
  const scale = hpScale(wave);
  const kinds = pool(wave);
  // The newest monster shows up more in the wave it arrives, so it gets noticed.
  const newest = kinds.filter((m) => m.from === wave);

  let count = Math.min(40, 5 + Math.floor(wave * 1.5));
  if (breather) count = Math.max(4, Math.round(count * 0.6));
  if (boss) count = Math.max(4, Math.round(count * 0.5));

  const spawns: Spawn[] = [];
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    const pick =
      newest.length && rand() < 0.4 ? newest[Math.floor(rand() * newest.length)] : kinds[Math.floor(rand() * kinds.length)];
    spawns.push({ key: pick.key, boss: false, hp: round1(pick.hp * scale), at: round1(at), path: i % roads });
    at += pick.role === "runner" ? 0.55 : pick.role === "swarm" ? 0.7 : 1.1;
  }
  if (boss) {
    const b = bossFor(wave);
    spawns.push({ key: b.key, boss: true, hp: round1(BOSS_HP * scale), at: round1(at + 1.5), path: 0 });
  }
  return { wave, boss, breather, spawns };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** "6 Off-by-ones, 2 Race bats" for the next-wave preview. */
export function describeWave(plan: WavePlan): string {
  const counts = new Map<string, number>();
  for (const s of plan.spawns) {
    const name = s.boss ? bossFor(plan.wave).name : MONSTERS.find((m) => m.key === s.key)?.name ?? s.key;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, n]) => (n === 1 ? `1 ${name}` : `${n} ${name}`)).join(", ");
}
