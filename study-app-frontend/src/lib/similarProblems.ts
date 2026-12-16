// Picks up to three related catalog problems for KojoCode's "Similar" tab: an easier
// warm up, one at the same level and a harder stretch, all practising the current
// problem's primary skill. Pure and deterministic. Spec:
// .claude/plans/specs/spec-kojocode-similar-problems.md.

import { PROBLEM_SKILLS, type SkillId } from "../data/lcSkills";
import { TAXONOMY_PROBLEMS, type TaxonomyDifficulty, type TaxonomyProblem } from "../data/leetcodeTaxonomy";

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
