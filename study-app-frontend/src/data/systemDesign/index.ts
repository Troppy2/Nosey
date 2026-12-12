import { SD_SIM_SOURCE } from "../../lib/sdHarness";
import { caching } from "./caching/meta";
import { consistentHashing } from "./consistent-hashing/meta";
import { backOfEnvelope } from "./back-of-envelope/meta";
import { bitly } from "./bitly/meta";
import { dataflow } from "./dataflow/meta";
import { encodingEvolution } from "./encoding-evolution/meta";
import { interviewFramework } from "./interview-framework/meta";
import { reliabilityScalability } from "./reliability-scalability/meta";
import { requestFlow } from "./request-flow/meta";
import type { Concept } from "./types";
import { SD_UNITS } from "./units";

export type {
  Concept,
  ConceptFile,
  ConceptVideo,
  DesignExercise,
  Exercise,
  ExerciseKind,
  ModuleKind,
  QuizFrq,
  QuizMcq,
} from "./types";

export { SD_UNITS, getUnit, modulesInUnit, type SdUnit } from "./units";
export { ALL_PARTS, conceptParts, type ModulePart } from "./parts";

function unitIndex(concept: Concept): number {
  const index = SD_UNITS.findIndex((unit) => unit.id === concept.unit);
  return index === -1 ? SD_UNITS.length : index;
}

/**
 * The track, in study order: by unit, then by order within the unit. Content is
 * static and bundled: never in the DB.
 */
export const SD_CONCEPTS: Concept[] = [
  interviewFramework,
  backOfEnvelope,
  reliabilityScalability,
  requestFlow,
  encodingEvolution,
  dataflow,
  caching,
  bitly,
  consistentHashing,
].sort(
  (a, b) => unitIndex(a) - unitIndex(b) || a.order - b.order,
);

export function getConcept(id: string | undefined): Concept | null {
  if (!id) return null;
  return SD_CONCEPTS.find((concept) => concept.id === id) ?? null;
}

/**
 * Importable modules an exercise can be given, keyed by the id an Exercise
 * lists in mockPackages. sim is always written by the harness whether an
 * exercise asks for it or not.
 */
export const SD_MOCK_PACKAGES: Record<string, string> = {
  sim: SD_SIM_SOURCE,
};

/** Turn an exercise's mockPackages ids into the {filename: source} map the runner writes. */
export function resolveMockPackages(ids: string[]): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const id of ids) {
    const source = SD_MOCK_PACKAGES[id];
    if (source !== undefined) resolved[`${id}.py`] = source;
  }
  return resolved;
}

/** "<conceptId>:<visualizer|project>", the id the backend keys submissions by. */
export function exerciseId(conceptId: string, kind: "visualizer" | "project"): string {
  return `${conceptId}:${kind}`;
}
