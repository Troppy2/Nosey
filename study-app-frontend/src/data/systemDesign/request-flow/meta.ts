import { normalizeSource } from "../raw";
import type { Concept } from "../types";
import { requestFlowFrq, requestFlowMcq } from "./quiz";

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
  quiz: { mcq: requestFlowMcq, frq: requestFlowFrq },
};
