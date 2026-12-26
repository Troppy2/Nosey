// Persistence for an in-progress Mock Interview.
//
// The interview flow spans several routes (setup, stage1, stage2, stage3,
// summary). Previously all cross-page state lived only in React Router's
// location.state, so a refresh wiped everything (Stage 1 even re-rolled to new
// problems). This module snapshots the whole run to localStorage, user-scoped
// via scopeKey, so any page can rehydrate on reload and the setup screen can
// offer a "Resume" entry point.
//
// localStorage is the fast path, not the source of truth: every save also pushes
// the snapshot to the server (debounced, flushed on tab hide/close), and
// hydrateMockProgress takes whichever copy is newer on mount. This is the same
// shape as KojoCode's code-workspace sync, and it is what lets a run survive a
// cleared cache or move to another device.

import { getMockInterviewSession, isGuestSession, scopeKey, syncMockProgress } from "./api";
import type { CompanyKey, InterviewLevel, InterviewProblem } from "../data/mockInterviewProblems";
import type {
  CodingProblemInfo,
  InterviewChatMessage,
  MockCustomConfig,
  ResumeScreenResult,
  Stage1QuestionResult,
  AiCodingHistoryTurn,
  AiCodingResult,
  AiCodingTask,
  AiCodingTaskFile,
  SysDesignPrompt,
  SysDesignResult,
} from "./types";
import { LOOP_STAGES, type LoopStageKey } from "../data/mockInterviewLoop";

// A company selection is one of the built-in keys or "custom" (built from a job
// description). Kept as a union so localStorage snapshots survive both.
export type MockCompany = CompanyKey | "custom";

export type MockStageKey = LoopStageKey | "summary";

export type ResumeProgress = {
  inputText: string;
  fileName: string | null;
  result: ResumeScreenResult | null;
  completed: boolean;
  // Resume deep dive (the grill that follows the scan). Optional because runs from
  // before this round existed, and runs that skipped it, have none.
  grillMessages?: InterviewChatMessage[];
  grillCoveredGoals?: string[];
  grillFollowups?: number;
  grillDone?: boolean;
};

export type Stage1QuestionProgress = {
  slug: string;
  title: string;
  difficulty: string;
  topics: string[];
  code: string;
  notes: string;
  timeUsedMs: number;
  // Epoch ms when this question's clock is running, 0 when paused. Persisting
  // an absolute timestamp keeps the OA clock honest across a reload (time does
  // not pause while the candidate is away, just like a real assessment).
  startedAt: number;
  isExpired: boolean;
  ranOnce: boolean;
  lastTestsPassed: number;
  lastTestsTotal: number;
  lastAllPassed: boolean;
  /** Hidden tests: inputs from the model, expected outputs computed by running its reference. */
  hidden?: HiddenTestState;
  /** Latest hidden run, and the code it ran against (a stale run is redone on submit). */
  hiddenPassed?: number;
  hiddenTotal?: number;
  hiddenFailures?: HiddenFailure[];
  hiddenCode?: string;
};

export type HiddenTestCase = { input: string; expected: string };
export type HiddenFailure = { input: string; expected: string; actual: string };
export type HiddenTestState = { status: "ready"; cases: HiddenTestCase[] } | { status: "unavailable" };

export type Stage1Progress = {
  problems: InterviewProblem[];
  questions: Stage1QuestionProgress[];
  currentIdx: number;
  submitted: boolean;
  results?: Stage1QuestionResult[];
  /** The assessment is paused: no question's clock is running. */
  paused?: boolean;
};

export type Stage2Progress = {
  messages: InterviewChatMessage[];
  /** The problem on screen, set once Kojo presents it. */
  codingProblem: CodingProblemInfo | null;
  code: string;
  codeFeedback: string | null;
  submitted: boolean;
  coveredGoals?: string[];
  /** Answers on the current step that did not finish it (server-owned, echoed back). */
  followups?: number;
  /** Picked by /stage2/problem at the start, held until Kojo presents it. */
  preparedProblem?: CodingProblemInfo | null;
  hintsUsed?: number;
  /** Epoch ms when the 45 minute clock started (moved forward by every pause). */
  startedAt?: number;
  /** Epoch ms the round was paused at; null or missing while the clock runs. */
  pausedAt?: number | null;
  timeUp?: boolean;
  samplesPassed?: number;
  samplesTotal?: number;
  verdict?: string | null;
};

export type Stage3Progress = {
  messages: InterviewChatMessage[];
  isDone: boolean;
  coveredGoals?: string[];
};

export type AiCodingProgress = {
  task: AiCodingTask | null;
  files: AiCodingTaskFile[];
  history: AiCodingHistoryTurn[];
  submitted: boolean;
  startedAt?: number;
  pausedAt?: number | null;
  result?: AiCodingResult | null;
};

