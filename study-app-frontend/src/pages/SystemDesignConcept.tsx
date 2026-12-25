import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";

import { Button } from "../components/Button";
import { InlineLoading } from "../components/Loaders";
import { MarkdownContent } from "../components/MarkdownContent";
import { NotesPlayer, type SpokenBlock } from "../components/NotesPlayer";
import { SdPageHeader } from "../components/SdPageHeader";
import { SdDesignPanel } from "../components/SdDesignPanel";
import { SdFlagModal } from "../components/SdFlagModal";
import { SkeletonText } from "../components/Skeletons";
import { speechCapability } from "../components/episodeSpeech";
import { useConcept } from "../data/systemDesign/useConcept";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "../icons";
import {
  getSystemDesignProgress,
  gradeSystemDesignQuiz,
  markSystemDesignSubModule,
  scopeKey,
} from "../lib/api";
import { useSettings } from "../lib/useSettings";
import type {
  SystemDesignClientSubModule,
  SystemDesignProgressEntry,
  SystemDesignQuizResult,
  SystemDesignSubModule,
} from "../lib/types";
import "../styles/components/sd-topic.css";
import { splitLessonBlocks } from "./LearningModuleLesson";
import {
  SD_EMPTY_PROGRESS,
  designLabel,
  doneCount,
  isSubModuleDone,
  nextSubModule,
  partPath,
  subModulesOf,
} from "./SystemDesign";

/** Written answers this short are not an attempt at the question. */
const MIN_FRQ_CHARS = 40;

/**
 * Notes are authored as standalone articles, so they open with their own title.
 * The page already shows that title in its header, so the first heading is
 * dropped rather than printed twice.
 */
