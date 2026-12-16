import { SKILLS } from "../data/lcSkills";
import type { TaxonomyProblem } from "../data/leetcodeTaxonomy";
import { ProblemListIcon } from "../icons";
import { similarProblems } from "../lib/similarProblems";
import { EmptyState } from "./EmptyState";
import "../styles/components/similar-problems.css";

/** KojoCode "Similar" dock tab: a warm up, one at the same level and a stretch. */
export function SimilarProblems({
  slug,
  solved,
  hasAttempted,
  onOpen,
}: {
  slug: string;
  solved: Record<string, boolean>;
  hasAttempted: boolean;
  onOpen: (categoryId: string, slug: string) => void;
}) {
  const result = similarProblems(slug, solved);
  if (!result) {
    return (
      <div className="lc-similar">
        <EmptyState icon={<ProblemListIcon size={22} />} title="Nothing to match yet" body="Similar problems are only available for built-in problems" />
      </div>
    );
  }
  const rows: [string, TaxonomyProblem | null][] = [
    ["Warm up", result.easier],
    ["Same level", result.same],
    ["Stretch", result.harder],
  ];
  const shown = rows.filter((row): row is [string, TaxonomyProblem] => row[1] !== null);
  if (!shown.length) {
    return (
      <div className="lc-similar">
        <EmptyState icon={<ProblemListIcon size={22} />} title="All caught up" body="No similar problems left to try" />
      </div>
    );
  }
  return (
    <div className="lc-similar">
      {hasAttempted ? <p className="lc-similar-skill">Practices: {SKILLS[result.skill].toLowerCase()}</p> : null}
      <ul className="lc-similar-list">
        {shown.map(([label, problem]) => (
          <li key={label}>
            <button type="button" className="lc-similar-row" onClick={() => onOpen(problem.topicId, problem.slug)}>
              <span className="lc-similar-label">{label}</span>
              <span className="lc-similar-title">{problem.title}</span>
              <span className={`lc-difficulty lc-difficulty--${problem.difficulty.toLowerCase()}`}>{problem.difficulty}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
