// Tower Defense numbers: towers, monsters, power-ups and the economy. Values are the
// design preview's (sections 6 and 14), tuned in playtest. Pure data.

export type TowerKey = "post" | "yarn" | "jug" | "laser" | "catapult" | "catnip";

export type TowerLevel = {
  /** Coins to build (level 1) or to upgrade to this level (level 2). */
  cost: number;
  /** Tiles. */
  range: number;
  /** Seconds between shots. 0 = no attack. */
  every: number;
  damage: number;
  /** Yarn: share of speed taken away, for `slowFor` seconds. */
  slow?: number;
  slowFor?: number;
  /** Yarn level 2: tangles this many at once. */
  targets?: number;
  /** Milk jug: splash radius in tiles; puddle slow. */
  splash?: number;
  puddle?: boolean;
  /** Sardine catapult: cannot hit closer than this; boss multiplier; stun. */
  minRange?: number;
  bossTimes?: number;
  stun?: number;
  /** Laser: how long the beam stays. */
  beamFor?: number;
  /** Catnip: neighbours within `range` fire this much faster, and gain `rangeBonus`. */
  haste?: number;
  rangeBonus?: number;
};

export type TowerDef = {
  key: TowerKey;
  name: string;
  role: string;
  sprite: string;
  /** Level 2 look, when the art has one. */
  sprite2?: string;
  hotkey: string;
  /** Best wave on the board being played that opens this tower (backend registry.py). */
  unlockWave: number;
  levels: readonly [TowerLevel, TowerLevel];
  blurb: string;
};

export const TOWERS: readonly TowerDef[] = [
  {
    key: "post", unlockWave: 0, name: "Kibble post", role: "Single target", sprite: "td-post", sprite2: "td-post-2", hotkey: "Q",
    blurb: "Fires kibble at the first monster on the road.",
    levels: [{ cost: 50, range: 2.5, every: 0.6, damage: 1 }, { cost: 75, range: 3, every: 0.6, damage: 2 }],
  },
  {
    key: "yarn", unlockWave: 0, name: "Yarn spool", role: "Slow", sprite: "td-yarn", hotkey: "W",
    blurb: "Tangles a monster so it walks slower. Ghosts ignore it.",
    levels: [
      { cost: 75, range: 2, every: 1, damage: 0.3, slow: 0.4, slowFor: 2, targets: 1 },
      { cost: 110, range: 2, every: 1, damage: 0.3, slow: 0.55, slowFor: 2, targets: 2 },
    ],
  },
  {
    key: "jug", unlockWave: 0, name: "Milk jug", role: "Area", sprite: "td-jug", hotkey: "E",
    blurb: "Splashes every monster near the one it hits.",
    levels: [
      { cost: 100, range: 2.5, every: 2, damage: 2, splash: 1 },
      { cost: 150, range: 2.5, every: 2, damage: 2, splash: 1.5, puddle: true },
    ],
  },
  {
    key: "laser", unlockWave: 8, name: "Laser pointer", role: "Line", sprite: "td-laser", hotkey: "R",
    blurb: "A red dot, then a beam through every monster in that line.",
    levels: [
      { cost: 125, range: 4, every: 2.5, damage: 3, beamFor: 0.15 },
      { cost: 190, range: 4, every: 2.5, damage: 5, beamFor: 0.5 },
    ],
  },
  {
    key: "catapult", unlockWave: 15, name: "Sardine catapult", role: "Heavy", sprite: "td-catapult", hotkey: "T",
    blurb: "Big hits, double on bosses. Can't hit right next to it.",
    levels: [
      { cost: 175, range: 5, every: 4, damage: 10, minRange: 1, bossTimes: 2 },
      { cost: 260, range: 5, every: 4, damage: 16, minRange: 1, bossTimes: 2, stun: 0.5 },
    ],
  },
  {
    key: "catnip", unlockWave: 25, name: "Catnip pot", role: "Support", sprite: "td-catnip", hotkey: "Y",
    blurb: "No attack. Towers next to it fire faster.",
    levels: [
      { cost: 120, range: 1.5, every: 0, damage: 0, haste: 0.25, rangeBonus: 0 },
      { cost: 180, range: 1.5, every: 0, damage: 0, haste: 0.4, rangeBonus: 0.5 },
    ],
  },
];

export const TOWER_BY_KEY = Object.fromEntries(TOWERS.map((t) => [t.key, t])) as Record<TowerKey, TowerDef>;

/** Coins spent on a tower up to `level`. */
export function spentOn(key: TowerKey, level: 1 | 2): number {
  const t = TOWER_BY_KEY[key];
  return level === 2 ? t.levels[0].cost + t.levels[1].cost : t.levels[0].cost;
}

// ── Monsters ──────────────────────────────────────────────────────────────────

export type MonsterRole = "swarm" | "runner" | "slowTank" | "tank" | "ghost" | "jelly" | "boss";

export type MonsterDef = {
  key: string;
  name: string;
  role: MonsterRole;
  /** Wave-1 hit points before the per-wave scaling. */
  hp: number;
  /** Tiles per second. */
  speed: number;
  /** Food eaten when it reaches the bowl. */
  eats: number;
  /** Score tier. */
  tier: number;
  ignoresSlow?: boolean;
  /** Splits into two of this key on defeat. */
  splitsInto?: string;
  /** First wave it can show up in. */
  from: number;
};

