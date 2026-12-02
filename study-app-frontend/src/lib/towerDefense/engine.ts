// Tower Defense simulation. Pure TypeScript, no DOM: React drives it with step(),
// sends commands (build, upgrade, sell, answer, callWave, usePowerUp) and drains
// events. Positions are in tile units; a tile centre is (x + 0.5, y + 0.5).

import { along, geometry, isBuildable, type BoardDef, type BoardGeometry } from "./boards";
import {
  BOSS_EATS,
  BOSS_KILL_COINS,
  BOSS_SPEED,
  BOSS_TIER,
  BREAK_S,
  CHIRP_S,
  EARLY_COINS_PER_S,
  FIRST_BREAK_S,
  FOOD,
  KILL_COINS,
  POWER_UP_EVERY,
  POWER_UP_SLOTS,
  SELL_SHARE,
  SPIKE_BOSS_SHARE,
  SPIKE_SHARE,
  START_COINS,
  TOWER_BY_KEY,
  WRONG_WAIT_S,
  monsterDef,
  rightAnswerCoins,
  spentOn,
  type PowerUpKey,
  type TowerKey,
  type TowerLevel,
} from "./catalog";
import { bossFor, planWave, rng, type Spawn, type WavePlan } from "./waves";

// ── Loadout: cosmetic powers ──────────────────────────────────────────────────

export type CosmeticEffect = { type: string; value: number; towers?: string[] };

export type Loadout = {
  food: number;
  startCoins: number;
  wrongWaitS: number;
  sellShare: number;
  coinsPerRight: number;
  powerUpEvery: number;
  powerUpSlots: number;
  rangeBonus: Partial<Record<TowerKey, number>>;
  freeLeak: boolean;
};

export function loadoutFrom(effects: readonly CosmeticEffect[]): Loadout {
  const out: Loadout = {
    food: FOOD,
    startCoins: START_COINS,
    wrongWaitS: WRONG_WAIT_S,
    sellShare: SELL_SHARE,
    coinsPerRight: 0,
    powerUpEvery: POWER_UP_EVERY,
    powerUpSlots: POWER_UP_SLOTS,
    rangeBonus: {},
    freeLeak: false,
  };
  for (const e of effects) {
    switch (e.type) {
      case "extra_food": out.food += e.value; break;
      case "start_coins": out.startCoins += e.value; break;
      case "wrong_wait_s": out.wrongWaitS = e.value; break;
      case "sell_refund": out.sellShare = e.value; break;
      case "coins_per_right": out.coinsPerRight += e.value; break;
      case "power_up_every": out.powerUpEvery = e.value; break;
      case "power_up_slots": out.powerUpSlots = e.value; break;
      case "range_bonus":
        for (const t of e.towers ?? []) out.rangeBonus[t as TowerKey] = (out.rangeBonus[t as TowerKey] ?? 0) + e.value;
        break;
      case "free_leak": out.freeLeak = true; break;
      default: break;
    }
  }
  return out;
}

// ── State ─────────────────────────────────────────────────────────────────────

export type Tower = {
  id: number;
  key: TowerKey;
  level: 1 | 2;
  x: number;
  y: number;
  cooldown: number;
  /** Seconds left of the firing pose (recoil, tip, swing). */
  firing: number;
  /** Direction of the last shot, for the pose. */
  aimX: number;
  /** Laser: the red dot before the beam. */
  dot: { x: number; y: number; t: number; target: number } | null;
  /** Catnip: boosts something right now. */
  boosting: boolean;
};

export type Mob = {
  id: number;
  key: string;
  name: string;
  boss: boolean;
  hp: number;
  maxHp: number;
  path: number;
  dist: number;
  speed: number;
  eats: number;
  tier: number;
  ignoresSlow: boolean;
  splitsInto?: string;
  small: boolean;
  slowUntil: number;
  slowBy: number;
  stunUntil: number;
  wetUntil: number;
  hitUntil: number;
  x: number;
  y: number;
  dx: number;
};

export type Shot = {
  id: number;
  kind: "kibble" | "milk" | "fish";
  fromX: number;
  fromY: number;
  x: number;
  y: number;
  target: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
  damage: number;
  level: TowerLevel;
};

