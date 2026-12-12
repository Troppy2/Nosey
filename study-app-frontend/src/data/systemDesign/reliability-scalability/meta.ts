import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { reliabilityFrq, reliabilityMcq } from "./quiz";

import notesRaw from "./notes.md?raw";

export const reliabilityScalability: Concept = {
  id: "reliability-scalability",
  order: 10,
  unit: "foundations",
  kind: "building-block",
  title: "Reliability, scalability and maintainability",
  blurb: "What these three words really mean, and how to turn them into requirements you can design against.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "Chapter 1 - Reliable, Scalable and Maintainable (DDIA book review)",
    youtubeId: "PdtlXdse7pw",
  },
  quiz: { mcq: reliabilityMcq, frq: reliabilityFrq },
};