export type SysDesignProgress = {
  messages: InterviewChatMessage[];
  /** The typed design doc, one entry per framework phase. */
  sections: Record<string, string>;
  /** The whiteboard, serialized (ScratchPad format). */
  pad: string;
  /** The board as it was last sent to Kojo, so it is only re-sent when it changes. */
  sentPad?: string;
  prompt?: SysDesignPrompt | null;
  coveredGoals?: string[];
  followups?: number;
  startedAt?: number;
  pausedAt?: number | null;
  timeUp?: boolean;
  submitted?: boolean;
  result?: SysDesignResult | null;
};

export type MockProgress = {
  sessionId: number;
  company: MockCompany;
  level?: InterviewLevel;
  customCompany?: string;
  customConfig?: MockCustomConfig;
  selectedStages: string[];
  updatedAt: number;
  resume?: ResumeProgress;
  stage1?: Stage1Progress;
  stage2?: Stage2Progress;
  aicoding?: AiCodingProgress;
  sysdesign?: SysDesignProgress;
  stage3?: Stage3Progress;
};

export type ActiveMockPointer = {
  sessionId: number;
  company: MockCompany;
  level?: InterviewLevel;
  customCompany?: string;
  selectedStages: string[];
  updatedAt: number;
};

const ACTIVE_KEY = "nosey_mock_active";

function progressKey(sessionId: number): string {
  return scopeKey(`nosey_mock_${sessionId}`);
}

