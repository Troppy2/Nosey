/**
 * Frontend copy of the shared system design rubric (backend:
 * services/sd_rubric.py). The row ids must match the backend's; rubric.test.ts
 * reads the Python file and fails if they drift. The module links are frontend
 * only: a weak row points the learner at the modules that teach it.
 */
export type SdRubricRow = {
  id: string;
  label: string;
  looksFor: string;
  /** Module ids, in the order to revisit them. Only bundled modules. */
  modules: string[];
};

export const SD_RUBRIC: SdRubricRow[] = [
  {
    id: "requirements",
    label: "Requirements",
    looksFor: "A few core features, and concrete non-functional requirements: scale, latency, availability, consistency.",
    modules: ["interview-framework", "reliability-scalability"],
  },
  {
    id: "estimates",
    label: "Estimates",
    looksFor: "Only the estimates that change the design, with assumptions and units, used later.",
    modules: ["back-of-envelope"],
  },
  {
    id: "api",
    label: "API",
    looksFor: "Endpoints for every functional requirement, with inputs, outputs and callers.",
    modules: ["interview-framework", "dataflow"],
  },
  {
    id: "data_model",
    label: "Data model",
    looksFor: "The entities and fields stored, where they live, and how they are keyed for the main reads.",
    modules: ["interview-framework", "encoding-evolution"],
  },
  {
    id: "high_level",
    label: "High-level design",
    looksFor: "A working end-to-end design, with each request's path through the components.",
    modules: ["request-flow", "interview-framework"],
  },
  {
    id: "deep_dive",
    label: "Deep dive and scaling",
    looksFor: "Where the simple design breaks against the non-functional requirements, and how to fix it.",
    modules: ["caching", "consistent-hashing", "reliability-scalability"],
  },
  {
    id: "tradeoffs",
    label: "Trade-offs",
    looksFor: "Alternatives for the key choices, and why the chosen one fits.",
    modules: ["reliability-scalability", "dataflow"],
  },
  {
    id: "communication",
    label: "Communication",
    looksFor: "Clear, ordered reasoning a teammate could follow.",
    modules: ["interview-framework"],
  },
];

export const SD_RUBRIC_MAX = SD_RUBRIC.length * 3;

/** The typed sections of a design doc, in framework order. Communication is graded from the whole doc. */
export const SD_DESIGN_SECTIONS = SD_RUBRIC.filter((row) => row.id !== "communication");

export const SD_VERDICT_LABELS: Record<string, string> = {
  strong: "Strong",
  pass: "Pass",
  borderline: "Borderline",
  needs_work: "Needs work",
};
