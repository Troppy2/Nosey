import type { Concept } from "./types";

/**
 * The interview track, in study order. A unit's modules are written only once
 * the learner has finished the unit before it, so a unit with no modules yet is
 * shown as coming next rather than hidden: the whole road stays visible.
 * Spec: .claude/plans/specs/spec-sd-interview-track.md.
 */
export type SdUnit = {
  id: string;
  /** "Unit 0" etc. Null for the shelf, which is not a step in the path. */
  number: number | null;
  title: string;
  blurb: string;
};

export const SD_UNITS: SdUnit[] = [
  {
    id: "interview",
    number: 0,
    title: "How the interview works",
    blurb: "The shape of a 45 minute system design round, and the estimates you make in it.",
  },
  {
    id: "foundations",
    number: 1,
    title: "Foundations",
    blurb: "What makes a system reliable and scalable, how a request travels, and caching.",
  },
  {
    id: "storing-data",
    number: 2,
    title: "Storing data",
    blurb: "Data models, how databases store and index data, and transactions.",
  },
  {
    id: "distributing-data",
    number: 3,
    title: "Distributing data",
    blurb: "Replication, sharding, and what goes wrong once data lives on many machines.",
  },
  {
    id: "async-streams",
    number: 4,
    title: "Async and streams",
    blurb: "Queues, event logs, batch and stream processing, and rate limiting.",
  },
  {
    id: "files-search",
    number: 5,
    title: "Files, search and beyond",
    blurb: "Large files, full-text search, and how whole data systems fit together.",
  },
  {
    id: "technologies",
    number: null,
    title: "Key technologies",
    blurb: "Postgres, Redis, Kafka and the rest: what each is for, and how to justify picking it.",
  },
];

export function getUnit(id: string | undefined): SdUnit | null {
  if (!id) return null;
  return SD_UNITS.find((unit) => unit.id === id) ?? null;
}

/** Modules of one unit, in order. */
export function modulesInUnit(concepts: Concept[], unitId: string): Concept[] {
  return concepts.filter((concept) => concept.unit === unitId).sort((a, b) => a.order - b.order);
}
