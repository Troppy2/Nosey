import Editor from "@monaco-editor/react";
import KojoMascot from "../components/KojoMascot";
import { Atom, Bookmark, Calculator, Eraser, Flag, GraduationCap, Highlighter, LayoutGrid, Loader2, NotebookPen, Send, SlidersHorizontal, Strikethrough } from "lucide-react";
import { CodeIcon, UndoIcon } from "../icons";
import { AlertIcon, ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, CloseIcon, SparklesIcon } from "../icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { ConfirmModal } from "../components/ConfirmModal";
import { InkConflictModal } from "../components/InkConflictModal";
import { EmptyState } from "../components/EmptyState";
import { TextArea } from "../components/Field";
import { MarkdownAnswerBox } from "../components/MarkdownAnswerBox";
import { InlineLoading, LoadingNotice } from "../components/Loaders";
import { KojoHelpChat } from "../components/KojoHelpChat";
import { MarkdownContent } from "../components/MarkdownContent";
import { MathInput, looksLikeProsePrompt } from "../components/MathInput";
import {
  EMPTY_SCRATCH_PAD,
  exportScratchPadPng,
  flushScratchPads,
  isScratchPadEmpty,
  parseScratchPadJson,
  serializeScratchPad,
  ScratchPadTrigger,
  type PaperStyle,
  type ScratchPadData,
} from "../components/ScratchPad";
import type { ProgressStage } from "../components/Progress";
import { ProgressOverlay, useStagedProgress } from "../components/Progress";
import { SelectionKojoAssistant } from "../components/SelectionKojoAssistant";
import { SkeletonQuestionCard } from "../components/Skeletons";
import { TestTimer } from "../components/TestTimer";
import { fetchTest, getDraftAttempt, saveDraftAttempt, saveDraftAttemptOnExit, scopeKey, submitAttempt } from "../lib/api";
import { applyTextHighlights, clearTextHighlights, getSelectionSignature, HIGHLIGHT_SUPPORTED } from "../lib/highlightRanges";
import { buildScreens, fullQuestionText, screenAnchor, type QuestionScreens } from "../lib/questionScreens";
import { formatCodingProblem } from "../lib/codingProblemFormat";
import { useSettings } from "../lib/useSettings";
import { backupInk, clearInkBackup, clearTestInkBackups, testInkBackups, testInkKey } from "../lib/inkBackup";
import { toast } from "../lib/toast";
import "../styles/pages/take-test.css";
import type { AnswerInput, DraftAttemptAnswer, KojoTestRef, Question, SubmittedAnswer, TestTake } from "../lib/types";

const PAD_KOJO_INSTRUCTION =
  "The student is working this out on a scratch pad. Walk them through the current part by counterexample: " +
  "take a tempting wrong approach or assumption for this part, give a small concrete case where it breaks, " +
  "and ask them what has to change. One step per reply, then wait. Start from what is on their scratch pad " +
  "when there is something, and ask if a line looks misread. Never give the final answer.";
const PAD_KOJO_SUGGESTIONS = [
  "Walk me through this part with a counterexample",
  "Where does the obvious approach break?",
  "I'm stuck on the first step",
];

// Monaco ids that differ from the lowercased display name. Monaco has no OCaml
// grammar, so it borrows F# (same ML family) for highlighting.
// Backoff between draft autosave retries (GH #137).
const DRAFT_SAVE_RETRY_DELAYS_MS = [1000, 2000, 4000];
// DraftAttemptAnswer.work_strokes max_length on the server.
const MAX_DRAFT_STROKES_CHARS = 200_000;
// What the server last confirmed for one question: typed answer, strokes ("" = none).
type SavedAnswer = { a: string; s: string };

const MONACO_LANGUAGE_IDS: Record<string, string> = {
  "c++": "cpp",
  "c#": "csharp",
  ocaml: "fsharp",
};

// ── Test tools (beta) localStorage helpers ──────────────────────────────────
function loadToolJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(scopeKey(key));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const toolKeys = {
  bookmarks: (testId: number) => `nosey_test_bookmarks_${testId}`,
  crossouts: (testId: number) => `nosey_test_crossouts_${testId}`,
  notes: (testId: number) => `nosey_test_notes_${testId}`,
  highlights: (testId: number) => `nosey_test_highlights_${testId}`,
  timer: (testId: number) => `nosey_test_timer_${testId}`,
};

type GenerationMeta = {
  fallback_used: boolean;
  fallback_reason?: string | null;
  note_grounded: boolean;
  retrieval_enabled: boolean;
  retrieval_total_chunks: number;
  retrieval_selected_chunks: number;
  retrieval_top_k: number;
};

