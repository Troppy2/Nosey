import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { encodingFrq, encodingMcq } from "./quiz";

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
  quiz: { mcq: encodingMcq, frq: encodingFrq },
};
