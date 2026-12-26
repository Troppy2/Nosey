import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { Button } from "../components/Button";
import { TextArea } from "../components/Field";
import { MarkdownContent } from "../components/MarkdownContent";
import { MockLoader } from "../components/MockLoader";
import { MockPauseOverlay } from "../components/MockPauseOverlay";
import { MockProgressGate } from "../components/MockProgressGate";
import { ResizeHandle, usePaneSize } from "../components/ResizeHandle";
import {
  ScratchPadBoard,
  emptyScratchPad,
  exportScratchPadPng,
  parseScratchPadJson,
  serializeScratchPad,
  type ScratchPadData,
} from "../components/ScratchPad";
import { SdGradeResult } from "../components/SdGradeResult";
import { SdSolutionVideo } from "../components/SdSolutionVideo";
import { VoiceRoom } from "../components/VoiceRoom";
import { VoiceStartCard } from "../components/VoiceStart";
import { COMPANY_OPTIONS, type CompanyKey } from "../data/mockInterviewProblems";
import { SD_DESIGN_SECTIONS } from "../data/systemDesign/rubric";
import { AlertIcon, MaximizeIcon, RestoreIcon } from "../icons";
import { fetchSysDesignPrompt, scopeKey, sendSysDesignMessage, submitSysDesign } from "../lib/api";
import { formatAway, useAwayGaps } from "../lib/awayClock";
import {
  answerTooLong,
  clearActiveMockSession,
  loadMockProgress,
  nextStageName,
  nextStageRoute,
  saveMockProgress,
  sendableHistory,
  sessionSdPrompt,
  shouldSendBoard,
  type MockCompany,
  type MockProgress,
} from "../lib/mockInterview";
import { EASE_SETTLE, prefersReducedMotion } from "../lib/motion";
import { toast } from "../lib/toast";
import type {
  InterviewChatMessage,
  MockInterviewSession,
  SysDesignPrompt,
  SysDesignResult,
  SysDesignTurnEvent,
} from "../lib/types";
import { useInterviewerVoice } from "../lib/voice";
import "../styles/components/mock-debrief.css";
import "../styles/components/mock-sysdesign.css";

const ROUND_MINUTES = 45;
/** A unit mock is shorter and has no pass or fail. */
const UNIT_MINUTES = 25;
const PHASES = SD_DESIGN_SECTIONS.map((section) => section.id);
const STEP_NAMES = SD_DESIGN_SECTIONS.map((section) => section.label);
const MAX_SECTION = 6000;

export default function MockInterviewSysDesign() {
  const { sessionId } = useParams<{ sessionId: string }>();
  return (
    <MockProgressGate
      sessionId={Number(sessionId)}
      label="Loading your interview"
      tone="room"
      render={(stored) => <SysDesignRunner stored={stored} />}
    />
  );
}

