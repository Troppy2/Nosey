import { useEffect, useState } from "react";
import type { PadCalcResult } from "../lib/types";
import { CloseIcon } from "../icons";
import { Button } from "./Button";
import { InlineLoading } from "./Loaders";
import "../styles/components/pad-calc.css";

type Props = {
  busy: boolean;
  result: PadCalcResult | null;
  onPaste: (value: string) => void;
  onRecalculate: (expression: string) => void;
  onClose: () => void;
};

// Reads closer to handwriting than the plain grammar: 3*sqrt(25) shows as 3 dot root(25).
export function prettyExpression(expr: string): string {
  return expr
    .replace(/\*/g, "\u00b7")
    .replace(/\bsqrt\(/gi, "\u221a(")
    .replace(/\bpi\b/gi, "\u03c0");
}

// Shows what Kojo read from the circled math and its value, so a misread is
// caught before anything lands on the pad (spec-pad-calculator.md). Edit fixes
// the expression by hand and recalculates without another read.
export function PadCalcBar({ busy, result, onPaste, onRecalculate, onClose }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!busy) setEditing(false);
  }, [busy, result]);

  function startEdit() {
    setDraft(result?.expression ?? "");
    setEditing(true);
  }

  function submit() {
    const expr = draft.trim();
    if (expr) onRecalculate(expr);
  }

  const shown = prettyExpression(result?.expression ?? "");

  return (
    <div className="pad-calc" role="region" aria-label="Circled math">
      <div className="pad-calc-body" aria-live="polite">
        {busy ? (
          <InlineLoading label="Kojo is reading your work" />
        ) : editing ? (
          <form
            className="pad-calc-edit"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <input
              className="input pad-calc-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Expression to work out"
              placeholder="e.g. 3*sqrt(25) + 1/4"
              maxLength={200}
              autoFocus
              spellCheck={false}
            />
          </form>
        ) : result?.ok ? (
          <p className="pad-calc-line">
            <span className="muted">Kojo read</span> <span className="pad-calc-expr">{shown}</span>{" "}
            <strong className="pad-calc-value">= {result.value}</strong>
            {result.exact ? <span className="muted"> ({result.exact})</span> : null}
          </p>
        ) : result ? (
          <p className="pad-calc-line">
            {result.expression ? (
              <>
                <span className="muted">Kojo read</span> <span className="pad-calc-expr">{shown}</span>.{" "}
              </>
            ) : null}
            <span className="pad-calc-error">{result.error}</span>
          </p>
        ) : null}
      </div>
      {!busy ? (
        <div className="pad-calc-actions">
          {editing ? (
            <Button type="button" variant="primary" onClick={submit} disabled={!draft.trim()}>
              Work it out
            </Button>
          ) : (
            <>
              {result?.ok && result.value ? (
                <Button type="button" variant="primary" onClick={() => onPaste(result.value as string)}>
                  Paste
                </Button>
              ) : null}
              <Button type="button" variant="secondary" onClick={startEdit}>
                Edit
              </Button>
            </>
          )}
          <button type="button" className="scratchpad-tool-btn" onClick={onClose} aria-label="Close" title="Close">
            <CloseIcon size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
