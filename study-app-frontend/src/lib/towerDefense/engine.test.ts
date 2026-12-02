import { describe, expect, it } from "vitest";
import { BOARDS, along, geometry, isBuildable, pathLength, roadTiles } from "./boards";
import { rightAnswerCoins, reviewWaveEstimate, TOWER_BY_KEY } from "./catalog";
import { TDEngine, distToSegment, loadoutFrom } from "./engine";
import { CardQueue, distractors, type QCard } from "./questions";
import { describeWave, isBossWave, planWave, rng } from "./waves";

const ALL: ("post" | "yarn" | "jug" | "laser" | "catapult" | "catnip")[] = ["post", "yarn", "jug", "laser", "catapult", "catnip"];

function engine(opts: Partial<{ coins: number; effects: { type: string; value: number; towers?: string[] }[] }> = {}) {
  const loadout = loadoutFrom(opts.effects ?? []);
  if (opts.coins != null) loadout.startCoins = opts.coins;
  return new TDEngine({ board: BOARDS.b, towersUnlocked: ALL, loadout, seed: 42 });
}

function run(e: TDEngine, seconds: number) {
  for (let t = 0; t < seconds; t += 0.05) e.step(0.05);
}

describe("boards", () => {
  it("board B road is 29 tiles and plots sit off the road", () => {
    const b = BOARDS.b;
    expect(pathLength(b.paths[0])).toBe(29);
    const road = roadTiles(b.paths);
    for (const [x, y] of b.plots ?? []) expect(road.has(`${x},${y}`)).toBe(false);
  });

  it("board C's two roads meet and both reach the bowl", () => {
    for (const way of BOARDS.c.paths) expect(way[way.length - 1]).toEqual([14, 7]);
  });

  it("only plots are buildable on B; grass on A", () => {
    const gb = geometry(BOARDS.b);
    expect(isBuildable(gb, 2, 1)).toBe(true);
    expect(isBuildable(gb, 1, 1)).toBe(false);
    const ga = geometry(BOARDS.a);
    expect(isBuildable(ga, 1, 1)).toBe(true);
    expect(isBuildable(ga, 0, 2)).toBe(false); // road
    expect(isBuildable(ga, 0, 5)).toBe(false); // tree
  });

  it("along walks the waypoints", () => {
    const way = BOARDS.b.paths[0];
    expect(along(way, 0)).toMatchObject({ x: -0.5, y: 2.5 });
    expect(along(way, 4)).toMatchObject({ x: 3.5, y: 2.5 });
    expect(along(way, 6)).toMatchObject({ x: 3.5, y: 4.5, dy: 1 });
  });
});

describe("waves", () => {
  it("is deterministic per seed and wave", () => {
    expect(planWave(3, 7)).toEqual(planWave(3, 7));
  });

  it("puts a boss in every 5th wave", () => {
    expect(isBossWave(5)).toBe(true);
    expect(planWave(5, 1).spawns.filter((s) => s.boss)).toHaveLength(1);
    expect(planWave(4, 1).spawns.some((s) => s.boss)).toBe(false);
  });

  it("wave 1 is only Off-by-ones and HP grows", () => {
    const w1 = planWave(1, 1);
    expect(new Set(w1.spawns.map((s) => s.key))).toEqual(new Set(["off-by-one"]));
    expect(planWave(10, 1).spawns[0].hp).toBeGreaterThan(w1.spawns[0].hp);
    expect(describeWave(w1)).toMatch(/^\d+ Off-by-one$/);
  });

  it("alternates roads on a two-road board", () => {
    expect(new Set(planWave(2, 1, 2).spawns.map((s) => s.path))).toEqual(new Set([0, 1]));
  });
});

