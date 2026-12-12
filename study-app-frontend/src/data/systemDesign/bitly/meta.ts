import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { bitlyFrq, bitlyMcq } from "./quiz";

import notesRaw from "./notes.md?raw";
import referenceRaw from "./reference.md?raw";

export const bitly: Concept = {
  id: "bitly",
  order: 50,
  unit: "foundations",
  kind: "case-study",
  title: "Design a URL shortener (Bitly)",
  blurb: "Unique codes, fast redirects and billions of rows: the classic first system design question.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "Beginner System Design Interview: Design Bitly",
    youtubeId: "iUU4O1sWtJA",
  },
  design: {
    prompt: "Design a URL shortener like Bitly. Users paste a long URL and get a short link; anyone opening the short link is sent to the original.",
    scope: [
      "Assume 100 million new links a day and about ten redirects for every link created.",
      "Links never expire unless the owner deletes them. Click counts would be nice to have.",
      "Write your design before you read the walkthrough again; Kojo grades it on the shared rubric.",
    ].join(" "),
    reference: normalizeSource(referenceRaw),
  },
  quiz: { mcq: bitlyMcq, frq: bitlyFrq },
};
