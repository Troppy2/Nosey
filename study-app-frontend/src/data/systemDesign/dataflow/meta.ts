import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { dataflowFrq, dataflowMcq } from "./quiz";

import notesRaw from "./notes.md?raw";

export const dataflow: Concept = {
  id: "dataflow",
  order: 30,
  unit: "foundations",
  kind: "building-block",
  title: "Dataflow: databases, services and messages",
  blurb: "The three ways data moves between processes, and when to call a service versus drop a message on a queue.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "API Design in System Design Interviews",
    youtubeId: "DQ57zYedMdQ",
  },
  quiz: { mcq: dataflowMcq, frq: dataflowFrq },
};