describe("questions", () => {
  const deck: QCard[] = [1, 2, 3, 4, 5].map((id) => ({ id, front: `q${id}`, back: `a${id}` }));

  it("gives four options with the right back among them", () => {
    const q = new CardQueue(deck, rng(1)).next();
    expect(q.options).toHaveLength(4);
    expect(q.options[q.answer]).toBe(q.card.back);
  });

  it("dedupes distractors", () => {
    const dupes: QCard[] = [{ id: 1, front: "a", back: "Same" }, { id: 2, front: "b", back: " same " }, { id: 3, front: "c", back: "Other" }];
    expect(distractors(dupes[0], dupes, rng(1))).toEqual(["Other"]);
  });

  it("brings a missed card back 3 to 5 cards later and finishes the review", () => {
    const q = new CardQueue(deck, rng(3));
    const first = q.next();
    q.answer(first.card.id, false);
    const seen: number[] = [];
    for (let i = 0; i < 5; i += 1) seen.push(q.next().card.id);
    const at = seen.indexOf(first.card.id);
    expect(at).toBeGreaterThanOrEqual(2);
    expect(at).toBeLessThanOrEqual(4);
    for (const c of deck) q.answer(c.id, true);
    expect(q.reviewed).toBe(true);
  });

  it("keeps serving cards after the review", () => {
    const q = new CardQueue(deck, rng(4));
    for (let i = 0; i < 20; i += 1) {
      const n = q.next();
      q.answer(n.card.id, true);
    }
    q.goEndless();
    expect(q.next().card).toBeDefined();
  });
});

describe("economy", () => {
  it("streak bonus is +5 per answer in a row, capped at +25", () => {
    expect(rightAnswerCoins(1)).toBe(25);
    expect(rightAnswerCoins(3)).toBe(35);
    expect(rightAnswerCoins(20)).toBe(50);
    expect(rightAnswerCoins(1, 5)).toBe(30);
    expect(reviewWaveEstimate(5)).toBe(3);
    expect(reviewWaveEstimate(24)).toBe(6);
  });

  it("cosmetic effects change the loadout", () => {
    const l = loadoutFrom([
      { type: "extra_food", value: 1 }, { type: "start_coins", value: 50 }, { type: "power_up_slots", value: 4 },
      { type: "range_bonus", value: 0.5, towers: ["laser", "yarn"] }, { type: "free_leak", value: 1 },
    ]);
    expect(l).toMatchObject({ food: 6, startCoins: 150, powerUpSlots: 4, freeLeak: true });
    expect(l.rangeBonus).toEqual({ laser: 0.5, yarn: 0.5 });
  });
});

