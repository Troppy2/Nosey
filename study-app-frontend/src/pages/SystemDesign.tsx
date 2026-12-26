import { ClipboardCheck, Hammer, PlayCircle, Radar } from "lucide-react";
import { ArrowRightIcon, CheckIcon, ChevronRightIcon, NotebookIcon, SystemDesignIcon } from "../icons";
import { Skeleton } from "../components/Skeletons";
import { SdPageHeader } from "../components/SdPageHeader";
import { useEffect, useState, type ComponentType } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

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
import { getSystemDesignProgress, listSystemDesignCustomTopics, listUnitMocks, startUnitMock } from "../lib/api";
import { toast } from "../lib/toast";
import { useSettings } from "../lib/useSettings";
import type { SystemDesignProgressEntry, SystemDesignSubModule, UnitMocks } from "../lib/types";

export const SD_SUB_MODULES: Array<{
  key: SystemDesignSubModule;
  label: string;
  icon: ComponentType<{ size?: number | string }>;
}> = [
  { key: "notes", label: "Notes", icon: NotebookIcon },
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

/** Link to one part of a module (the module page shows one part at a time). */
export function partPath(conceptId: string, part?: SystemDesignSubModule | null): string {
  return `/system-design/${conceptId}${part ? `?part=${part}` : ""}`;
}

/** The next thing to do in a concept. */
export function nextSubModule(entry: SystemDesignProgressEntry, concept: Concept) {
  return subModulesOf(concept).find((subModule) => !isSubModuleDone(entry, subModule.key)) ?? null;
}

/** Label shown on a row for the kinds that differ from a plain lesson. */
const KIND_LABELS: Partial<Record<ModuleKind, string>> = {
  pattern: "Pattern",
  technology: "Technology",
  "case-study": "Case study",
};

/** Where to pick up: a topic already under way, else the first one not finished. */
export function pickUpWhere(
  concepts: Concept[],
  progress: Record<string, SystemDesignProgressEntry>,
): { concept: Concept; part: SystemDesignSubModule; partLabel: string; started: boolean } | null {
  const open = concepts
    .map((concept) => {
      const entry = progress[concept.id] ?? SD_EMPTY_PROGRESS;
      return { concept, next: nextSubModule(entry, concept), done: doneCount(entry, subModulesOf(concept)) };
    })
    .filter((item) => item.next);
  const pick = open.find((item) => item.done > 0) ?? open[0];
  if (!pick?.next) return null;
  return {
    concept: pick.concept,
    part: pick.next.key,
    partLabel: pick.next.label.toLowerCase(),
    started: pick.done > 0,
  };
}

/** In study order, whatever order the registry holds them in. */
const STUDY_ORDER = SD_UNITS.flatMap((unit) => modulesInUnit(SD_CONCEPTS, unit.id));

export default function SystemDesign() {
  const { betaMode } = useSettings();
  const [progress, setProgress] = useState<Record<string, SystemDesignProgressEntry>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customTopics, setCustomTopics] = useState<Concept[]>([]);
  const [unitMocks, setUnitMocks] = useState<UnitMocks>({});

  useEffect(() => {
    if (!betaMode) return;
    let cancelled = false;
    // Optional extras: when this fails the bundled track still renders.
    listSystemDesignCustomTopics()
      .then((topics) => {
        if (!cancelled) setCustomTopics(topics ?? []);
      })
      .catch(() => undefined);
    listUnitMocks()
      .then((units) => {
        if (!cancelled) setUnitMocks(units ?? {});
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

  const pickUp = pickUpWhere([...STUDY_ORDER, ...customTopics], progress);

  return (
    <div className="page page-narrow sd-page">
      <SdPageHeader to="/leetcode" backLabel="Back to KojoCode" title="System Design">
        <span className="eyebrow">KojoCode</span>
        <h1>System Design</h1>
        <p className="muted sd-lede">
          Built on Designing Data-Intensive Applications, one unit at a time.
        </p>
      </SdPageHeader>

      {error ? (
        <div className="sd-banner sd-banner--warn" role="status">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="sd-pickup" role="status" aria-label="Loading your progress" data-testid="sd-track-loading">
          <div className="sd-pickup-main">
            <Skeleton width="30%" height="0.8rem" />
            <Skeleton width="55%" height="1.3rem" />
          </div>
        </div>
      ) : pickUp && !error ? (
        <section className="sd-pickup" aria-label="Next up" data-testid="sd-pickup">
          <div className="sd-pickup-main">
            <span className="sd-pickup-label">{pickUp.started ? "Pick up where you left off" : "Start here"}</span>
            <strong className="sd-pickup-title">{pickUp.concept.title}</strong>
          </div>
          <Link className="button button-primary sd-pickup-cta" to={partPath(pickUp.concept.id, pickUp.part)}>
            {pickUp.started ? "Continue with" : "Start with"} {pickUp.partLabel}
            <ArrowRightIcon size={16} />
          </Link>
        </section>
      ) : null}

      <div className="sd-units">
        {SD_UNITS.map((unit, index) => (
          <UnitSection
            key={unit.id}
            unit={unit}
            previous={index > 0 ? SD_UNITS[index - 1] : null}
            modules={modulesInUnit(SD_CONCEPTS, unit.id)}
            progress={progress}
            mock={unitMocks[unit.id]}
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
              <ConceptRow key={concept.id} concept={concept} entry={progress[concept.id] ?? SD_EMPTY_PROGRESS} />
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
  mock,
}: {
  unit: SdUnit;
  previous: SdUnit | null;
  modules: Concept[];
  progress: Record<string, SystemDesignProgressEntry>;
  /** Unset while loading, or when the unit has no mock. */
  mock?: UnitMocks[string];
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
      {modules.length ? <p className="sd-unit-blurb">{unit.blurb}</p> : null}
      {modules.length ? (
        <ol className="sd-track">
          {modules.map((concept) => (
            <ConceptRow key={concept.id} concept={concept} entry={progress[concept.id] ?? SD_EMPTY_PROGRESS} />
          ))}
          {mock ? <UnitMockRow unitId={unit.id} mock={mock} /> : null}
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

/** The unit's last row: an optional talk with Kojo on a question the unit did not cover. */
function UnitMockRow({ unitId, mock }: { unitId: string; mock: UnitMocks[string] }) {
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);

  async function open() {
    setOpening(true);
    try {
      const session = await startUnitMock(unitId);
      navigate(`/mock-interview/${session.id}/sysdesign`, { state: { session, selectedStages: ["sysdesign"] } });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not open the mock. Try again.");
      setOpening(false);
    }
  }

  return (
    <li className="sd-track-item">
      <button
        type="button"
        className="sd-row sd-row--mock"
        data-testid={`sd-unit-mock-${unitId}`}
        onClick={() => void open()}
        disabled={opening}
        aria-busy={opening}
      >
        <span className="sd-row-main">
          <span className="sd-row-title">
            Unit mock
            <span className="sd-row-kind">Optional</span>
          </span>
          <span className="sd-row-blurb">Talk through a new design with Kojo for 25 minutes. No pass or fail.</span>
        </span>
        <span className="sd-row-progress">
          <span className={`sd-row-count${mock.done && !mock.in_progress ? " is-complete" : ""}`}>
            {mock.in_progress ? (
              "In progress"
            ) : mock.done ? (
              <>
                <CheckIcon size={14} />
                Done
              </>
            ) : (
              "Not started"
            )}
          </span>
        </span>
        <ChevronRightIcon className="sd-row-chevron" size={18} />
      </button>
    </li>
  );
}

function ConceptRow({ concept, entry }: { concept: Concept; entry: SystemDesignProgressEntry }) {
  const subModules = subModulesOf(concept);
  const done = doneCount(entry, subModules);
  const complete = done === subModules.length;
  const next = nextSubModule(entry, concept);
  const kindLabel = concept.kind ? KIND_LABELS[concept.kind] : undefined;
  return (
    <li className="sd-track-item">
      <Link to={partPath(concept.id, done > 0 ? next?.key : null)} className="sd-row">
        <div className="sd-row-main">
          <h3 className="sd-row-title">
            <span data-testid="sd-concept-title">{concept.title}</span>
            {kindLabel ? <span className="sd-row-kind">{kindLabel}</span> : null}
          </h3>
          <p className="sd-row-blurb">{concept.blurb}</p>
        </div>
        <div className="sd-row-progress">
          <span className={`sd-row-count${complete ? " is-complete" : ""}`}>
            {complete ? (
              <>
                <CheckIcon size={14} />
                Complete
              </>
            ) : (
              `${done} of ${subModules.length} done`
            )}
          </span>
          <ul className="sd-marks" aria-label="Parts">
            {subModules.map((subModule) => {
              const isDone = isSubModuleDone(entry, subModule.key);
              return (
                <li
                  key={subModule.key}
                  className={`sd-mark${isDone ? " is-done" : ""}`}
                  title={subModule.label}
                  data-testid={`sd-chip-${concept.id}`}
                  data-sub-module={subModule.key}
                  data-done={isDone ? "true" : "false"}
                >
                  <span className="sr-only">
                    {subModule.label}
                    {isDone ? ", done" : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <ChevronRightIcon className="sd-row-chevron" size={18} />
      </Link>
    </li>
  );
}
