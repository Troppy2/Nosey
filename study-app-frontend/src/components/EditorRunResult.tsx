import { useState, type ReactNode } from "react";
import type { RunnerErrorInfo, RunnerResult } from "../lib/pyodideRunner";
import { errorHint, errorMessage, errorTitle } from "../lib/editorFeedback";
import { Button } from "./Button";

/** Submit verdicts read like LeetCode's ("Accepted", "Wrong answer"); Run stays a preview. */
export function resultTitle(result: RunnerResult, kind: "run" | "submit"): string {
  if (result.error_info && !result.notice) return errorTitle(result.error_info);
  // An error stops the run part way, so a few passed cases are not a wrong answer.
  if (result.notice || !result.cases?.length || result.error) return result.output.replace(/\.$/, "");
  if (kind === "submit") return result.ok ? "Accepted" : "Wrong answer";
  return result.ok ? "All cases passed" : "Some cases failed";
}

/** Why the run stopped: the error, the user's line, the case that was running and its prints. */
function RunErrorDetail({ info, onShowLine }: { info: RunnerErrorInfo; onShowLine?: (line: number) => void }) {
  const hint = errorHint(info);
  return <div className="lc-run-error">
    <div className="lc-run-error-box">
      <pre className="lc-run-error-message">{errorMessage(info)}</pre>
      {info.line ? <div className="lc-run-error-where">
        {onShowLine
          ? <Button variant="ghost" className="lc-run-error-line" onClick={() => onShowLine(info.line as number)}>Line {info.line}</Button>
          : <span className="lc-run-error-line">Line {info.line}</span>}
        {info.source ? <code>{info.source}</code> : null}
      </div> : null}
    </div>
    {hint ? <p className="lc-run-error-hint">{hint}</p> : null}
    {info.input ? <div className="lc-result-input"><span>Last executed input</span><pre>{info.input}</pre></div> : null}
    {info.stdout ? <div className="lc-result-stdout"><span>Stdout</span><pre>{info.stdout}</pre></div> : null}
  </div>;
}

export function EditorRunResult({ result, kind = "run", aside, onShowLine }: {
  result: RunnerResult;
  kind?: "run" | "submit";
  /** Shown under the verdict, before the cases (submission stats). */
  aside?: ReactNode;
  /** Moves the editor to a line the error points at. */
  onShowLine?: (line: number) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const errorInfo = result.notice ? undefined : result.error_info;
  // A raised error ends the run, so the cases before it say little: show where it stopped.
  const cases = errorInfo ? [] : result.cases ?? [];
  const active = cases.find((item) => item.label === selected) ?? cases.find((item) => !item.passed) ?? cases[0];
  const tone = result.notice ? "lc-runner-result--notice" : result.ok ? "lc-runner-result--ok" : "lc-runner-result--error";
  return <div className={"lc-runner-result " + tone}>
    <div className="lc-result-summary">
      <strong>{resultTitle(result, kind)}</strong>
      {cases.length ? <span>{cases.filter((item) => item.passed).length} / {cases.length} passed</span> : null}
    </div>
    {aside}
    {errorInfo ? <RunErrorDetail info={errorInfo} onShowLine={onShowLine} />
      : result.error ? <p className="lc-result-error">{result.error}</p> : null}
    {cases.length ? <>
      <div className="lc-case-tabs" role="tablist" aria-label="Test results">
        {cases.map((item, index) => <button type="button" role="tab" key={item.label} id={"lc-result-case-" + index} aria-selected={active?.label === item.label} aria-controls="lc-result-detail" tabIndex={active?.label === item.label ? 0 : -1} onClick={() => setSelected(item.label)}
          onKeyDown={(event) => {
            const offsets: Record<string, number> = {ArrowRight:index + 1, ArrowLeft:index - 1, Home:0, End:cases.length - 1};
            if (!(event.key in offsets)) return;
            event.preventDefault();
            const next = (offsets[event.key] + cases.length) % cases.length;
            setSelected(cases[next].label);
            document.getElementById("lc-result-case-" + next)?.focus();
          }}>
          <span className={"lc-result-dot " + (item.passed ? "is-passed" : "is-failed")} />
          {item.label.startsWith("Custom") ? item.label : "Case " + (index + 1)}<span className="lc-visually-hidden">{item.passed ? ": passed" : ": failed"}</span>
        </button>)}
      </div>
      {active ? <div id="lc-result-detail" role="tabpanel" aria-labelledby={"lc-result-case-" + cases.indexOf(active)} className="lc-result-detail">
        {active.input ? <div className="lc-result-input"><span>Input</span><pre>{active.input}</pre></div> : null}
        <div><span>Your output</span><pre className={active.passed ? undefined : "is-wrong"}>{active.actual}</pre></div>
        <div><span>Expected</span><pre>{active.expected}</pre></div>
        {active.stdout ? <div className="lc-result-stdout"><span>Stdout</span><pre>{active.stdout}</pre></div> : null}
      </div> : null}
    </> : null}
  </div>;
}