function SysDesignRunner({ stored }: { stored: MockProgress | null }) {
  const { sessionId } = useParams<{ sessionId: string }>();
  const numericSessionId = Number(sessionId);
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { session?: MockInterviewSession; selectedStages?: string[] } | null;

  const rawCompany = (state?.session?.company ?? stored?.company ?? "random") as MockCompany;
  const companyLabel =
    rawCompany === "custom"
      ? state?.session?.custom_company ?? stored?.customCompany ?? "Custom"
      : COMPANY_OPTIONS.find((c) => c.key === (rawCompany as CompanyKey))?.label ?? rawCompany;
  const selectedStages = state?.selectedStages ?? stored?.selectedStages ?? ["sysdesign"];
  const saved = stored?.sysdesign;

  const [messages, setMessages] = useState<InterviewChatMessage[]>(() => saved?.messages ?? []);
  const [sections, setSections] = useState<Record<string, string>>(() => saved?.sections ?? {});
  const [pad, setPad] = useState<ScratchPadData>(() => (saved?.pad ? parseScratchPadJson(saved.pad) : emptyScratchPad()));
  const [sentPad, setSentPad] = useState(() => saved?.sentPad ?? "");
  const [prompt, setPrompt] = useState<SysDesignPrompt | null>(() => saved?.prompt ?? sessionSdPrompt(state?.session));
  const isUnitMock = Boolean(prompt?.unit);
  const roundMinutes = isUnitMock ? UNIT_MINUTES : ROUND_MINUTES;
  const home = isUnitMock ? "/system-design" : "/mock-interview";
  const [coveredGoals, setCoveredGoals] = useState<string[]>(() => saved?.coveredGoals ?? []);
  const [followups, setFollowups] = useState(() => saved?.followups ?? 0);
  const [startedAt, setStartedAt] = useState(() => saved?.startedAt ?? Date.now());
  const [pausedAt, setPausedAt] = useState<number | null>(() => saved?.pausedAt ?? null);
  const [timeUp, setTimeUp] = useState(() => saved?.timeUp ?? false);
  const [submitted, setSubmitted] = useState(() => saved?.submitted ?? false);
  const [result, setResult] = useState<SysDesignResult | null>(() => saved?.result ?? null);

  const [initializing, setInitializing] = useState(() => (saved?.messages?.length ?? 0) === 0);
  const [started, setStarted] = useState(() => !initializing);
  const [initError, setInitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [turnError, setTurnError] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [view, setView] = useState<"notes" | "board">("notes");
  const [boardFull, setBoardFull] = useState(false);
  const [notesPct, setNotesPct] = usePaneSize("nosey_mock_sd_notes_pct");
  const [now, setNow] = useState(() => Date.now());
  const voice = useInterviewerVoice();
  const timeUpSent = useRef(saved?.timeUp ?? false);

  const serializedPad = pad.strokes.length ? serializeScratchPad(pad) : "";
  const currentPhase = PHASES.find((phase) => !coveredGoals.includes(phase)) ?? null;

  useEffect(() => {
    if (!Number.isFinite(numericSessionId)) return;
    const previous = loadMockProgress(numericSessionId);
    saveMockProgress({
      ...(previous ?? { sessionId: numericSessionId, company: rawCompany, selectedStages, updatedAt: Date.now() }),
      sessionId: numericSessionId,
      company: rawCompany,
      customCompany: state?.session?.custom_company ?? previous?.customCompany,
      selectedStages,
      updatedAt: Date.now(),
      sysdesign: {
        messages, sections, pad: serializedPad, sentPad, prompt, coveredGoals, followups,
        startedAt, pausedAt, timeUp, submitted, result,
      },
    });
    // Its feedback is the ending: nothing left for Mock Interviews to offer to resume.
    if (isUnitMock && submitted) clearActiveMockSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, sections, serializedPad, sentPad, prompt, coveredGoals, followups, startedAt, pausedAt, timeUp, submitted, result]);

  // The problem and Kojo's opening line, only for a fresh round.
  useEffect(() => {
    if (!initializing || !started) return;
    let cancelled = false;
    (async () => {
      try {
        const chosen = await fetchSysDesignPrompt(numericSessionId);
        const opening = await sendSysDesignMessage(numericSessionId, {
          message: null, history: [], coveredGoals: [], followupsOnCurrent: 0, sections: {},
        });
        if (cancelled) return;
        setPrompt(chosen);
        setMessages([{ role: "interviewer", content: opening.reply }]);
        setStartedAt(Date.now());
        setNow(Date.now());
      } catch (error) {
        if (!cancelled) setInitError(error instanceof Error ? error.message : "Failed to start interview.");
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [numericSessionId, initializing, started]);

  const remainingMs = Math.max(0, startedAt + roundMinutes * 60 * 1000 - (pausedAt ?? now));
  const paused = pausedAt !== null && !submitted;

  function pause() {
    if (pausedAt !== null || submitted || grading) return;
    voice.stop();
    setPausedAt(Date.now());
  }

  function resume() {
    if (pausedAt === null) return;
    const pausedFor = Date.now() - pausedAt;
    setStartedAt((s) => s + pausedFor);
    setPausedAt(null);
  }

  function leave() {
    if (!submitted && pausedAt === null && messages.length > 0) {
      const previous = loadMockProgress(numericSessionId);
      if (previous?.sysdesign) {
        saveMockProgress({ ...previous, updatedAt: Date.now(), sysdesign: { ...previous.sysdesign, pausedAt: Date.now() } });
      }
    }
    voice.stop();
    navigate(home);
  }

  useEffect(() => {
    if (submitted) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [submitted]);

  const away = useAwayGaps(
    !paused && !submitted ? scopeKey(`nosey_mock_sd_seen_${numericSessionId}`) : null,
    startedAt,
    (awayMs) => {
      setStartedAt((s) => s + awayMs);
      setNow(Date.now());
    },
  );
  useEffect(() => {
    if (away.note != null) toast.info(`Clock paused while you were away (${formatAway(away.note)})`);
  }, [away.note]);

  useEffect(() => {
    if (!confirmEnd) return;
    const timer = window.setTimeout(() => setConfirmEnd(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmEnd]);

  // Full screen grows out of the board's own spot and shrinks back into it. Only
  // the clip moves, so the canvas is laid out once, not on every frame.
  const boardRef = useRef<HTMLElement>(null);
  const boardSpot = useRef<string | null>(null);
  const closingBoard = useRef(false);

  function animateBoard(from: string, to: string) {
    const board = boardRef.current;
    if (!board?.animate || prefersReducedMotion()) return undefined;
    return board.animate({ clipPath: [from, to] }, { duration: 420, easing: EASE_SETTLE, fill: "both" });
  }

  function openBoard() {
    const spot = boardRef.current?.getBoundingClientRect();
    if (spot) {
      const right = document.documentElement.clientWidth - spot.right;
      const bottom = window.innerHeight - spot.bottom;
      boardSpot.current = `inset(${Math.max(0, spot.top)}px ${Math.max(0, right)}px ${Math.max(0, bottom)}px ${Math.max(0, spot.left)}px round 12px)`;
    }
    setBoardFull(true);
  }

  function closeBoard() {
    if (closingBoard.current) return;
    const shrink = boardSpot.current ? animateBoard("inset(0px round 0px)", boardSpot.current) : undefined;
    if (!shrink) {
      setBoardFull(false);
      return;
    }
    closingBoard.current = true;
    shrink.onfinish = () => {
      closingBoard.current = false;
      setBoardFull(false);
      // Let go of the clip only once the board is back in its place.
      requestAnimationFrame(() => shrink.cancel());
    };
  }

  useLayoutEffect(() => {
    if (!boardFull || !boardSpot.current) return;
    const grow = animateBoard(boardSpot.current, "inset(0px round 0px)");
    if (grow) grow.onfinish = () => grow.cancel();
  }, [boardFull]);

  const closeBoardRef = useRef(closeBoard);
  closeBoardRef.current = closeBoard;

  // The pad takes Escape first when something is selected on it.
  useEffect(() => {
    if (!boardFull) return;
    if (submitted) {
      setBoardFull(false);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) closeBoardRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boardFull, submitted]);

  async function finishRound(history: InterviewChatMessage[], ranOut: boolean) {
    if (grading || submitted) return;
    voice.stop();
    setGrading(true);
    setGradeError(null);
    try {
      const graded = await submitSysDesign(numericSessionId, {
        history: sendableHistory(history),
        sections,
        imageB64: exportScratchPadPng(pad),
        timeUp: ranOut,
      });
      setResult(graded);
      setSubmitted(true);
    } catch (error) {
      setGradeError(error instanceof Error ? error.message : "Grading failed. Try again.");
    } finally {
      setGrading(false);
    }
  }

  async function sendTurn(
    message: string | null,
    event: SysDesignTurnEvent | null = null,
    base: InterviewChatMessage[] = messages,
  ) {
    if (sending || submitted || grading || pausedAt !== null) return;
    const tooLong = message ? answerTooLong(message) : null;
    if (tooLong) {
      setTurnError(tooLong);
      return;
    }
    voice.stop();
    setTurnError(null);
    const nextHistory = message ? [...base, { role: "user" as const, content: message }] : base;
    setMessages(nextHistory);
    setSending(true);

    // A drawing goes along with an answer only during the design phases and only
    // when it changed; otherwise it is sent when asked for.
    const turnEvent: SysDesignTurnEvent | null =
      event ?? (message && shouldSendBoard(currentPhase, serializedPad, sentPad) ? "checkpoint" : null);
    const image = turnEvent ? exportScratchPadPng(pad) : null;
    const ranOut = timeUp || event === "time_up";

    try {
      const res = await sendSysDesignMessage(numericSessionId, {
        message,
        history: sendableHistory(base),
        coveredGoals,
        followupsOnCurrent: followups,
        sections,
        imageB64: image,
        event: turnEvent,
        minutesLeft: ranOut ? 0 : Math.ceil(remainingMs / 60000),
      });
      const finalHistory = [...nextHistory, { role: "interviewer" as const, content: res.reply }];
      setMessages(finalHistory);
      setCoveredGoals(res.covered_goals);
      setFollowups(res.followups_on_current);
      if (res.saw_drawing) setSentPad(serializedPad);
      if (res.is_done) void finishRound(finalHistory, ranOut);
      else void voice.speak(res.reply);
    } catch (error) {
      if (message) setTurnError(error instanceof Error ? error.message : "Kojo didn't get that. Try again.");
      else toast.error(error instanceof Error ? error.message : "Kojo didn't get that. Try again.");
    } finally {
      setSending(false);
    }
  }

  function retryTurn() {
    const last = messages[messages.length - 1];
    if (last?.role !== "user") {
      setTurnError(null);
      return;
    }
    void sendTurn(last.content, null, messages.slice(0, -1));
  }

  const sendTurnRef = useRef(sendTurn);
  sendTurnRef.current = sendTurn;

  useEffect(() => {
    if (remainingMs > 0 || timeUpSent.current || submitted || initializing || sending || paused || messages.length === 0 || !away.ready) return;
    timeUpSent.current = true;
    setTimeUp(true);
    void sendTurnRef.current(null, "time_up");
  }, [remainingMs, submitted, initializing, sending, paused, messages.length, away.ready]);

  const goOn = () => navigate(nextStageRoute(sessionId!, selectedStages, "sysdesign"), { state: { session: state?.session, selectedStages } });

  if (!started) {
    return (
      <VoiceStartCard
        title={isUnitMock ? "System design practice" : "System design interview"}
        subtitle={companyLabel}
        points={[
          `A ${roundMinutes} minute voice call with Kojo, a whiteboard and a notes doc.`,
          ...(isUnitMock ? ["Low stakes: you get feedback, not a pass or fail. Finishing counts as one problem solved today."] : []),
          "Work from requirements to trade-offs. Ask Kojo to take a look at your board any time.",
          "The clock starts when you press Start. Pick Kojo's voice first.",
        ]}
        onStart={() => setStarted(true)}
        onBack={() => navigate(home)}
      />
    );
  }

  if (initializing) {
    return (
      <MockLoader
        title="Kojo is joining the call"
        note="Choosing your design problem. About 10 seconds."
        slowNote="Still connecting. The call opens as soon as Kojo is ready."
        slowAfterMs={14000}
      />
    );
  }

  if (initError) {
    return (
      <div className="page page-narrow">
        <div className="card mock-error-card">
          <AlertIcon size={20} />
          <p>{initError}</p>
          <div className="button-row">
            <Button type="button" variant="ghost" onClick={() => navigate(home)}>
              {isUnitMock ? "Back to System Design" : "Back to Setup"}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setInitError(null);
                setInitializing(true);
              }}
            >
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const kojoLine = [...messages].reverse().find((m) => m.role === "interviewer")?.content ?? "";

  const workspace = (
    <div
      className={`sysd-work sysd-work--${view}`}
      style={notesPct ? ({ "--sysd-notes": `${notesPct}%` } as CSSProperties) : undefined}
    >
      <div className="sysd-switch" role="group" aria-label="Show">
        <button type="button" aria-pressed={view === "notes"} onClick={() => setView("notes")}>
          Notes
        </button>
        <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>
          Whiteboard
        </button>
      </div>
      <section className="sysd-notes" aria-label="Problem and notes">
        {prompt ? (
          <>
            <h1>{prompt.title}</h1>
            <MarkdownContent content={prompt.prompt} />
            {prompt.scope ? <p className="muted">{prompt.scope}</p> : null}
          </>
        ) : null}
        {result ? (
          <>
            <SdGradeResult
              score={
                isUnitMock
                  ? undefined
                  : { verdict: result.verdict, total: result.total, maxTotal: result.max_total, passed: result.passed }
              }
              notesOnly={isUnitMock}
              summary={result.feedback}
              rows={result.rows}
            />
            <SdSolutionVideo questionId={prompt?.id} question={prompt?.prompt} />
          </>
        ) : (
          SD_DESIGN_SECTIONS.map((section) => (
            <TextArea
              key={section.id}
              id={`sysd-${section.id}`}
              label={section.label}
              value={sections[section.id] ?? ""}
              maxLength={MAX_SECTION}
              rows={4}
              onChange={(event) => setSections((current) => ({ ...current, [section.id]: event.target.value }))}
            />
          ))
        )}
      </section>
      <ResizeHandle
        label="Resize notes and whiteboard"
        value={notesPct ?? 40}
        min={15}
        max={75}
        step={4}
        measure={(x, handle) => {
          const work = handle.parentElement!.getBoundingClientRect();
          return ((x - work.left) / work.width) * 100;
        }}
        onChange={setNotesPct}
        onReset={() => setNotesPct(null)}
      />
      <section ref={boardRef} className={`sysd-board${boardFull ? " sysd-board--full" : ""}`} aria-label="Whiteboard">
        <div className="sysd-board-head">
          <span className="sysd-board-title">Whiteboard</span>
          {boardFull ? (
            <>
              <p className="sysd-board-kojo">{sending ? "Kojo is thinking" : kojoLine}</p>
              <span className="sysd-board-clock">{formatClock(remainingMs)} left</span>
            </>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            onClick={() => void sendTurn(null, "take_a_look")}
            disabled={sending || submitted || grading || paused}
          >
            Take a look
          </Button>
          <button
            type="button"
            className="sysd-full-btn"
            aria-label={boardFull ? "Exit full screen" : "Full screen"}
            title={boardFull ? "Exit full screen (Esc)" : "Full screen"}
            onClick={boardFull ? closeBoard : openBoard}
            disabled={submitted}
          >
            {boardFull ? <RestoreIcon size={20} /> : <MaximizeIcon size={20} />}
          </button>
        </div>
        <ScratchPadBoard data={pad} onChange={setPad} />
      </section>
    </div>
  );

  const headerExtra = submitted ? null : (
    <>
      <span className={`voice-clock${remainingMs < 5 * 60000 ? " is-low" : ""}`} aria-label={`${formatClock(remainingMs)} left`}>
        {formatClock(remainingMs)} left
      </span>
      {messages.length > 0 && (
        <button type="button" className="mock-pause-btn" onClick={pause} disabled={grading || timeUp}>
          Pause
        </button>
      )}
      <button
        type="button"
        className="voice-end"
        onClick={() => (confirmEnd ? void finishRound(messages, timeUp) : setConfirmEnd(true))}
        disabled={grading || sending || messages.length === 0}
      >
        {grading ? "Grading..." : confirmEnd ? (isUnitMock ? "End and get feedback?" : "End and grade?") : "End round"}
      </button>
    </>
  );

  return (
    <>
      {turnError && !gradeError && (
        <div className="voice-banner" role="alert">
          <AlertIcon size={14} /> {turnError}
          {messages[messages.length - 1]?.role === "user" && !turnError.startsWith("That answer is") && (
            <button type="button" onClick={retryTurn} disabled={sending}>
              Retry
            </button>
          )}
          <button type="button" onClick={() => setTurnError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {gradeError && (
        <div className="voice-banner" role="alert">
          <AlertIcon size={14} /> {gradeError}
          <button type="button" onClick={() => void finishRound(messages, timeUp)}>
            Retry
          </button>
        </div>
      )}
      {paused && <MockPauseOverlay onResume={resume} />}
      <VoiceRoom
        title={isUnitMock ? "System design practice" : "System design interview"}
        subtitle={companyLabel}
        interviewerName="Kojo"
        messages={messages}
        covered={submitted ? STEP_NAMES.length : coveredGoals.length}
        total={STEP_NAMES.length}
        stepNames={STEP_NAMES}
        waiting={sending || grading}
        done={submitted}
        onSend={(text) => void sendTurn(text)}
        onLeave={leave}
        voice={voice}
        workspace={workspace}
        headerExtra={headerExtra}
        nextLabel={nextStageName(selectedStages, "sysdesign")}
        doneAction={
          <button type="button" className="voice-send" onClick={isUnitMock ? () => navigate(home) : goOn}>
            {isUnitMock ? "Back to System Design" : "Continue"}
          </button>
        }
      />
    </>
  );
}

function formatClock(ms: number) {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
