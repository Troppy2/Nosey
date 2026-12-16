import { AlertTriangle, Atom, Loader2, Target } from "lucide-react";
import { ArrowLeftIcon, BrainIcon, CheckCircleIcon, ChevronDownIcon, CloseIcon, CrossCircleIcon, InfoIcon, PencilIcon, RetryIcon, SparklesIcon } from "../icons";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { EmptyState } from "../components/EmptyState";
import { FeatureSurvey } from "../components/FeatureSurvey";
import { GradeFeedback, gradeState } from "../components/GradeFeedback";
import { RemakePanel } from "../components/RemakePanel";
import { Dropdown } from "../components/Dropdown";
import { TextInput } from "../components/Field";
import { LoadingNotice } from "../components/Loaders";
import { MarkdownContent } from "../components/MarkdownContent";
import {
  exportScratchPadPng,
  isScratchPadEmpty,
  parseScratchPadJson,
  ScratchPadTrigger,
  type PaperStyle,
  type ScratchPadData,
} from "../components/ScratchPad";
import { SelectionKojoAssistant } from "../components/SelectionKojoAssistant";
import { SkeletonScoreSummary } from "../components/Skeletons";
import {
  createTest,
  fetchAttemptDetail,
  fetchFolder,
  fetchReviewSummary,
  fetchTest,
  isGuestSession,
  redoAnswer,
  scopeKey,
  skipUnreadableAnswers,
} from "../lib/api";
import { CODING_LANGUAGES, formatCodingProblem } from "../lib/codingProblemFormat";
import { isReadFromDrawing } from "../lib/drawnAnswer";
import { scoreTone } from "../lib/format";
import { useSettings } from "../lib/useSettings";
import type { AnswerResult, AttemptDetail, RedoAnswerResponse, RemakeResponse } from "../lib/types";
import "../styles/components/regraded-pill.css";

type MissedTopicCount = { topic: string; missed: number; total: number };

// Tagged topics with at least one graded miss, most missed first. Held
// (needs_input) answers are not graded yet, so they are left out.
function summarizeMissedTopics(answers: AnswerResult[]): MissedTopicCount[] {
  const byKey = new Map<string, MissedTopicCount>();
  for (const answer of answers) {
    if (!answer.topic || answer.ocr_status === "needs_input") continue;
    const key = answer.topic.toLowerCase();
    const entry = byKey.get(key) ?? { topic: answer.topic, missed: 0, total: 0 };
    entry.total += 1;
    if (!answer.is_correct) entry.missed += 1;
    byKey.set(key, entry);
  }
  return [...byKey.values()]
    .filter((t) => t.missed > 0)
    .sort((a, b) => b.missed - a.missed || b.missed / b.total - a.missed / a.total || a.topic.localeCompare(b.topic));
}

