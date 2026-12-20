import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { requestFlowFrq, requestFlowMcq } from "./quiz";

import designRaw from "./design.md?raw";
import notesRaw from "./notes.md?raw";

export const requestFlow: Concept = {
  id: "request-flow",
  order: 20,
  unit: "foundations",
  kind: "building-block",
  title: "Request flow, load balancers and CDNs",
  blurb: "The boxes between the user and your code: DNS, load balancers, a stateless web tier and the CDN.",
  notes: normalizeSource(notesRaw),
  video: {
    title: "Networking Essentials for System Design Interviews",
    youtubeId: "SHkbPm1Wrno",
  },
  // A short practice design, graded by Kojo on only the rubric rows this module teaches.
  design: {
    prompt: "A news site serves readers worldwide and lets editors publish articles. Design the API and the path a request takes from a reader's browser to your code and back.",
    scope: "Readers are anonymous and numerous; editors are few and logged in. Focus on the boxes between the user and your code, and what each one is for.",
    focus: ["api", "high_level"],
    reference: normalizeSource(designRaw),
  },

  quiz: { mcq: requestFlowMcq, frq: requestFlowFrq },
};