export type Fx =
  | { kind: "crumbs" | "star" | "splash" | "sparkle" | "pulse"; x: number; y: number; t: number; dur: number; r?: number }
  | { kind: "thread"; x: number; y: number; x2: number; y2: number; t: number; dur: number }
  | { kind: "beam"; x: number; y: number; x2: number; y2: number; t: number; dur: number; width: number; hit: Set<number>; damage: number }
  | { kind: "float"; x: number; y: number; t: number; dur: number; text: string; tone: "coin" | "bad" | "good" }
  | { kind: "puddle"; x: number; y: number; t: number; dur: number; r: number }
  | { kind: "leak"; path: number; t: number; dur: number }
  | { kind: "chirp"; x: number; y: number; t: number; dur: number };

export type Phase = "break" | "wave" | "paused" | "over";

export type EngineEvent =
  | { type: "waveStart"; wave: number; boss: boolean }
  | { type: "waveCleared"; wave: number; clean: boolean }
  | { type: "leak"; name: string; eaten: number; saved: boolean }
  | { type: "powerUp"; key: PowerUpKey; slot: number }
  | { type: "gameOver" };

export type EngineOptions = {
  board: BoardDef;
  towersUnlocked: readonly TowerKey[];
  loadout: Loadout;
  seed?: number;
};

const STEP = 1 / 60;
const POWER_ROTATION: PowerUpKey[] = ["pip", "quill", "moss"];

export class TDEngine {
  readonly g: BoardGeometry;
  readonly loadout: Loadout;
  readonly towersUnlocked: Set<TowerKey>;
  readonly seed: number;

  now = 0;
  phase: Phase = "break";
  private resumeTo: Phase = "break";
  speed: 1 | 2 = 1;
  /** Seconds until the next wave starts on its own. */
  countdown = FIRST_BREAK_S;
  wave = 0;
  plan: WavePlan;
  private spawnQueue: Spawn[] = [];
  private waveClock = 0;

  coins: number;
  food: number;
  streak = 0;
  bestStreak = 0;
  right = 0;
  answered = 0;
  wavesCleared = 0;
  cleanStreak = 0;
  bestCleanStreak = 0;
  private foodLostThisWave = false;
  private freeLeakUsed = false;
  kills = 0;
  killScore = 0;
  /** Seconds of play (real time, not scaled by speed, not while paused). */
  playTime = 0;
  /** Answers are locked until this sim time after a wrong one. */
  answerLockedUntil = 0;
  slots: (PowerUpKey | null)[];
  private powerRotation = 0;
  private chirpUntil = 0;
  /** Board shake (seconds left). */
  shake = 0;

  towers: Tower[] = [];
  mobs: Mob[] = [];
  shots: Shot[] = [];
  fx: Fx[] = [];
  private events: EngineEvent[] = [];
  private nextId = 1;

  constructor(opts: EngineOptions) {
    this.g = geometry(opts.board);
    this.loadout = opts.loadout;
    this.towersUnlocked = new Set(opts.towersUnlocked);
    this.seed = opts.seed ?? Math.floor(Math.random() * 1e9);
    this.coins = opts.loadout.startCoins;
    this.food = opts.loadout.food;
    this.slots = Array.from({ length: opts.loadout.powerUpSlots }, () => null);
    this.plan = planWave(1, this.seed, opts.board.paths.length);
  }

  // ── Queries ─────────────────────────────────────────────────────────────────

  drainEvents(): EngineEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  towerAt(x: number, y: number): Tower | undefined {
    return this.towers.find((t) => t.x === x && t.y === y);
  }

  canBuildAt(x: number, y: number): boolean {
    return isBuildable(this.g, x, y) && !this.towerAt(x, y);
  }

  /** Range including Feather toy and catnip bonuses. */
  rangeOf(t: Tower): number {
    const lvl = TOWER_BY_KEY[t.key].levels[t.level - 1];
    if (t.key === "catnip") return lvl.range;
    return lvl.range + (this.loadout.rangeBonus[t.key] ?? 0) + this.catnipFor(t).range;
  }