export const MONSTERS: readonly MonsterDef[] = [
  { key: "off-by-one", name: "Off-by-one", role: "swarm", hp: 3, speed: 1.05, eats: 1, tier: 1, from: 1 },
  { key: "race-bats", name: "Race bats", role: "runner", hp: 2.5, speed: 1.9, eats: 1, tier: 2, from: 2 },
  { key: "loop-snail", name: "Loop snail", role: "slowTank", hp: 10, speed: 0.55, eats: 1, tier: 2, from: 3 },
  { key: "null-ghost", name: "Null ghost", role: "ghost", hp: 4, speed: 1.15, eats: 1, tier: 2, ignoresSlow: true, from: 4 },
  { key: "stack-golem", name: "Stack golem", role: "tank", hp: 16, speed: 0.7, eats: 1, tier: 3, from: 6 },
  { key: "leak-jelly", name: "Leak jelly", role: "jelly", hp: 7, speed: 0.9, eats: 1, tier: 2, splitsInto: "leak-jelly-bit", from: 7 },
  // A new face every few waves: same jobs, new monsters.
  { key: "stretch-worm", name: "Stretch worm", role: "runner", hp: 3.5, speed: 1.8, eats: 1, tier: 2, from: 9 },
  { key: "tally-beetle", name: "Tally beetle", role: "swarm", hp: 4, speed: 1.1, eats: 1, tier: 1, from: 11 },
  { key: "peak-goat", name: "Peak goat", role: "tank", hp: 20, speed: 0.8, eats: 1, tier: 3, from: 13 },
  { key: "squeeze-toad", name: "Squeeze toad", role: "slowTank", hp: 13, speed: 0.6, eats: 1, tier: 2, from: 16 },
];

/** The half-jelly a Leak jelly splits into (drawn smaller). */
export const JELLY_BIT: MonsterDef = {
  key: "leak-jelly-bit", name: "Leak jelly", role: "swarm", hp: 2.5, speed: 1.1, eats: 1, tier: 1, from: 999,
};

/** Topic bosses from Pattern Trails, in turn. One every BOSS_EVERY waves. */
export const BOSSES: readonly { key: string; name: string }[] = [
  { key: "window-warden", name: "Window warden" },
  { key: "array-wyrm", name: "Array wyrm" },
  { key: "glyph-weaver", name: "Glyph weaver" },
  { key: "bucket-mimic", name: "Bucket mimic" },
  { key: "chain-serpent", name: "Chain serpent" },
  { key: "plate-tower", name: "Plate tower" },
  { key: "halving-owl", name: "Halving owl" },
  { key: "old-oak", name: "Old oak" },
  { key: "heap-king", name: "Heap king" },
  { key: "calendar-crab", name: "Calendar crab" },
  { key: "matrix-moth", name: "Matrix moth" },
  { key: "xor-imp", name: "Xor imp" },
  { key: "node-spider", name: "Node spider" },
];

export const BOSS_HP = 40;
export const BOSS_SPEED = 0.6;
export const BOSS_EATS = 3;
export const BOSS_TIER = 10;

export function monsterDef(key: string): MonsterDef | undefined {
  return key === JELLY_BIT.key ? JELLY_BIT : MONSTERS.find((m) => m.key === key);
}

// ── Power-ups (Pip, Quill and Moss help; they are not playable here) ─────────

export type PowerUpKey = "pip" | "quill" | "moss";

export const POWER_UPS: readonly { key: PowerUpKey; name: string; what: string }[] = [
  { key: "pip", name: "Chirp", what: "Every monster stops for 3s." },
  { key: "quill", name: "Spike rain", what: "Every monster loses 40% of its health (bosses 15%)." },
  { key: "moss", name: "Shell up", what: "One portion of food back." },
];

export const CHIRP_S = 3;
export const SPIKE_SHARE = 0.4;
export const SPIKE_BOSS_SHARE = 0.15;

// ── Economy and pacing ────────────────────────────────────────────────────────

export const START_COINS = 100;
export const RIGHT_COINS = 25;
export const STREAK_BONUS_STEP = 5;
export const STREAK_BONUS_CAP = 25;
export const KILL_COINS = 2;
export const BOSS_KILL_COINS = 20;
export const EARLY_COINS_PER_S = 1;
export const SELL_SHARE = 0.5;
export const WRONG_WAIT_S = 2;
export const FOOD = 5;
export const POWER_UP_EVERY = 5;
export const POWER_UP_SLOTS = 3;
export const FIRST_BREAK_S = 25;
export const BREAK_S = 10;
export const BOSS_EVERY = 5;
export const BREATHER_EVERY = 4;
export const HP_GROWTH = 1.12;

/** About how many waves the review takes (preview section 14). */
export function reviewWaveEstimate(cards: number): number {
  return Math.max(3, Math.ceil(cards / 4));
}

/** Coins for a right answer at this streak (the streak already counts this answer). */
export function rightAnswerCoins(streak: number, bonusPerRight = 0): number {
  const bonus = Math.min(STREAK_BONUS_CAP, Math.max(0, streak - 1) * STREAK_BONUS_STEP);
  return RIGHT_COINS + bonus + bonusPerRight;
}
