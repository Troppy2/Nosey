import { describe, expect, it } from "vitest";
import { PROBLEM_SKILLS, SKILLS } from "../data/lcSkills";
import { TAXONOMY_PROBLEMS } from "../data/leetcodeTaxonomy";
import { similarProblems } from "./similarProblems";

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
