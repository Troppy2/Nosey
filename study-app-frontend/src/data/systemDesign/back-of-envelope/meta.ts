import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { estimatesFrq, estimatesMcq } from "./quiz";

import designRaw from "./design.md?raw";
import notesRaw from "./notes.md?raw";

export const backOfEnvelope: Concept = {
  id: "back-of-envelope",
  order: 20,
  unit: "interview",
  kind: "framework",
  title: "Back-of-the-envelope estimates",
  blurb: "Rough arithmetic for traffic, storage and bandwidth that tells you which design you need.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "Back-Of-The-Envelope Estimation / Capacity Planning",
    youtubeId: "UC5xf8FbdJc",
  },
  // A short practice design, graded by Kojo on only the rubric rows this module teaches.
  design: {
    prompt: "A photo sharing app has 20 million daily users. Size the system before you choose any technology: how much traffic, storage and bandwidth does it need?",
    scope: "Assume each user uploads one photo a day and views 50. State your own assumptions for photo size and thumbnail size, with units, and use every number later in a design decision.",
    focus: ["requirements", "estimates"],
    reference: normalizeSource(designRaw),
  },

  quiz: { mcq: estimatesMcq, frq: estimatesFrq },
};
