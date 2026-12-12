import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import Editor from "@monaco-editor/react";

import { Button } from "../components/Button";
import { MockPauseOverlay } from "../components/MockPauseOverlay";
import { toast } from "../lib/toast";
import {
  fetchAiCodingTask,
  fetchAiCodingTests,
  scopeKey,
  sendAiCodingMessage,
  submitAiCoding,
} from "../lib/api";
import {
  AI_CODING_RUNNER_FILENAME,
  AI_CODING_RUNNER_MODULE,
  MY_TESTS_FILENAME,
  STARTER_MY_TESTS,
  buildUnittestAdapter,
} from "../lib/aiCodingHarness";
import { useAwayGaps } from "../lib/awayClock";
import {
  loadMockProgress,
  nextStageRoute,
  saveMockProgress,
} from "../lib/mockInterview";
import { runPythonMultiFile } from "../lib/pyodideRunner";
import type { AiCodingHistoryTurn, AiCodingTask, AiCodingTaskFile } from "../lib/types";
import "../styles/pages/MockInterviewAiCoding.css";

const ROUND_MS = 45 * 60 * 1000;

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function MockInterviewAiCoding() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as { session?: unknown; selectedStages?: string[] } | null) ?? null;
  const id = Number(sessionId);
  const selectedStages = state?.selectedStages ?? loadMockProgress(id)?.selectedStages ?? ["aicoding"];

  const saved = loadMockProgress(id)?.aicoding;

  const [task, setTask] = useState<AiCodingTask | null>(() => saved?.task ?? null);
  const [files, setFiles] = useState<AiCodingTaskFile[]>(() => saved?.files ?? []);
  const [activeIdx, setActiveIdx] = useState(0);
  const [history, setHistory] = useState<AiCodingHistoryTurn[]>(() => saved?.history ?? []);
  const [draft, setDraft] = useState("");
  const [testOutput, setTestOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(() => saved?.submitted ?? false);
  const [startedAt, setStartedAt] = useState<number>(() => saved?.startedAt ?? Date.now());
  const [pausedAt, setPausedAt] = useState<number | null>(() => saved?.pausedAt ?? null);
  const [now, setNow] = useState(() => Date.now());

  const remainingMs = Math.max(0, startedAt + ROUND_MS - (pausedAt ?? now));
  const paused = pausedAt !== null && !submitted;

  useEffect(() => {
    if (paused || submitted) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [paused, submitted]);

  const away = useAwayGaps(
    !paused && !submitted ? scopeKey(`nosey_mock_aicoding_seen_${id}`) : null,
    startedAt,
    (gapMs: number) => {
      setStartedAt((s) => s + gapMs);
      setNow(Date.now());
    },
  );
  void away;

  const pause = () => {
    if (pausedAt !== null || submitted || busy) return;
    setPausedAt(Date.now());
  };

  const resume = () => {
    if (pausedAt === null) return;
    setStartedAt((s) => s + (Date.now() - pausedAt));
    setPausedAt(null);
  };

  useEffect(() => {
    if (!id || !task) return;
    const prev = loadMockProgress(id);
    saveMockProgress({
      sessionId: id,
      company: prev?.company ?? "google",
      selectedStages,
      updatedAt: Date.now(),
      ...prev,
      aicoding: { task, files, history, submitted, startedAt, pausedAt, result: prev?.aicoding?.result ?? null },
    });
  }, [id, task, files, history, submitted, startedAt, pausedAt]);

  useEffect(() => {
    if (!id || task) return;
    fetchAiCodingTask(id)
      .then((t) => {
        setTask(t);
        const hasMine = t.files.some((f) => f.name === MY_TESTS_FILENAME);
        setFiles(hasMine ? t.files : [...t.files, { name: MY_TESTS_FILENAME, content: STARTER_MY_TESTS }]);
      })
      .catch(() => {});
  }, [id]);

  const activeFile = files[activeIdx];

  function updateFile(content: string) {
    setFiles((prev) => prev.map((f, i) => (i === activeIdx ? { ...f, content } : f)));
  }

  const trimmedHistory = history.map((h) => ({ ...h, content: h.content.slice(0, 4000) }));

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const msg = draft.trim();
    if (!msg || !id || busy) return;
    setBusy(true);
    try {
      const res = await sendAiCodingMessage(id, { message: msg, history: trimmedHistory, files });
      setDraft("");
      setHistory((prev) => [...prev, { role: "user", content: msg }, { role: "assistant", content: res.reply }]);
    } catch {
      toast.error("Could not reach the assistant.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRunTests() {
    if (!files.length) return;
    const filesMap = {
      ...Object.fromEntries(files.map((f) => [f.name, f.content])),
      [AI_CODING_RUNNER_FILENAME]: buildUnittestAdapter("test_mine"),
    };
    const res = await runPythonMultiFile({ files: filesMap, testModule: AI_CODING_RUNNER_MODULE });
    const summary = res.cases.map((c) => `${c.passed ? "PASS" : "FAIL"} ${c.name}`).join("\n");
    setTestOutput(summary || res.stdout || res.error || "Done.");
  }

  async function handleSubmit() {
    if (!id || busy) return;
    setBusy(true);
    try {
      const { tests } = await fetchAiCodingTests(id);
      const filesMap = {
        ...Object.fromEntries(files.map((f) => [f.name, f.content])),
        "test_task.py": tests,
        [AI_CODING_RUNNER_FILENAME]: buildUnittestAdapter("test_task"),
      };
      const run = await runPythonMultiFile({ files: filesMap, testModule: AI_CODING_RUNNER_MODULE });
      const passed = run.cases.filter((c) => c.passed).length;
      const total = run.cases.length;
      const res = await submitAiCoding(id, {
        history: trimmedHistory,
        files,
        tests_passed: passed,
        tests_total: total,
        time_up: remainingMs <= 0,
      });
      setSubmitted(true);
      const prev = loadMockProgress(id);
      saveMockProgress({
        sessionId: id,
        company: prev?.company ?? "google",
        selectedStages,
        updatedAt: Date.now(),
        ...prev,
        aicoding: { task, files, history, submitted: true, startedAt, pausedAt: null, result: res },
      });
      navigate(nextStageRoute(id, selectedStages, "aicoding"), {
        state: { session: state?.session, selectedStages },
      });
    } catch {
      toast.error("Could not submit your solution.");
    } finally {
      setBusy(false);
    }
  }

  if (!task) {
    return (
      <div className="aicoding-page" role="status" aria-busy="true">
        <div className="aicoding-loading">Loading</div>
      </div>
    );
  }

  return (
    <div className="aicoding-page">
      <div className="aicoding-left">
        <h2>{task?.title ?? "Loading task..."}</h2>
        <p>{task?.brief ?? ""}</p>
        <div className="aicoding-tabs" role="tablist">
          {files.map((f, i) => (
            <button
              key={f.name}
              type="button"
              role="tab"
              aria-selected={i === activeIdx}
              className="aicoding-tab"
              onClick={() => setActiveIdx(i)}
            >
              {f.name}
            </button>
          ))}
        </div>
        <div className="aicoding-editor">
          <Editor
            height="100%"
            language="python"
            value={activeFile?.content ?? ""}
            onChange={(val) => updateFile(val ?? "")}
          />
        </div>
        <div className="aicoding-actions">
          <span className="voice-clock" aria-label={`${formatClock(remainingMs)} left`}>
            {formatClock(remainingMs)} left
          </span>
          <Button type="button" variant="secondary" onClick={pause} disabled={busy || paused || submitted}>
            Pause
          </Button>
          <Button type="button" variant="secondary" onClick={handleRunTests} disabled={busy || paused}>
            Run tests
          </Button>
          <Button type="button" variant="primary" onClick={handleSubmit} disabled={busy || paused}>
            Submit
          </Button>
        </div>
        {testOutput && <pre>{testOutput}</pre>}
      </div>
      {paused && <MockPauseOverlay onResume={resume} />}

      <aside className="aicoding-right">
        <h3>The assistant</h3>
        <div className="aicoding-messages">
          {history.map((turn, idx) => (
            <div key={idx}>
              <strong>{turn.role === "user" ? "You" : "The assistant"}:</strong> {turn.content}
            </div>
          ))}
        </div>
        <form className="aicoding-form" onSubmit={handleSend}>
          <input
            type="text"
            placeholder="Ask the assistant..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={busy}>
            Send
          </Button>
        </form>
      </aside>
    </div>
  );
}