export function loadMockProgress(sessionId: number): MockProgress | null {
  try {
    const raw = localStorage.getItem(progressKey(sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MockProgress;
    if (!parsed || parsed.sessionId !== sessionId) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Debounced cloud push. Stage pages save on nearly every keystroke, so pushing on
// each save would hammer the API; the snapshot is coalesced and sent once things go
// quiet, and flushed immediately when the tab is hidden or closed.
const CLOUD_SYNC_DELAY_MS = 1500;
let cloudTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCloud: { sessionId: number; body: string } | null = null;
let flushListenersBound = false;

function pushPendingCloudSync(): void {
  if (!pendingCloud) return;
  const { sessionId, body } = pendingCloud;
  pendingCloud = null;
  if (cloudTimer) {
    clearTimeout(cloudTimer);
    cloudTimer = null;
  }
  // Best effort: localStorage already has the snapshot, so a failed push just means
  // this device stays ahead of the server until the next save.
  syncMockProgress(sessionId, body).catch(() => {});
}

function bindFlushListeners(): void {
  if (flushListenersBound || typeof window === "undefined") return;
  flushListenersBound = true;
  window.addEventListener("beforeunload", pushPendingCloudSync);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") pushPendingCloudSync();
  });
}

function scheduleCloudSync(record: MockProgress): void {
  if (isGuestSession()) return;
  bindFlushListeners();
  // Only one push is ever pending. If it belongs to a different session (the user
  // navigated between runs inside the debounce window) flush it first, otherwise
  // that session's last edit would be dropped on the floor.
  if (pendingCloud && pendingCloud.sessionId !== record.sessionId) {
    pushPendingCloudSync();
  }
  pendingCloud = { sessionId: record.sessionId, body: JSON.stringify(record) };
  if (cloudTimer) clearTimeout(cloudTimer);
  cloudTimer = setTimeout(pushPendingCloudSync, CLOUD_SYNC_DELAY_MS);
}

export function saveMockProgress(progress: MockProgress): void {
  const record: MockProgress = { ...progress, updatedAt: Date.now() };
  try {
    localStorage.setItem(progressKey(progress.sessionId), JSON.stringify(record));
    const pointer: ActiveMockPointer = {
      sessionId: record.sessionId,
      company: record.company,
      level: record.level,
      customCompany: record.customCompany,
      selectedStages: record.selectedStages,
      updatedAt: record.updatedAt,
    };
    localStorage.setItem(scopeKey(ACTIVE_KEY), JSON.stringify(pointer));
  } catch {
    // Storage full or unavailable. The cloud push below still runs, so the run is
    // not lost, it just will not survive a reload offline.
  }
  scheduleCloudSync(record);
}

// Reconcile local and server snapshots for one session and return the winner.
// Newer updatedAt wins outright: both copies describe the same forward-only run, so
// the later write is strictly more complete. A server win is written back to
// localStorage so the rest of the page can keep reading locally as before.
export async function hydrateMockProgress(sessionId: number): Promise<MockProgress | null> {
  const local = loadMockProgress(sessionId);
  if (isGuestSession()) return local;
  let remote: MockProgress | null = null;
  try {
    const session = await getMockInterviewSession(sessionId);
    if (!session?.progress_json) return local;
    const parsed = JSON.parse(session.progress_json) as MockProgress;
    if (!parsed || parsed.sessionId !== sessionId) return local;
    if (local && local.updatedAt >= (parsed.updatedAt ?? 0)) return local;
    remote = parsed;
  } catch {
    // Offline, or the session is gone: carry on with whatever is local.
    return local;
  }

  // Caching the winner locally is an optimisation, so a full storage quota must not
  // cost us the newer snapshot we just fetched.
  try {
    localStorage.setItem(progressKey(sessionId), JSON.stringify(remote));
    const pointer: ActiveMockPointer = {
      sessionId: remote.sessionId,
      company: remote.company,
      level: remote.level,
      customCompany: remote.customCompany,
      selectedStages: remote.selectedStages,
      updatedAt: remote.updatedAt,
    };
    localStorage.setItem(scopeKey(ACTIVE_KEY), JSON.stringify(pointer));
  } catch {
    // Storage unavailable. The run still resumes, it just re-fetches next time.
  }
  return remote;
}

export function clearMockProgress(sessionId: number): void {
  try {
    localStorage.removeItem(progressKey(sessionId));
    const active = getActiveMockSession();
    if (active && active.sessionId === sessionId) {
      localStorage.removeItem(scopeKey(ACTIVE_KEY));
    }
  } catch {
    // ignore
  }
}

export function getActiveMockSession(): ActiveMockPointer | null {
  try {
    const raw = localStorage.getItem(scopeKey(ACTIVE_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as ActiveMockPointer;
  } catch {
    return null;
  }
}

export function clearActiveMockSession(): void {
  try {
    localStorage.removeItem(scopeKey(ACTIVE_KEY));
  } catch {
    // ignore
  }
}

// ── Loop order ──────────────────────────────────────────────────────────────

export function stageRoute(sessionId: number | string, stage: string): string {
  return `/mock-interview/${sessionId}/${stage}`;
}

/** The chosen stage after `current`, or "summary". */
function nextStageKey(selectedStages: string[], current: LoopStageKey): LoopStageKey | "summary" {
  const after = LOOP_STAGES.slice(LOOP_STAGES.findIndex((s) => s.key === current) + 1);
  return after.find((s) => selectedStages.includes(s.key))?.key ?? "summary";
}

export function nextStageRoute(sessionId: number | string, selectedStages: string[], current: LoopStageKey): string {
  return stageRoute(sessionId, nextStageKey(selectedStages, current));
}

const STAGE_NAMES: Record<LoopStageKey | "summary", string> = {
  resume: "the resume screen",
  stage1: "the online assessment",
  stage2: "the technical round",
  aicoding: "the assisted coding round",
  sysdesign: "the system design round",
  stage3: "the behavioral round",
  summary: "your debrief",
};

/** What comes next, in words: "Moving to the behavioral round". */
export function nextStageName(selectedStages: string[], current: LoopStageKey): string {
  return STAGE_NAMES[nextStageKey(selectedStages, current)];
}

/** The session's system design question, null before one is picked. */
export function sessionSdPrompt(session: { sysdesign_prompt?: string | null } | null | undefined): SysDesignPrompt | null {
  try {
    return session?.sysdesign_prompt ? (JSON.parse(session.sysdesign_prompt) as SysDesignPrompt) : null;
  } catch {
    return null;
  }
}

/** Phases where the drawing matters enough to look at it along with an answer. */
const BOARD_PHASES = ["high_level", "deep_dive"];

export function shouldSendBoard(currentPhase: string | null, pad: string, sentPad: string): boolean {
  return Boolean(pad) && pad !== sentPad && BOARD_PHASES.includes(currentPhase ?? "");
}

// Routes the user to the first stage the saved progress has not finished.
export function resumeRouteFor(progress: MockProgress): string {
  const finished: Record<LoopStageKey, boolean> = {
    resume: Boolean(progress.resume?.completed),
    stage1: Boolean(progress.stage1?.submitted),
    stage2: Boolean(progress.stage2?.submitted),
    aicoding: Boolean(progress.aicoding?.submitted),
    sysdesign: Boolean(progress.sysdesign?.submitted),
    stage3: Boolean(progress.stage3?.isDone),
  };
  const open = LOOP_STAGES.find((s) => progress.selectedStages.includes(s.key) && !finished[s.key]);
  return stageRoute(progress.sessionId, open?.key ?? "summary");
}

/** Longest single answer the interview rounds accept. Mirrors MAX_ANSWER_CHARS in the
 *  backend's mock_interview_schema.py. */
export const MAX_ANSWER_CHARS = 12000;

/** Too long to send: the message to show instead, or null when it fits. */
export function answerTooLong(text: string): string | null {
  return text.length > MAX_ANSWER_CHARS
    ? `That answer is ${text.length.toLocaleString()} characters; the limit is ${MAX_ANSWER_CHARS.toLocaleString()}. Shorten it and send again.`
    : null;
}

// Older runs stored failed turns as a fake interviewer line. It is not something Kojo
// said, so it never goes back to the model.
const FAILED_TURN = "(Connection error. Please try again.)";

export function sendableHistory(history: InterviewChatMessage[]): InterviewChatMessage[] {
  return history.filter((m) => !(m.role === "interviewer" && m.content === FAILED_TURN));
}
