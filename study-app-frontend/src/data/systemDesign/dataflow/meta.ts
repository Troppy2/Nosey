import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { dataflowFrq, dataflowMcq } from "./quiz";

import designRaw from "./design.md?raw";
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
  // A short practice design, graded by Kojo on only the rubric rows this module teaches.
  design: {
    prompt: "When a customer places an order, the store must charge the card, update stock, email a receipt and record analytics. Design how these services talk to each other.",
    scope: "Decide which steps are direct calls and which are messages, and what each message carries. Then defend the split.",
    focus: ["api", "tradeoffs"],
    reference: normalizeSource(designRaw),
  },

  quiz: { mcq: dataflowMcq, frq: dataflowFrq },
};
