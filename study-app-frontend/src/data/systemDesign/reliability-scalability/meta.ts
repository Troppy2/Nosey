import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { reliabilityFrq, reliabilityMcq } from "./quiz";

import designRaw from "./design.md?raw";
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
  // A short practice design, graded by Kojo on only the rubric rows this module teaches.
  design: {
    prompt: "Design how a ticket site survives the moment tickets for a popular concert go on sale. About 500,000 people arrive within a minute for 20,000 seats.",
    scope: "You do not need the whole system. Set the reliability and scale targets, then show where a simple one server design breaks and how you fix it.",
    focus: ["requirements", "deep_dive", "tradeoffs"],
    reference: normalizeSource(designRaw),
  },

  quiz: { mcq: reliabilityMcq, frq: reliabilityFrq },
};
