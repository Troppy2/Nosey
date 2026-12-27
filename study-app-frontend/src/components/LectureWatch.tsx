import { useEffect, useState } from "react";
import { CheckIcon, ChevronLeftIcon, LectureIcon } from "../icons";
import { fetchLecture, markLectureAnswerSeen } from "../lib/api";
import { toast } from "../lib/toast";
import type { LectureResponse } from "../lib/types";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";
import { LecturePlayer } from "./LecturePlayer";
import { Skeleton, SkeletonList } from "./Skeletons";
import "../styles/components/lecture-watch.css";

/** The page for one lecture. Its link is what Nosey shares: /leetcode?lecture=<slug>. */
export const lecturePath = (slug: string) => `/leetcode?lecture=${encodeURIComponent(slug)}`;

type Props = {
  slug: string;
  categoryLabels: Map<string, string>;
  /** Problem slug to solved, the same record the rest of KojoCode uses. */
  solved: Record<string, boolean>;
  onBack: (category?: string) => void;
  /** Opens a problem in the editor; false when it isn't in the library. */
  onTryProblem: (problemSlug: string) => boolean;
};

export function LectureWatch({ slug, categoryLabels, solved, onBack, onTryProblem }: Props) {
  const [data, setData] = useState<LectureResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchLecture(slug)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        markLectureAnswerSeen({ lecture_slug: slug }).catch(() => undefined);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't open this lecture.");
      });
    return () => { cancelled = true; };
  }, [slug, attempt]);

  function tryProblem(problem: string) {
    if (!onTryProblem(problem)) toast.error("That problem isn't in your library yet");
  }

  const topic = data ? categoryLabels.get(data.category) ?? data.category : null;
  const back = (
    <Button variant="ghost" className="lec-back" onClick={() => onBack(data?.category)} icon={<ChevronLeftIcon size={18} />}>
      {topic ? `${topic} lectures` : "Lectures"}
    </Button>
  );

  if (error) {
    return (
      <div className="lec-watch">
        {back}
        <EmptyState
          icon={<LectureIcon size={28} />}
          title="Couldn't open this lecture"
          body={error}
          action={<Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="lec-watch" aria-busy="true">
        {back}
        <Skeleton width="45%" height="2.2rem" />
        <div className="lec-watch-grid">
          <Skeleton className="lec-watch-loading" width="100%" height="auto" />
          <SkeletonList rows={6} label="Loading the lecture" />
        </div>
      </div>
    );
  }

  const practice = data.practice ?? [];
  const questions = [data.problem_slug, ...practice.map((p) => p.slug)];
  const done = questions.filter((problem) => solved[problem]).length;
  return (
    <article className="lec-watch">
      {back}
      <h1>{data.title}</h1>
      <div className="lec-watch-grid">
        <LecturePlayer data={data} />
        <aside className="lec-practice" aria-label="Practice questions">
          <h2>Practice {data.title}</h2>
          <p className="lec-practice-count">{done} of {questions.length} solved</p>
          <div className="lec-worked-problem">
            <div>
              <strong>{data.problem_title}</strong>
              <span>{solved[data.problem_slug] ? "Solved. Kojo also solves it in the video" : "Kojo solves this one in the video"}</span>
            </div>
            <Button onClick={() => tryProblem(data.problem_slug)}>Try it yourself</Button>
          </div>
          {practice.length ? (
            <ul>
              {practice.map((problem) => (
                <li key={problem.slug}>
                  <button type="button" className="lec-question" onClick={() => tryProblem(problem.slug)}>
                    <span className={`lec-tick${solved[problem.slug] ? " is-solved" : ""}`}>
                      {solved[problem.slug] ? <><CheckIcon size={14} /><span className="sr-only">Solved</span></> : null}
                    </span>
                    <strong>{problem.title}</strong>
                    <span className={`lec-level lec-level--${problem.difficulty.toLowerCase()}`}>{problem.difficulty}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </aside>
      </div>
    </article>
  );
}
