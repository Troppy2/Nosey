import { describe, expect, it } from "vitest";
import { PROBLEM_SKILLS, SKILLS } from "../data/lcSkills";
import { TAXONOMY_PROBLEMS } from "../data/leetcodeTaxonomy";
import { similarGroups, similarProblems } from "./similarProblems";

const slugs = new Set(TAXONOMY_PROBLEMS.map((p) => p.slug));
const bySlug = new Map(TAXONOMY_PROBLEMS.map((p) => [p.slug, p]));

describe("skill map", () => {
  it("tags every catalog slug and nothing else", () => {
    for (const slug of slugs) expect(PROBLEM_SKILLS[slug], slug).toBeDefined();
    for (const slug of Object.keys(PROBLEM_SKILLS)) expect(slugs.has(slug), slug).toBe(true);
  });

  it("uses only known skills", () => {
    for (const [slug, tags] of Object.entries(PROBLEM_SKILLS)) {
      for (const tag of tags) if (tag) expect(tag in SKILLS, `${slug}: ${tag}`).toBe(true);
    }
  });
});

describe("similarProblems", () => {
  it("gives a Medium problem an Easy, Medium and Hard of the same skill", () => {
    const two = similarProblems("3sum", {})!;
    expect(two.easier?.difficulty).toBe("Easy");
    expect(two.same?.difficulty).toBe("Medium");
    expect(two.harder?.difficulty).toBe("Hard");
    for (const p of [two.easier, two.same, two.harder]) expect(PROBLEM_SKILLS[p!.slug]).toContain("two-pointers-opposite");
  });

  it("falls back two steps for a Hard warm up", () => {
    const result = similarProblems("trapping-rain-water", {})!;
    expect(result.harder).toBeNull();
    expect(result.easier?.difficulty).toBe("Medium");
  });

  it("gives Easy no easier row and Hard no harder row", () => {
    expect(similarProblems("two-sum", {})!.easier).toBeNull();
    expect(similarProblems("median-of-two-sorted-arrays", {})!.harder).toBeNull();
  });

  it("skips solved problems", () => {
    const first = similarProblems("3sum", {})!;
    const next = similarProblems("3sum", { [first.same!.slug]: true })!;
    expect(next.same?.slug).not.toBe(first.same!.slug);
  });

  it("returns null for custom or unknown slugs", () => {
    expect(similarProblems("my-custom-problem", {})).toBeNull();
  });

  it("never repeats a problem or the current one, and is deterministic", () => {
    for (const slug of slugs) {
      const r = similarProblems(slug, {})!;
      const picked = [r.easier, r.same, r.harder].filter(Boolean).map((p) => p!.slug);
      expect(new Set(picked).size, slug).toBe(picked.length);
      expect(picked, slug).not.toContain(slug);
      const level = bySlug.get(slug)!.difficulty;
      if (r.same) expect(r.same.difficulty).toBe(level);
      expect(similarProblems(slug, {})).toEqual(r);
    }
  });
});

describe("similarGroups", () => {
  it("puts the picks first, then everything else with the technique", () => {
    const { technique } = similarGroups({ slug: "3sum" }, {});
    const r = similarProblems("3sum", {})!;
    expect(technique!.name).toBe(SKILLS["two-pointers-opposite"]);
    expect(technique!.rows.slice(0, 3).map((row) => [row.pick, row.problem.slug])).toEqual([
      ["Warm up", r.easier!.slug], ["Same level", r.same!.slug], ["Stretch", r.harder!.slug],
    ]);
    const all = Object.keys(PROBLEM_SKILLS).filter((s) => s !== "3sum" && PROBLEM_SKILLS[s].includes("two-pointers-opposite"));
    expect(technique!.rows.map((row) => row.problem.slug).sort()).toEqual(all.sort());
  });

  it("starts the topic with the same difficulty and drops solved ones to the end", () => {
    const first = similarGroups({ slug: "reorder-list" }, {}).topic!;
    expect(first.name).toBe("Linked List");
    expect(first.solved).toBe(0);
    const levels = first.rows.map((row) => row.problem.difficulty);
    expect(levels[0]).toBe("Medium");
    expect(levels.lastIndexOf("Medium")).toBeLessThan(levels.indexOf("Easy"));
    const done = first.rows[0].problem.slug;
    const next = similarGroups({ slug: "reorder-list" }, { [done]: true }).topic!;
    expect(next.solved).toBe(1);
    expect(next.rows[next.rows.length - 1]).toMatchObject({ solved: true, problem: { slug: done } });
  });

  it("uses the topic the problem was opened from", () => {
    const real = TAXONOMY_PROBLEMS.filter((p) => !["extra", "advanced"].includes(p.topicId));
    const twice = real.filter((p) => real.filter((q) => q.slug === p.slug).length > 1);
    expect(twice.length).toBeGreaterThan(1);
    for (const t of twice) expect(similarGroups({ slug: t.slug, topicId: t.topicId }, {}).topic?.rows[0].problem.topicId).toBe(t.topicId);
    // Opened from the Extra bucket, it still shows its real topic.
    expect(similarGroups({ slug: twice[0].slug, topicId: "extra" }, {}).topic?.name).toBeTruthy();
  });

  it("matches an added problem by its narrowest topic", () => {
    const tagged = (tags: string[], difficulty?: string) => similarGroups({ slug: "custom-1", topicId: "custom", tags, difficulty }, {});
    expect(tagged(["Array", "Dynamic Programming"]).topic!.name).toBe("Dynamic Programming");
    expect(tagged(["Array", "Hash Table"]).topic!.name).toBe("Arrays");
    expect(tagged(["Heap (Priority Queue)"]).topic!.name).toBe("Heap / Priority Queue");
    expect(tagged(["Linked list"], "Hard").topic!.rows[0].problem.difficulty).toBe("Hard");
    expect(tagged(["Linked list"], "Unknown").topic!.rows[0].problem.difficulty).toBe("Medium");
    expect(tagged(["Array"]).technique).toBeNull();
    expect(tagged(["Something else"])).toEqual({ technique: null, topic: null });
  });

  it("gives every catalog problem something, with no repeats and rows that open", () => {
    const opens = new Set(TAXONOMY_PROBLEMS.map((p) => `${p.topicId}/${p.slug}`));
    for (const slug of slugs) {
      const { technique, topic } = similarGroups({ slug }, {});
      const rows = [...(technique?.rows ?? []), ...(topic?.rows ?? [])];
      const seen = rows.map((row) => row.problem.slug);
      expect(technique!.rows.length, slug).toBeGreaterThan(2);
      expect(new Set(seen).size, slug).toBe(seen.length);
      expect(seen, slug).not.toContain(slug);
      expect(["Extra", "Advanced"]).not.toContain(topic?.name);
      for (const { problem } of rows) expect(opens.has(`${problem.topicId}/${problem.slug}`)).toBe(true);
    }
  });
});
