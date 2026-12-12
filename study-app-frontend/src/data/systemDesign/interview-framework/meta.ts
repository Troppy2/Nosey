import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { frameworkFrq, frameworkMcq } from "./quiz";

import notesRaw from "./notes.md?raw";

export const interviewFramework: Concept = {
  id: "interview-framework",
  order: 10,
  unit: "interview",
  kind: "framework",
  title: "The interview framework",
  blurb: "A fixed order of steps that turns any vague prompt into a design you finish on time.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "How to Answer Any System Design Interview (The Delivery Framework)",
    youtubeId: "FkLAEAcQXcc",
  },
  quiz: { mcq: frameworkMcq, frq: frameworkFrq },
};
