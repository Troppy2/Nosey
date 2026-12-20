import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { frameworkFrq, frameworkMcq } from "./quiz";

import designRaw from "./design.md?raw";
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
  // A short practice design, graded by Kojo on only the rubric rows this module teaches.
  design: {
    prompt: "Design a polling app. Anyone can create a poll with a question and a few options, share it by link, and people vote once each while the results update live.",
    scope: "Assume a poll can go viral, about 50,000 votes in an hour. Skip login, comments and scheduling. Practice the first steps of the framework: requirements, API, data model.",
    focus: ["requirements", "api", "data_model", "communication"],
    reference: normalizeSource(designRaw),
  },

  quiz: { mcq: frameworkMcq, frq: frameworkFrq },
};
