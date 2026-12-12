import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { getConcept } from "../data/systemDesign";
import { SD_DESIGN_SECTIONS, SD_RUBRIC, SD_VERDICT_LABELS } from "../data/systemDesign/rubric";
import type { DesignExercise } from "../data/systemDesign/types";
import { getSystemDesignDesign, gradeSystemDesignDesign, scopeKey } from "../lib/api";
import type { SdDesignAttempt } from "../lib/types";
import { Button } from "./Button";
import { TextArea } from "./Field";
import { InlineLoading } from "./Loaders";
import { MarkdownContent } from "./MarkdownContent";
import {
  ScratchPadTrigger,
  emptyScratchPad,
  exportScratchPadPng,
  parseScratchPadJson,
  serializeScratchPad,
  type PaperStyle,
  type ScratchPadData,
} from "./ScratchPad";
import "../styles/components/sd-design.css";

/** Less than this across every section is not a design yet. */
const MIN_TOTAL_CHARS = 120;

const PLACEHOLDERS: Record<string, string> = {
  requirements: "Functional: what users can do. Non-functional: scale, latency, availability, consistency.",
  estimates: "Only the numbers that change the design: traffic, storage, read to write ratio.",
  api: "One or two endpoints per feature: method, path, inputs, what comes back.",
  data_model: "Entities and their fields, where they are stored, and what they are keyed by.",
  high_level: "The components, and how each request flows through them.",
  deep_dive: "Where the simple design breaks, and what you change to fix it.",
  tradeoffs: "The alternatives you considered for the key choices, and why you picked yours.",
};

type Draft = { sections: Record<string, string>; pad: string };

function emptySections(): Record<string, string> {
  return Object.fromEntries(SD_DESIGN_SECTIONS.map((section) => [section.id, ""]));
}

function draftKey(conceptId: string): string {
  return scopeKey(`nosey_sd_design_${conceptId}`);
}

function readDraft(conceptId: string): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(conceptId));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

type Props = {
  conceptId: string;
  design: DesignExercise;
  done: boolean;
  /** Called after every graded attempt so the page refetches progress. */
  onGraded: () => void;
};

/**
 * A case study's "Your design" part: write the design one framework phase at a
 * time, optionally sketch it, and Kojo grades it on the shared rubric. Drafts
 * live in localStorage until graded; the graded attempt lives on the server.
 */