export function stripLeadingHeading(markdown: string): string {
  return markdown.replace(/^\s*#\s+[^\n]*\n+/, "");
}

type QuizDraft = { mcq: Record<string, number>; frq: Record<string, string> };

function quizDraftKey(conceptId: string): string {
  return scopeKey(`nosey_sd_quiz_${conceptId}`);
}

/** Five written answers are too much to lose to a refresh. */
function readQuizDraft(conceptId: string | undefined): QuizDraft {
  try {
    const saved = conceptId ? JSON.parse(localStorage.getItem(quizDraftKey(conceptId)) ?? "null") : null;
    if (saved && typeof saved === "object") return { mcq: saved.mcq ?? {}, frq: saved.frq ?? {} };
  } catch {
    // Unreadable or blocked storage: start with an empty quiz.
  }
  return { mcq: {}, frq: {} };
}

/** Keyed by topic, so following a link to another one never carries answers over. */
export default function SystemDesignConcept() {
  const { conceptId } = useParams<{ conceptId: string }>();
  return <ConceptPage key={conceptId} />;
}

function ConceptPage() {
  const { conceptId } = useParams<{ conceptId: string }>();
  const { betaMode } = useSettings();
  const { concept, loading: conceptLoading } = useConcept(conceptId);

  const [entry, setEntry] = useState<SystemDesignProgressEntry>(SD_EMPTY_PROGRESS);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<SystemDesignClientSubModule | null>(null);

  const [flagOpen, setFlagOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const requestedPart = searchParams.get("part");
  const panelsRef = useRef<HTMLDivElement | null>(null);
  const stepsRef = useRef<HTMLElement | null>(null);

  const [quizDraft] = useState(() => readQuizDraft(conceptId));
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>(quizDraft.mcq);
  const [frqAnswers, setFrqAnswers] = useState<Record<string, string>>(quizDraft.frq);
  const [quizOpen, setQuizOpen] = useState(
    () => Object.keys(quizDraft.mcq).length > 0 || Object.values(quizDraft.frq).some((answer) => answer.trim()),
  );
  const [grading, setGrading] = useState(false);
  const [quizValidation, setQuizValidation] = useState<string | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizResult, setQuizResult] = useState<SystemDesignQuizResult | null>(null);

  /** The choices the last graded attempt was made with. */
  const [gradedMcq, setGradedMcq] = useState<Record<string, number> | null>(null);

  const refreshProgress = useCallback(async () => {
    if (!conceptId) return;
    try {
      const result = await getSystemDesignProgress();
      setEntry(result.concepts?.[conceptId] ?? SD_EMPTY_PROGRESS);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load your progress.");
    }
  }, [conceptId]);

  useEffect(() => {
    if (!concept || !betaMode) return;
    void refreshProgress();
  }, [betaMode, concept, refreshProgress]);

  useEffect(() => {
    if (!conceptId) return;
    try {
      if (Object.keys(mcqAnswers).length || Object.keys(frqAnswers).length) {
        localStorage.setItem(quizDraftKey(conceptId), JSON.stringify({ mcq: mcqAnswers, frq: frqAnswers }));
      }
    } catch {
      // Storage full or blocked: the draft simply is not kept.
    }
  }, [conceptId, mcqAnswers, frqAnswers]);

  const activePart: SystemDesignSubModule =
    (concept && subModulesOf(concept).find((subModule) => subModule.key === requestedPart)?.key) || "notes";

  // A new part starts at its top, without hiding the step bar.
  useEffect(() => {
    const panels = panelsRef.current;
    if (panels && panels.getBoundingClientRect().top < 0) panels.scrollIntoView({ block: "start" });
    // On a phone the strip scrolls sideways: keep the current step in it.
    const strip = stepsRef.current;
    const current = strip?.querySelector<HTMLElement>('[aria-current="step"]');
    if (strip && current) {
      strip.scrollLeft = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
    }
  }, [activePart]);

  const speech = useMemo(() => speechCapability(), []);
  const notesBlocks = useMemo(
    () => (concept ? splitLessonBlocks(stripLeadingHeading(concept.notes)) : []),
    [concept],
  );
  const [spokenBlock, setSpokenBlock] = useState<SpokenBlock | null>(null);

  const mark = useCallback(
    async (subModule: SystemDesignClientSubModule, done: boolean) => {
      if (!concept) return;
      setSaving(subModule);
      setError(null);
      // Optimistic: the checkmark is the whole point of the interaction, and a
      // failure puts it back and says why.
      const previous = entry;
      setEntry({ ...entry, [`${subModule}Done`]: done });
      try {
        await markSystemDesignSubModule(concept.id, subModule, done);
        await refreshProgress();
      } catch (err: unknown) {
        setEntry(previous);
        setError(err instanceof Error ? err.message : "Could not save that change.");
      } finally {
        setSaving(null);
      }
    },
    [concept, entry, refreshProgress],
  );

  const submitQuiz = useCallback(async () => {
    if (!concept) return;
    const unanswered = concept.quiz.mcq.filter((question) => mcqAnswers[question.id] === undefined);
    const tooShort = concept.quiz.frq.filter(
      (question) => (frqAnswers[question.id] ?? "").trim().length < MIN_FRQ_CHARS,
    );
    if (unanswered.length || tooShort.length) {
      setQuizValidation(
        [
          unanswered.length
            ? `Answer all ${concept.quiz.mcq.length} multiple choice questions.`
            : "",
          tooShort.length
            ? `${tooShort.length} written answer${tooShort.length === 1 ? "" : "s"} still need at least ${MIN_FRQ_CHARS} characters.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      return;
    }

    setQuizValidation(null);
    setQuizError(null);
    setQuizResult(null);
    setGrading(true);
    try {
      const result = await gradeSystemDesignQuiz(concept.id, {
        notes: concept.notes,
        mcq: concept.quiz.mcq.map((question) => ({
          id: question.id,
          chosenIndex: mcqAnswers[question.id],
          correctIndex: question.correctIndex,
        })),
        frq: concept.quiz.frq.map((question) => ({
          id: question.id,
          prompt: question.prompt,
          rubric: question.rubric,
          answer: frqAnswers[question.id] ?? "",
        })),
      });
      setQuizResult(result);
      setGradedMcq({ ...mcqAnswers });
      if (result.passed) {
        try {
          localStorage.removeItem(quizDraftKey(concept.id));
        } catch {
          // Nothing to clear when storage is blocked.
        }
      }
      // The server already flipped quiz_done when the attempt passed, so the
      // chips come from a refetch rather than from guessing here.
      await refreshProgress();
    } catch (err: unknown) {
      setQuizError(
        err instanceof Error
          ? err.message
          : "Grading is temporarily unavailable, try again shortly.",
      );
    } finally {
      setGrading(false);
    }
  }, [concept, frqAnswers, mcqAnswers, refreshProgress]);

  if (!betaMode) return <Navigate to="/leetcode" replace />;
  if (conceptLoading) {
    return (
      <div className="page page-narrow sd-page">
        <SkeletonText lines={8} label="Loading this topic" />
      </div>
    );
  }
  if (!concept) return <Navigate to="/system-design" replace />;

  const subModules = subModulesOf(concept);
  const complete = doneCount(entry, subModules) === subModules.length;
  const activeIndex = subModules.findIndex((subModule) => subModule.key === activePart);
  const previousPart = subModules[activeIndex - 1] ?? null;
  // After the last part, go back for whatever was skipped.
  const nextPart = subModules[activeIndex + 1] ?? nextSubModule(entry, concept);
  const forward = nextPart && nextPart.key !== activePart ? nextPart : null;
  const activeDone = isSubModuleDone(entry, activePart);
  const docked = speech.usable && activePart === "notes";

  return (
    <div className={`page page-narrow sd-page sd-topic${docked ? " lm-lesson-page is-docked" : ""}`}>
      <SdPageHeader to="/system-design" backLabel="Back to all concepts" title={concept.title}>
        <h1>{concept.title}</h1>
        <p className="muted sd-lede">{concept.blurb}</p>
      </SdPageHeader>

      <nav className="sd-steps" aria-label="Parts of this topic" ref={stepsRef}>
        {subModules.map((subModule) => {
          const Icon = subModule.icon;
          const isDone = isSubModuleDone(entry, subModule.key);
          const isActive = subModule.key === activePart;
          return (
            <Link
              key={subModule.key}
              to={partPath(concept.id, subModule.key)}
              replace
              className={`sd-step${isDone ? " is-done" : ""}${isActive ? " is-active" : ""}`}
              aria-current={isActive ? "step" : undefined}
              data-testid={`sd-chip-${subModule.key}`}
              data-sub-module={subModule.key}
              data-done={isDone ? "true" : "false"}
            >
              {isDone ? <CheckIcon size={16} /> : <Icon size={16} />}
              {subModule.label}
              {isDone ? <span className="sr-only">, done</span> : null}
            </Link>
          );
        })}
        <span className="sd-steps-count">
          {doneCount(entry, subModules)} of {subModules.length} done
        </span>
      </nav>

      {complete ? (
        <div className="sd-banner sd-banner--done" data-testid="sd-concept-complete" role="status">
          Every part is done. {concept.title} is complete.
        </div>
      ) : null}

      {error ? (
        <div className="sd-banner sd-banner--warn" role="status">
          {error}
        </div>
      ) : null}

      <div className="sd-panels" ref={panelsRef}>
      <section className="sd-panel" id="sd-panel-notes" hidden={activePart !== "notes"}>
        <header className="sd-panel-head">
          <h2>Notes</h2>
          {speech.usable ? null : (
            <span className="small muted">{speech.reason ?? "Read-aloud is unavailable in this browser."}</span>
          )}
        </header>

        <div className="sd-notes">
          {notesBlocks.map((block, index) => (
            <div
              key={index}
              id={`sd-notes-block-${index}`}
              className={`lm-lesson-block${
                spokenBlock?.index === index ? (spokenBlock.playing ? " is-speaking" : " is-cursor") : ""
              }`}
            >
              <MarkdownContent content={block} enableCodeCopy />
            </div>
          ))}
        </div>

        <div className="sd-panel-foot">
          {entry.notesDone ? (
            <>
              <span className="sd-done-flag">
                <CheckIcon size={16} />
                Marked as read
              </span>
              <button
                type="button"
                className="sd-audio-btn"
                onClick={() => void mark("notes", false)}
                disabled={saving === "notes"}
              >
                Undo
              </button>
            </>
          ) : (
            <button
              type="button"
              className="button button-primary"
              onClick={() => void mark("notes", true)}
              disabled={saving === "notes"}
            >
              Mark as read
            </button>
          )}
        </div>
      </section>

      {docked ? (
        <NotesPlayer
          key={concept.id}
          blocks={notesBlocks}
          blockIdPrefix="sd-notes-block-"
          onBlockChange={setSpokenBlock}
        />
      ) : null}

      <section className="sd-panel" id="sd-panel-video" hidden={activePart !== "video"}>
        <header className="sd-panel-head">
          <h2>Video</h2>
        </header>
        {concept.video && !concept.video.youtubeId && concept.video.url ? (
          <p>
            <a href={concept.video.url} target="_blank" rel="noopener noreferrer">
              {concept.video.title}
            </a>
          </p>
        ) : concept.video?.youtubeId ? (
          // Mounted only while shown, so a playing video stops when you move on.
          activePart === "video" ? (
          <div className="sd-video">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${concept.video.youtubeId}`}
              title={concept.video.title}
              allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture"
              allowFullScreen
            />
          </div>
          ) : null
        ) : (
          <p className="muted">
            No video is bundled with this concept yet. Watch one you trust elsewhere, then tick the
            box to record it.
          </p>
        )}
        <label className="sd-checkbox">
          <input
            type="checkbox"
            className="checkbox-input"
            checked={entry.videoDone}
            disabled={saving === "video"}
            onChange={(event) => void mark("video", event.target.checked)}
          />
          I watched this
        </label>
      </section>

      {concept.visualizer ? (
        <section className="sd-panel" id="sd-panel-visualizer" hidden={activePart !== "visualizer"}>
          <header className="sd-panel-head">
            <h2>Visualizer</h2>
            {entry.visualizerDone ? (
              <span className="sd-done-flag">
                <CheckIcon size={16} />
                Passed
              </span>
            ) : null}
          </header>
          <p className="sd-exercise-title">{concept.visualizer.title}</p>
          <p className="muted small">
            Build it from scratch and watch your own instrumentation replay on the timeline.
          </p>
          <Link
            to={`/system-design/${concept.id}/visualizer`}
            className="button button-primary sd-panel-cta"
            data-testid="sd-open-visualizer"
          >
            {entry.visualizerDone ? "Open again" : "Open"}
          </Link>
        </section>

      ) : null}

      {concept.project ? (
        <section className="sd-panel" id="sd-panel-project" hidden={activePart !== "project"}>
          <header className="sd-panel-head">
            <h2>Project</h2>
            {entry.projectDone ? (
              <span className="sd-done-flag">
                <CheckIcon size={16} />
                Passed
              </span>
            ) : null}
          </header>
          <p className="sd-exercise-title">{concept.project.title}</p>
          <p className="muted small">
            A longer build against a provided backing store, with a real test suite.
          </p>
          <Link
            to={`/system-design/${concept.id}/project`}
            className="button button-primary sd-panel-cta"
            data-testid="sd-open-project"
          >
            {entry.projectDone ? "Open again" : "Open"}
          </Link>
        </section>
      ) : null}

      {concept.design ? (
        <section className="sd-panel" id="sd-panel-design" hidden={activePart !== "design"}>
          <header className="sd-panel-head">
            <h2>{designLabel(concept)}</h2>
            {entry.designDone ? (
              <span className="sd-done-flag">
                <CheckIcon size={16} />
                Passed
              </span>
            ) : null}
          </header>
          <SdDesignPanel
            conceptId={concept.id}
            design={concept.design}
            done={entry.designDone}
            onGraded={() => void refreshProgress()}
          />
        </section>
      ) : null}

      <section className="sd-panel" id="sd-panel-quiz" hidden={activePart !== "quiz"}>
        <header className="sd-panel-head">
          <h2>Quiz</h2>
          <div className="sd-panel-head-meta">
            {entry.quizDone ? (
              <span className="sd-done-flag">
                <CheckIcon size={16} />
                Passed
              </span>
            ) : null}
            {entry.quizBestScore !== null ? (
              <span className="pill">Best {entry.quizBestScore}%</span>
            ) : null}
          </div>
        </header>

        {!quizOpen ? (
          <>
            <p className="muted small">
              {concept.quiz.mcq.length} multiple choice questions, then {concept.quiz.frq.length}{" "}
              written answers graded against these notes. You need 80% on the multiple choice and
              60% on the written answers to pass.
            </p>
            <button
              type="button"
              className="button button-primary sd-panel-cta"
              data-testid="sd-start-quiz"
              onClick={() => setQuizOpen(true)}
            >
              {entry.quizDone ? "Take it again" : "Start quiz"}
            </button>
          </>
        ) : (
          <div className="sd-quiz" data-testid="sd-quiz">
            <h3 className="sd-quiz-section">
              Multiple choice
              <span className="muted small"> ({concept.quiz.mcq.length} questions)</span>
            </h3>
            <ol className="sd-quiz-list">
              {concept.quiz.mcq.map((question, questionIndex) => (
                <li key={question.id} className="sd-quiz-question">
                  <p className="sd-quiz-prompt">
                    <span className="sd-quiz-number">{questionIndex + 1}</span>
                    {question.prompt}
                  </p>
                  {/* Only the choice made is marked, so a retry is still a retry. */}
                  {gradedMcq?.[question.id] !== undefined &&
                  gradedMcq[question.id] === mcqAnswers[question.id] ? (
                    <p
                      className={`sd-quiz-mark${gradedMcq[question.id] === question.correctIndex ? " is-right" : ""}`}
                      data-testid={`sd-mcq-mark-${question.id}`}
                    >
                      {gradedMcq[question.id] === question.correctIndex ? "Right" : "Wrong, try another"}
                    </p>
                  ) : null}
                  <ul className="sd-quiz-options">
                    {question.options.map((option, index) => (
                      <li key={option}>
                        <label
                          className={`sd-quiz-option${mcqAnswers[question.id] === index ? " is-chosen" : ""}`}
                        >
                          <input
                            type="radio"
                            name={question.id}
                            data-testid={`sd-mcq-${question.id}-${index}`}
                            checked={mcqAnswers[question.id] === index}
                            onChange={() =>
                              setMcqAnswers((previous) => ({ ...previous, [question.id]: index }))
                            }
                          />
                          {option}
                        </label>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>

            <h3 className="sd-quiz-section">
              Written answers
              <span className="muted small"> ({concept.quiz.frq.length} questions)</span>
            </h3>
            <ol className="sd-quiz-list">
              {concept.quiz.frq.map((question, questionIndex) => {
                const answer = frqAnswers[question.id] ?? "";
                const length = answer.trim().length;
                const short = length < MIN_FRQ_CHARS;
                return (
                  <li key={question.id} className="sd-quiz-question">
                    <p className="sd-quiz-prompt">
                      <span className="sd-quiz-number">{questionIndex + 1}</span>
                      {question.prompt}
                    </p>
                    <textarea
                      className="sd-quiz-textarea"
                      rows={5}
                      placeholder="Answer in a few sentences."
                      data-testid={`sd-frq-${question.id}`}
                      value={answer}
                      onChange={(event) =>
                        setFrqAnswers((previous) => ({
                          ...previous,
                          [question.id]: event.target.value,
                        }))
                      }
                    />
                    {/* Silent on an untouched box: five "40 more characters
                        needed" lines on arrival read as five errors. */}
                    {length > 0 ? (
                      <span className={`sd-quiz-counter${short ? "" : " is-met"}`}>
                        {short ? `${MIN_FRQ_CHARS - length} more characters needed` : "Long enough"}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ol>

            {quizValidation ? (
              <div
                className="sd-banner sd-banner--warn"
                data-testid="sd-quiz-validation"
                role="status"
              >
                {quizValidation}
              </div>
            ) : null}

            {quizError ? (
              <div className="sd-banner sd-banner--warn" data-testid="sd-quiz-error" role="status">
                {quizError} Your answers are still here, so you can submit again.
              </div>
            ) : null}

            {grading ? (
              <div className="sd-quiz-grading" data-testid="sd-quiz-grading" role="status">
                <InlineLoading
                  label={`Kojo is reading your ${concept.quiz.frq.length} written answers, usually five to fifteen seconds`}
                />
              </div>
            ) : null}

            <div className="button-row sd-quiz-actions">
              <button
                type="button"
                className="button button-primary"
                data-testid="sd-quiz-submit"
                onClick={() => void submitQuiz()}
                disabled={grading}
              >
                Submit quiz
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setQuizOpen(false);
                  setQuizValidation(null);
                  setQuizError(null);
                }}
                disabled={grading}
              >
                Close quiz
              </button>
            </div>

            {quizResult ? (
              <div className="sd-quiz-result" data-testid="sd-quiz-result">
                <div className="sd-quiz-scores">
                  <span className="pill">Multiple choice {quizResult.mcqScore}%</span>
                  <span className="pill">Written {quizResult.frqScore}%</span>
                  <span className="pill">Total {quizResult.totalScore}%</span>
                </div>

                {quizResult.graderDegraded ? (
                  <div
                    className="sd-banner sd-banner--warn"
                    data-testid="sd-quiz-degraded"
                    role="status"
                  >
                    The grader could not read your answers this time. This is not a fail, submit
                    again in a moment.
                  </div>
                ) : quizResult.passed ? (
                  <div
                    className="sd-banner sd-banner--done"
                    data-testid="sd-quiz-passed"
                    role="status"
                  >
                    Passed. The quiz is done.
                  </div>
                ) : (
                  <div
                    className="sd-banner sd-banner--warn"
                    data-testid="sd-quiz-failed"
                    role="status"
                  >
                    Not passed yet. Read the feedback below and try again.
                  </div>
                )}

                {quizResult.conceptCompleted ? (
                  <div
                    className="sd-banner sd-banner--done"
                    data-testid="sd-quiz-celebration"
                    role="status"
                  >
                    That was the last part. {concept.title} is complete.
                  </div>
                ) : null}

                <ul className="sd-quiz-feedback">
                  {quizResult.frqFeedback.map((item) => {
                    const question = concept.quiz.frq.find((candidate) => candidate.id === item.id);
                    return (
                      <li
                        key={item.id}
                        className={`sd-quiz-feedback-item${item.isCorrect ? " is-pass" : " is-fail"}`}
                      >
                        <p className="sd-quiz-prompt">{question?.prompt ?? item.id}</p>
                        <MarkdownContent content={item.feedback} />
                        {item.flaggedUncertain ? (
                          <span className="small muted">The grader was unsure about this one.</span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </section>

      </div>

      <nav className="sd-step-foot" aria-label="Move between parts">
        {previousPart ? (
          <Link className="button button-secondary sd-panel-cta" to={partPath(concept.id, previousPart.key)} replace>
            <ArrowLeftIcon size={16} />
            {previousPart.label}
          </Link>
        ) : null}
        {complete && !subModules[activeIndex + 1] ? (
          <Link className="button button-primary sd-panel-cta sd-step-forward" to="/system-design">
            All topics
            <ArrowRightIcon size={16} />
          </Link>
        ) : forward ? (
          <Link
            className={`button button-${activeDone ? "primary" : "secondary"} sd-panel-cta sd-step-forward`}
            to={partPath(concept.id, forward.key)}
            data-testid="sd-next-part"
            replace
          >
            Next: {forward.label}
            <ArrowRightIcon size={16} />
          </Link>
        ) : null}
      </nav>

      <div className="sd-flag-row">
        <span>Something here look wrong?</span>
        <Button variant="ghost" onClick={() => setFlagOpen(true)} data-testid="sd-flag-open">
          Flag this
        </Button>
      </div>

      {flagOpen ? (
        <SdFlagModal
          conceptId={concept.id}
          title={concept.title}
          parts={subModules.map((subModule) => ({ key: subModule.key, label: subModule.label }))}
          onClose={() => setFlagOpen(false)}
        />
      ) : null}
    </div>
  );
}
