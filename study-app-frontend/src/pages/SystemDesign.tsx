import { ClipboardCheck, Hammer, PlayCircle, Radar } from "lucide-react";
import { BookIcon, SystemDesignIcon } from "../icons";
import { ArrowLeftIcon, CheckIcon } from "../icons";
import { useEffect, useState, type ComponentType } from "react";
import { Link, Navigate } from "react-router-dom";

import "../styles/components/sd-custom-topics.css";
import "../styles/components/sd-units.css";
import {
  SD_CONCEPTS,
  SD_UNITS,
  conceptParts,
  modulesInUnit,
  type Concept,
  type ModuleKind,
  type SdUnit,
} from "../data/systemDesign";
import { getSystemDesignProgress, listSystemDesignCustomTopics } from "../lib/api";
import { useSettings } from "../lib/useSettings";
import type { SystemDesignProgressEntry, SystemDesignSubModule } from "../lib/types";

export const SD_SUB_MODULES: Array<{
  key: SystemDesignSubModule;
  label: string;
  icon: ComponentType<{ size?: number | string }>;
}> = [
  { key: "notes", label: "Notes", icon: BookIcon },
  { key: "video", label: "Video", icon: PlayCircle },
  { key: "visualizer", label: "Visualizer", icon: Radar },
  { key: "project", label: "Project", icon: Hammer },
  { key: "design", label: "Your design", icon: SystemDesignIcon },
  { key: "quiz", label: "Quiz", icon: ClipboardCheck },
];

export const SD_EMPTY_PROGRESS: SystemDesignProgressEntry = {
  notesDone: false,
  videoDone: false,
  visualizerDone: false,
  projectDone: false,
  quizDone: false,
  quizBestScore: null,
  designDone: false,
  designBestScore: null,
  completedAt: null,
};

export function isSubModuleDone(
  entry: SystemDesignProgressEntry,
  key: SystemDesignSubModule,
): boolean {
  switch (key) {
    case "notes":
      return entry.notesDone;
    case "video":
      return entry.videoDone;
    case "visualizer":
      return entry.visualizerDone;
    case "project":
      return entry.projectDone;
    case "design":
      return entry.designDone;
    case "quiz":
      return entry.quizDone;
    default:
      return false;
  }
}

/** What a module's design part is called: a case study's whole design, or a module's short practice. */
export function designLabel(concept: Concept): string {
  return concept.kind === "case-study" ? "Your design" : "Practice";
}

/** The sub-modules this concept actually has, in display order. */
export function subModulesOf(concept: Concept) {
  const parts = conceptParts(concept);
  return SD_SUB_MODULES.filter((subModule) => parts.includes(subModule.key)).map((subModule) =>
    subModule.key === "design" ? { ...subModule, label: designLabel(concept) } : subModule,
  );
}

/** Done parts out of the given set (all five when no concept is given). */
export function doneCount(entry: SystemDesignProgressEntry, subModules = SD_SUB_MODULES): number {
  return subModules.filter((subModule) => isSubModuleDone(entry, subModule.key)).length;
}

export function isConceptComplete(entry: SystemDesignProgressEntry, concept: Concept): boolean {
  const subModules = subModulesOf(concept);
  return doneCount(entry, subModules) === subModules.length;
}

/** The next thing to do in a concept, used for the card's call to action. */
function nextSubModule(entry: SystemDesignProgressEntry, concept: Concept) {
  return subModulesOf(concept).find((subModule) => !isSubModuleDone(entry, subModule.key)) ?? null;
}

/** Label shown on a card for every kind except the plain building block. */
const KIND_LABELS: Partial<Record<ModuleKind, string>> = {
  framework: "Interview skills",
  pattern: "Pattern",
  technology: "Technology",
  "case-study": "Case study",
};