  private catnipFor(t: Tower): { haste: number; range: number } {
    let haste = 0;
    let range = 0;
    for (const c of this.towers) {
      if (c.key !== "catnip" || c === t) continue;
      const lvl = TOWER_BY_KEY.catnip.levels[c.level - 1];
      if (Math.hypot(c.x - t.x, c.y - t.y) <= lvl.range) {
        haste = Math.max(haste, lvl.haste ?? 0);
        range = Math.max(range, lvl.rangeBonus ?? 0);
      }
    }
    return { haste, range };
  }

  sellValue(t: Tower): number {
    return Math.floor(spentOn(t.key, t.level) * this.loadout.sellShare);
  }

  upgradeCost(t: Tower): number | null {
    return t.level === 1 ? TOWER_BY_KEY[t.key].levels[1].cost : null;
  }

  get reviewLabelWave(): number {
    return this.phase === "break" ? this.wave + 1 : this.wave;
  }

  // ── Commands ────────────────────────────────────────────────────────────────

  build(key: TowerKey, x: number, y: number): Tower | null {
    if (this.phase === "over" || !this.towersUnlocked.has(key) || !this.canBuildAt(x, y)) return null;
    const cost = TOWER_BY_KEY[key].levels[0].cost;
    if (this.coins < cost) return null;
    this.coins -= cost;
    const tower: Tower = { id: this.nextId++, key, level: 1, x, y, cooldown: 0.2, firing: 0, aimX: 1, dot: null, boosting: false };
    this.towers.push(tower);
    return tower;
  }

  upgrade(id: number): boolean {
    const t = this.towers.find((tw) => tw.id === id);
    if (!t || t.level === 2 || this.phase === "over") return false;
    const cost = TOWER_BY_KEY[t.key].levels[1].cost;
    if (this.coins < cost) return false;
    this.coins -= cost;
    t.level = 2;
    this.fx.push({ kind: "sparkle", x: t.x + 0.5, y: t.y + 0.3, t: 0, dur: 0.6 });
    return true;
  }

  sell(id: number): number {
    const i = this.towers.findIndex((tw) => tw.id === id);
    if (i < 0 || this.phase === "over") return 0;
    const value = this.sellValue(this.towers[i]);
    this.coins += value;
    this.towers.splice(i, 1);
    return value;
  }

  get earlyWaveBonus(): number {
    return Math.floor(this.countdown) * EARLY_COINS_PER_S;
  }

  /** Start the next wave now; pays a coin per second skipped. */
  callWave(): number {
    if (this.phase !== "break") return 0;
    const bonus = this.earlyWaveBonus;
    this.coins += bonus;
    this.startWave();
    return bonus;
  }

  /** A card answered. Returns the coins paid (0 for a wrong answer). */
  answer(right: boolean): number {
    if (this.phase === "over") return 0;
    this.answered += 1;
    if (!right) {
      this.streak = 0;
      this.answerLockedUntil = this.now + this.loadout.wrongWaitS;
      return 0;
    }
    this.right += 1;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    const paid = rightAnswerCoins(this.streak, this.loadout.coinsPerRight);
    this.coins += paid;
    if (this.streak % this.loadout.powerUpEvery === 0) this.dropPowerUp();
    return paid;
  }

  /** Wrong-answer wait left, in real seconds (the sim clock runs at `speed`). */
  answerWait(): number {
    return Math.max(0, (this.answerLockedUntil - this.now) / this.speed);
  }

  private dropPowerUp(): void {
    const slot = this.slots.indexOf(null);
    if (slot < 0) return;
    const key = POWER_ROTATION[this.powerRotation % POWER_ROTATION.length];
    this.powerRotation += 1;
    this.slots[slot] = key;
    this.events.push({ type: "powerUp", key, slot });
  }