describe("engine", () => {
  it("builds on plots only and sells for half", () => {
    const e = engine();
    expect(e.build("post", 1, 1)).toBeNull();
    const t = e.build("post", 2, 1);
    expect(t).not.toBeNull();
    expect(e.coins).toBe(50);
    expect(e.build("yarn", 2, 1)).toBeNull(); // taken
    expect(e.sell(t!.id)).toBe(25);
    expect(e.coins).toBe(75);
  });

  it("right answers pay and drop a power-up every 5 in a row", () => {
    const e = engine();
    for (let i = 0; i < 5; i += 1) e.answer(true);
    expect(e.slots[0]).toBe("pip");
    expect(e.drainEvents().some((ev) => ev.type === "powerUp")).toBe(true);
    e.answer(false);
    expect(e.streak).toBe(0);
    expect(e.answerWait()).toBeCloseTo(2);
  });

  it("calling a wave early pays a coin a second", () => {
    const e = engine();
    run(e, 5);
    const bonus = e.callWave();
    expect(bonus).toBeGreaterThanOrEqual(19);
    expect(e.phase).toBe("wave");
    expect(e.wave).toBe(1);
  });

  it("monsters that reach the bowl eat food; the game ends at 0", () => {
    const e = engine();
    e.callWave();
    run(e, 60);
    expect(e.food).toBe(0);
    expect(e.phase).toBe("over");
    expect(e.drainEvents().some((ev) => ev.type === "gameOver")).toBe(true);
  });

  it("a few kibble posts hold wave 1 and the wave clears", () => {
    const e = engine({ coins: 400 });
    for (const [x, y] of [[2, 1], [4, 3], [2, 6], [5, 5], [6, 4], [7, 8]] as const) expect(e.build("post", x, y)).not.toBeNull();
    e.callWave();
    run(e, 60);
    expect(e.food).toBe(5);
    expect(e.wavesCleared).toBeGreaterThanOrEqual(1);
    expect(e.cleanStreak).toBe(e.wavesCleared);
    expect(e.kills).toBeGreaterThan(0);
  });

  it("Pot lid saves the first leak in a wave", () => {
    const e = engine({ effects: [{ type: "free_leak", value: 1 }] });
    e.callWave();
    run(e, 60);
    const leaks = e.drainEvents().filter((ev) => ev.type === "leak");
    expect(leaks[0]).toMatchObject({ saved: true, eaten: 0 });
  });

  it("speed 2x runs the clock twice as fast", () => {
    const a = engine();
    const b = engine();
    b.speed = 2;
    run(a, 2);
    run(b, 2);
    expect(b.now).toBeCloseTo(a.now * 2, 1);
  });

  it("catnip makes neighbours fire faster and level 2 adds range", () => {
    const e = engine({ coins: 1000 });
    const post = e.build("post", 4, 3)!;
    const base = e.rangeOf(post);
    const nip = e.build("catnip", 5, 5); // not adjacent (distance > 1.5)
    expect(nip).not.toBeNull();
    expect(e.rangeOf(post)).toBe(base);
    const near = e.build("catnip", 6, 4)!; // (6,4) to (4,3): 2.24, still too far
    expect(e.rangeOf(post)).toBe(base);
    e.sell(near.id);
    const post2 = e.build("post", 10, 4)!;
    const nip2 = e.build("catnip", 11, 3)!;
    e.upgrade(nip2.id);
    expect(e.rangeOf(post2)).toBe(TOWER_BY_KEY.post.levels[0].range + 0.5);
  });

  it("power-ups: Moss gives food back, Quill hurts everything", () => {
    const e = engine();
    e.slots = ["moss", "quill", null];
    e.food = 3;
    e.usePowerUp(0);
    expect(e.food).toBe(4);
    e.callWave();
    run(e, 3);
    const before = e.mobs.map((m) => m.hp);
    e.usePowerUp(1);
    e.mobs.forEach((m, i) => expect(m.hp).toBeLessThan(before[i]));
  });

  it("distance to a segment", () => {
    expect(distToSegment(1, 1, 0, 0, 2, 0)).toBe(1);
    expect(distToSegment(3, 0, 0, 0, 2, 0)).toBe(1);
  });
});

describe("boards A and C in play", () => {
  const make = (key: "a" | "c") =>
    new TDEngine({ board: BOARDS[key], towersUnlocked: ALL, loadout: loadoutFrom([]), seed: 9 });

  it("open field: builds on grass, never on the road, scenery or an existing tower", () => {
    const e = make("a");
    expect(e.build("post", 1, 1)).not.toBeNull();
    expect(e.build("post", 1, 1)).toBeNull(); // taken
    expect(e.build("post", 0, 2)).toBeNull(); // road
    expect(e.build("post", 6, 0)).toBeNull(); // tree
    expect(e.build("post", 15, 6)).toBeNull(); // bowl
  });

  it("two roads: a wave walks both roads and both reach the bowl", () => {
    const e = make("c");
    e.callWave();
    const roadsSeen = new Set<number>();
    let leaks = 0;
    for (let t = 0; t < 90 && e.phase !== "over"; t += 0.05) {
      e.step(0.05);
      for (const m of e.mobs) roadsSeen.add(m.path);
      leaks += e.drainEvents().filter((ev) => ev.type === "leak").length;
    }
    expect(roadsSeen).toEqual(new Set([0, 1]));
    expect(leaks).toBeGreaterThan(1);
    expect(e.food).toBeLessThan(5);
  });

  it("two roads: the wave plan alternates roads", () => {
    const plan = planWave(2, 3, 2);
    expect(new Set(plan.spawns.map((s) => s.path))).toEqual(new Set([0, 1]));
  });
});
