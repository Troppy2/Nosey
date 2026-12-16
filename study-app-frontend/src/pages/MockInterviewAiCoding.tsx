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
import { MarkdownContent } from "../components/MarkdownContent";
import { InlineLoading } from "../components/Loaders";
import { Skeleton, SkeletonText } from "../components/Skeletons";
import { defineEditorThemes, editorThemeFor } from "../lib/monacoTheme";
import "../styles/pages/MockInterviewAiCoding.css";

type Pane = "task" | "code" | "tests" | "chat";
const PANE_LABELS: Record<Pane, string> = { task: "Task", code: "Code", tests: "Tests", chat: "Assistant" };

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
  const [testResults, setTestResults] = useState<{ name: string; passed: boolean }[] | null>(null);
  const [pane, setPane] = useState<Pane>("code");
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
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
    setTestResults(res.cases.map((c) => ({ name: c.name, passed: c.passed })));
    setTestOutput(res.cases.length ? "" : res.stdout || res.error || "Done.");
    setPane("tests");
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
      <div className="aic aic--loading" role="status" aria-busy="true" aria-label="Loading the task">
        <div className="aic-title"><Skeleton width="220px" height="16px" /></div>
        <div className="aic-body">
          <div className="aic-explorer"><SkeletonText lines={4} /></div>
          <div className="aic-center"><SkeletonText lines={10} /></div>
          <div className="aic-chat"><SkeletonText lines={3} /></div>
        </div>
      </div>
    );
  }

  const results = testResults ?? [];
  const passing = results.filter((r) => r.passed).length;

  return (
    <div className={`aic aic--pane-${pane}`}>
      <header className="aic-title">
        <h1>{task.title}</h1>
        <span className="aic-subtitle">Assisted coding round</span>
      </header>

      <div className="aic-actions">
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

      <nav className="aic-panes" aria-label="Panes">
        {(["task", "code", "tests", "chat"] as const).map((p) => (
          <button key={p} type="button" className="aic-pane-btn" aria-pressed={pane === p} onClick={() => setPane(p)}>
            {PANE_LABELS[p]}
          </button>
        ))}
      </nav>

      <div className="aic-body">
        <aside className="aic-explorer" aria-label="Task and files">
          <h2 className="aic-section">Task</h2>
          <p className="aic-brief">{task.brief}</p>
          <h2 className="aic-section">Files</h2>
          <ul className="aic-files">
            {files.map((f, i) => (
              <li key={f.name}>
                <button
                  type="button"
                  className="aic-file"
                  aria-current={i === activeIdx ? "true" : undefined}
                  onClick={() => {
                    setActiveIdx(i);
                    setPane("code");
                  }}
                >
                  {f.name}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="aic-center">
          <div className="aic-tabs" role="tablist" aria-label="Open files">
            {files.map((f, i) => (
              <button
                key={f.name}
                type="button"
                role="tab"
                aria-selected={i === activeIdx}
                className="aic-tab"
                onClick={() => setActiveIdx(i)}
              >
                {f.name}
              </button>
            ))}
          </div>
          <div className="aic-editor">
            <Editor
              height="100%"
              language="python"
              beforeMount={defineEditorThemes}
              theme={editorThemeFor("light")}
              value={activeFile?.content ?? ""}
              onChange={(val) => updateFile(val ?? "")}
              onMount={(editor) => {
                editor.onDidChangeCursorPosition((e) => setCursor({ line: e.position.lineNumber, col: e.position.column }));
              }}
              options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, automaticLayout: true, tabSize: 4 }}
            />
          </div>
          <div className="aic-terminal" aria-label="Terminal">
            <div className="aic-terminal-head">Terminal</div>
            <div className="aic-terminal-body" aria-live="polite">
              {testResults === null ? (
                <span className="aic-muted">{testOutput || "Run tests to see results from test_mine.py."}</span>
              ) : (
                <>
                  <div className="aic-muted">$ python -m unittest test_mine</div>
                  {results.map((r) => (
                    <div key={r.name}>
                      <span className={r.passed ? "aic-pass" : "aic-fail"}>{r.passed ? "PASS" : "FAIL"}</span> {r.name}
                    </div>
                  ))}
                  {!results.length ? <pre className="aic-raw">{testOutput}</pre> : null}
                </>
              )}
            </div>
          </div>
        </section>

        <aside className="aic-chat" aria-label="Assistant">
          <div className="aic-chat-head">Assistant</div>
          <div className="aic-messages">
            {history.length === 0 ? (
              <p className="aic-muted aic-chat-empty">Ask about the code, the bug or how to test it.</p>
            ) : null}
            {history.map((turn, idx) =>
              turn.role === "user" ? (
                <div key={idx} className="aic-msg aic-msg--me">{turn.content}</div>
              ) : (
                <div key={idx} className="aic-msg aic-msg--bot">
                  <MarkdownContent content={turn.content} />
                </div>
              ),
            )}
            {busy && draft ? <div className="aic-msg aic-msg--bot"><InlineLoading label="Thinking" /></div> : null}
          </div>
          <form className="aic-compose" onSubmit={handleSend}>
            <textarea
              placeholder="Ask the assistant"
              aria-label="Message the assistant"
              value={draft}
              rows={3}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div className="aic-compose-row">
              <span className="aic-muted">Enter to send, Shift+Enter for a new line</span>
              <Button type="submit" variant="primary" disabled={busy}>
                Send
              </Button>
            </div>
          </form>
        </aside>
      </div>

      <footer className="aic-status">
        <span>Python</span>
        <span className="aic-status-cursor">Ln {cursor.line}, Col {cursor.col}</span>
        <span className="aic-status-spacer" />
        {testResults ? <span>{passing} of {results.length} tests passing</span> : null}
        <span className="aic-clock" aria-label={`${formatClock(remainingMs)} left`}>{formatClock(remainingMs)} left</span>
      </footer>

      {paused && <MockPauseOverlay onResume={resume} />}
    </div>
  );
}