  usePowerUp(slot: number): PowerUpKey | null {
    const key = this.slots[slot];
    if (!key || this.phase === "over" || this.phase === "paused") return null;
    this.slots[slot] = null;
    const [bx, by] = this.g.def.bowl;
    if (key === "pip") {
      this.chirpUntil = this.now + CHIRP_S;
      this.fx.push({ kind: "chirp", x: bx + 0.5, y: by, t: 0, dur: CHIRP_S });
    } else if (key === "quill") {
      for (const m of this.mobs) {
        this.hurt(m, m.maxHp * (m.boss ? SPIKE_BOSS_SHARE : SPIKE_SHARE));
        this.fx.push({ kind: "star", x: m.x, y: m.y - 0.3, t: 0, dur: 0.4 });
      }
      this.reap();
    } else if (key === "moss") {
      this.food = Math.min(this.loadout.food, this.food + 1);
      this.fx.push({ kind: "float", x: bx + 0.5, y: by, t: 0, dur: 1.2, text: "+1 food", tone: "good" });
    }
    return key;
  }

  pause(): void {
    if (this.phase === "paused" || this.phase === "over") return;
    this.resumeTo = this.phase;
    this.phase = "paused";
  }

  resume(): void {
    if (this.phase === "paused") this.phase = this.resumeTo;
  }

  // ── Loop ────────────────────────────────────────────────────────────────────

  /** Advance by `realDt` seconds of wall time. */
  step(realDt: number): void {
    if (this.phase === "paused" || this.phase === "over") return;
    const dt = Math.min(realDt, 0.25);
    this.playTime += dt;
    let left = dt * this.speed;
    while (left > 1e-9 && (this.phase as Phase) !== "over") {
      const h = Math.min(STEP, left);
      this.tick(h);
      left -= h;
    }
  }

  private startWave(): void {
    this.wave += 1;
    this.plan = planWave(this.wave, this.seed, this.g.def.paths.length);
    this.spawnQueue = [...this.plan.spawns];
    this.waveClock = 0;
    this.foodLostThisWave = false;
    this.freeLeakUsed = false;
    this.phase = "wave";
    this.events.push({ type: "waveStart", wave: this.wave, boss: this.plan.boss });
  }

  private tick(dt: number): void {
    this.now += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);

    if (this.phase === "break") {
      this.countdown -= dt;
      if (this.countdown <= 0) this.startWave();
    }
    if (this.phase === "wave") {
      this.waveClock += dt;
      while (this.spawnQueue.length && this.spawnQueue[0].at <= this.waveClock) this.spawn(this.spawnQueue.shift() as Spawn);
    }

    this.moveMobs(dt);
    this.fireTowers(dt);
    this.moveShots(dt);
    this.tickFx(dt);
    this.reap();

