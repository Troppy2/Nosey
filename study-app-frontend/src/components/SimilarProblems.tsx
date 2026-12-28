import { useState } from "react";
import { CheckIcon, ProblemListIcon } from "../icons";
import { similarGroups, type SimilarGroup } from "../lib/similarProblems";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";
import "../styles/components/similar-problems.css";

type Open = (categoryId: string, slug: string) => void;

const FIRST_ROWS = 5;

/** KojoCode "Similar" dock tab: problems that use the same technique, with a warm up, one
    at the same level and a stretch first, then the rest of the topic. */
export function SimilarProblems({
  slug,
  topicId,
  tags,
  difficulty,
  solved,
  hasAttempted,
  onOpen,
}: {
  slug: string;
  /** The topic it was opened from. */
  topicId?: string;
  /** Topic names and difficulty, for a problem the user added. */
  tags?: string[];
  difficulty?: string;
  solved: Record<string, boolean>;
  hasAttempted: boolean;
  onOpen: Open;
}) {
  const { technique, topic } = similarGroups({ slug, topicId, tags, difficulty }, solved);
  if (!technique && !topic) {
    return (
      <div className="lc-similar">
        <EmptyState icon={<ProblemListIcon size={22} />} title="No topic to match" body="Give this problem a topic, like Graph or Linked list, to see others like it" />
      </div>
    );
  }
  return (
    <div className="lc-similar">
      {/* The technique's name gives the approach away, so it waits for an attempt. */}
      {technique ? <Group title="Same technique" name={hasAttempted ? technique.name : "Run your code to see which one"} group={technique} onOpen={onOpen} /> : null}
      {topic ? <Group title={technique ? "More in this topic" : "Same topic"} name={topic.name} group={topic} onOpen={onOpen} /> : null}
    </div>
  );
}

function Group({ title, name, group, onOpen }: { title: string; name: string; group: SimilarGroup; onOpen: Open }) {
  const [all, setAll] = useState(false);
  const total = group.rows.length;
  // One extra row takes the same space as the button that would reveal it.
  const folds = total > FIRST_ROWS + 1;
  const rows = all || !folds ? group.rows : group.rows.slice(0, FIRST_ROWS);
  return (
    <section className="lc-similar-group" aria-label={title}>
      <header className="lc-similar-head">
        <h3>{title}</h3>
        <span>{group.solved} of {total} solved</span>
        <p>{name}</p>
      </header>
      <ul className="lc-similar-list">
        {rows.map(({ problem, solved, pick }) => (
          <li key={problem.slug}>
            <button type="button" className={`lc-similar-row${solved ? " lc-similar-row--solved" : ""}`} onClick={() => onOpen(problem.topicId, problem.slug)}>
              <span className="lc-similar-title">{problem.title}</span>
              {pick ? <span className="lc-similar-note">{pick}</span> : null}
              {solved ? <span className="lc-similar-note lc-similar-note--solved"><CheckIcon size={14} /> Solved</span> : null}
              <span className={`lc-difficulty lc-difficulty--${problem.difficulty.toLowerCase()}`}>{problem.difficulty}</span>
            </button>
          </li>
        ))}
      </ul>
      {folds ? (
        <Button variant="ghost" className="lc-similar-more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${total}`}
        </Button>
      ) : null}
    </section>
  );
}