export default function Results() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState<AttemptDetail | null>(null);
  const [folderName, setFolderName] = useState("Selected text");
  const [error, setError] = useState<string | null>(null);

  // Targeted practice modal state
  const [showTargetedModal, setShowTargetedModal] = useState(false);

  useEffect(() => {
    if (!showTargetedModal) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setShowTargetedModal(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showTargetedModal]);
  const [targetedTitle, setTargetedTitle] = useState("");
  const [targetedTestType, setTargetedTestType] = useState("mixed");
  const [targetedCountMcq, setTargetedCountMcq] = useState(5);
  const [targetedCountFrq, setTargetedCountFrq] = useState(3);
  const [targetedDifficulty, setTargetedDifficulty] = useState("mixed");
  // Math/coding mode for the targeted test; defaults to the original test's.
  const [targetedMode, setTargetedMode] = useState<"general" | "math" | "coding">("general");
  const [targetedLanguage, setTargetedLanguage] = useState("Python");
  // Beta: some written questions become multi-part problems.
  const [targetedMultiPart, setTargetedMultiPart] = useState(false);
  const { betaMode } = useSettings();
  const canMultiPart = betaMode && targetedMode !== "coding" && targetedTestType !== "MCQ_only";
  const [isCreatingTargeted, setIsCreatingTargeted] = useState(false);
  const [targetedError, setTargetedError] = useState<string | null>(null);
  const [reviewSummary, setReviewSummary] = useState<string | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [skippingAll, setSkippingAll] = useState(false);
  const [skipAllError, setSkipAllError] = useState<string | null>(null);

  useEffect(() => {
    async function loadAttempt() {
      if (!attemptId) {
        setError("No attempt id provided.");
        return;
      }

      const numericAttemptId = Number(attemptId);
      const stored = sessionStorage.getItem(`nosey_attempt_${attemptId}`);
      const fallbackAttempt = stored ? (JSON.parse(stored) as AttemptDetail) : null;

      try {
        const detail = await fetchAttemptDetail(numericAttemptId);
        setAttempt(detail);

        if (detail.folder_id) {
          fetchFolder(detail.folder_id)
            .then((folder) => setFolderName(folder.name))
            .catch(() => {
              setFolderName(detail.test_title || "Selected text");
            });
        } else {
          setFolderName(detail.test_title || "Selected text");
        }
        setError(null);
      } catch {
        if (fallbackAttempt) {
          setAttempt(fallbackAttempt);
          setFolderName(fallbackAttempt.test_title || "Selected text");
          setError(null);
          return;
        }
        setError("Unable to load this attempt.");
      }
    }

    loadAttempt();
  }, [attemptId]);

  if (error && !attempt) {
    return (
      <div className="page page-narrow">
        <EmptyState
          icon={<BrainIcon />}
          title="No saved attempt"
          body={error}
          action={
            <Link to="/create-test">
              <Button>Make a Test</Button>
            </Link>
          }
        />
      </div>
    );
  }

  // Results land straight from the grading overlay, so the page skeleton is
  // shaped like what arrives: the green score hero, the stat row, the answers.
  if (!attempt) {
    return (
      <div className="page page-narrow">
        <SkeletonScoreSummary />
      </div>
    );
  }

  const tone = scoreTone(attempt.score);
  const remadeCount = attempt.answers.filter((answer) => answer.remake_status === "credited").length;
  // A held answer (GH #149) is not graded yet, so it is not "missed".
  const held = attempt.answers.filter((answer) => answer.ocr_status === "needs_input");
  const missed = attempt.answers.filter((answer) => !answer.is_correct && answer.ocr_status !== "needs_input");
  const hasMath = attempt.answers.some((a) => a.is_math);
  // Topic tags (folder stats): computed here, not read from
  // attempt.missed_topics, so a redo / skip updates them in place.
  const missedTopics = summarizeMissedTopics(attempt.answers);

  // Merge a redo / skip response into the attempt in place: the score and the
  // regraded answers change, everything else stays.
  function applyRegrade(response: RedoAnswerResponse) {
    setAttempt((prev) => {
      if (!prev) return prev;
      const byId = new Map(response.answers.map((answer) => [answer.question_id, answer]));
      return {
        ...prev,
        score: response.score,
        correct_count: response.correct_count,
        total: response.total,
        is_provisional: response.is_provisional,
        answers: prev.answers.map((answer) => byId.get(answer.question_id) ?? answer),
      };
    });
    // The study notes were written from the old set of missed answers.
    setReviewSummary(null);
  }

  // A remake, appeal or "Show answer": one answer and the remake score change.
  function applyRemake(response: RemakeResponse) {
    setAttempt((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        remake_score: response.remake_score ?? null,
        answers: prev.answers.map((answer) =>
          answer.question_id === response.answer.question_id ? response.answer : answer,
        ),
      };
    });
  }

  async function handleSkipAll() {
    if (!attempt) return;
    setSkippingAll(true);
    setSkipAllError(null);
    try {
      applyRegrade(await skipUnreadableAnswers(Number(attempt.id)));
    } catch (err) {
      setSkipAllError(err instanceof Error ? err.message : "Could not skip those answers.");
    } finally {
      setSkippingAll(false);
    }
  }

  async function handleGenerateReview() {
    if (!attemptId) return;
    setLoadingReview(true);
    setReviewError(null);
    try {
      const result = await fetchReviewSummary(Number(attemptId));
      setReviewSummary(result.summary);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : "Unable to generate study notes.");
    } finally {
      setLoadingReview(false);
    }
  }

  async function handleCreateTargetedTest() {
    if (!attempt?.folder_id) return;
    setIsCreatingTargeted(true);
    setTargetedError(null);
    try {
      const topics = (missedTopics.length
        ? missedTopics.map((t) => t.topic)
        : missed.map((a) => a.question_text ?? "").filter(Boolean)
      )
        .slice(0, 8)
        .join("; ");
      await createTest({
        folderId: attempt.folder_id,
        title: targetedTitle || `Targeted Practice, ${attempt.test_title}`,
        isMathMode: targetedMode === "math",
        isCodingMode: targetedMode === "coding",
        codingLanguage: targetedMode === "coding" ? targetedLanguage : undefined,
        testType: targetedTestType,
        files: [],
        countMcq: targetedTestType !== "FRQ_only" ? targetedCountMcq : 0,
        countFrq: targetedTestType !== "MCQ_only" ? targetedCountFrq : 0,
        multiPart: canMultiPart && targetedMultiPart ? true : undefined,
        difficulty: targetedDifficulty,
        topicFocus: topics.slice(0, 200),
        customInstructions: `Target the user's weak areas from a previous attempt. Focus questions on: ${topics}`.slice(0, 500),
      });
      setShowTargetedModal(false);
      navigate(`/folders/${attempt.folder_id}`);
    } catch (err) {
      setTargetedError(err instanceof Error ? err.message : "Failed to create test.");
      setIsCreatingTargeted(false);
    }
  }

  const content = (
    <div className="page page-narrow">
      <Link className="back-link" to={attempt.folder_id ? `/folders/${attempt.folder_id}` : "/folders"}>
        <ArrowLeftIcon size={16} />
        Folder
      </Link>
      <Card className={`score-hero score-${tone}`}>
        <span className="eyebrow">
          Attempt {attempt.attempt_number}
          {held.length > 0 ? <span className="pill score-provisional-pill">Provisional</span> : null}
        </span>
        <strong>{Math.round(attempt.score)}%</strong>
        <p>
          {attempt.correct_count} of {attempt.total} correct
          {held.length > 0 ? `, ${held.length} waiting on you` : ""}
        </p>
        {attempt.remake_score != null ? (
          <span className="score-remake-pill">
            With remakes {Math.round(attempt.remake_score)}%
            {remadeCount > 0 ? ` · ${remadeCount} remade` : ""}
          </span>
        ) : null}
      </Card>

      {held.length > 0 ? (
        <Card className="needs-input-banner">
          <PencilIcon size={20} />
          <div className="needs-input-banner-text">
            <h2>
              {held.length === 1 ? "1 answer needs" : `${held.length} answers need`} your input
            </h2>
            <p className="muted small">Kojo couldn't read your handwriting. Fix each one to get it graded.</p>
            {skipAllError ? <p className="needs-input-error small">{skipAllError}</p> : null}
          </div>
          <div className="needs-input-banner-actions">
            <Button
              onClick={() =>
                document.querySelector(".review-item.needs-input")?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
            >
              Fix them
            </Button>
            <Button variant="ghost" onClick={() => void handleSkipAll()} disabled={skippingAll}>
              {skippingAll ? "Skipping..." : "Skip all (counts as wrong)"}
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-3 result-stats">
        <Card>
          <span>Correct</span>
          <strong>{attempt.correct_count}</strong>
        </Card>
        <Card>
          <span>Needs Review</span>
          <strong>{attempt.total - attempt.correct_count}</strong>
        </Card>
        <Card>
          <span>Flagged</span>
          <strong>{attempt.answers.filter((answer) => answer.flagged_uncertain).length}</strong>
        </Card>
      </div>

      {hasMath && (
        <Card className="math-mode-notice">
          <Atom size={18} />
          STEM mode, tap any question to see the full worked solution and step-by-step breakdown.
        </Card>
      )}

      {missed.length > 0 ? (
        <Card tone="soft" className="focus-card">
          <div className="focus-card-header">
            <AlertTriangle size={22} />
            <div>
              <h2>Focus on these next</h2>
              <p className="muted">Nosey found {missed.length} answer{missed.length === 1 ? "" : "s"} that deserve another pass.</p>
            </div>
            {!reviewSummary && (
              <Button
                variant="secondary"
                icon={loadingReview ? <Loader2 size={16} className="spin" /> : <SparklesIcon size={16} />}
                onClick={() => void handleGenerateReview()}
                disabled={loadingReview}
              >
                {loadingReview ? "Generating…" : "Study notes"}
              </Button>
            )}
          </div>
          {loadingReview ? (
            <LoadingNotice
              compact
              title="Writing your study notes"
              estimate="Kojo is working through the answers you missed. About 15 seconds."
              slowNote="Still writing. A long list of missed answers takes Kojo a while to work through."
              slowAfterMs={18000}
            />
          ) : null}
          {reviewError ? (
            <p className="muted small" style={{ color: "var(--red, #e53e3e)", marginTop: 8 }}>{reviewError}</p>
          ) : null}
          {reviewSummary ? (
            <div className="focus-card-summary">
              <MarkdownContent content={reviewSummary} />
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="button-row result-actions">
        <Link to="/flashcards">
          <Button icon={<BrainIcon size={18} />}>Study Weak Topics</Button>
        </Link>
        <Link to="/create-test">
          <Button variant="secondary" icon={<RetryIcon size={18} />}>
            Try Another Test
          </Button>
        </Link>
      </div>

      {missed.length > 0 && attempt.folder_id ? (
        <>
          <div className="targeted-practice-section">
            <div className="section-title">
              <h2>Missed Topics</h2>
              <Button
                icon={<Target size={16} />}
                onClick={() => {
                  setTargetedTitle(`Targeted Practice, ${attempt.test_title}`);
                  setShowTargetedModal(true);
                  // Start from the original test's mode; the picker can change it.
                  fetchTest(attempt.test_id)
                    .then((t) => {
                      setTargetedMode(t.is_coding_mode ? "coding" : t.is_math_mode ? "math" : "general");
                      if (t.coding_language) setTargetedLanguage(t.coding_language);
                    })
                    .catch(() => undefined);
                }}
              >
                Generate Targeted Test
              </Button>
            </div>
            {missedTopics.length > 0 ? (
              <>
                <div className="missed-topic-chips">
                  {missedTopics.map((t) => (
                    <span key={t.topic} className="missed-topic-chip">
                      <span className="missed-topic-name">{t.topic}</span>
                      <span className="missed-topic-count">
                        {t.missed}/{t.total} missed
                      </span>
                    </span>
                  ))}
                </div>
                <details className="missed-questions-details">
                  <summary>Questions you missed ({missed.length})</summary>
                  <MissedQuestionList missed={missed} />
                </details>
              </>
            ) : (
              <MissedQuestionList missed={missed} />
            )}
          </div>

          {showTargetedModal && (
            <div className="modal-backdrop" onMouseDown={() => setShowTargetedModal(false)}>
              <div
                className="modal-card targeted-modal-card tp-card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="tp-title"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <header className="tp-head">
                  <div>
                    <h2 id="tp-title">Practice what you missed</h2>
                    <p>
                      {missed.length} missed question{missed.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <button className="tp-close" onClick={() => setShowTargetedModal(false)} aria-label="Close">
                    <CloseIcon size={18} />
                  </button>
                </header>

                <div className="tp-grid">
                  <span className="tp-label" id="tp-type">Questions</span>
                  <div className="tp-field">
                    <div className="choice-grid tp-choices" role="radiogroup" aria-labelledby="tp-type">
                      {([
                        ["mixed", "Mixed"],
                        ["MCQ_only", "Multiple choice"],
                        ["FRQ_only", "Written"],
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={targetedTestType === value}
                          className={`choice ${targetedTestType === value ? "active" : ""}`}
                          onClick={() => setTargetedTestType(value)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="tp-counts">
                      {targetedTestType !== "FRQ_only" && (
                        <label className="tp-count">
                          <span>Multiple choice</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={targetedCountMcq}
                            onChange={(e) => setTargetedCountMcq(Math.max(1, Math.min(20, Number(e.target.value))))}
                          />
                        </label>
                      )}
                      {targetedTestType !== "MCQ_only" && (
                        <label className="tp-count">
                          <span>Written</span>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={targetedCountFrq}
                            onChange={(e) => setTargetedCountFrq(Math.max(1, Math.min(10, Number(e.target.value))))}
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  <span className="tp-label" id="tp-difficulty">Difficulty</span>
                  <div className="choice-grid tp-choices" role="radiogroup" aria-labelledby="tp-difficulty">
                    {([
                      ["mixed", "Mixed"],
                      ["easy", "Easy"],
                      ["medium", "Medium"],
                      ["hard", "Hard"],
                    ] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={targetedDifficulty === value}
                        className={`choice ${targetedDifficulty === value ? "active" : ""}`}
                        onClick={() => setTargetedDifficulty(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <details className="tp-more">
                  <summary>More options</summary>
                  <div className="tp-more-body">
                    <TextInput
                      label="Title"
                      value={targetedTitle}
                      onChange={(e) => setTargetedTitle(e.target.value)}
                      placeholder={`Targeted Practice, ${attempt.test_title}`}
                    />
                    <div className="tp-row">
                      <span className="tp-label" id="tp-mode">Mode</span>
                      <div className="choice-grid tp-choices" role="radiogroup" aria-labelledby="tp-mode">
                        {([
                          ["general", "General"],
                          ["math", "Math"],
                          ["coding", "Coding"],
                        ] as const).map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={targetedMode === value}
                            className={`choice ${targetedMode === value ? "active" : ""}`}
                            onClick={() => setTargetedMode(value)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {targetedMode === "coding" ? (
                      <Dropdown
                        label="Language"
                        value={targetedLanguage}
                        options={CODING_LANGUAGES.map((lang) => ({ value: lang, label: lang }))}
                        onChange={setTargetedLanguage}
                      />
                    ) : null}
                    {canMultiPart ? (
                      <label className="multipart-toggle tp-multipart">
                        <input
                          type="checkbox"
                          checked={targetedMultiPart}
                          onChange={(e) => setTargetedMultiPart(e.target.checked)}
                        />
                        <span>
                          Multi-part problems <span className="pill pill--beta">Beta</span>
                          <small>Some written questions become one problem with parts (a), (b), (c).</small>
                        </span>
                      </label>
                    ) : null}
                  </div>
                </details>

                {targetedError && <p className="targeted-error">{targetedError}</p>}

                <div className="tp-actions">
                  <Button variant="secondary" onClick={() => setShowTargetedModal(false)}>
                    Cancel
                  </Button>
                  <Button onClick={handleCreateTargetedTest} disabled={isCreatingTargeted}>
                    {isCreatingTargeted ? "Creating…" : "Create test"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}

      <section>
        <div className="section-title">
          <h2>Answer Review</h2>
        </div>
        <div className="review-list">
          {reviewBlocks(attempt.answers).map((block, blockIndex) => {
            const items = block.answers.map((answer) => {
              const label = block.groupId != null ? `Part (${answer.part_label ?? "?"})` : `Question ${blockIndex + 1}`;
              return answer.ocr_status === "needs_input" ? (
                <NeedsInputItem
                  answer={answer}
                  attemptId={Number(attempt.id)}
                  key={answer.question_id}
                  label={label}
                  onRegraded={applyRegrade}
                />
              ) : (
                <ReviewItem
                  answer={answer}
                  attemptId={Number(attempt.id)}
                  key={answer.question_id}
                  label={label}
                  onRemade={applyRemake}
                />
              );
            });
            if (block.groupId == null) return items;
            // A multi-part problem (GH #151): its setup once, then its parts.
            const first = block.answers[0];
            const right = block.answers.filter((a) => a.is_correct).length;
            return (
              <div className="review-problem" key={`group-${block.groupId}`}>
                <div className="review-problem-head">
                  <span className="small muted">
                    Question {blockIndex + 1}
                    {first.group_label ? `, problem ${first.group_label}` : ""} · {right} of {block.answers.length} parts right
                  </span>
                  {first.group_stem ? (
                    <div className="review-question-markdown">
                      <MarkdownContent content={first.group_stem} />
                    </div>
                  ) : null}
                </div>
                {items}
              </div>
            );
          })}
        </div>
      </section>

      {!isGuestSession() ? <FeatureSurvey feature="testing" trigger={!!attempt} /> : null}
    </div>
  );

  const guest = isGuestSession();

  return (
    attempt.folder_id && !guest ? (
      <SelectionKojoAssistant folderId={attempt.folder_id} folderName={folderName}>
        {content}
      </SelectionKojoAssistant>
    ) : (
      content
    )
  );
}

// Multiple-select and ranking answers are stored as JSON arrays of option texts.
// Render them as a readable list instead of raw JSON.
function formatAnswerForDisplay(raw: string): string {
  if (!raw) return raw;
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item)).join(", ");
    } catch {
      // not a JSON array, render as-is
    }
  }
  return raw;
}

// All answers of one multi-part problem form a block (GH #151), placed where
// its first part appears, even if the parts arrive apart; any other answer is
// a block of its own.
export function reviewBlocks(answers: AnswerResult[]): { groupId: AnswerResult["group_id"]; answers: AnswerResult[] }[] {
  const blocks: { groupId: AnswerResult["group_id"]; answers: AnswerResult[] }[] = [];
  const byGroup = new Map<number, AnswerResult[]>();
  for (const answer of answers) {
    const groupId = answer.group_id;
    if (groupId == null) {
      blocks.push({ groupId: null, answers: [answer] });
      continue;
    }
    const existing = byGroup.get(groupId);
    if (existing) {
      existing.push(answer);
    } else {
      const group = [answer];
      byGroup.set(groupId, group);
      blocks.push({ groupId, answers: group });
    }
  }
  return blocks;
}

// The first six missed questions. Shared by both branches of the Missed
// Topics panel: with topic chips above, or on its own when there are no tags.
function MissedQuestionList({ missed }: { missed: AnswerResult[] }) {
  return (
    <div className="targeted-topics-list">
      {missed.slice(0, 6).map((answer, index) => (
        <div key={answer.question_id} className="targeted-topic-item">
          <CrossCircleIcon size={15} className="targeted-topic-icon" />
          <span className="targeted-topic-text">
            {/* Rendered, not sliced: a hard character cut lands in the middle
                of a $...$ pair on math questions and leaves raw LaTeX on
                screen. CSS line-clamps the overflow instead. */}
            <MarkdownContent content={answer.question_text ?? `Question ${index + 1}`} />
          </span>
        </div>
      ))}
      {missed.length > 6 && (
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          +{missed.length - 6} more weak areas will be included
        </p>
      )}
    </div>
  );
}

// A long answer (a whole scratch pad read back) is capped so the feedback
// below it stays on screen; "Show more" opens it. GH #157.
function ClampedBox({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 4);
    measure();
    // KaTeX and fonts can change the height after the first paint.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [children]);

  return (
    <>
      <div className={`${className} review-clamp${expanded ? " expanded" : ""}${overflows && !expanded ? " clipped" : ""}`} ref={ref}>
        {children}
      </div>
      {overflows || expanded ? (
        <button className="review-clamp-toggle" onClick={() => setExpanded(!expanded)} type="button">
          {expanded ? "Show less" : "Show more"}
        </button>
      ) : null}
    </>
  );
}

function ReviewItem({
  answer,
  attemptId,
  label,
  onRemade,
}: {
  answer: AnswerResult;
  attemptId: number;
  label: string;
  onRemade: (response: RemakeResponse) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const { markdownAnswers } = useSettings();
  // A remake that earned credit reads as fixed: green card, check icon. The
  // original grade stays in the feedback below.
  const passed = answer.is_correct || answer.remake_status === "credited";
  const Icon = passed ? CheckCircleIcon : CrossCircleIcon;
  const reasoning = answer.reasoning?.trim();
  const [fullReadOpen, setFullReadOpen] = useState(false);
  const transcript = answer.work_transcript?.trim();
  // Draw-only answers are stored as their transcript, or just the working
  // lines of it (GH #157); show them as read handwriting, not typed text.
  const drawnOnly = isReadFromDrawing(answer.user_answer, transcript);
  const trimmed = drawnOnly && answer.user_answer.trim() !== transcript;
  const sections = answer.feedback_sections ?? null;
  const guest = isGuestSession();
  // An open remake hides the key and keeps only the "what to fix" hint. Some
  // grades have no hint (keyword fallback, older reply shapes), which left the
  // card with no feedback at all: say where the feedback is instead.
  const keyHidden = Boolean(answer.remake_available) && !answer.remake_status;
  const nothingShown = keyHidden && !sections?.what_to_fix?.trim() && !answer.feedback?.trim();
  // A math answer that is right with a note was flagged by the grader for a
  // flaw in the work, not for a doubtful answer key: the note explains it.
  const keyDoubt = answer.flagged_uncertain && !(sections && answer.is_math && gradeState(answer, sections) === "check");

  return (
    <Card className={`review-item ${passed ? "correct" : "incorrect"}`}>
      <button className="review-trigger" onClick={() => setOpen(!open)} type="button">
        <Icon size={22} />
        <div>
          <span className="small muted">
            {label}
            {answer.graded_by === "agent" ? <span className="pill review-regraded-pill">Regraded</span> : null}
          </span>
          <div className="review-question-markdown">
            {/* Lays out a run-on coding problem; anything else is unchanged. */}
            <MarkdownContent content={formatCodingProblem(answer.question_text ?? `Question ${answer.question_id}`)} />
          </div>
        </div>
        <ChevronDownIcon className={open ? "rotated" : ""} size={20} />
      </button>
      {open ? (
        <div className="review-detail">
          {keyDoubt ? (
            <div className="review-flagged-notice">
              <AlertTriangle size={16} />
              <span>
                This grade may be off. The auto-generated answer key for this question looks
                questionable, so Nosey flagged it for review. If you think your answer was right,
                read the explanation below and trust your own judgement.
              </span>
            </div>
          ) : null}
          {answer.answer_inferred ? (
            <div className="review-inferred-note">
              <InfoIcon size={15} />
              <span>
                Answer worked out by Nosey. Your practice test had no answer key for this question,
                so check it against your notes if it looks off.
              </span>
            </div>
          ) : null}
          {answer.answer_from_sheet ? (
            <div className="review-inferred-note">
              <InfoIcon size={15} />
              <span>Graded against your answer sheet.</span>
            </div>
          ) : null}
          <div>
            <span>{drawnOnly ? "Your answer (read from your drawing)" : "Your answer"}</span>
            <ClampedBox className={`review-answer-markdown ${drawnOnly ? "review-work-transcript" : "review-answer-text"}`}>
              <MarkdownContent
                content={formatAnswerForDisplay(answer.user_answer)}
                obsidian={markdownAnswers && !drawnOnly}
              />
            </ClampedBox>
            {trimmed ? (
              <button className="review-full-read-toggle" onClick={() => setFullReadOpen(!fullReadOpen)} type="button">
                {fullReadOpen ? "Hide everything Kojo read" : "Show everything Kojo read"}
                <ChevronDownIcon className={fullReadOpen ? "rotated" : ""} size={14} />
              </button>
            ) : null}
            {trimmed && fullReadOpen && transcript ? (
              <ClampedBox className="review-answer-markdown review-work-transcript review-full-read">
                <MarkdownContent content={transcript} />
              </ClampedBox>
            ) : null}
          </div>
          {transcript && !drawnOnly ? (
            <div>
              <span>What Kojo read from your work</span>
              <ClampedBox className="review-answer-markdown review-work-transcript">
                <MarkdownContent content={transcript} />
              </ClampedBox>
            </div>
          ) : null}
          {nothingShown ? (
            <div className="math-explanation">
              <span>Feedback</span>
              <p className="rm-feedback-hidden">
                {guest
                  ? "Kojo's feedback and the answer open when you show the answer."
                  : "Kojo's feedback and the answer open after your remake, or when you show the answer."}
              </p>
            </div>
          ) : sections ? (
            <GradeFeedback answer={answer} sections={sections} />
          ) : (
            <div className="math-explanation">
              <span>Feedback</span>
              <MarkdownContent content={answer.feedback ?? "No feedback returned for this answer."} />
            </div>
          )}
          <RemakePanel answer={answer} attemptId={attemptId} onUpdated={onRemade} revealOnly={guest} />
          {reasoning && !sections ? (
            <div className="answer-reasoning">
              <button
                className="answer-reasoning-trigger"
                onClick={() => setReasoningOpen(!reasoningOpen)}
                type="button"
              >
                <BrainIcon size={15} />
                <span>Kojo's reasoning</span>
                <ChevronDownIcon className={reasoningOpen ? "rotated" : ""} size={15} />
              </button>
              {reasoningOpen ? (
                <div className="answer-reasoning-body">
                  <MarkdownContent content={reasoning} />
                </div>
              ) : null}
            </div>
          ) : null}
          {answer.confidence !== null && answer.confidence !== undefined ? (
            <span className="pill">{Math.round(answer.confidence * 100)}% confidence</span>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

// A held answer (GH #149): OCR could not read the drawing, so the answer key is
// withheld and the student gets one redo, a fixed drawing or a typed answer.
function NeedsInputItem({
  answer,
  attemptId,
  label,
  onRegraded,
}: {
  answer: AnswerResult;
  attemptId: number;
  label: string;
  onRegraded: (response: RedoAnswerResponse) => void;
}) {
  const initialStrokes = useMemo(() => parseScratchPadJson(answer.work_strokes), [answer.work_strokes]);
  const [strokes, setStrokes] = useState<ScratchPadData>(initialStrokes);
  const [typed, setTyped] = useState(answer.user_answer ?? "");
  const [paperStyle, setPaperStyle] = useState<PaperStyle>(() => {
    try {
      return (localStorage.getItem(scopeKey("nosey_scratchpad_paper")) as PaperStyle | null) ?? "blank";
    } catch {
      return "blank";
    }
  });
  const [busy, setBusy] = useState<"redo" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const transcript = answer.work_transcript?.trim();
  const hasDrawing = !isScratchPadEmpty(strokes);
  const canSubmit = Boolean(typed.trim()) || hasDrawing;

  function changePaperStyle(style: PaperStyle) {
    setPaperStyle(style);
    try {
      localStorage.setItem(scopeKey("nosey_scratchpad_paper"), style);
    } catch {
      // A per-viewer convenience only.
    }
  }

  async function submitRedo() {
    setBusy("redo");
    setError(null);
    try {
      const workImage = hasDrawing ? exportScratchPadPng(strokes) : null;
      onRegraded(
        await redoAnswer(attemptId, Number(answer.question_id), {
          answer: typed.trim(),
          ...(workImage ? { work_image: workImage } : {}),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not grade this answer. Try again.");
      setBusy(null);
    }
  }

  async function skip() {
    setBusy("skip");
    setError(null);
    try {
      onRegraded(await skipUnreadableAnswers(attemptId, [Number(answer.question_id)]));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not skip this answer.");
      setBusy(null);
    }
  }

  return (
    <Card className="review-item needs-input">
      <div className="review-trigger needs-input-head">
        <PencilIcon size={22} />
        <div>
          <span className="small muted">{label}, needs your input</span>
          <div className="review-question-markdown">
            <MarkdownContent content={answer.question_text ?? `Question ${answer.question_id}`} />
          </div>
        </div>
      </div>
      <div className="review-detail">
        <div className="needs-input-notice">
          <InfoIcon size={15} />
          <span>
            {transcript
              ? "Kojo wasn't sure what it read. Check it, then redraw or type your answer."
              : "Kojo couldn't read this one. Redraw it or type your answer."}{" "}
            One redo, answer stays hidden until then.
          </span>
        </div>
        {transcript ? (
          <div>
            <span>What Kojo read</span>
            <div className="review-answer-markdown review-work-transcript">
              <MarkdownContent content={transcript} />
            </div>
          </div>
        ) : null}
        <div className="needs-input-fields">
          <ScratchPadTrigger
            questionText={
              answer.group_stem
                ? `${answer.group_stem}\n\n(${answer.part_label ?? "?"}) ${answer.question_text ?? ""}`
                : answer.question_text ?? ""
            }
            data={strokes}
            onChange={setStrokes}
            paperStyle={paperStyle}
            onPaperStyleChange={changePaperStyle}
          />
          <label className="needs-input-typed">
            <span>Or type your answer</span>
            <textarea
              className="field-input math-answer-textarea"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              maxLength={5000}
              rows={3}
              placeholder="Type your final answer"
            />
          </label>
        </div>
        {error ? <p className="needs-input-error small">{error}</p> : null}
        <div className="needs-input-actions">
          <Button onClick={() => void submitRedo()} disabled={!canSubmit || busy !== null}>
            {busy === "redo" ? "Grading..." : "Grade this answer"}
          </Button>
          <Button variant="secondary" onClick={() => void skip()} disabled={busy !== null}>
            {busy === "skip" ? "Skipping..." : "Skip (counts as wrong)"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
