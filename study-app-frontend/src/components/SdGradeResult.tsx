import { Link } from "react-router-dom";

import { getConcept } from "../data/systemDesign";
import { SD_RUBRIC, SD_VERDICT_LABELS } from "../data/systemDesign/rubric";
import type { SdDesignRow, SdVerdict } from "../lib/types";
import { MarkdownContent } from "./MarkdownContent";
import "../styles/components/sd-design.css";

type Props = {
  /** Leave out to show the rows alone (the debrief shows the verdict itself). */
  score?: { verdict: SdVerdict; total: number; maxTotal: number; passed: boolean; passTotal?: number };
  summary?: string;
  rows: SdDesignRow[];
  /** Notes only, for a low-stakes round that has no verdicts. */
  notesOnly?: boolean;
};

/** A design graded on the shared rubric, with the modules to revisit for weak rows. */
export function SdGradeResult({ score, summary, rows, notesOnly }: Props) {
  const weakRows = rows.filter((row) => row.verdict === "borderline" || row.verdict === "needs_work");
  return (
    <section className="sd-design-result" aria-label="Kojo's grade" aria-live="polite">
      {score ? (
        <header className="sd-design-result-head">
          <span className={`mock-verdict-badge verdict-${score.verdict.replace("_", "-")}`}>
            {SD_VERDICT_LABELS[score.verdict] ?? score.verdict}
          </span>
          <span className="sd-design-score">
            {score.total} of {score.maxTotal}
          </span>
          <span className="small muted">
            {score.passed
              ? "Passed"
              : `Not passed yet: no row at Needs work, and ${score.passTotal ?? 14} or more points.`}
          </span>
        </header>
      ) : null}
      {summary ? <div className="sd-design-summary">
          <MarkdownContent content={summary} />
        </div> : null}
      <SdRubricRows rows={rows} notesOnly={notesOnly} />
      {weakRows.length ? (
        <div className="sd-design-revisit">
          <h3>Revisit</h3>
          <ul>
            {weakRows.map((row) => {
              const modules = (SD_RUBRIC.find((r) => r.id === row.id)?.modules ?? [])
                .map((id) => getConcept(id))
                .filter((concept) => concept !== null);
              return (
                <li key={row.id}>
                  <span className="sd-design-row-label">{row.label}:</span>{" "}
                  {modules.map((concept, index) => (
                    <span key={concept.id}>
                      {index ? ", " : ""}
                      <Link to={`/system-design/${concept.id}`}>{concept.title}</Link>
                    </span>
                  ))}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function SdRubricRows({ rows, notesOnly }: Pick<Props, "rows" | "notesOnly">) {
  return (
    <ul className="sd-design-rows">
      {rows.map((row) => (
        <li key={row.id} className={`sd-design-row${notesOnly ? " sd-design-row--note" : ""}`}>
          <span className="sd-design-row-label">{row.label}</span>
          {notesOnly ? null : (
            <span className={`mock-verdict-badge verdict-${row.verdict.replace("_", "-")}`}>
              {SD_VERDICT_LABELS[row.verdict] ?? row.verdict}
            </span>
          )}
          <div className="sd-design-row-note">
            <MarkdownContent content={row.note} />
          </div>
        </li>
      ))}
    </ul>
  );
}