    if (this.phase === "wave" && this.spawnQueue.length === 0 && this.mobs.length === 0) this.clearWave();
  }

  private spawn(s: Spawn, at?: { dist: number; path: number }): Mob {
    const path = at?.path ?? Math.min(s.path, this.g.def.paths.length - 1);
    let mob: Mob;
    if (s.boss) {
      const b = bossFor(this.wave);
      mob = this.makeMob(s.key, b.name, true, s.hp, path, BOSS_SPEED, BOSS_EATS, BOSS_TIER, false, undefined, false);
    } else {
      const def = monsterDef(s.key);
      if (!def) throw new Error(`unknown monster ${s.key}`);
      mob = this.makeMob(def.key, def.name, false, s.hp, path, def.speed, def.eats, def.tier, !!def.ignoresSlow,
        def.splitsInto, def.key === "leak-jelly-bit");
    }
    if (at) mob.dist = at.dist;
    this.place(mob);
    this.mobs.push(mob);
    return mob;
  }

  private makeMob(key: string, name: string, boss: boolean, hp: number, path: number, speed: number, eats: number,
    tier: number, ignoresSlow: boolean, splitsInto: string | undefined, small: boolean): Mob {
    return {
      id: this.nextId++, key: small ? "leak-jelly" : key, name, boss, hp, maxHp: hp, path, dist: 0, speed, eats, tier,
      ignoresSlow, splitsInto, small, slowUntil: 0, slowBy: 0, stunUntil: 0, wetUntil: 0, hitUntil: 0, x: 0, y: 0, dx: 1,
    };
  }

  private place(m: Mob): void {
    const p = along(this.g.def.paths[m.path], m.dist);
    m.x = p.x;
    m.y = p.y;
    if (p.dx !== 0) m.dx = p.dx;
  }

  private speedOf(m: Mob): number {
    if (this.now < this.chirpUntil || this.now < m.stunUntil) return 0;
    let factor = 1;
    if (!m.ignoresSlow) {
      if (this.now < m.slowUntil) factor = Math.min(factor, 1 - m.slowBy);
      for (const f of this.fx) {
        if (f.kind === "puddle" && Math.hypot(m.x - f.x, m.y - f.y) <= f.r) factor = Math.min(factor, 0.8);
      }
    }
    return m.speed * factor;
  }

  private moveMobs(dt: number): void {
    for (const m of this.mobs) {
      m.dist += this.speedOf(m) * dt;
      if (m.dist >= this.g.lengths[m.path]) {
        this.leak(m);
        continue;
      }
      this.place(m);
    }
    this.mobs = this.mobs.filter((m) => m.hp > 0 && m.dist < this.g.lengths[m.path]);
  }

  private leak(m: Mob): void {
    m.hp = 0;
    const saved = this.loadout.freeLeak && !this.freeLeakUsed;
    this.fx.push({ kind: "leak", path: m.path, t: 0, dur: 3 });
    const [bx, by] = this.g.def.bowl;
    if (saved) {
      this.freeLeakUsed = true;
      this.fx.push({ kind: "float", x: bx + 0.5, y: by, t: 0, dur: 1.2, text: "Lid", tone: "good" });
    } else {
      this.food = Math.max(0, this.food - m.eats);
      this.foodLostThisWave = true;
      this.fx.push({ kind: "float", x: bx + 0.5, y: by, t: 0, dur: 1.2, text: `-${m.eats}`, tone: "bad" });
    }
    this.events.push({ type: "leak", name: m.name, eaten: saved ? 0 : m.eats, saved });
    if (this.food <= 0) {
      this.phase = "over";
      this.events.push({ type: "gameOver" });
    }
  }

  /** First monster on the road within range (closest to the bowl). */
  private targetFor(t: Tower, range: number, minRange = 0, skip: ReadonlySet<number> = new Set()): Mob | undefined {
    let best: Mob | undefined;
    let bestLeft = Infinity;
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    for (const m of this.mobs) {
      if (m.hp <= 0 || skip.has(m.id)) continue;
      const d = Math.hypot(m.x - cx, m.y - cy);
      if (d > range || d < minRange) continue;
      const left = this.g.lengths[m.path] - m.dist;
      if (left < bestLeft) {
        bestLeft = left;
        best = m;
      }
    }
    return best;
  }

  private fireTowers(dt: number): void {
    for (const t of this.towers) {
      if (t.firing > 0) t.firing = Math.max(0, t.firing - dt);
      if (t.key === "catnip") {
        t.boosting = this.towers.some((o) => o !== t && o.key !== "catnip" &&
          Math.hypot(o.x - t.x, o.y - t.y) <= TOWER_BY_KEY.catnip.levels[t.level - 1].range);
        continue;
      }
      const lvl = TOWER_BY_KEY[t.key].levels[t.level - 1];
      const boost = this.catnipFor(t);
      const range = this.rangeOf(t);
      const cx = t.x + 0.5;
      const cy = t.y + 0.5;

      if (t.dot) {
        t.dot.t += dt;
        const target = this.mobs.find((m) => m.id === t.dot?.target && m.hp > 0);
        if (target) {
          t.dot.x = target.x;
          t.dot.y = target.y;
        }
        if (t.dot.t >= 0.4) {
          this.fireBeam(t, lvl, range, t.dot.x, t.dot.y);
          t.dot = null;
        }
        continue;
      }

      t.cooldown -= dt * (1 + boost.haste);
      if (t.cooldown > 0) continue;
      const target = this.targetFor(t, range, lvl.minRange ?? 0);
      if (!target) {
        t.cooldown = 0;
        continue;
      }
      t.cooldown = lvl.every;
      t.aimX = Math.sign(target.x - cx) || t.aimX;
      t.firing = 0.18;
      const base = { fromX: cx, fromY: cy - 0.3, x: cx, y: cy - 0.3, target: target.id, tx: target.x, ty: target.y, t: 0, level: lvl };
      switch (t.key) {
        case "post":
          this.shots.push({ ...base, id: this.nextId++, kind: "kibble", dur: Math.max(0.08, Math.hypot(target.x - cx, target.y - cy) / 9), damage: lvl.damage });
          break;
        case "jug":
          this.shots.push({ ...base, id: this.nextId++, kind: "milk", dur: 0.6, damage: lvl.damage });
          break;
        case "catapult":
          t.firing = 0.3;
          this.shots.push({ ...base, id: this.nextId++, kind: "fish", dur: 0.9, damage: lvl.damage });
          break;
        case "yarn": {
          const hit = new Set<number>();
          let m: Mob | undefined = target;
          for (let n = 0; n < (lvl.targets ?? 1) && m; n += 1) {
            hit.add(m.id);
            this.fx.push({ kind: "thread", x: cx, y: cy - 0.35, x2: m.x, y2: m.y, t: 0, dur: 0.25 });
            this.hurt(m, lvl.damage);
            if (!m.ignoresSlow) {
              m.slowBy = Math.max(this.now < m.slowUntil ? m.slowBy : 0, lvl.slow ?? 0);
              m.slowUntil = this.now + (lvl.slowFor ?? 0);
            }
            m = this.targetFor(t, range, 0, hit);
          }
          break;
        }
        case "laser":
          t.dot = { x: target.x, y: target.y, t: 0, target: target.id };
          break;
        default:
          break;
      }
    }
  }

  private fireBeam(t: Tower, lvl: TowerLevel, range: number, aimX: number, aimY: number): void {
    const cx = t.x + 0.5;
    const cy = t.y + 0.3;
    const len = Math.hypot(aimX - cx, aimY - cy) || 1;
    const x2 = cx + ((aimX - cx) / len) * range;
    const y2 = cy + ((aimY - cy) / len) * range;
    t.firing = 0.2;
    t.aimX = Math.sign(aimX - cx) || t.aimX;
    this.fx.push({ kind: "beam", x: cx, y: cy, x2, y2, t: 0, dur: Math.max(0.15, lvl.beamFor ?? 0.15), width: t.level === 2 ? 0.14 : 0.1, hit: new Set(), damage: lvl.damage });
  }

  private moveShots(dt: number): void {
    const keep: Shot[] = [];
    for (const s of this.shots) {
      s.t += dt;
      const target = this.mobs.find((m) => m.id === s.target && m.hp > 0);
      if (target) {
        s.tx = target.x;
        s.ty = target.y;
      }
      const f = Math.min(1, s.t / s.dur);
      s.x = s.fromX + (s.tx - s.fromX) * f;
      s.y = s.fromY + (s.ty - s.fromY) * f;
      if (f < 1) {
        keep.push(s);
        continue;
      }
      this.land(s, target);
    }
    this.shots = keep;
  }

  private land(s: Shot, target: Mob | undefined): void {
    const lvl = s.level;
    if (s.kind === "kibble") {
      if (target) this.hurt(target, s.damage);
      this.fx.push({ kind: "crumbs", x: s.tx, y: s.ty, t: 0, dur: 0.25 });
    } else if (s.kind === "milk") {
      const r = lvl.splash ?? 1;
      for (const m of this.mobs) {
        if (m.hp > 0 && Math.hypot(m.x - s.tx, m.y - s.ty) <= r) {
          this.hurt(m, s.damage);
          m.wetUntil = this.now + 0.6;
        }
      }
      this.fx.push({ kind: "splash", x: s.tx, y: s.ty, t: 0, dur: 0.35, r });
      if (lvl.puddle) this.fx.push({ kind: "puddle", x: s.tx, y: s.ty, t: 0, dur: 2, r: 0.6 });
    } else if (s.kind === "fish") {
      if (target) {
        this.hurt(target, s.damage * (target.boss ? lvl.bossTimes ?? 1 : 1));
        if (lvl.stun) target.stunUntil = this.now + lvl.stun;
      }
      this.fx.push({ kind: "star", x: s.tx, y: s.ty - 0.2, t: 0, dur: 0.35 });
      this.shake = 0.2;
    }
  }

  private hurt(m: Mob, amount: number): void {
    if (m.hp <= 0) return;
    m.hp -= amount;
    m.hitUntil = this.now + 0.12;
  }

  private tickFx(dt: number): void {
    for (const f of this.fx) {
      f.t += dt;
      if (f.kind === "beam") {
        for (const m of this.mobs) {
          if (m.hp <= 0 || f.hit.has(m.id)) continue;
          if (distToSegment(m.x, m.y, f.x, f.y, f.x2, f.y2) <= 0.4) {
            f.hit.add(m.id);
            this.hurt(m, f.damage);
          }
        }
      }
    }
    this.fx = this.fx.filter((f) => f.t < f.dur);
    // Catnip pulse and sparkles: purely visual, a soft beat.
    for (const t of this.towers) {
      if (t.key !== "catnip" || !t.boosting) continue;
      const beat = Math.floor(this.now / 1.5) !== Math.floor((this.now - dt) / 1.5);
      if (beat) {
        const r = TOWER_BY_KEY.catnip.levels[t.level - 1].range;
        this.fx.push({ kind: "pulse", x: t.x + 0.5, y: t.y + 0.5, t: 0, dur: 1, r });
        for (const o of this.towers) {
          if (o !== t && o.key !== "catnip" && Math.hypot(o.x - t.x, o.y - t.y) <= r) {
            this.fx.push({ kind: "sparkle", x: o.x + 0.5, y: o.y + 0.2, t: 0, dur: 0.8 });
          }
        }
      }
    }
  }

  /** Remove defeated monsters: coins, score, and jellies split. */
  private reap(): void {
    const alive: Mob[] = [];
    const born: { def: string; hp: number; dist: number; path: number }[] = [];
    for (const m of this.mobs) {
      if (m.hp > 0) {
        alive.push(m);
        continue;
      }
      if (m.dist >= this.g.lengths[m.path]) continue; // leaked, already counted
      this.kills += 1;
      this.killScore += m.tier;
      const coins = m.boss ? BOSS_KILL_COINS : KILL_COINS;
      this.coins += coins;
      this.fx.push({ kind: "float", x: m.x, y: m.y - 0.5, t: 0, dur: 0.8, text: `+${coins}`, tone: "coin" });
      if (m.splitsInto) {
        const bit = monsterDef(m.splitsInto);
        if (bit) {
          const hp = Math.round(bit.hp * (m.maxHp / (monsterDef(m.key)?.hp ?? m.maxHp)) * 10) / 10;
          born.push({ def: bit.key, hp, dist: Math.max(0, m.dist - 0.3), path: m.path });
          born.push({ def: bit.key, hp, dist: m.dist + 0.3, path: m.path });
        }
      }
    }
    this.mobs = alive;
    for (const b of born) this.spawn({ key: b.def, boss: false, hp: b.hp, at: 0, path: b.path }, { dist: b.dist, path: b.path });
  }

  private clearWave(): void {
    this.wavesCleared = this.wave;
    const clean = !this.foodLostThisWave;
    this.cleanStreak = clean ? this.cleanStreak + 1 : 0;
    this.bestCleanStreak = Math.max(this.bestCleanStreak, this.cleanStreak);
    this.phase = "break";
    this.countdown = BREAK_S;
    this.plan = planWave(this.wave + 1, this.seed, this.g.def.paths.length);
    this.events.push({ type: "waveCleared", wave: this.wave, clean });
  }

  /** Score for the results screen (preview section 14). */
  score(accuracy: number): number {
    return this.killScore * 10 + this.wavesCleared * 50 + Math.round(Math.max(0, Math.min(1, accuracy)) * 500);
  }
}

export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy;
  const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / len2));
  return Math.hypot(px - (x1 + vx * f), py - (y1 + vy * f));
}

export { rng };
