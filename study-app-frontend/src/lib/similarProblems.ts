// What KojoCode's "Similar" tab shows. similarProblems picks an easier warm up, one at
// the same level and a harder stretch, all practising the current problem's primary
// skill. similarGroups builds the tab: everything sharing that skill (picks first), then
// the rest of the topic. Pure and deterministic. Spec:
// .claude/plans/specs/spec-kojocode-similar-problems.md.

import { PROBLEM_SKILLS, SKILLS, type SkillId } from "../data/lcSkills";
import { TAXONOMY_PROBLEMS, toTopicId, type TaxonomyDifficulty, type TaxonomyProblem } from "../data/leetcodeTaxonomy";

export type SimilarResult = {
  skill: SkillId;
  easier: TaxonomyProblem | null;
  same: TaxonomyProblem | null;
  harder: TaxonomyProblem | null;
};

const LEVELS: TaxonomyDifficulty[] = ["Easy", "Medium", "Hard"];

// A slug can sit under two topics in the catalog; the first row is the canonical one.
const CATALOG: TaxonomyProblem[] = [];
const BY_SLUG = new Map<string, TaxonomyProblem>();
for (const p of TAXONOMY_PROBLEMS) {
  if (BY_SLUG.has(p.slug)) continue;
  BY_SLUG.set(p.slug, p);
  CATALOG.push(p);
}

export function similarProblems(slug: string, solved: Record<string, boolean>): SimilarResult | null {
  const own = PROBLEM_SKILLS[slug];
  const current = BY_SLUG.get(slug);
  if (!own || !current) return null;
  const skill = own[0];
  const ownSkills = new Set(own.filter(Boolean));

  const candidates = CATALOG.map((p, index) => ({ p, index, tags: PROBLEM_SKILLS[p.slug] }))
    .filter(({ p, tags }) => p.slug !== slug && !solved[p.slug] && tags && tags.includes(skill))
    .map(({ p, index, tags }) => ({
      p,
      index,
      primary: tags[0] === skill ? 0 : 1,
      shared: -tags.filter((t) => t && ownSkills.has(t)).length,
      topic: p.topicId === current.topicId ? 0 : 1,
    }))
    .sort((a, b) => a.primary - b.primary || a.shared - b.shared || a.topic - b.topic || a.index - b.index);

  const used = new Set<string>();
  const level = LEVELS.indexOf(current.difficulty);
  function pick(steps: number[]): TaxonomyProblem | null {
    for (const step of steps) {
      const want = LEVELS[level + step];
      if (!want) continue;
      const hit = candidates.find((c) => c.p.difficulty === want && !used.has(c.p.slug));
      if (hit) {
        used.add(hit.p.slug);
        return hit.p;
      }
    }
    return null;
  }

  const same = pick([0]);
  const easier = pick([-1, -2]);
  const harder = pick([1, 2]);
  return { skill, easier, same, harder };
}

export type SimilarRow = { problem: TaxonomyProblem; solved: boolean; pick?: "Warm up" | "Same level" | "Stretch" };
export type SimilarGroup = { name: string; rows: SimilarRow[]; solved: number };
export type SimilarGroups = { technique: SimilarGroup | null; topic: SimilarGroup | null };

// LeetCode's tag names, for problems the user added, where they differ from our topic ids.
const TOPIC_OF_TAG: Record<string, string> = {
  array: "arrays",
  string: "strings",
  "dynamic-programming": "dp",
  "binary-tree": "tree",
  "binary-search-tree": "tree",
  "monotonic-stack": "stack",
  "graph-theory": "graph",
  "union-find": "graph",
  "topological-sort": "graph",
  "shortest-path": "graph",
};
// Nearly every problem has one of these, so a narrower tag says more about it.
const BROAD_TOPICS = new Set(["arrays", "strings", "hash-table", "math"]);
// Catalog buckets, not topics: sharing one does not make two problems alike.
const NOT_A_TOPIC = new Set(["advanced", "extra"]);
// The catalog abbreviates this one; the rest of KojoCode spells it out.
const TOPIC_NAMES: Record<string, string> = { dp: "Dynamic Programming" };

function topicFromTags(tags: string[]): string | null {
  const ids = tags
    .map(toTopicId)
    .map((id) => TOPIC_OF_TAG[id] ?? id)
    .filter((id) => !NOT_A_TOPIC.has(id) && TAXONOMY_PROBLEMS.some((p) => p.topicId === id));
  return ids.find((id) => !BROAD_TOPICS.has(id)) ?? ids[0] ?? null;
}

/** `topicId` is the topic the problem was opened from; `tags` and `difficulty` only matter
    for a problem outside the catalog. */
export function similarGroups(
  { slug, topicId, tags = [], difficulty }: { slug: string; topicId?: string; tags?: string[]; difficulty?: string },
  solved: Record<string, boolean>,
): SimilarGroups {
  const own = BY_SLUG.get(slug);
  const known = LEVELS.indexOf((own?.difficulty ?? difficulty) as TaxonomyDifficulty);
  const level = known < 0 ? LEVELS.indexOf("Medium") : known;
  const skills = (PROBLEM_SKILLS[slug] ?? []).filter(Boolean);
  const shared = (p: TaxonomyProblem) => (PROBLEM_SKILLS[p.slug] ?? []).filter((t) => t && skills.includes(t)).length;
  const distance = (p: TaxonomyProblem) => Math.abs(LEVELS.indexOf(p.difficulty) - level);

  // Left to do before done, then the closest difficulty, then the most in common.
  const toGroup = (name: string, problems: TaxonomyProblem[], picks: SimilarRow[] = []): SimilarGroup | null => {
    const picked = new Set(picks.map((row) => row.problem.slug));
    const rest = problems
      .filter((p) => !picked.has(p.slug))
      .map((problem) => ({ problem, solved: Boolean(solved[problem.slug]) }))
      .sort((a, b) =>
        Number(a.solved) - Number(b.solved)
        || distance(a.problem) - distance(b.problem)
        || shared(b.problem) - shared(a.problem));
    const rows = [...picks, ...rest];
    return rows.length ? { name, rows, solved: rest.filter((row) => row.solved).length } : null;
  };

  const trio = similarProblems(slug, solved);
  const picks: SimilarRow[] = [];
  if (trio?.easier) picks.push({ problem: trio.easier, solved: false, pick: "Warm up" });
  if (trio?.same) picks.push({ problem: trio.same, solved: false, pick: "Same level" });
  if (trio?.harder) picks.push({ problem: trio.harder, solved: false, pick: "Stretch" });
  const sameSkill = trio ? CATALOG.filter((p) => p.slug !== slug && PROBLEM_SKILLS[p.slug]?.includes(trio.skill)) : [];
  const technique = trio ? toGroup(SKILLS[trio.skill], sameSkill, picks) : null;

  // A problem can sit under two topics: the one it was opened from, else its first real one.
  const ownTopics = TAXONOMY_PROBLEMS.filter((p) => p.slug === slug && !NOT_A_TOPIC.has(p.topicId)).map((p) => p.topicId);
  const topicKey = own ? (ownTopics.find((id) => id === topicId) ?? ownTopics[0] ?? null) : topicFromTags(tags);
  const above = new Set([slug, ...sameSkill.map((p) => p.slug)]);
  const inTopic = topicKey ? TAXONOMY_PROBLEMS.filter((p) => p.topicId === topicKey && !above.has(p.slug)) : [];
  const topic = inTopic.length ? toGroup(TOPIC_NAMES[inTopic[0].topicId] ?? inTopic[0].topicLabel, inTopic) : null;

  return { technique, topic };
}