export default function SystemDesign() {
  const { betaMode } = useSettings();
  const [progress, setProgress] = useState<Record<string, SystemDesignProgressEntry>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customTopics, setCustomTopics] = useState<Concept[]>([]);

  useEffect(() => {
    if (!betaMode) return;
    let cancelled = false;
    // Optional extras: when this fails the bundled track still renders.
    listSystemDesignCustomTopics()
      .then((topics) => {
        if (!cancelled) setCustomTopics(topics ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [betaMode]);

  useEffect(() => {
    if (!betaMode) return;
    let cancelled = false;
    getSystemDesignProgress()
      .then((result) => {
        if (!cancelled) setProgress(result.concepts ?? {});
      })
      .catch((err: unknown) => {
        // The track itself is bundled content, so a progress outage costs the
        // user their checkmarks, not the page.
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load your progress.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [betaMode]);

  if (!betaMode) return <Navigate to="/leetcode" replace />;

  return (
    <div className="page page-narrow sd-page">
      <header className="page-header mode-header">
        <Link className="flash-back-btn" to="/leetcode" aria-label="Back to KojoCode" title="Back to KojoCode">
          <ArrowLeftIcon size={18} />
        </Link>
        <div className="sd-header-main">
          <span className="eyebrow">KojoCode</span>
          <h1>System Design</h1>
          <p className="muted sd-lede">
            Everything a system design interview asks of you, built on Designing Data-Intensive
            Applications. One unit at a time.
          </p>
        </div>
      </header>

      {error ? (
        <div className="sd-banner sd-banner--warn" role="status">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="sd-skeleton" data-testid="sd-track-loading">
          Loading your progress...
        </div>
      ) : null}

      <div className="sd-units">
        {SD_UNITS.map((unit, index) => (
          <UnitSection
            key={unit.id}
            unit={unit}
            previous={index > 0 ? SD_UNITS[index - 1] : null}
            modules={modulesInUnit(SD_CONCEPTS, unit.id)}
            progress={progress}
          />
        ))}
      </div>

      {customTopics.length ? (
        <section className="sd-custom-topics" aria-labelledby="sd-custom-heading">
          <h2 id="sd-custom-heading" className="sd-section-title">
            Your topics
          </h2>
          <ol className="sd-track">
            {customTopics.map((concept) => (
              <ConceptCard key={concept.id} concept={concept} entry={progress[concept.id] ?? SD_EMPTY_PROGRESS} />
            ))}
          </ol>
        </section>
      ) : null}

    </div>
  );
}

function UnitSection({
  unit,
  previous,
  modules,
  progress,
}: {
  unit: SdUnit;
  previous: SdUnit | null;
  modules: Concept[];
  progress: Record<string, SystemDesignProgressEntry>;
}) {
  const headingId = `sd-unit-${unit.id}`;
  const complete = modules.filter((concept) =>
    isConceptComplete(progress[concept.id] ?? SD_EMPTY_PROGRESS, concept),
  ).length;
  return (
    <section className="sd-unit" aria-labelledby={headingId} data-testid={`sd-unit-${unit.id}`}>
      <header className="sd-unit-head">
        <div className="sd-unit-heading">
          {unit.number !== null ? <span className="sd-unit-number">Unit {unit.number}</span> : null}
          <h2 id={headingId} className="sd-unit-title">
            {unit.title}
          </h2>
        </div>
        {modules.length ? (
          <span className={`sd-unit-count${complete === modules.length ? " is-complete" : ""}`}>
            {complete} of {modules.length} complete
          </span>
        ) : null}
      </header>
      <p className="sd-unit-blurb">{unit.blurb}</p>
      {modules.length ? (
        <ol className="sd-track">
          {modules.map((concept) => (
            <ConceptCard key={concept.id} concept={concept} entry={progress[concept.id] ?? SD_EMPTY_PROGRESS} />
          ))}
        </ol>
      ) : (
        <p className="sd-unit-pending" data-testid={`sd-unit-pending-${unit.id}`}>
          {unit.number === null
            ? "Added alongside the units that use them."
            : previous && previous.number !== null
              ? `Being written. It opens once you finish Unit ${previous.number}.`
              : "Being written."}
        </p>
      )}
    </section>
  );
}

function ConceptCard({ concept, entry }: { concept: Concept; entry: SystemDesignProgressEntry }) {
  const subModules = subModulesOf(concept);
  const done = doneCount(entry, subModules);
  const next = nextSubModule(entry, concept);
  const kindLabel = concept.kind ? KIND_LABELS[concept.kind] : undefined;
  return (
    <li className="sd-track-item">
      <Link to={`/system-design/${concept.id}`} className="sd-card">
        <div className="sd-card-head">
          <h2 className="sd-card-title" data-testid="sd-concept-title">
            {concept.title}
          </h2>
          <span className={`sd-card-count${done === subModules.length ? " is-complete" : ""}`}>
            {done === subModules.length ? (
              <>
                <CheckIcon size={14} />
                Complete
              </>
            ) : (
              `${done} of ${subModules.length} done`
            )}
          </span>
        </div>
        {kindLabel ? <span className="sd-card-kind">{kindLabel}</span> : null}
        <p className="sd-card-blurb">{concept.blurb}</p>
        <ul className="sd-chips">
          {subModules.map((subModule) => {
            const Icon = subModule.icon;
            const isDone = isSubModuleDone(entry, subModule.key);
            return (
              <li
                key={subModule.key}
                className={`sd-chip${isDone ? " is-done" : ""}`}
                data-testid={`sd-chip-${concept.id}`}
                data-sub-module={subModule.key}
                data-done={isDone ? "true" : "false"}
              >
                {isDone ? <CheckIcon size={14} /> : <Icon size={14} />}
                {subModule.label}
              </li>
            );
          })}
        </ul>
        <span className="sd-card-cta">
          {next ? `Continue with ${next.label.toLowerCase()}` : "Review this concept"}
        </span>
      </Link>
    </li>
  );
}
