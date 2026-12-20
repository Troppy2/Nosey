import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { encodingFrq, encodingMcq } from "./quiz";

import designRaw from "./design.md?raw";
import notesRaw from "./notes.md?raw";

export const encodingEvolution: Concept = {
  id: "encoding-evolution",
  order: 25,
  unit: "foundations",
  kind: "building-block",
  title: "Encoding and schema evolution",
  blurb: "How data becomes bytes, and how to change its shape without breaking old and new code running side by side.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "Encoding and Evolution: JSON, Protobuf and Avro",
    youtubeId: "jk0rCj1BO3s",
  },
  // A short practice design, graded by Kojo on only the rubric rows this module teaches.
  design: {
    prompt: "A mobile app and its backend exchange order records. You are adding a gift message field, while older app versions stay installed for months. Choose how orders are encoded and how the schema changes safely.",
    scope: "Describe the order record and the rules for changing it, then compare your encoding with at least one alternative.",
    focus: ["data_model", "tradeoffs"],
    reference: normalizeSource(designRaw),
  },

  quiz: { mcq: encodingMcq, frq: encodingFrq },
};
