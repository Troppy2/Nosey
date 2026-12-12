import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Editor from "@monaco-editor/react";

import {
  fetchAiCodingTask,
  fetchAiCodingTests,
  sendAiCodingMessage,
  submitAiCoding,
} from "../lib/api";
import { runPythonMultiFile } from "../lib/pyodideRunner";
import type { AiCodingHistoryTurn, AiCodingTask, AiCodingTaskFile } from "../lib/types";
import "../styles/pages/MockInterviewAiCoding.css";

export default function MockInterviewAiCoding() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const id = Number(sessionId);

  const [task, setTask] = useState<AiCodingTask | null>(null);
  const [files, setFiles] = useState<AiCodingTaskFile[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [history, setHistory] = useState<AiCodingHistoryTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [testOutput, setTestOutput] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    fetchAiCodingTask(id)
      .then((t) => {
        setTask(t);
        setFiles(t.files);
      })
      .catch(() => {});
  }, [id]);

  const activeFile = files[activeIdx];

  function updateFile(content: string) {
    setFiles((prev) => prev.map((f, i) => (i === activeIdx ? { ...f, content } : f)));
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const msg = draft.trim();
    if (!msg || !id || busy) return;
    setDraft("");
    setBusy(true);
    try {
      const res = await sendAiCodingMessage(id, { message: msg, history, files });
      setHistory((prev) => [...prev, { role: "user", content: msg }, { role: "assistant", content: res.reply }]);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunTests() {
    if (!files.length) return;
    const filesMap = Object.fromEntries(files.map((f) => [f.name, f.content]));
    const res = await runPythonMultiFile({ files: filesMap, testModule: files[0].name.replace(/\.py$/, "") });
    setTestOutput(res.stdout || res.error || "Done.");
  }

  async function handleSubmit() {
    if (!id || busy) return;
    setBusy(true);
    try {
      const { tests } = await fetchAiCodingTests(id);
      const filesMap = {
        ...Object.fromEntries(files.map((f) => [f.name, f.content])),
        "test_task.py": tests,
      };
      const run = await runPythonMultiFile({ files: filesMap, testModule: "test_task" });
      const passed = run.error ? 0 : 1;
      await submitAiCoding(id, {
        history,
        files,
        tests_passed: passed,
        tests_total: 1,
        time_up: false,
      });
      navigate(`/mock-interview/${id}/summary`);
    } finally {
      setBusy(false);
    }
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
          <button type="button" onClick={handleRunTests} disabled={busy}>
            Run tests
          </button>
          <button type="button" onClick={handleSubmit} disabled={busy}>
            Submit
          </button>
        </div>
        {testOutput && <pre>{testOutput}</pre>}
      </div>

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
          <button type="submit" disabled={busy}>
            Send
          </button>
        </form>
      </aside>
    </div>
  );
}
