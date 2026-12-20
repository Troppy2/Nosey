/**
 * The shape of one System Design concept. Built-in content is static and bundled
 * with the frontend. Custom topics (ids "custom-<n>", written by an AI app through
 * the MCP connector) arrive from GET /system-design/custom-topics in this same
 * shape. The backend stores user state keyed by these ids.
 */

export type ConceptFile = {
  /** A Python module basename, e.g. "cache.py". Becomes a tab in the workspace. */
  name: string;
  /** Starter code. May be an empty string. */
  contents: string;
  /** Shown but not editable, e.g. a provided backing store the learner codes against. */
  readonly?: boolean;
};

export type ExerciseKind = "visualizer" | "project";

export type Exercise = {
  kind: ExerciseKind;
  title: string;
  /** Markdown: what to build, and the constraints it has to hold to. */
  brief: string;
  files: ConceptFile[];
  /** Ids into SD_MOCK_PACKAGES. "sim" is always available and need not be listed. */
  mockPackages: string[];
  /** The hidden test module. Authored, never shown, never editable. */
  testModule: string;
  /** Markdown: which sim.record(...) calls the learner adds, and where. */
  simGuide?: string;
};

export type QuizMcq = {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
};

export type QuizFrq = {
  id: string;
  prompt: string;
  /** Model-answer bullet points. Sent to the grader as the expected answer. */
  rubric: string;
};

/**
 * A module's design part. A case study's "Your design" is a whole design, graded
 * on the full shared rubric (rubric.ts). Every other module has a short
 * "Practice" design: one small problem graded only on the few rubric rows the
 * module teaches (`focus`). Either way the learner writes the doc (one section
 * per framework phase) and may sketch it on a scratch pad. The reference design
 * is shown only after the first graded attempt.
 */
export type DesignExercise = {
  /**
   * The rubric row ids this practice is graded on (2 to 4), in any order. Absent
   * on a case study, which is graded on every row. The server keeps its own copy
   * (sd_module_parts.json) and ignores what the client sends.
   */
  focus?: string[];
  /** The interview prompt, as the interviewer would say it. Markdown. */
  prompt: string;
  /** Scope the learner can assume (scale, features in and out). Markdown. */
  scope: string;
  /** A good design in the framework's order. Sent to the grader, revealed after the first attempt. Markdown. */
  reference: string;
};

export type ConceptVideo = {
  title: string;
  /** null for a non-YouTube link on a custom topic: shown as a link, not embedded. */
  youtubeId: string | null;
  /** The original link. Custom topics only. */
  url?: string;
};

/**
 * What a module teaches. Only changes how it is labelled and which parts it is
 * expected to have; every kind renders through the same concept page.
 * - framework: how the interview itself runs (Unit 0)
 * - building-block: one idea, usually one DDIA chapter section or a Xu chapter
 * - pattern: a recurring deep-dive problem (contention, scaling reads...)
 * - technology: a real tool, when to pick it and when not
 * - case-study: a full "Design X" walkthrough
 */
export type ModuleKind = "framework" | "building-block" | "pattern" | "technology" | "case-study";

export type Concept = {
  /** Matches the backend concept_id: lowercase, digits and hyphens only. */
  id: string;
  /** Position within its unit (or within the track, for custom topics). */
  order: number;
  /** An id from SD_UNITS. Unset on custom topics, which list under "Your topics". */
  unit?: string;
  /** Unset means building-block, which is what the original concepts are. */
  kind?: ModuleKind;
  title: string;
  /** One line for the track list card. */
  blurb: string;
  /** Markdown, the read-aloud article. */
  notes: string;
  /** null until a link is supplied. The sub-module and its checkbox still work. */
  video: ConceptVideo | null;
  /**
   * Python exercises, only where one genuinely fits the topic. A module without
   * them has three parts (notes, video, quiz); the backend's
   * sd_module_parts.json must list it, or completion would wait on exercises
   * that do not exist (content.test.ts checks the two agree).
   */
  visualizer?: Exercise;
  project?: Exercise;
  /** Case studies only: the graded design part. */
  design?: DesignExercise;
  quiz: { mcq: QuizMcq[]; frq: QuizFrq[] };
};