export default function TakeTest() {
  const { testId } = useParams();
  const navigate = useNavigate();
  const numericTestId = Number(testId ?? 42);
  const [test, setTest] = useState<TestTake | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  // Folded blocks on multi-part screens: `setup:<groupId>` and `part:<questionId>`.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  // Scratch-pad drawings, keyed by question id (STEM Scratch Pad feature,
  // beta only). Available on every question type in math mode, not just
  // free-response, so this lives at the page level rather than inside
  // MathInput. Persisted through the existing draft-attempt round trip so a
  // drawing resumes across devices exactly like a typed answer.
  const [workStrokes, setWorkStrokesState] = useState<Record<number, ScratchPadData>>({});
  // Read by the exit save, which can run before React re-renders with the
  // pad's last strokes (flushScratchPads hands them over synchronously).
  const workStrokesRef = useRef<Record<number, ScratchPadData>>({});
  function setWorkStrokes(next: Record<number, ScratchPadData>) {
    workStrokesRef.current = next;
    setWorkStrokesState(next);
  }
  // Ink from a pad: kept in state and, until the server confirms it, in a
  // local backup (lib/inkBackup) that survives a crash or a closed tab.
  function changeWork(questionId: number, data: ScratchPadData) {
    setWorkStrokes({ ...workStrokesRef.current, [questionId]: data });
    const key = testInkKey(numericTestId, questionId);
    if (isScratchPadEmpty(data)) clearInkBackup(key);
    else backupInk(key, serializeScratchPad(data));
  }
  const [paperStyle, setPaperStyle] = useState<PaperStyle>(
    () => (localStorage.getItem(scopeKey("nosey_scratchpad_paper")) as PaperStyle | null) ?? "blank",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [graded, setGraded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generationMeta, setGenerationMeta] = useState<GenerationMeta | null>(null);
  // Questions whose unsaved ink on this device differs from the account copy.
  const [inkConflicts, setInkConflicts] = useState<{ id: number; local: string; server: string }[]>([]);
  const [confirmRestart, setConfirmRestart] = useState(false);
  // Bumped on restart so the timer remounts from zero.
  const [restartCount, setRestartCount] = useState(0);
  // One screen per question, or per multi-part problem (GH #151). `index`
  // stays a question index: the first question of the screen being shown.
  const built = useMemo(() => buildScreens(test?.questions ?? []), [test]);

  // ── Learning Mode (beta only) ──────────────────────────────────────────────
  const { betaMode, generationProvider, kojoStrictness, markdownAnswers } = useSettings();
  const [learningMode, setLearningMode] = useState(() =>
    localStorage.getItem(scopeKey(`nosey_learning_mode_${numericTestId}`)) === "true",
  );
  const [kojoOpen, setKojoOpen] = useState(false);

  // Learning mode is only usable while beta mode is on and the test belongs to a folder.
  const learningActive = betaMode && learningMode && Boolean(test?.folder_id);

  // ── Test tools ─────────────────────────────────────────────────────────────
  // Available to all users (no LLM cost). State persists per test in localStorage.
  // Learning Mode (the LLM-backed Ask Kojo assistant) stays beta-gated separately.
  const toolsEnabled = true;
  const [navOpen, setNavOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [highlightMode, setHighlightMode] = useState(false);
  const [bookmarks, setBookmarks] = useState<Set<number>>(
    () => new Set(loadToolJson<number[]>(toolKeys.bookmarks(numericTestId), [])),
  );
  const [crossouts, setCrossouts] = useState<Record<number, string[]>>(
    () => loadToolJson<Record<number, string[]>>(toolKeys.crossouts(numericTestId), {}),
  );
  const [highlights, setHighlights] = useState<Record<number, string[]>>(
    () => loadToolJson<Record<number, string[]>>(toolKeys.highlights(numericTestId), {}),
  );
  const [notes, setNotes] = useState<string>(() => {
    try {
      return localStorage.getItem(scopeKey(toolKeys.notes(numericTestId))) ?? "";
    } catch {
      return "";
    }
  });
  const questionTextRef = useRef<HTMLDivElement>(null);

  // Persist tool state
  useEffect(() => {
    localStorage.setItem(scopeKey(toolKeys.bookmarks(numericTestId)), JSON.stringify([...bookmarks]));
  }, [bookmarks, numericTestId]);
  useEffect(() => {
    localStorage.setItem(scopeKey(toolKeys.crossouts(numericTestId)), JSON.stringify(crossouts));
  }, [crossouts, numericTestId]);
  useEffect(() => {
    localStorage.setItem(scopeKey(toolKeys.highlights(numericTestId)), JSON.stringify(highlights));
  }, [highlights, numericTestId]);
  useEffect(() => {
    localStorage.setItem(scopeKey(toolKeys.notes(numericTestId)), notes);
  }, [notes, numericTestId]);

  function clearToolStorage() {
    [toolKeys.bookmarks, toolKeys.crossouts, toolKeys.highlights, toolKeys.notes, toolKeys.timer].forEach((fn) =>
      localStorage.removeItem(scopeKey(fn(numericTestId))),
    );
  }

  function toggleLearningMode() {
    setLearningMode((prev) => {
      const next = !prev;
      localStorage.setItem(scopeKey(`nosey_learning_mode_${numericTestId}`), String(next));
      if (!next) setKojoOpen(false);
      return next;
    });
  }

  function changePaperStyle(style: PaperStyle) {
    setPaperStyle(style);
    localStorage.setItem(scopeKey("nosey_scratchpad_paper"), style);
  }

  // Ephemeral per-turn grounding sent to Kojo alongside each message (never
  // shown as a chat bubble): the question the student is currently working on.
  function buildTestKojoContext(): string {
    const currentQuestion = test?.questions[index];
    if (!test || !currentQuestion) return "";
    if (currentQuestion.group) {
      const parts = (built.screens[built.screenOf[index]] ?? [index])
        .map((i) => test.questions[i])
        .map((q) => `(${q.part_label ?? "?"}) ${q.question_text}`)
        .join("\n");
      return `Problem the student is working on:\n${currentQuestion.group.stem}\n\n${parts}`;
    }
    return `Question the student is working on:\n${currentQuestion.question_text}`;
  }

  // The newest ink of one question's pad, for Kojo to read.
  function padWorkImage(questionId: number): string | null {
    flushScratchPads();
    const strokes = workStrokesRef.current[questionId];
    const image = strokes ? exportScratchPadPng(strokes) : null;
    // Over the server's cap the message would be refused, so send it without the drawing.
    return image && image.length <= 2_000_000 ? image : null;
  }

  // Kojo inside the scratch pad: tied to the part whose pad is open, which the
  // backend loads (with the problem's setup) from these ids.
  function padKojo(item: Question) {
    return (
      <KojoHelpChat
        embedded
        testId={numericTestId}
        storageKey={`test:${numericTestId}`}
        subtitle={item.group ? `Part ${item.part_label ?? "?"} of this problem` : "This question"}
        buildContext={() => fullQuestionText(item)}
        buildTestRef={() => ({ testId: numericTestId, questionId: item.id, workImage: padWorkImage(item.id) })}
        customInstruction={PAD_KOJO_INSTRUCTION}
        provider={generationProvider}
        strictness={kojoStrictness}
        contractNote="Kojo won't solve this for you."
        emptyTitle="Stuck on this part?"
        emptySub="Kojo reads the whole problem and what you've written on this pad."
        suggestions={PAD_KOJO_SUGGESTIONS}
      />
    );
  }

  // The backend loads the current question itself from these ids (ownership
  // checked) and applies the in-test tutor rules, so they cannot be talked away.
  function buildTestKojoRef(): KojoTestRef | null {
    const currentQuestion = test?.questions[index];
    return currentQuestion
      ? { testId: numericTestId, questionId: currentQuestion.id, workImage: padWorkImage(currentQuestion.id) }
      : null;
  }

  useEffect(() => {
    fetchTest(numericTestId)
      .then(setTest)
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : "Unable to load this test."));
  }, [numericTestId]);

  // While the test is still being generated in the background, poll for newly
  // streamed questions so they appear as soon as they are written. Polling stops
  // once generation reaches a terminal state (ready or failed) or on unmount.
  useEffect(() => {
    if (test?.generation_status !== "generating") return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const fresh = await fetchTest(numericTestId);
        if (!cancelled) setTest(fresh);
      } catch {
        // Transient failure; keep polling. A persistent failure surfaces via status.
      }
    }, 1800);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [test?.generation_status, numericTestId]);

  // Persist question index so resume lands on the right question
  useEffect(() => {
    if (index > 0) {
      localStorage.setItem(scopeKey(`nosey_test_index_${numericTestId}`), String(index));
    }
  }, [index, numericTestId]);

  // Arrow keys to navigate test questions
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) {
        return; // Don't interfere with typing
      }
      // Don't interfere with the STEM answer editor: the MathLive <math-field>
      // web component and the on-screen symbol keyboard are not <input>/<textarea>,
      // so their arrow keys would otherwise fall through and jump questions.
      if (event.target instanceof Element && event.target.closest(".math-input-wrap")) {
        return;
      }
      // Do not navigate questions out from under an open scratch pad.
      if (event.target instanceof Element && event.target.closest(".scratchpad-backdrop")) {
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setIndex((currentIndex) => stepIndex(1, currentIndex, test, built));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setIndex((currentIndex) => stepIndex(-1, currentIndex, test, built));
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [test, built]);

  // Pick the saved draft back up as soon as the page opens. No resume
  // prompt: progress is always kept, and Restart test is the way out.
  useEffect(() => {
    let cancelled = false;
    async function loadDraft() {
      const draft = await getDraftAttempt(numericTestId);
      if (cancelled) return;
      // Ink the server never confirmed (closed tab, crash, a page too big for
      // the exit save).
      const backups = testInkBackups(numericTestId);
      const serverAnswers = draft?.answers ?? [];
      if (serverAnswers.length === 0 && Object.keys(backups).length === 0) return;
      const draftAnswers: Record<number, string> = {};
      const draftStrokes: Record<number, ScratchPadData> = {};
      const saved: Record<number, SavedAnswer> = {};
      const serverInk: Record<number, string> = {};
      serverAnswers.forEach((ans) => {
        draftAnswers[ans.question_id] = ans.user_answer;
        saved[ans.question_id] = { a: ans.user_answer, s: ans.work_strokes || "" };
        if (ans.work_strokes) {
          const parsed = parseScratchPadJson(ans.work_strokes);
          if (!isScratchPadEmpty(parsed)) {
            draftStrokes[ans.question_id] = parsed;
            serverInk[ans.question_id] = ans.work_strokes;
          }
        }
      });
      // A backup over an empty account copy just fills it in. Over different
      // saved ink (another device may have saved since), the student picks.
      const conflicts: { id: number; local: string; server: string }[] = [];
      for (const [key, raw] of Object.entries(backups)) {
        const qid = Number(key);
        const parsed = parseScratchPadJson(raw);
        if (isScratchPadEmpty(parsed) || raw === serverInk[qid]) {
          clearInkBackup(testInkKey(numericTestId, qid));
        } else if (serverInk[qid]) {
          conflicts.push({ id: qid, local: raw, server: serverInk[qid] });
        } else {
          draftStrokes[qid] = parsed;
        }
      }
      // The server holds what it sent: only what differs needs saving again.
      // Anything typed before the draft arrived wins over it.
      lastSavedRef.current = { ...saved, ...lastSavedRef.current };
      setAnswers((prev) => ({ ...draftAnswers, ...prev }));
      setWorkStrokes({ ...draftStrokes, ...workStrokesRef.current });
      setInkConflicts(conflicts);
      const savedIndex = localStorage.getItem(scopeKey(`nosey_test_index_${numericTestId}`));
      if (savedIndex !== null) setIndex(Number(savedIndex));
    }
    void loadDraft();
    return () => {
      cancelled = true;
    };
  }, [numericTestId]);

  useEffect(() => {
    const key = `nosey_generation_meta_${numericTestId}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as GenerationMeta;
      setGenerationMeta(parsed);
    } catch {
      setGenerationMeta(null);
    }
  }, [numericTestId]);

  // Builds the draft payload from the union of question ids that have a
  // typed answer OR scratch-pad strokes: a draw-only question (empty typed
  // text, real strokes) still needs its work saved, or it would be silently
  // dropped from every draft round trip.
  function buildDraftAnswers(): DraftAttemptAnswer[] {
    const strokesById = workStrokesRef.current;
    const ids = new Set<number>([
      ...Object.keys(answers).map(Number),
      ...Object.keys(strokesById).map(Number),
    ]);
    return [...ids].map((qid) => {
      const strokes = strokesById[qid];
      return {
        question_id: qid,
        user_answer: answers[qid] ?? "",
        // "" = an erased pad (clears the server copy); absent = never drawn.
        work_strokes: strokes ? (isScratchPadEmpty(strokes) ? "" : serializeScratchPad(strokes)) : undefined,
      };
    });
  }

  // Draft autosave (GH #137). At most one save is in flight: overlapping
  // saves raced on the server, and when the newer one lost, the older
  // snapshot stuck and the latest edits were gone. Edits made during a save
  // trigger one trailing save with the latest state, so saves land in order.
  const buildDraftRef = useRef(buildDraftAnswers);
  buildDraftRef.current = buildDraftAnswers;
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const saveQueuedRef = useRef(false);
  // Per question, what the server last confirmed. Saves send only the
  // questions that differ, so a keystroke saves one answer, not every
  // answer plus every stroke set.
  // Strokes ride only when they changed: the server keeps saved strokes when
  // an answer omits them, so a keystroke no longer re-sends a page of ink.
  const lastSavedRef = useRef<Record<number, SavedAnswer>>({});
  const warnedOversizeRef = useRef<Set<number>>(new Set());

  function unsavedDraftAnswers(): DraftAttemptAnswer[] {
    const current = buildDraftRef.current();
    const present = new Set(current.map((answer) => answer.question_id));
    // A saved answer that vanished is sent as blank, strokes cleared too.
    const cleared = Object.keys(lastSavedRef.current)
      .map(Number)
      .filter((qid) => !present.has(qid))
      .map((qid): DraftAttemptAnswer => ({ question_id: qid, user_answer: "", work_strokes: "" }));
    const out: DraftAttemptAnswer[] = [];
    for (const answer of [...current, ...cleared]) {
      const last = lastSavedRef.current[answer.question_id];
      let strokes = answer.work_strokes ?? undefined;
      if (strokes !== undefined && strokes === (last?.s ?? "")) strokes = undefined;
      if (strokes !== undefined && strokes.length > MAX_DRAFT_STROKES_CHARS) {
        // Too big for the server: send the rest of the answer without it (the
        // local backup still holds the page) instead of failing every save.
        if (!warnedOversizeRef.current.has(answer.question_id)) {
          warnedOversizeRef.current.add(answer.question_id);
          toast.error("This scratch page is too big to save", "Erase some ink so your work saves to your account.");
        }
        strokes = undefined;
      }
      if (strokes === undefined && last && last.a === answer.user_answer) continue;
      out.push(strokes === undefined ? { question_id: answer.question_id, user_answer: answer.user_answer } : { ...answer, work_strokes: strokes });
    }
    return out;
  }

  function markSaved(sent: DraftAttemptAnswer[]) {
    for (const answer of sent) {
      const prev = lastSavedRef.current[answer.question_id];
      const s = answer.work_strokes ?? prev?.s ?? "";
      lastSavedRef.current[answer.question_id] = { a: answer.user_answer, s };
      if (answer.work_strokes != null) {
        const key = testInkKey(numericTestId, answer.question_id);
        if (answer.work_strokes) clearInkBackup(key, answer.work_strokes);
        else clearInkBackup(key);
      }
    }
  }
  const submittingRef = useRef(false);
  const autosaveTimerRef = useRef<number | undefined>(undefined);
  const [draftSaveFailed, setDraftSaveFailed] = useState(false);

  async function saveDraftWithRetry(draftAnswers: DraftAttemptAnswer[]): Promise<boolean> {
    for (let attempt = 0; attempt < DRAFT_SAVE_RETRY_DELAYS_MS.length + 1; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, DRAFT_SAVE_RETRY_DELAYS_MS[attempt - 1]));
        if (submittingRef.current) return false;
      }
      try {
        await saveDraftAttempt(numericTestId, draftAnswers);
        return true;
      } catch (err) {
        console.error("Draft auto-save failed:", err);
      }
    }
    return false;
  }

  function flushDraft(): Promise<void> {
    if (saveInFlightRef.current) {
      saveQueuedRef.current = true;
      return saveInFlightRef.current;
    }
    const run = async () => {
      do {
        saveQueuedRef.current = false;
        if (submittingRef.current) return;
        const draftAnswers = unsavedDraftAnswers();
        if (draftAnswers.length === 0) continue;
        const ok = await saveDraftWithRetry(draftAnswers);
        if (ok) markSaved(draftAnswers);
        setDraftSaveFailed(!ok);
      } while (saveQueuedRef.current);
    };
    saveInFlightRef.current = run().finally(() => {
      saveInFlightRef.current = null;
    });
    return saveInFlightRef.current;
  }

  // Auto-save answers when they change
  useEffect(() => {
    autosaveTimerRef.current = window.setTimeout(() => void flushDraft(), 1000);
    return () => window.clearTimeout(autosaveTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, workStrokes, numericTestId]);

  // Save whatever the debounce has not sent yet when the tab closes or the
  // user navigates away in-app (beforeunload never fires for the latter).
  useEffect(() => {
    function saveOnExit() {
      if (submittingRef.current) return;
      // Pull in strokes an open pad is still holding (see flushScratchPads).
      flushScratchPads();
      const draftAnswers = unsavedDraftAnswers();
      if (draftAnswers.length === 0) return;
      saveDraftAttemptOnExit(numericTestId, draftAnswers);
    }
    window.addEventListener("beforeunload", saveOnExit);
    return () => {
      window.removeEventListener("beforeunload", saveOnExit);
      saveOnExit();
    };
  }, [numericTestId]);

  function chooseInk(questionId: number, keep: "local" | "server") {
    const conflict = inkConflicts.find((item) => item.id === questionId);
    if (conflict) {
      if (keep === "local") {
        // Saved over the account copy by the next autosave.
        changeWork(questionId, parseScratchPadJson(conflict.local));
      } else {
        clearInkBackup(testInkKey(numericTestId, questionId));
      }
    }
    setInkConflicts((prev) => prev.filter((item) => item.id !== questionId));
  }

  // Clears every answer and drawing here and on the server (the autosave sends
  // blanks for everything it had saved), plus the test tools and the timer.
  function restartTest() {
    setAnswers({});
    setWorkStrokes({});
    setInkConflicts([]);
    clearTestInkBackups(numericTestId);
    clearToolStorage();
    setBookmarks(new Set());
    setCrossouts({});
    setHighlights({});
    setNotes("");
    setIndex(0);
    localStorage.removeItem(scopeKey(`nosey_test_index_${numericTestId}`));
    setRestartCount((n) => n + 1);
    setConfirmRestart(false);
    toast.success("Test restarted");
  }

  const question = test?.questions[index];
  const questionId = question?.id;
  // The screen being shown: the question alone, or every part of its problem.
  const screenIndex = question ? built.screenOf[index] ?? 0 : built.screens.length;
  const screenQuestions: Question[] = question && test
    ? (built.screens[screenIndex] ?? [index]).map((i) => test.questions[i])
    : [];
  const isGroupScreen = Boolean(question?.group);

  // ── Streaming generation state ─────────────────────────────────────────────
  const genStatus = test?.generation_status ?? "ready";
  const isGenerating = genStatus === "generating";
  const genFailed = genStatus === "failed";
  const loadedCount = test?.questions.length ?? 0;
  const expectedCount = test?.expected_question_count ?? loadedCount;
  // Slots to show in the progress denominator: the expected total while still
  // generating, otherwise however many actually landed.
  const totalSlots = isGenerating ? Math.max(expectedCount, loadedCount) : loadedCount;
  const lastLoadedIndex = loadedCount - 1;
  // Highest reachable index: one pending slot past the last loaded question while
  // generating (so the student can see a spinner for the next question), else the
  // last loaded question.
  const maxIndex = isGenerating ? Math.min(loadedCount, Math.max(expectedCount - 1, 0)) : lastLoadedIndex;

  // Keep the current index inside the reachable range whenever that range
  // shrinks. Generation can finish "ready" with fewer questions than
  // expected_question_count (best-effort extra types, dedup, validators), and
  // the student may be parked on the pending slot one past the last loaded
  // question. Without this clamp they would be stuck on a "Writing question
  // N..." spinner that never resolves (GH #35). The resume flow can also
  // restore an out-of-range saved index; this covers that too.
  useEffect(() => {
    // Also lands a position inside a problem (a resumed index) on its top.
    setIndex((current) => {
      const clamped = Math.min(current, Math.max(maxIndex, 0));
      return clamped < loadedCount ? screenAnchor(built, clamped) : clamped;
    });
  }, [maxIndex, built, loadedCount]);

  // Re-paint persisted highlights for the current question after each render.
  useEffect(() => {
    if (!toolsEnabled || questionId == null) return;
    const container = questionTextRef.current;
    if (!container) return;
    applyTextHighlights(container, highlights[questionId] ?? []);
    return () => clearTextHighlights();
    // `folded`: an unfolded setup is a fresh node and needs repainting.
  }, [toolsEnabled, questionId, highlights, index, folded]);

  function toggleFold(key: string) {
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleBookmark() {
    if (questionId == null) return;
    setBookmarks((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }

  // Per question, not per screen: a multi-part problem can hold several MCQs.
  function toggleCrossout(targetId: number, optionId: string) {
    setCrossouts((prev) => {
      const current = prev[targetId] ?? [];
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
      return { ...prev, [targetId]: next };
    });
  }

  function captureHighlight() {
    if (!highlightMode || questionId == null) return;
    const container = questionTextRef.current;
    if (!container) return;
    const signature = getSelectionSignature(container);
    if (!signature) return;
    setHighlights((prev) => {
      const existing = prev[questionId] ?? [];
      if (existing.includes(signature)) return prev;
      return { ...prev, [questionId]: [...existing, signature] };
    });
    window.getSelection()?.removeAllRanges();
  }

  function clearCurrentHighlights() {
    if (questionId == null) return;
    setHighlights((prev) => {
      if (!prev[questionId]?.length) return prev;
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  }

  function hasScratchWork(questionId: number): boolean {
    const strokes = workStrokes[questionId];
    return Boolean(strokes && !isScratchPadEmpty(strokes));
  }

  const answeredCount = test
    ? test.questions.filter((item) => isQuestionAnswered(item, answers[item.id], hasScratchWork(item.id))).length
    : 0;
  // Screens, not questions: a 4-part problem is one step (GH #151).
  const totalScreens = Math.max(totalSlots - (loadedCount - built.screens.length), built.screens.length);
  const progress = totalScreens ? ((screenIndex + 1) / totalScreens) * 100 : 0;
  // Can only submit once generation has finished and every loaded question is answered.
  const canSubmit = test && !isGenerating && loadedCount > 0
    ? test.questions.every((item) => isQuestionAnswered(item, answers[item.id], hasScratchWork(item.id)))
    : false;
  const isMathMode = Boolean(test?.is_math_mode);
  const isCodingMode = Boolean(test?.is_coding_mode);
  const codingLanguage = test?.coding_language ?? "python";
  const isCustomMode = Boolean(test?.is_custom_mode);
  // Custom mode: a question's own input wins; without one it uses the test's
  // mode, so every non-Custom test renders exactly as before.
  const inputFor = (item: Question): AnswerInput =>
    item.answer_input ?? (isCodingMode ? "code" : isMathMode ? "math" : "text");
  const languageFor = (item: Question) => item.code_language ?? codingLanguage;

  // Letter keys A-D to select MCQ options
  useEffect(() => {
    function handleLetterKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      // The scratch pad's canvas is not a text input, so without this guard
      // pressing "a" while drawing would change the MCQ answer underneath it.
      if (event.target instanceof HTMLCanvasElement) return;
      if (!question || question.type !== "MCQ" || isGroupScreen) return;
      const key = event.key.toLowerCase();
      const map: Record<string, number> = { a: 0, b: 1, c: 2, d: 3 };
      const idx = map[key];
      if (idx === undefined) return;
      event.preventDefault();
      const opt = question.options[idx];
      if (opt && !crossouts[question.id]?.includes(String(opt.id))) {
        setAnswers((prev) => ({ ...prev, [question.id]: opt.text }));
      }
    }

    window.addEventListener("keydown", handleLetterKey);
    return () => window.removeEventListener("keydown", handleLetterKey);
  }, [question, isGroupScreen, crossouts]);

  // Built at submit time, not as a memo: exporting each drawing to a PNG is
  // real canvas work (crop, scale, re-render), so it should happen once, on
  // submit, not on every answers/workStrokes change. Includes any question
  // with strokes even when the typed answer is empty, since a draw-only
  // submission is legal; the naive Object.entries(answers).filter(...) this
  // used to be would silently drop those questions.
  function buildSubmittedAnswers(): SubmittedAnswer[] {
    // Exam order. Collecting typed keys then drawing keys sent every
    // draw-only answer last, which split multi-part problems on Results.
    const result: SubmittedAnswer[] = [];
    for (const { id: questionId } of test?.questions ?? []) {
      const typedAnswer = (answers[questionId] ?? "").trim();
      const strokes = workStrokes[questionId];
      const workImage = strokes ? exportScratchPadPng(strokes) : null;
      if (!typedAnswer && !workImage) continue;
      result.push({
        question_id: questionId,
        answer: typedAnswer,
        ...(workImage ? { work_image: workImage } : {}),
      });
    }
    return result;
  }

  // Grading is one round trip, so there is nothing real to count. What we do
  // know is the pipeline: the answer key is instant, and every written answer
  // goes to Kojo, which is what makes a long test slow. Sizing the stages off
  // the actual question mix keeps the bar's pace roughly honest.
  const gradingStages = useMemo<ProgressStage[]>(() => {
    const questions = test?.questions ?? [];
    const written = questions.filter((question) => question.type === "FRQ").length;
    const keyed = questions.length - written;
    // Drawings with real ink add an OCR transcription call per question
    // before grading even starts (STEM Scratch Pad feature), so the "Reading"
    // stage needs real time budgeted for it, not just the text-grading estimate.
    const drawings = questions.filter((q) => hasScratchWork(Number(q.id))).length;
    const stages: ProgressStage[] = [{ label: "Collecting your answers", seconds: 1.5 }];
    if (keyed > 0) {
      stages.push({ label: "Checking against the answer key", seconds: 2 });
    }
    if (drawings > 0) {
      stages.push({
        label: drawings === 1 ? "Reading your handwritten work" : `Reading your ${drawings} handwritten answers`,
        seconds: Math.max(5, drawings * 4),
      });
    }
    if (written > 0) {
      stages.push({
        label:
          written === 1 ? "Reading your written answer" : `Reading your ${written} written answers`,
        seconds: Math.max(5, written * 3),
      });
    }
    stages.push({ label: "Scoring and writing feedback", seconds: 3.5 });
    return stages;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [test, workStrokes]);

  const hasWrittenAnswers = gradingStages.some((stage) => stage.label.startsWith("Reading"));
  const grading = useStagedProgress(gradingStages, { running: isSubmitting, done: graded });

  async function handleSubmit() {
    if (!test || !canSubmit) return;
    setIsSubmitting(true);
    setGraded(false);
    // Stop autosaving and let any in-flight save land first: a save arriving
    // after submit would recreate a draft and show the test as resumable.
    window.clearTimeout(autosaveTimerRef.current);
    submittingRef.current = true;
    await saveInFlightRef.current;
    try {
      const result = await submitAttempt(test.id, buildSubmittedAnswers());
      localStorage.removeItem(scopeKey(`nosey_test_index_${numericTestId}`));
      clearToolStorage();
      setWorkStrokes({});
      clearTestInkBackups(numericTestId);
      sessionStorage.setItem(`nosey_attempt_${result.attempt_id}`, JSON.stringify(result));
      const completedKey = scopeKey("nosey_completed_test_ids");
      const existing = JSON.parse(localStorage.getItem(completedKey) ?? "[]") as number[];
      localStorage.setItem(completedKey, JSON.stringify([...new Set([...existing, test.id])]));
      // Let the bar finish its run to 100 and the last stage tick over before
      // leaving. Cutting straight to results throws away the payoff.
      setGraded(true);
      window.setTimeout(() => navigate(`/results/${result.attempt_id}`), 700);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to submit this test.");
      submittingRef.current = false;
      void flushDraft();
      setIsSubmitting(false);
      setGraded(false);
    }
  }

  if (!test) {
    if (error) {
      return (
        <div className="page page-narrow">
          <EmptyState
            icon={<ArrowLeftIcon />}
            title="Test not available"
            body={error}
            action={
              <Link to="/dashboard">
                <Button>Back to Dashboard</Button>
              </Link>
            }
          />
        </div>
      );
    }
    // The question card is the whole page, so stand in for it rather than
    // spinning: pill, prompt, and option rows exactly where they will land.
    return (
      <div className="page page-narrow">
        <SkeletonQuestionCard />
      </div>
    );
  }

  // Test shell loaded but no questions yet: either still warming up the first batch,
  // or generation reached a terminal state without producing anything.
  if (loadedCount === 0) {
    // "failed" is the explicit error state; "ready" with zero questions means
    // generation finished but every question was dropped (validators, dedup).
    // Both are terminal, so show an end state instead of the splash: the poll
    // only runs while status is "generating", so the splash would spin forever.
    if (genFailed || !isGenerating) {
      return (
        <div className="page page-narrow">
          <EmptyState
            icon={<AlertIcon />}
            title={genFailed ? "Generation failed" : "No questions were generated"}
            body={
              test.generation_error ||
              error ||
              (genFailed
                ? "We could not generate this test. Try again from the folder."
                : "Generation finished without producing any questions. Retry it from the folder.")
            }
            action={
              <Link to={test.folder_id ? `/folders/${test.folder_id}` : "/dashboard"}>
                <Button>Back to folder</Button>
              </Link>
            }
          />
        </div>
      );
    }
    return (
      <div className="page centered-block">
        <div className="test-generating-splash">
          <LoadingNotice
            title="Generating your test"
            estimate={
              expectedCount > 0
                ? `Writing ${expectedCount} questions. The first one usually lands within 20 seconds.`
                : "The first question usually lands within 20 seconds."
            }
            slowNote="Still writing. Dense notes can take a minute or more. You can leave this page, generation keeps running and the test will be waiting in your folder."
            slowAfterMs={25000}
          />
          <Link
            className="back-link"
            to={test.folder_id ? `/folders/${test.folder_id}` : "/dashboard"}
            style={{ marginTop: 12 }}
          >
            <ArrowLeftIcon size={16} />
            {test.folder_id ? "Back to folder" : "Back to dashboard"}
          </Link>
        </div>
      </div>
    );
  }

  // Last answerable question: only true once generation is done and we are on the
  // final loaded question (so Submit never appears mid-stream).
  const onLastReal = !isGenerating && loadedCount > 0 && screenIndex === built.screens.length - 1;
  const nextIndex = stepIndex(1, index, test, built);
  const previousIndex = stepIndex(-1, index, test, built);

  // The answer box for one question: the whole card on a single-question
  // screen, or one part's box on a multi-part screen.
  function renderAnswer(item: Question) {
    const setAnswer = (answer: string) => setAnswers((prev) => ({ ...prev, [item.id]: answer }));
    return (
      <>
        {item.type === "MCQ" ? (
          <MCQQuestion
            question={item}
            answer={answers[item.id]}
            onAnswer={setAnswer}
            toolsEnabled={toolsEnabled}
            crossed={crossouts[item.id] ?? []}
            onToggleCross={(optionId) => toggleCrossout(item.id, optionId)}
          />
        ) : item.type === "TF" ? (
          <TFQuestion question={item} answer={answers[item.id]} onAnswer={setAnswer} />
        ) : item.type === "MS" ? (
          <MSQuestion question={item} answer={answers[item.id]} onAnswer={setAnswer} />
        ) : item.type === "RANK" ? (
          <RankQuestion question={item} answer={answers[item.id]} onAnswer={setAnswer} />
        ) : inputFor(item) === "code" ? (
          <div className="code-editor-wrap">
            <label className="field-label">Your code</label>
            <div className="code-editor-frame">
              <Editor
                height="320px"
                language={MONACO_LANGUAGE_IDS[languageFor(item).toLowerCase()] ?? languageFor(item).toLowerCase()}
                value={answers[item.id] ?? ""}
                onChange={(val) => setAnswer(val ?? "")}
                theme="vs-dark"
                options={{
                  fontSize: 14,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  lineNumbers: "on",
                  wordWrap: "on",
                  automaticLayout: true,
                }}
              />
            </div>
            <p className="muted" style={{ fontSize: "0.8rem", marginTop: 6 }}>
              Write your solution in {languageFor(item)}. Your code will be reviewed by AI.
            </p>
          </div>
        ) : inputFor(item) === "math" ? (
          <MathInput
            key={item.id}
            value={answers[item.id] ?? ""}
            onChange={setAnswer}
            preferText={looksLikeProsePrompt(item.question_text)}
          />
        ) : markdownAnswers ? (
          <MarkdownAnswerBox
            key={item.id}
            id={`answer-${item.id}`}
            label="Your answer"
            value={answers[item.id] ?? ""}
            onChange={setAnswer}
            placeholder="Use the details from your notes..."
          />
        ) : (
          <TextArea
            label="Your answer"
            value={answers[item.id] ?? ""}
            onChange={(event) => setAnswer(event.target.value)}
            placeholder="Use the details from your notes..."
          />
        )}
        {inputFor(item) === "math" && betaMode ? (
          <ScratchPadTrigger
            questionText={fullQuestionText(item)}
            data={workStrokes[item.id] ?? EMPTY_SCRATCH_PAD}
            onChange={(data) => changeWork(item.id, data)}
            paperStyle={paperStyle}
            onPaperStyleChange={changePaperStyle}
            help={betaMode ? padKojo(item) : undefined}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="test-screen">
      {inkConflicts.length > 0 && test ? (
        <InkConflictModal
          conflict={{
            ...inkConflicts[0],
            label: `Question ${Math.max(1, test.questions.findIndex((item) => item.id === inkConflicts[0].id) + 1)}`,
          }}
          remaining={inkConflicts.length}
          onChoose={chooseInk}
        />
      ) : null}
      {confirmRestart ? (
        <ConfirmModal
          title="Restart this test?"
          message="Your answers, scratch work, notes and the timer are cleared. This can't be undone."
          confirmLabel="Restart test"
          danger
          onConfirm={restartTest}
          onCancel={() => setConfirmRestart(false)}
        />
      ) : null}
      <div className="test-progress">
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
        </div>
        <header>
          <Link className="back-link" to={test.folder_id ? `/folders/${test.folder_id}` : "/folders"}>
            <ArrowLeftIcon size={16} />
            Folder
          </Link>
          <div>
            <strong>
              {test.title}
              {isCustomMode && (
                <span className="math-mode-badge custom-mode-badge">
                  <SlidersHorizontal size={12} />
                  Custom
                </span>
              )}
              {isMathMode && !isCustomMode && (
                <span className="math-mode-badge">
                  <Atom size={12} />
                  STEM
                </span>
              )}
              {isCodingMode && !isCustomMode && (
                <span className="math-mode-badge" style={{ background: "var(--blue-light, #ebf8ff)", color: "var(--blue-dark, #2b6cb0)" }}>
                  <CodeIcon size={12} />
                  {codingLanguage}
                </span>
              )}
            </strong>
            <span>
              Question {screenIndex + 1} of {totalScreens}
              {isGenerating ? ` · ${loadedCount} generated so far` : ` · ${answeredCount} answered`}
            </span>
          </div>
          {betaMode && test.folder_id && (
            <button
              type="button"
              className={`learning-mode-toggle${learningMode ? " learning-mode-toggle--on" : ""}`}
              onClick={toggleLearningMode}
              aria-pressed={learningMode}
              title="Learning Mode lets you highlight text and ask Kojo, grounded in your notes"
            >
              <GraduationCap size={15} />
              Learning Mode
            </button>
          )}
        </header>
        {toolsEnabled && question && (
          <div className="test-tools-wrap">
            <div className="test-tools-bar">
              <button
                type="button"
                className={`test-tool-btn${navOpen ? " test-tool-btn--active" : ""}`}
                onClick={() => setNavOpen((open) => !open)}
                aria-expanded={navOpen}
              >
                <LayoutGrid size={15} />
                Questions
              </button>
              <button
                type="button"
                className={`test-tool-btn${bookmarks.has(question.id) ? " test-tool-btn--active" : ""}`}
                onClick={toggleBookmark}
                title="Bookmark this question to come back to it"
              >
                <Bookmark size={15} />
                {bookmarks.has(question.id) ? "Stuck" : "Mark stuck"}
              </button>
              {HIGHLIGHT_SUPPORTED && (
                <button
                  type="button"
                  className={`test-tool-btn${highlightMode ? " test-tool-btn--active" : ""}`}
                  onClick={() => setHighlightMode((on) => !on)}
                  aria-pressed={highlightMode}
                  title="Highlight text in the question"
                >
                  <Highlighter size={15} />
                  Highlight
                </button>
              )}
              <button
                type="button"
                className={`test-tool-btn${notesOpen ? " test-tool-btn--active" : ""}`}
                onClick={() => setNotesOpen((open) => !open)}
                aria-pressed={notesOpen}
              >
                <NotebookPen size={15} />
                Notes
              </button>
              <TestTimer key={restartCount} storageKey={scopeKey(toolKeys.timer(numericTestId))} />
              <button type="button" className="test-tool-btn" onClick={() => setConfirmRestart(true)}>
                <UndoIcon size={15} />
                Restart test
              </button>
            </div>
            {navOpen && (
              <div className="test-nav-pop" role="menu">
                <div className="test-nav-pop-head">
                  <span>Jump to question</span>
                  <button type="button" className="test-nav-pop-close" onClick={() => setNavOpen(false)} aria-label="Close">
                    <CloseIcon size={15} />
                  </button>
                </div>
                <div className="test-nav-grid">
                  {built.screens.map((members, screenNumber) => {
                    const anchor = test.questions[members[0]];
                    const doneParts = members.filter((i) => {
                      const item = test.questions[i];
                      return isQuestionAnswered(item, answers[item.id], hasScratchWork(item.id));
                    }).length;
                    const answered = doneParts === members.length;
                    const marked = bookmarks.has(anchor.id);
                    const isProblem = Boolean(anchor.group);
                    return (
                      <button
                        key={anchor.id}
                        type="button"
                        className={`test-nav-chip${screenNumber === screenIndex ? " test-nav-chip--current" : ""}${answered ? " test-nav-chip--answered" : ""}${marked ? " test-nav-chip--marked" : ""}`}
                        onClick={() => {
                          setIndex(members[0]);
                          setNavOpen(false);
                        }}
                        title={isProblem ? `${doneParts} of ${members.length} parts answered` : undefined}
                      >
                        <span>{screenNumber + 1}</span>
                        {isProblem && !answered ? (
                          <small className="test-nav-chip-parts">{doneParts}/{members.length}</small>
                        ) : null}
                        {marked ? <Flag size={11} className="test-nav-chip-flag" /> : null}
                      </button>
                    );
                  })}
                </div>
                <div className="test-nav-legend">
                  <span><i className="test-nav-dot test-nav-dot--answered" /> Answered</span>
                  <span><Flag size={11} /> Stuck</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <main className="question-wrap">
        {generationMeta?.fallback_used ? (
          <div className="generation-banner generation-banner-warning">
            Question generation used fallback content because the model response was unavailable or invalid.
            <span>
              Reason: {generationMeta.fallback_reason ?? "unknown"}. These questions may be less grounded in your uploaded notes.
            </span>
          </div>
        ) : generationMeta?.retrieval_enabled ? (
          <div className="generation-banner generation-banner-info">
            Questions were retrieval-grounded using {generationMeta.retrieval_selected_chunks} of {generationMeta.retrieval_total_chunks} note chunks.
          </div>
        ) : null}
        {learningActive && (
          <div className="learning-mode-bar">
            <span className="learning-mode-bar-hint">
              <SparklesIcon size={14} />
              Highlight any text to ask Kojo, grounded in your notes.
            </span>
            <button type="button" className="learning-mode-ask-btn" onClick={() => setKojoOpen(true)}>
              <KojoMascot state="idle" />
              Ask Kojo
            </button>
          </div>
        )}
        {isGenerating ? (
          <div className="generation-banner generation-banner-streaming">
            <Loader2 size={14} className="spin" />
            Generating questions... {loadedCount} of {totalSlots} ready. You can start answering now.
          </div>
        ) : genFailed ? (
          <div className="generation-banner generation-banner-warning">
            Generation stopped early. {loadedCount} of {expectedCount} questions are available.
            <span>
              {test.generation_error
                ? `Reason: ${test.generation_error}`
                : "You can take these now, or retry generation from the folder."}
            </span>
          </div>
        ) : null}
        {(() => {
          if (!question) {
            // Belt and braces: only show the "writing..." slot while generation
            // is actually running. If the index is out of range after generation
            // ended, the clamp effect snaps it back to the last real question on
            // the next render, so render nothing for that one frame instead of a
            // spinner that would never resolve.
            if (!isGenerating) return null;
            return (
              <Card className="question-card question-card--pending">
                <div className="test-pending-slot">
                  <Loader2 size={26} className="spin" />
                  <strong>Writing question {screenIndex + 1}...</strong>
                  <span className="muted">{loadedCount} of {totalSlots} questions ready</span>
                </div>
              </Card>
            );
          }
          const highlightHint = toolsEnabled && highlightMode ? (
            <div className="test-highlight-hint">
              <span><Highlighter size={14} /> Select text in the question to highlight it.</span>
              {(highlights[question.id]?.length ?? 0) > 0 ? (
                <button type="button" className="test-highlight-clear" onClick={clearCurrentHighlights}>
                  <Eraser size={13} /> Clear
                </button>
              ) : null}
            </div>
          ) : null;
          const stuckBadge = toolsEnabled && bookmarks.has(question.id) ? (
            <span className="question-stuck-badge"><Flag size={12} /> Stuck</span>
          ) : null;
          const setupKey = question.group ? `setup:${question.group.id}` : "";
          const setupFolded = folded.has(setupKey);
          const questionCard = isGroupScreen && question.group ? (
            <Card className="question-card question-card--problem">
              <div className="question-card-top">
                <span className="pill">
                  {question.group.label ? `Problem ${question.group.label}` : "Problem"}
                </span>
                <span className="muted small">{screenQuestions.length} part{screenQuestions.length === 1 ? "" : "s"}</span>
                {stuckBadge}
                {question.group.stem ? (
                  <button
                    type="button"
                    className="question-fold-toggle"
                    onClick={() => toggleFold(setupKey)}
                    aria-expanded={!setupFolded}
                    aria-controls={`problem-setup-${question.group.id}`}
                  >
                    {setupFolded ? "Show setup" : "Hide setup"}
                    <ChevronDownIcon size={16} className="question-fold-chevron" />
                  </button>
                ) : null}
              </div>
              {highlightHint}
              {question.group.stem && !setupFolded ? (
                <div
                  id={`problem-setup-${question.group.id}`}
                  className="test-question-markdown question-problem-setup"
                  ref={questionTextRef}
                  onMouseUp={toolsEnabled ? captureHighlight : undefined}
                  onTouchEnd={toolsEnabled ? captureHighlight : undefined}
                >
                  <MarkdownContent content={question.group.stem} />
                </div>
              ) : null}
              {screenQuestions.map((part) => {
                const partFolded = folded.has(`part:${part.id}`);
                const partAnswered = isQuestionAnswered(part, answers[part.id], hasScratchWork(part.id));
                return (
                  <section
                    key={part.id}
                    className={`question-part${partFolded ? " question-part--folded" : ""}`}
                    aria-label={`Part ${part.part_label ?? ""}`}
                  >
                    <button
                      type="button"
                      className="question-part-head"
                      onClick={() => toggleFold(`part:${part.id}`)}
                      aria-expanded={!partFolded}
                      aria-controls={`question-part-body-${part.id}`}
                    >
                      <strong>({part.part_label ?? "?"})</strong>
                      <span className="pill">{questionTypeLabel(part)}</span>
                      {partAnswered ? (
                        <span className="question-part-done"><CheckIcon size={14} /> Answered</span>
                      ) : null}
                      <ChevronDownIcon size={18} className="question-fold-chevron" />
                    </button>
                    {partFolded ? null : (
                      <div id={`question-part-body-${part.id}`} className="question-part-body">
                        <div className="test-question-markdown question-part-text">
                          <MarkdownContent content={part.question_text} />
                        </div>
                        {renderAnswer(part)}
                      </div>
                    )}
                  </section>
                );
              })}
            </Card>
          ) : (
            <Card className="question-card">
              <div className="question-card-top">
                <span className="pill">{questionTypeLabel(question)}</span>
                {stuckBadge}
              </div>
              {highlightHint}
              <div
                className="test-question-markdown"
                ref={questionTextRef}
                onMouseUp={toolsEnabled ? captureHighlight : undefined}
                onTouchEnd={toolsEnabled ? captureHighlight : undefined}
              >
                {/* Older coding problems are one run-on paragraph; lay them out in sections. */}
                <MarkdownContent content={inputFor(question) === "code" ? formatCodingProblem(question.question_text) : question.question_text} />
              </div>
              {renderAnswer(question)}
            </Card>
          );
          if (learningActive && test.folder_id) {
            return (
              <SelectionKojoAssistant
                folderId={test.folder_id}
                folderName={test.folder_name ?? "this folder"}
              >
                {questionCard}
              </SelectionKojoAssistant>
            );
          }
          return questionCard;
        })()}

        {draftSaveFailed && (
          <p className="form-error" role="status">
            Your latest answers haven't saved yet. Keep this tab open, we'll keep trying.
          </p>
        )}

        <div className="question-nav">
          <Button variant="secondary" disabled={previousIndex === index} icon={<ArrowLeftIcon size={18} />} onClick={() => setIndex(previousIndex)}>
            Previous
          </Button>
          {onLastReal ? (
            <Button disabled={!canSubmit || isSubmitting} icon={<Send size={18} />} onClick={handleSubmit}>
              {isSubmitting ? <InlineLoading label="Submitting" /> : "Submit"}
            </Button>
          ) : nextIndex === index ? (
            <Button variant="secondary" disabled icon={<Loader2 size={18} className="spin" />}>
              Generating...
            </Button>
          ) : (
            <Button icon={<ArrowRightIcon size={18} />} onClick={() => setIndex(nextIndex)}>
              Next
            </Button>
          )}
        </div>
      </main>

      {toolsEnabled && notesOpen && (
        <div className="test-notes-panel">
          <div className="test-notes-head">
            <span><NotebookPen size={15} /> Scratch notes</span>
            <button type="button" className="test-notes-close" onClick={() => setNotesOpen(false)} aria-label="Close notes">
              <CloseIcon size={16} />
            </button>
          </div>
          <textarea
            className="test-notes-textarea"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Jot down your working, formulas, or things to revisit..."
          />
          <p className="test-notes-hint">Saved on this device for this test.</p>
        </div>
      )}

      {kojoOpen && test && (
        <KojoHelpChat
          testId={numericTestId}
          storageKey={`test:${numericTestId}`}
          subtitle={test.title}
          onClose={() => setKojoOpen(false)}
          buildContext={buildTestKojoContext}
          buildTestRef={buildTestKojoRef}
          customInstruction="You're helping a student during a practice test in Learning Mode. Help them understand the underlying concept and reason toward the answer. Guide their thinking, do not just hand over the final answer to the test question."
          provider={generationProvider}
          strictness={kojoStrictness}
          contractNote="Kojo won't solve this question, it'll guide you."
          emptyTitle="Stuck on this question?"
          emptySub="Ask Kojo about the concept behind it. I'll guide your thinking instead of handing over the answer."
          suggestions={["Explain the concept this question is testing", "Give me a hint without the answer", "What should I review first?"]}
        />
      )}

      {isSubmitting ? (
        <ProgressOverlay
          eyebrow="Marking"
          title="Grading your test"
          percent={grading.percent}
          stages={gradingStages}
          activeStage={grading.activeStage}
          note={
            hasWrittenAnswers
              ? "Kojo reads every written answer, which is the slow part. Keep this page open."
              : "Keep this page open. Your results are almost ready."
          }
        />
      ) : null}
    </div>
  );
}

function MCQQuestion({
  question,
  answer,
  onAnswer,
  toolsEnabled = false,
  crossed = [],
  onToggleCross,
}: {
  question: Question;
  answer?: string;
  onAnswer: (answer: string) => void;
  toolsEnabled?: boolean;
  crossed?: string[];
  onToggleCross?: (optionId: string) => void;
}) {
  return (
    <div className="option-grid">
      {question.options.map((option, optionIndex) => {
        const selected = answer === option.text;
        const optionId = String(option.id);
        const isCrossed = crossed.includes(optionId);
        return (
          <div className={`option-row${isCrossed ? " option-row--crossed" : ""}`} key={option.id}>
            <button
              className={`option-button ${selected ? "selected" : ""}`}
              disabled={isCrossed}
              onClick={() => onAnswer(option.text)}
              type="button"
            >
              <span className="option-label">{String.fromCharCode(65 + optionIndex)}</span>
              <div className="test-option-markdown">
                <MarkdownContent content={option.text} />
              </div>
              {selected ? <CheckIcon size={18} /> : null}
            </button>
            {toolsEnabled && onToggleCross ? (
              <button
                type="button"
                className={`option-cross-btn${isCrossed ? " option-cross-btn--on" : ""}`}
                onClick={() => {
                  if (!isCrossed && selected) onAnswer("");
                  onToggleCross(optionId);
                }}
                aria-pressed={isCrossed}
                title={isCrossed ? "Restore this option" : "Cross out this option"}
              >
                <Strikethrough size={15} />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// True/False renders the two stored options ("True"/"False") as distinct buttons.
function TFQuestion({
  question,
  answer,
  onAnswer,
}: {
  question: Question;
  answer?: string;
  onAnswer: (answer: string) => void;
}) {
  return (
    <div className="tf-grid">
      {question.options.map((option) => {
        const selected = answer === option.text;
        const isTrue = option.text.trim().toLowerCase() === "true";
        return (
          <button
            key={option.id}
            type="button"
            className={`tf-button${isTrue ? " tf-true" : " tf-false"}${selected ? " selected" : ""}`}
            onClick={() => onAnswer(option.text)}
          >
            {isTrue ? <CheckIcon size={22} /> : <CloseIcon size={22} />}
            <span>{option.text}</span>
          </button>
        );
      })}
    </div>
  );
}

// Multiple Select: answer is a JSON array of the selected option texts.
function MSQuestion({
  question,
  answer,
  onAnswer,
}: {
  question: Question;
  answer?: string;
  onAnswer: (answer: string) => void;
}) {
  const selected = useMemo<string[]>(() => {
    if (!answer) return [];
    try {
      const parsed = JSON.parse(answer);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }, [answer]);

  function toggle(text: string) {
    const next = selected.includes(text) ? selected.filter((t) => t !== text) : [...selected, text];
    onAnswer(JSON.stringify(next));
  }

  return (
    <div className="option-grid">
      <p className="ms-hint">Select all that apply.</p>
      {question.options.map((option) => {
        const isSelected = selected.includes(option.text);
        return (
          <button
            key={option.id}
            type="button"
            className={`option-button ms-option ${isSelected ? "selected" : ""}`}
            onClick={() => toggle(option.text)}
          >
            <span className={`ms-check${isSelected ? " on" : ""}`}>{isSelected ? <CheckIcon size={15} /> : null}</span>
            <div className="test-option-markdown">
              <MarkdownContent content={option.text} />
            </div>
          </button>
        );
      })}
    </div>
  );
}

// Ranking: answer is a JSON array of option texts in the student's chosen order.
function RankQuestion({
  question,
  answer,
  onAnswer,
}: {
  question: Question;
  answer?: string;
  onAnswer: (answer: string) => void;
}) {
  const order = useMemo<string[]>(() => {
    if (answer) {
      try {
        const parsed = JSON.parse(answer);
        if (Array.isArray(parsed) && parsed.length === question.options.length) return parsed.map(String);
      } catch {
        // fall through to the option order
      }
    }
    return question.options.map((option) => option.text);
  }, [answer, question.options]);

  // Persist the initial order once so the question counts as answered even if the
  // student never reorders it (they just risk getting it wrong, all-or-nothing).
  useEffect(() => {
    if (!answer) onAnswer(JSON.stringify(question.options.map((option) => option.text)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    onAnswer(JSON.stringify(next));
  }

  return (
    <div className="rank-list">
      <p className="ms-hint">Put these in the correct order. Top is first.</p>
      {order.map((text, position) => (
        <div key={text} className="rank-item">
          <span className="rank-num">{position + 1}</span>
          <div className="rank-item-text test-option-markdown">
            <MarkdownContent content={text} />
          </div>
          <div className="rank-item-actions">
            <button type="button" onClick={() => move(position, -1)} disabled={position === 0} aria-label="Move up">
              <ChevronUpIcon size={16} />
            </button>
            <button type="button" onClick={() => move(position, 1)} disabled={position === order.length - 1} aria-label="Move down">
              <ChevronDownIcon size={16} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// The question index one screen forward or back. While a test is still
// generating, one pending slot past the last loaded question is reachable (a
// spinner), never past the expected end. A multi-part problem is one screen
// (GH #151), so stepping skips over its other parts.
function stepIndex(direction: 1 | -1, current: number, test: TestTake | null, built: QuestionScreens): number {
  if (!test) return current;
  const loaded = test.questions.length;
  const generating = (test.generation_status ?? "ready") === "generating";
  const expected = test.expected_question_count ?? loaded;
  const maxIndex = generating ? Math.min(loaded, Math.max(expected - 1, 0)) : loaded - 1;
  if (direction < 0) {
    if (current >= loaded) return loaded > 0 ? screenAnchor(built, loaded - 1) : 0;
    const screen = built.screenOf[current] ?? 0;
    return screen > 0 ? built.screens[screen - 1][0] : current;
  }
  if (current >= loaded) return current;
  const screen = built.screenOf[current] ?? 0;
  if (screen < built.screens.length - 1) return built.screens[screen + 1][0];
  return generating && maxIndex >= loaded ? loaded : current;
}

function questionTypeLabel(question: Question): string {
  switch (question.type) {
    case "MCQ":
      return "Multiple choice";
    case "TF":
      return "True or false";
    case "MS":
      return "Multiple select";
    case "RANK":
      return "Ranking";
    default:
      return "Written";
  }
}

// hasWork: true when the question carries a non-empty scratch-pad drawing
// (STEM Scratch Pad feature). A drawing alone counts as answered, since a
// draw-only submission is legal (no typed answer required).
function isQuestionAnswered(question: Question, answer?: string, hasWork = false): boolean {
  if (hasWork) return true;
  if (!answer || !answer.trim()) return false;
  if (question.type === "MS") {
    try {
      const parsed = JSON.parse(answer);
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  }
  return answer.trim().length > 0;
}