export function SdDesignPanel({ conceptId, design, done, onGraded }: Props) {
  const stored = useRef(readDraft(conceptId));
  const [sections, setSections] = useState<Record<string, string>>(() => ({
    ...emptySections(),
    ...(stored.current?.sections ?? {}),
  }));
  const [pad, setPad] = useState<ScratchPadData>(() =>
    stored.current?.pad ? parseScratchPadJson(stored.current.pad) : emptyScratchPad(),
  );
  const [paperStyle, setPaperStyle] = useState<PaperStyle>("graph");
  const [attempt, setAttempt] = useState<SdDesignAttempt | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [grading, setGrading] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSystemDesignDesign(conceptId)
      .then((state) => {
        if (cancelled) return;
        setAttempt(state.attempt);
        setAttempts(state.attempts);
        // A local draft is newer than the last graded attempt; otherwise start
        // from what was graded so the learner can improve it.
        if (!stored.current && state.attempt) {
          setSections({ ...emptySections(), ...state.attempt.sections });
        }
      })
      .catch(() => {
        // The panel still works without history; grading reports its own errors.
      });
    return () => {
      cancelled = true;
    };
  }, [conceptId]);

  const saveDraft = useCallback(
    (nextSections: Record<string, string>, nextPad: ScratchPadData) => {
      try {
        localStorage.setItem(
          draftKey(conceptId),
          JSON.stringify({ sections: nextSections, pad: serializeScratchPad(nextPad) }),
        );
      } catch {
        // Storage full or blocked: the draft simply is not kept.
      }
    },
    [conceptId],
  );

  function changeSection(id: string, value: string) {
    const next = { ...sections, [id]: value };
    setSections(next);
    saveDraft(next, pad);
  }

  function changePad(next: ScratchPadData) {
    // Keep the emitted object as is: the canvas compares by identity.
    setPad(next);
    saveDraft(sections, next);
  }

  async function grade() {
    const written = Object.values(sections).join("").trim().length;
    if (written < MIN_TOTAL_CHARS) {
      setValidation(`Write at least ${MIN_TOTAL_CHARS} characters across the sections first.`);
      return;
    }
    setValidation(null);
    setError(null);
    setGrading(true);
    try {
      const image = exportScratchPadPng(pad);
      const result = await gradeSystemDesignDesign(conceptId, {
        prompt: `${design.prompt}\n\n${design.scope}`,
        reference: design.reference,
        sections: Object.fromEntries(SD_DESIGN_SECTIONS.map((s) => [s.id, sections[s.id] ?? ""])),
        ...(image ? { imageB64: image } : {}),
      });
      setAttempt(result);
      setAttempts((count) => count + 1);
      onGraded();
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : "Kojo couldn't grade that. Try again.");
    } finally {
      setGrading(false);
    }
  }

  const weakRows = attempt?.rows.filter((row) => row.verdict === "needs_work" || row.verdict === "borderline") ?? [];

  return (
    <div className="sd-design">
      <div className="sd-design-prompt">
        <MarkdownContent content={design.prompt} />
        <MarkdownContent content={design.scope} />
      </div>

      <div className="sd-design-sections">
        {SD_DESIGN_SECTIONS.map((section) => (
          <TextArea
            key={section.id}
            id={`sd-design-${section.id}`}
            label={section.label}
            value={sections[section.id] ?? ""}
            placeholder={PLACEHOLDERS[section.id]}
            rows={section.id === "high_level" || section.id === "deep_dive" ? 6 : 3}
            onChange={(event) => changeSection(section.id, event.target.value)}
            disabled={grading}
          />
        ))}
      </div>

      <div className="sd-design-pad">
        <ScratchPadTrigger
          questionText={design.prompt}
          data={pad}
          onChange={changePad}
          paperStyle={paperStyle}
          onPaperStyleChange={setPaperStyle}
        />
        <span className="small muted">Kojo reads your drawing with the document.</span>
      </div>

      {validation ? <p className="sd-design-error">{validation}</p> : null}
      {error ? (
        <p className="sd-design-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="sd-panel-foot">
        {grading ? (
          <InlineLoading label="Kojo is reading your design" />
        ) : (
          <Button type="button" variant="primary" onClick={() => void grade()}>
            Ask Kojo to grade
          </Button>
        )}
        {done ? <span className="small muted">Passed. Keep improving it any time.</span> : null}
      </div>

      {attempt ? (
        <section className="sd-design-result" aria-label="Kojo's grade" aria-live="polite">
          <header className="sd-design-result-head">
            <span className={`mock-verdict-badge verdict-${attempt.verdict.replace("_", "-")}`}>
              {SD_VERDICT_LABELS[attempt.verdict] ?? attempt.verdict}
            </span>
            <span className="sd-design-score">
              {attempt.total} of {attempt.maxTotal}
            </span>
            <span className="small muted">
              {attempt.passed ? "Passed" : "Not passed yet: no row at Needs work, and 14 or more points."}
            </span>
          </header>
          {attempt.summary ? <p className="sd-design-summary">{attempt.summary}</p> : null}
          <ul className="sd-design-rows">
            {attempt.rows.map((row) => (
              <li key={row.id} className="sd-design-row">
                <span className="sd-design-row-label">{row.label}</span>
                <span className={`mock-verdict-badge verdict-${row.verdict.replace("_", "-")}`}>
                  {SD_VERDICT_LABELS[row.verdict] ?? row.verdict}
                </span>
                <span className="sd-design-row-note">{row.note}</span>
              </li>
            ))}
          </ul>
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
      ) : null}

      {attempts > 0 ? (
        <details className="sd-design-reference">
          <summary>One good design</summary>
          <MarkdownContent content={design.reference} />
        </details>
      ) : null}
    </div>
  );
}
