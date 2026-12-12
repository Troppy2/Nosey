import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { estimatesFrq, estimatesMcq } from "./quiz";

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
  quiz: { mcq: estimatesMcq, frq: estimatesFrq },
};
