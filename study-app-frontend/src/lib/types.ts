export type ID = number;

export type Folder = {
  id: ID;
  name: string;
  subject?: string | null;
  description?: string | null;
  created_at: string;
  updated_at: string;
  test_count: number;
  flashcard_count: number;
  color?: string;
  kojo_sync_default?: boolean;
  kojo_allow_artifacts?: boolean;
  kojo_auto_index?: boolean;
  kojo_persona?: string | null;
  is_archived?: boolean;
  avoid_repeat_questions?: boolean;
  // Which panel the folder page opens on.
  default_view?: "stats" | "flashcards";
  // Folder-level test instructions, prefilled into Create Test.
  test_instructions?: string | null;
};

export type TestSummary = {
  id: ID;
  folder_id?: ID;
  title: string;
  description?: string | null;
  test_type: "MCQ_only" | "FRQ_only" | "mixed" | string;
  question_count: number;
  best_score?: number | null;
  attempt_count: number;
  created_at: string;
  generation_status?: string;
  generation_error?: string | null;
  // "daily" for the folder's daily weak-spot quiz.
  kind?: string | null;
};

export type TestUpdate = {
  title?: string;
  description?: string | null;
};

export type GenerationDiagnostics = {
  fallback_used: boolean;
  fallback_reason?: string | null;
  note_grounded: boolean;
  retrieval_enabled: boolean;
  retrieval_total_chunks: number;
  retrieval_selected_chunks: number;
  retrieval_top_k: number;
};

export type CreateTestResult = {
  test_id: ID;
  title: string;
  questions_generated: number;
  message: string;
  generation_status: string;
} & GenerationDiagnostics;

export type MCQOption = {
  id: ID;
  text: string;
  is_correct: null;
};

export type QuestionType = "MCQ" | "FRQ" | string;

// A multi-part problem's shared setup (GH #151). Its parts are ordinary
// questions that point at it and sit next to each other in display order.
export type QuestionGroup = {
  id: ID;
  label: string;
  stem: string;
};

export type Question = {
  id: ID;
  type: QuestionType;
  question_text: string;
  options: MCQOption[];
  expected_answer?: string | null;
  group?: QuestionGroup | null;
  part_label?: string | null;
  // Custom mode: how this question is answered. null = the test's mode.
  answer_input?: AnswerInput | null;
  code_language?: string | null;
};

// "choice" is for MCQ/TF/MS/RANK; written questions use text, math or code.
export type AnswerInput = "choice" | "text" | "math" | "code";

export type MCQOptionEditable = {
  id: ID;
  text: string;
  is_correct: boolean;
};

export type MCQOptionInput = {
  text: string;
  is_correct: boolean;
};

export type QuestionEditable = {
  id: ID;
  type: QuestionType;
  question_text: string;
  options: MCQOptionEditable[];
  expected_answer?: string | null;
  group?: QuestionGroup | null;
  part_label?: string | null;
};

export type QuestionCreate = {
  type: QuestionType;
  question_text: string;
  options: MCQOptionInput[];
  expected_answer?: string | null;
};

export type QuestionUpdate = {
  question_text?: string;
  options?: MCQOptionInput[];
  expected_answer?: string;
};

export type TestTake = {
  id: ID;
  folder_id?: ID;
  folder_name?: string;
  title: string;
  description?: string | null;
  test_type: string;
  is_math_mode?: boolean;
  is_coding_mode?: boolean;
  coding_language?: string | null;
  // True when any question sets its own input: shows the "Custom" badge.
  is_custom_mode?: boolean;
  questions: Question[];
  // Streaming generation: present while/after the test is generated in the background.
  generation_status?: string;
  generation_error?: string | null;
  expected_question_count?: number | null;
};

export type SubmittedAnswer = {
  question_id: ID;
  answer: string;
  // Base64-encoded PNG of a scratch-pad drawing (STEM Scratch Pad feature,
  // beta only). Optional: a typed answer alone is still the common case.
  work_image?: string | null;
};

export type AnswerResult = {
  question_id: ID;
  question_text?: string | null;
  user_answer: string;
  correct_answer?: string | null;
  is_correct: boolean;
  feedback?: string | null;
  reasoning?: string | null;
  confidence?: number | null;
  flagged_uncertain: boolean;
  is_math?: boolean;
  // What the OCR engine read from a scratch-pad drawing, if one was
  // submitted. Saved with the answer (GH #149), so it is also present when
  // the attempt is viewed again later.
  work_transcript?: string | null;
  // The correct answer was worked out by Nosey: the uploaded practice test
  // had no answer key for this question.
  answer_inferred?: boolean;
  // The correct answer came from the student's uploaded answer sheet.
  answer_from_sheet?: boolean;
  // The question's topic tag; null for older, untagged questions.
  topic?: string | null;
  // OCR redo state (GH #149). While "needs_input" the answer is ungraded and
  // correct_answer / feedback / reasoning are withheld by the server.
  ocr_status?: OcrStatus | null;
  // The kept strokes (scratch-pad JSON), only while needs_input.
  work_strokes?: string | null;
  // Multi-part problems (GH #151): Results groups parts under their setup.
  group_id?: ID | null;
  group_label?: string | null;
  group_stem?: string | null;
  part_label?: string | null;
  // "agent" when a connected MCP agent regraded this answer.
  graded_by?: string | null;
  // Feedback split into sections (migration 090). Null for older answers and
  // agent grades, which render `feedback` as Markdown.
  feedback_sections?: FeedbackSections | null;
  // Objective questions: type and option texts, so a remake can re-pick.
  question_type?: string | null;
  options?: string[] | null;
  // Quiz remakes (spec-quiz-remakes.md). While remake_available the server
  // hides the answer key; answer_revealed means "Show answer" gave it up.
  remake_available?: boolean;
  remake_status?: "credited" | "no_credit" | null;
  remake_answer?: string | null;
  remake_wrong?: string | null;
  remake_right?: string | null;
  remake_work_transcript?: string | null;
  remake_feedback?: FeedbackSections | null;
  remake_appeal_status?: "credited" | "upheld" | null;
  answer_revealed?: boolean;
};

export type RemakeResponse = {
  attempt_id: ID;
  score: number;
  remake_score?: number | null;
  answer: AnswerResult;
};

export type FeedbackStep = { description: string; expression: string };

export type FeedbackSections = {
  version: number;
  // Right: the key idea. Right with a flaw: the warning (bad line, unfinished value).
  note: string;
  // Wrong only.
  what_to_fix: string;
  // Wrong only: the short path to the answer.
  key_steps: FeedbackStep[];
  // The full solution, behind a toggle.
  steps: FeedbackStep[];
  final_answer: string;
  // An already-rendered chart/graph Markdown block, or "".
  graph: string;
};

export type OcrStatus = "ok" | "needs_input" | "resolved" | "skipped";

export type AttemptResult = {
  attempt_id: ID;
  attempt_number: number;
  score: number;
  correct_count: number;
  total: number;
  answers: AnswerResult[];
  // True while any answer is needs_input: the score can still change.
  is_provisional?: boolean;
};

export type AttemptSummary = {
  id: ID;
  attempt_number: number;
  score: number;
  correct_count: number;
  total: number;
  created_at: string;
  is_provisional?: boolean;
  // Score with quiz remakes (half credit each); null until one earns credit.
  remake_score?: number | null;
};

// Response of a redo or skip on Results (GH #149): the regraded answers and
// the attempt's updated score.
export type RedoAnswerResponse = {
  attempt_id: ID;
  score: number;
  correct_count: number;
  total: number;
  is_provisional: boolean;
  answers: AnswerResult[];
};

export type AttemptDetail = AttemptSummary & {
  test_id: ID;
  folder_id?: ID | null;
  test_title: string;
  answers: AnswerResult[];
  // Topics with at least one miss, most missed first. Empty when untagged.
  missed_topics?: MissedTopic[];
};

export type MissedTopic = {
  topic: string;
  missed: number;
  total: number;
};

// Folder stats: score history and weak / strong topics (GET /folders/:id/stats).
export type TopicStatus = "weak" | "strong" | "neutral" | "new";

export type TopicStat = {
  topic: string;
  accuracy: number;
  answers: number;
  test_answers: number;
  flashcard_answers: number;
  status: TopicStatus;
  last_seen: string;
};

export type ScorePoint = {
  attempt_id: ID;
  test_id: ID;
  test_title: string;
  score: number;
  created_at: string;
};

export type FolderStats = {
  folder_id: ID;
  tests_taken: number;
  average_score: number | null;
  best_score: number | null;
  latest_score: number | null;
  score_progression: ScorePoint[];
  topics: TopicStat[];
  encouragement: "empty" | "first" | "improving" | "dipping" | "steady";
  // Today's daily quiz in the user's local day, null until it is made.
  today_quiz?: TodayQuiz | null;
};

// Dashboard: a weak topic and the folder it belongs to (GET /folders/weak-spots).
export type WeakSpot = TopicStat & {
  folder_id: ID;
  folder_name: string;
};

export type TodayQuiz = {
  test_id: ID;
  generation_status: string;
  completed: boolean;
};

export type DailyQuizResponse = {
  test_id: ID;
  generation_status: string;
  created: boolean;
};

export type DraftAttemptAnswer = {
  question_id: ID;
  user_answer: string;
  // Scratch-pad strokes captured so far, as opaque JSON (STEM Scratch Pad
  // feature). Lets a drawing resume across devices the same way a typed
  // answer already does.
  work_strokes?: string | null;
};

export type DraftAttemptResponse = {
  attempt_id: ID;
  attempt_number: number;
  answers: DraftAttemptAnswer[];
  exited_at?: string | null;
};

export type ResumableTestInfo = {
  test_id: ID;
  test_title: string;
  attempt_id: ID;
  attempt_number: number;
  exited_at: string;
  answered_question_count: number;
  total_question_count: number;
};

export type FlashcardUpdate = {
  front: string;
  back: string;
};

export type Flashcard = {
  id: ID;
  folder_id: ID;
  front: string;
  back: string;
  source?: string | null;
  topic?: string | null;
  difficulty: number;
  ease?: number;
  interval_days?: number;
  reps?: number;
  lapses?: number;
  due_at?: string | null;
  last_reviewed_at?: string | null;
  is_due?: boolean;
  is_new?: boolean;
  created_at: string;
  updated_at: string;
  attempt_count: number;
  correct_count: number;
  success_rate?: number | null;
  last_attempted?: string | null;
};

export type DueSummaryFolder = {
  folder_id: ID;
  name: string;
  due: number;
};

export type DueSummaryCard = {
  id: ID;
  folder_id: ID;
  folder_name: string;
  front: string;
  difficulty: number;
  due_at?: string | null;
  lapses: number;
};

export type FlashcardDueSummary = {
  total_due: number;
  folders: DueSummaryFolder[];
  cards: DueSummaryCard[];
};

// Kojo's tidy pass over a messy flashcard paste. `verbatim` is false when the
// pair can't be found word for word in the pasted text.
export type TidiedCard = {
  front: string;
  back: string;
  verbatim: boolean;
};

export type LearningQuizQuestion = {
  question: string;
  options: string[];
};

export type LearningModule = {
  id: ID;
  order_index: number;
  title: string;
  summary?: string | null;
  lesson_content?: string | null;
  // LLM-written spoken narration script; null on modules generated before it
  // existed (TTS then falls back to stripping the lesson markdown).
  tts_script?: string | null;
  // User-attached video link embedded under the article (display only).
  video_url?: string | null;
  quiz?: LearningQuizQuestion[] | null;
  best_score?: number | null;
  passed: boolean;
  ready: boolean;
  // True on episode-format modules whose script + checkpoints exist; false on
  // article modules, which never have an episode.
  episode_ready?: boolean;
  // [[scratchpad]] practice problems in the lesson. The quiz stays locked
  // until done + gave_up covers every one of them.
  practice_total?: number;
  practice_done?: number;
  practice_gave_up?: number;
};

// One practice scratch pad's state. "done" and "gave_up" are final; gave_up
// counts the problem as wrong. strokes is ScratchPadData JSON.
export type PracticeStatus = "open" | "done" | "gave_up";
export type PracticeItemState = {
  status: PracticeStatus;
  strokes: string | null;
  // Typed answer or code on a [[scratchpad:text]] / [[scratchpad:code]] pad.
  // Optional: older responses do not send it.
  typed?: string | null;
};

export type TrackFormat = "article" | "podcast" | "lecture";

export type LearningTrack = {
  id: ID;
  folder_id: ID;
  status: "generating" | "ready" | "failed";
  error?: string | null;
  module_count: number;
  // article | podcast | lecture, chosen at creation. The hub renders one slot
  // per format.
  format?: TrackFormat;
  custom_instructions?: string | null;
  notes_stale: boolean;
  // Archived tracks are kept for review but do not occupy the folder's active
  // slot. The hub lists them under an "Archived" section.
  is_archived?: boolean;
  created_at?: string | null;
  // Built over MCP: every module is open, no pass-to-unlock order.
  unlocked?: boolean;
  modules: LearningModule[];
};

// ── Episode formats (podcast, video-lecture) ─────────────────────────────────

// One spoken turn. "host" and "expert" for podcast, always "lecturer" for a
// lecture. The player maps each speaker key to a TTS voice.
export type EpisodeTurn = {
  speaker: string;
  text: string;
};

// One lecture slide. The deck advances when the spoken turn index crosses
// start_turn. Podcasts have no slides.
export type EpisodeSlide = {
  title: string;
  bullets: string[];
  // Optional worked example / equation / code block in its own panel.
  example?: string | null;
  start_turn: number;
};

// A checkpoint as sent to the client: no correct_index, no explanation. Both
// are withheld until the listener answers (server-graded, like the quiz).
export type EpisodeCheckpoint = {
  after_turn: number;
  question: string;
  options: string[];
};

// Per-checkpoint listener record, parallel to the checkpoints array.
export type EpisodeCheckpointState = {
  answer?: number | null;
  correct: boolean;
  // True once answered or skipped (distinguishes a skip from unreached).
  seen: boolean;
};

export type ModuleEpisode = {
  module_id: ID;
  title: string;
  format: "podcast" | "lecture";
  turns: EpisodeTurn[];
  slides: EpisodeSlide[];
  checkpoints: EpisodeCheckpoint[];
  progress: EpisodeCheckpointState[];
  score: number;
  total: number;
  pass_threshold: number;
  passed: boolean;
};

// Result of grading one checkpoint: reveals the correct answer and explanation
// only for the answered item, plus the running score.
export type CheckpointAnswerResult = {
  correct: boolean;
  correct_index: number;
  explanation: string;
  score: number;
  total: number;
  passed: boolean;
  complete: boolean;
  best_score: number;
};

// Why the correct option is correct, revealed only once the quiz is graded.
// option_explanations is either empty or exactly as long as that question's
// options, so it can be indexed by a canonical option index without a guard.
// lesson_section is the verbatim "##" heading covering the question, or "".
export type QuizExplanation = {
  explanation: string;
  option_explanations: string[];
  lesson_section: string;
};

export type QuizAttemptResult = {
  score: number;
  total: number;
  passed: boolean;
  correct_indices: number[];
  best_score: number;
  // Parallel to correct_indices. Absent or empty on modules that predate
  // explanations and whose backfill could not run; the graded quiz then
  // renders exactly as it did before this field existed.
  explanations?: QuizExplanation[];
};

export type TestCreationParams = {
  title: string;
  folderId: number;
  testType: string;
  countMcq: number;
  countFrq: number;
  countTf?: number;
  countMs?: number;
  countRank?: number;
  isMathMode: boolean;
  isCodingMode: boolean;
  codingLanguage: string;
  difficulty: "easy" | "medium" | "hard" | "mixed";
  topicFocus: string;
  customInstructions: string;
  advancedMode: boolean;
  savedAt: string;
};

export type AuthUser = {
  id: ID;
  email: string;
  full_name?: string | null;
  preferred_name?: string | null;
  /** Server-computed: preferred_name, else full_name, else the email local part. */
  display_name?: string;
  profile_picture_url?: string | null;
  is_guest?: boolean;
  is_admin?: boolean;
  is_beta?: boolean;
  email_verified?: boolean;
  date_of_birth?: string | null;
  age?: number | null;
  kojo_enabled?: boolean;
  onboarding_completed?: boolean;
  onboarding_completed_at?: string | null;
  /** Page tours already shown (users.tours_seen). Absent on copies stored before it existed. */
  tours_seen?: string[];
  /** Dashboard widgets customization: ordered list of 2 keys. */
  dashboard_widgets?: string[] | null;
};

export type AdminUserRow = {
  id: ID;
  email: string;
  full_name: string | null;
  profile_picture_url: string | null;
  is_admin: boolean;
  is_beta: boolean;
  email_verified: boolean;
  created_at: string;
  updated_at: string;
  banned_at: string | null;
  ban_reason: string | null;
};

// A moderation hit on something a user typed (GH #173).
export type ContentFlagRow = {
  id: ID;
  // null when the account was deleted; the flag is kept for review.
  user_id: ID | null;
  user_email: string;
  user_banned: boolean;
  user_is_admin: boolean;
  feature: string;
  severity: "minors" | "harmful" | "self_harm";
  categories: string;
  score: number;
  excerpt: string;
  created_at: string;
  reviewed_at: string | null;
  action: string | null;
};

export type FlagQueueResponse = {
  flags: ContentFlagRow[];
  open_count: number;
};

export type FeatureTiming = {
  feature: string;
  avg_ms: number;
  call_count: number;
};

export type FeatureStat = {
  feature: string;
  call_count: number;
  error_count: number;
  avg_ms: number;
  error_rate: number;
};

export type ProviderStat = {
  provider: string;
  call_count: number;
  success_count: number;
  error_count: number;
  avg_ms: number;
  success_rate: number;
};

export type DailyCount = {
  date: string;
  count: number;
};

export type ErrorBreakdownRow = {
  error_type: string;
  feature: string;
  count: number;
};

export type AdminStats = {
  total_users: number;
  total_usage_events: number;
  total_tokens_used: number;
  active_users_7d: number;
  feature_timings: FeatureTiming[];
  feature_stats: FeatureStat[];
  provider_stats: ProviderStat[];
  daily_counts: DailyCount[];
  error_breakdown: ErrorBreakdownRow[];
};

export type AdminTokenResponse = {
  admin_token: string;
  expires_in_seconds: number;
  session_id: string;
};

export type ConversationFile = {
  id: ID;
  file_name: string;
  file_type: string;
  size_bytes: number;
  uploaded_at: string;
};

export type TestBlueprint = {
  title: string;
  test_type: "MCQ_only" | "FRQ_only" | "mixed";
  count_mcq: number;
  count_frq: number;
  difficulty: "easy" | "medium" | "hard" | "mixed";
  topic_focus: string | null;
  intro: string;
};

export type KojoMessageType = "chat" | "blueprint" | "blueprint_done" | "blueprint_cancelled";

export type KojoMessage = {
  id: ID;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  display?: string; // frontend-only: slash command label shown in bubble instead of raw prompt
  message_type?: KojoMessageType; // frontend-only: distinguishes blueprint messages
  blueprint?: TestBlueprint; // frontend-only: attached to blueprint messages
  blueprint_test_id?: ID; // frontend-only: set after successful generation
  reasoning?: string; // frontend-only: ephemeral streamed reasoning pass (not persisted)
  streaming?: boolean; // frontend-only: true while this assistant message is still streaming
  failed?: boolean; // frontend-only: send failed, bubble kept so the user can retry
  stopped?: boolean; // frontend-only: stream stopped by the user; turn not persisted server-side
  toolSteps?: KojoToolStep[]; // frontend-only: Kojo tool calls this turn (GH #205), shown in the reasoning chip
  toolCard?: KojoToolCard; // frontend-only: confirm or question card that ended the turn
  toolCardState?: "pending" | "running" | "done" | "cancelled" | "error"; // frontend-only
  toolCardError?: string; // frontend-only
  actionButtons?: KojoActionButton[]; // frontend-only: in-app links Kojo attached to the answer
};

// Kojo tools (GH #205). `at` is the reasoning length when the step started, so
// chips render in order between the reasoning paragraphs.
export type KojoToolStep = {
  id: number;
  name: string;
  label: string;
  status: "running" | "done" | "error";
  detail?: string;
  at: number;
};

export type KojoAskOption = { label: string; description?: string };
export type KojoAskQuestion = {
  question: string;
  header?: string;
  options: KojoAskOption[];
  multi_select?: boolean;
};

export type KojoToolCard =
  | { kind: "confirm"; tool: string; danger: boolean; title: string; lines: string[]; token: string }
  | { kind: "question"; questions: KojoAskQuestion[] };

export type KojoActionButton = { label: string; to: string };

export type KojoActionConfirmResult = {
  ok: boolean;
  message: string;
  message_id: ID | null;
  url: string | null;
};

// Weekly server-generated recap of what the student has been studying. `stale`
// is true when it is older than the refresh window and due for regeneration.
export type KojoMemory = {
  content: string | null;
  generated_at: string | null;
  stale: boolean;
};

export type KojoActionType = "create_folder" | "create_flashcards" | "create_module" | "start_matching";

export type KojoActionCardStatus = "proposed" | "confirmed" | "dismissed";

// Persisted chat action proposal. payload holds the LLM-extracted fields per
// action type (create_folder: name/subject/description; create_flashcards:
// title/count/prompt; create_module: module_count/custom_instructions;
// all types: intro), plus entity_title/flashcard_ids after confirm.
export type KojoActionCard = {
  id: ID;
  conversation_id: ID;
  message_id?: ID | null;
  action_type: KojoActionType;
  status: KojoActionCardStatus;
  payload: Record<string, unknown>;
  entity_type?: string | null;
  entity_id?: ID | null;
  entity_deleted: boolean;
  created_at: string;
  resolved_at?: string | null;
};

export type KojoConversation = {
  id: ID;
  folder_id?: ID | null;
  messages: KojoMessage[];
  created_at: string;
  cleared_at?: string | null;
};

export type KojoConversationSummary = {
  id: ID;
  name?: string | null;
  folder_id?: ID | null;
  created_at: string;
};

// Combined initial-load payload: conversation list plus the most recent
// conversation's messages and files, fetched in a single round-trip.
export type KojoBootstrap = {
  conversations: KojoConversationSummary[];
  active?: KojoConversation | null;
  files: ConversationFile[];
};

export type KojoChatResponse = {
  response: string;
  conversation_id: ID;
  message_id: ID;
  flagged_uncertain: boolean;
  conversation_name?: string | null;
};

// In-test Kojo (GH #108): identifies the question being worked on so the
// backend loads it itself and applies the in-test tutor rules.
export type KojoTestRef = {
  testId: ID;
  questionId: ID;
  /** The question's scratch pad as a base64 PNG, read server-side with free OCR. */
  workImage?: string | null;
};

export type KojoClearResponse = {
  conversation_id: ID;
  folder_id: ID;
  cleared_at: string;
  restore_expires_at: string;
};

export type KojoRestoreResponse = {
  folder_id: ID;
  restored: boolean;
};

export type ReviewSummaryResponse = {
  summary: string;
};

export type KojoClearedConversation = {
  conversation_id: ID;
  folder_id: ID;
  folder_name: string;
  cleared_at: string;
  restore_expires_at: string;
};

export type LeetCodeExample = {
  index: number;
  input_text: string;
  output_text: string;
  explanation_text?: string | null;
};

export type LeetCodeTopicTag = {
  name: string;
  slug: string;
};

export type LeetCodeProblemData = {
  title: string;
  title_slug: string;
  difficulty: string;
  content_html: string;
  examples: LeetCodeExample[];
  example_testcases: string[];
  python_snippet?: string | null;
  topic_tags: LeetCodeTopicTag[];
};

export type LeetCodeHintResponse = {
  response: string;
  flagged_uncertain: boolean;
};

// ── Custom (user-authored) LeetCode problems ────────────────────────────────────

export type LCCustomDifficulty = "Easy" | "Medium" | "Hard" | "unknown";

export type LCCustomTestCase = {
  input_text: string;
  output_text: string;
  explanation_text?: string | null;
};

export type LCCustomProblem = {
  slug: string;
  title: string;
  topic: string;
  // Finer technique(s) under the topic (e.g. "BFS"), comma-separated like topic.
  // Null/absent for problems predating the taxonomy (backfilled by "Regenerate topics").
  subtopic?: string | null;
  difficulty: LCCustomDifficulty;
  description: string;
  url: string;
  starter_code: string;
  test_cases: LCCustomTestCase[];
  is_archived?: boolean;
  // Marks a generated problem so it stays out of the user-authored Custom Questions
  // list: "daily_kojo" for a Daily KojoCode problem, "streak_rescue" for a Save My
  // Streak one. Absent/"user" for an ordinary user-authored problem.
  source?: "user" | "daily_kojo" | "streak_rescue";
  daily_date?: string | null;
};

// What the AI returns from /custom-problems/generate (no slug or url yet).
export type LCGeneratedCustomProblem = {
  title: string;
  topic: string;
  subtopic?: string | null;
  difficulty: LCCustomDifficulty;
  description: string;
  starter_code: string;
  test_cases: LCCustomTestCase[];
  /** Kojo's own solution, only used to check in the editor that the tests run. */
  reference_solution?: string;
};

// One annotated line of a KojoCode solution: the exact source line plus a plain-
// English explanation of what it does.
export type KojoCodeSolutionComment = {
  code: string;
  comment: string;
};

// The cached KojoCode solution for a custom problem (optimal approach only). Built
// lazily on first reveal and stored server-side, so re-opens are a cache hit.
export type KojoCodeSolution = {
  slug: string;
  approach_rank: number;
  title: string;
  approach_summary: string;
  solution_code: string;
  code_comments: KojoCodeSolutionComment[];
  time_complexity: string;
  space_complexity: string;
  complexity_explanation: string;
};

export type LeetCodeGradeResponse = {
  feedback: string;
  flagged_uncertain: boolean;
};

export type LeetCodeComplexityCheckResponse = {
  actual_time_complexity: string;
  actual_space_complexity: string;
  time_correct: boolean;
  space_correct: boolean;
  feedback: string;
  confidence: number;
  flagged_uncertain: boolean;
};

export type ProviderStatus = {
  nvidia: boolean;
  gemini: boolean;
  minimax: boolean;
  groq: boolean;
  claude: boolean;
};

export type SlashCommand = {
  id: ID;
  user_id: ID;
  slash: string;
  label: string;
  description: string;
  prompt: string;
  is_pinned: boolean;
  position: number;
  created_at: string;
  updated_at: string;
};

// ── Streak challenge (Save My Streak, beta-only) ────────────────────────────

export type LCStreakChallenge = {
  id: ID;
  problem_slug: string;
  expires_at: string | null;
  completed_at: string | null;
  created_at: string;
  // The generated rescue problem, resolved server-side. Null only when the client had
  // no seed to send and the rescue fell back to a catalog problem it can look up itself.
  problem?: LCCustomProblem | null;
};

// ── Struggle events + weakness scorer (beta-only) ───────────────────────────

export type LCWeaknessTopic = {
  topic: string;
  // null on a topic-level rollup row; set on a per-subtopic row (e.g. "BFS").
  subtopic?: string | null;
  level: number;
};

export type LCWeaknessResponse = {
  topics: LCWeaknessTopic[];
};

export type LCTestRunRequest = {
  problem_slug: string;
  topic: string;
  subtopic?: string | null;
  difficulty: string;
  passed: boolean;
};

export type LCImprovementTopic = {
  topic: string;
  score: number;
  reasons: string[];
};

export type LCImprovementResponse = {
  topics: LCImprovementTopic[];
};

export type LCScoresResponse = {
  weakness: LCWeaknessResponse;
  improvement: LCImprovementResponse;
};

// ── Interview Prep Banks (beta-only) ────────────────────────────────────────

export type LCPrepBank = {
  id: ID;
  name: string;
  target: string;
  is_active: boolean;
  problem_slugs: string[];
  /** Solved inside this bank (cold practice), not the global done flag. */
  completed_slugs: string[];
  /** slug -> ISO time added. Keys the fresh "Bank" code tab, so a re-add starts a new run. */
  added_at: Record<string, string>;
  created_at: string;
};

// ── 3-Pass Drill schedule (beta-only) ───────────────────────────────────────

export type LCDrillSchedule = {
  id: ID;
  problem_slug: string;
  current_pass: number;
  next_due_at: string;
  added_from: "auto" | "manual";
  completed_at: string | null;
};

export type SlashCommandInput = {
  slash: string;
  label: string;
  description: string;
  prompt: string;
  is_pinned?: boolean;
  position?: number;
};

// ── Mock Interview ────────────────────────────────────────────────────────────

export type MockInterviewLevel = "intern" | "junior" | "mid" | "senior";

export type MockCustomProblemRef = {
  slug: string;
  title: string;
  difficulty: string;
};

export type MockCustomConfig = {
  role_focus: string;
  culture: string;
  topics: string[];
  subtopics: string[];
  difficulties: string[];
  problems: MockCustomProblemRef[];
};

export type JDParseResponse = {
  company_name: string;
  role_focus: string;
  culture: string;
  seniority: MockInterviewLevel;
  suggested_topics: string[];
};

export type MockInterviewSession = {
  id: ID;
  company: string;
  level?: MockInterviewLevel;
  custom_company?: string | null;
  jd_text?: string | null;
  custom_config?: MockCustomConfig | null;
  stages_config: string;
  status: string;
  resume_screen?: string | null;
  stage1_results?: string | null;
  stage2_script?: string | null;
  stage2_submission?: string | null;
  stage3_script?: string | null;
  stage3_answers?: string | null;
  sysdesign_prompt?: string | null;
  sysdesign_result?: string | null;
  aicoding_task?: string | null;
  aicoding_result?: string | null;
  overall_feedback?: string | null;
  // Cloud-synced snapshot of the whole run (a serialized MockProgress) plus when it
  // was last pushed. The client keeps localStorage as its fast path and takes
  // whichever of the two is newer on mount.
  progress_json?: string | null;
  progress_updated_at?: string | null;
  resume_file_name?: string | null;
  resume_grill?: string | null;
  skill_ratings?: string | null;
  created_at?: string | null;
};

// A job description saved to the user's account, with the parsed analysis kept
// alongside it so reloading a JD does not re-run the LLM parse.
export type SavedJDParsed = {
  role_focus: string;
  culture: string;
  seniority: string;
  topics: string[];
  subtopics: string[];
  difficulties: string[];
};

export type SavedJobDescription = {
  id: ID;
  name: string;
  company_name?: string | null;
  jd_text: string;
  parsed?: SavedJDParsed | null;
  updated_at?: string | null;
};

/** The one resume a user keeps for mock interviews (GET/PUT /saved-resume). */
export type SavedResume = {
  /** Original file name; null when the resume was pasted. */
  file_name: string | null;
  updated_at: string | null;
  chars: number;
};

export type ResumeScreenResult = {
  ats_score: number;
  passes_oa: boolean;
  verdict: string;
  matched_keywords: string[];
  missing_keywords: string[];
  strengths: string[];
  gaps: string[];
  fixes: string[];
  summary: string;
};

export type Stage1QuestionResult = {
  slug: string;
  title: string;
  difficulty: string;
  code: string;
  time_used_ms: number;
  verdict: "strong" | "pass" | "borderline" | "needs_work";
  feedback: string;
  hidden_passed?: number;
  hidden_total?: number;
  hidden_failures?: { input: string; expected: string; actual: string }[];
};

export type Stage1GradeResponse = {
  results: Stage1QuestionResult[];
};

// Conversational interview types
export type InterviewChatMessage = {
  role: "user" | "interviewer";
  content: string;
};

export type CodingProblemExample = {
  input_text: string;
  output_text: string;
  explanation_text?: string | null;
};

export type CodingProblemInfo = {
  title: string;
  slug: string;
  difficulty: string;
  /** Markdown or plain text. */
  prompt: string;
  /** LeetCode statement HTML for catalog problems; rendered instead of prompt. */
  prompt_html?: string;
  examples?: CodingProblemExample[];
  starter_code?: string;
  source?: "novel" | "catalog" | "custom";
  /** Constraints and follow-up held back from the screen; Kojo shares them only when asked. Never render. */
  interviewer_notes?: string;
};

export type Stage2MessageResponse = {
  reply: string;
  coding_problem?: CodingProblemInfo | null;
  is_done: boolean;
  covered_goals?: string[];
  hint_given?: boolean;
  /** Answers on the current step that did not finish it; echo it on the next turn. */
  followups_on_current?: number;
};

/** The system design round's problem. The reference design never leaves the server. */
export type AiCodingTaskFile = {
  name: string;
  content: string;
};

export type AiCodingTask = {
  id: string;
  title: string;
  brief: string;
  files: AiCodingTaskFile[];
};

export type AiCodingHistoryTurn = {
  role: "user" | "assistant";
  content: string;
};

export type AiCodingMessageResponse = {
  reply: string;
};

export type AiCodingRubricRow = {
  id: string;
  verdict: string;
  note: string;
};

export type AiCodingResult = {
  verdict: string;
  summary: string;
  rows: AiCodingRubricRow[];
};

/** Where the user is with each study unit's mock, keyed by unit id. */
export type UnitMocks = Record<string, { done: boolean; in_progress: boolean }>;

export type SysDesignPrompt = {
  id: string;
  title: string;
  prompt: string;
  scope: string;
  /** Set on a unit mock: the study unit it closes. */
  unit?: string | null;
};

export type SysDesignTurnEvent = "take_a_look" | "checkpoint" | "time_up" | "nudge";

export type SysDesignMessageResponse = {
  reply: string;
  is_done: boolean;
  covered_goals: string[];
  followups_on_current: number;
  saw_drawing: boolean;
};

export type SysDesignResult = {
  feedback: string;
  verdict: SdVerdict;
  rows: SdDesignRow[];
  total: number;
  max_total: number;
  passed: boolean;
};

export type Stage2TurnEvent = "hint" | "nudge" | "time_up";

export type Stage3MessageResponse = {
  reply: string;
  is_done: boolean;
  covered_goals?: string[];
  is_followup?: boolean;
};

export type MockInterviewFinishResponse = {
  overall_feedback: string;
  resume_verdict?: string | null;
  stage1_verdict?: string | null;
  stage2_verdict?: string | null;
  stage3_verdict?: string | null;
  sysdesign_verdict?: string | null;
  sysdesign_rows?: SdDesignRow[] | null;
  aicoding_verdict?: string | null;
  aicoding_rows?: AiCodingRubricRow[] | null;
  hiring_recommendation: string;
  skill_ratings?: Record<string, string> | null;
};

// Post-feature satisfaction surveys
export type SurveyFeature = "flashcards" | "testing" | "kojo";

export type AdminSurveySummary = {
  feature: string;
  count: number;
  avg_rating: number;
};

export type AdminSurveyRecent = {
  id: ID;
  user_id: ID;
  feature: string;
  rating: number;
  comment: string | null;
  created_at: string;
};

export type AdminSurveysResponse = {
  summary: AdminSurveySummary[];
  recent: AdminSurveyRecent[];
};

// ── System Design mode ────────────────────────────────────────────────────────

export type SystemDesignSubModule = "notes" | "video" | "visualizer" | "project" | "design" | "quiz";

/** The two sub-modules a client may assert directly. The rest are earned:
 *  visualizer and project by a passing Pyodide run, quiz and design by a graded attempt. */
export type SystemDesignClientSubModule = "notes" | "video";

/** Where a "Flag this" report points: a part of the module, or the whole of it. */
export type SystemDesignFlagPart = SystemDesignSubModule | "general";

export type SystemDesignProgressEntry = {
  notesDone: boolean;
  videoDone: boolean;
  visualizerDone: boolean;
  projectDone: boolean;
  quizDone: boolean;
  quizBestScore: number | null;
  designDone: boolean;
  designBestScore: number | null;
  completedAt: string | null;
};

export type SdVerdict = "strong" | "pass" | "borderline" | "needs_work";

export type SdDesignRow = {
  id: string;
  label: string;
  verdict: SdVerdict;
  note: string;
};

export type SdDesignAttempt = {
  sections: Record<string, string>;
  rows: SdDesignRow[];
  total: number;
  maxTotal: number;
  /** Points needed to pass: 14 on the full rubric, scaled down for a module's practice. */
  passTotal?: number;
  passed: boolean;
  verdict: SdVerdict;
  summary: string;
  createdAt: string | null;
};

export type SdDesignGradeResult = SdDesignAttempt & { conceptCompleted: boolean };

export type SdDesignState = {
  attempt: SdDesignAttempt | null;
  attempts: number;
};

export type SdDesignGradePayload = {
  prompt: string;
  reference: string;
  sections: Record<string, string>;
  imageB64?: string;
};

export type SystemDesignProgress = {
  concepts: Record<string, SystemDesignProgressEntry>;
};

export type SystemDesignSubmission = {
  files: Record<string, string>;
  lastRunPassed: boolean;
  passedAt: string | null;
};

export type SystemDesignMcqResult = {
  id: string;
  chosenIndex: number;
  correctIndex: number;
};

export type SystemDesignFrqSubmission = {
  id: string;
  prompt: string;
  rubric: string;
  answer: string;
};

export type SystemDesignQuizGradePayload = {
  notes: string;
  mcq: SystemDesignMcqResult[];
  frq: SystemDesignFrqSubmission[];
};

export type SystemDesignFrqFeedback = {
  id: string;
  isCorrect: boolean;
  feedback: string;
  confidence: number;
  flaggedUncertain: boolean;
};

export type SystemDesignQuizResult = {
  mcqScore: number;
  frqScore: number;
  totalScore: number;
  passed: boolean;
  graderDegraded: boolean;
  frqFeedback: SystemDesignFrqFeedback[];
  conceptCompleted: boolean;
};

// Per-account usage in the rolling window (GET /usage/limits). resets_at is
// UTC ISO: when the oldest counted use ages out and frees capacity.
export type UsageFeature = {
  feature: "test" | "flashcard" | "kojo";
  used: number;
  limit: number;
  unit: "tests" | "cards" | "tokens";
  resets_at: string | null;
};

export type UsageLimits = {
  exempt: boolean;
  limits_enabled: boolean;
  window_hours: number;
  features: UsageFeature[];
};

// Admin token analytics (GET /admin/token-usage), from real provider counts.
export type TokenBucket = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost_usd: number;
  calls: number;
  estimated_calls: number;
  unpriced_calls: number;
};

export type TokenWeek = TokenBucket & { week_start: string };

export type TokenUsageReport = {
  weeks: TokenWeek[];
  this_week: TokenWeek;
  last_7_days: TokenBucket;
  by_feature: Array<TokenBucket & { feature: string }>;
  by_provider: Array<TokenBucket & { provider: string }>;
};

// A pending "connect an AI app" request on the MCP consent page.
export type McpConsentRequest = {
  request_id: string;
  // Self-declared by whoever registered the app; trust comes from the host.
  client_name: string;
  redirect_host: string;
  trust: "verified" | "local" | "unverified";
};

// Settings > Connected apps: one app the user connected through the MCP connector.
export type McpConnection = {
  id: number;
  client_name: string;
  connected_at: string;
  last_used_at?: string | null;
};


// Study Plans (beta)
export type StudyPlanItemKind =
  | "free_text"
  | "test"
  | "module"
  | "flashcards"
  | "leetcode"
  | "system_design"
  | "mock_interview";

export type StudyPlanItem = {
  id: ID;
  plan_id: ID;
  position: number;
  kind: StudyPlanItemKind;
  label: string;
  target_id?: ID | null;
  target_count?: number | null;
  due_date?: string | null;
  done: boolean;
  done_at?: string | null;
  done_source?: "manual" | "auto" | null;
  progress?: string | null;
  /** Folder of a linked test or module, for building its link. */
  target_folder_id?: ID | null;
  created_at: string;
};

export type StudyPlanItemInput = {
  id?: ID;
  kind: StudyPlanItemKind;
  label: string;
  target_id?: ID | null;
  target_count?: number | null;
  due_date?: string | null;
  done?: boolean;
};

export type StudyPlanSummary = {
  id: ID;
  title: string;
  exam_date?: string | null;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
  total_items: number;
  done_items: number;
};

export type StudyPlanDetail = {
  id: ID;
  title: string;
  exam_date?: string | null;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
  items: StudyPlanItem[];
};

export type CatalogItem = {
  id: ID;
  title: string;
  kind: string;
  extra?: string | null;
};

export type CatalogResponse = {
  tests: CatalogItem[];
  modules: CatalogItem[];
  flashcards: CatalogItem[];
  leetcode: CatalogItem[];
  system_design: CatalogItem[];
  mock_interview: CatalogItem[];
};

export type StudyPlanDraftRequest = {
  text: string;
};

export type StudyPlanDraftResponse = {
  title: string;
  exam_date?: string | null;
  items: StudyPlanItemInput[];
};

export type DashboardWidgetsUpdate = {
  widgets: string[];
};

export type DashboardWidgetsResponse = {
  dashboard_widgets: string[];
};

// KojoCode video walkthrough (backend services/solution_walkthrough.py).
export type WalkInk = "ink" | "red" | "blue" | "green";
export type WalkApproach = {
  name: string;
  time: string;
  space: string;
  verdict: "optimal" | "works" | "too slow" | "fails";
  idea: string;
  why: string;
  say: string;
};
export type WalkFrame = {
  say: string;
  /** Wipe the board before this frame (server layout or Kojo's own choice). */
  clear?: boolean;
  /** `o` is the drawing order across strokes and labels, `until` the frame that rubs it
   *  out. `size`, `w` and `align` come only from a planned board (whiteboard_layout.py).
   *  A stroke with `w` is a highlighter that wide, with a round or a flat tip. */
  strokes: { points: number[]; color: WalkInk; o?: number; until?: number; w?: number; cap?: "round" | "butt" }[];
  labels: {
    x: number;
    y: number;
    text: string;
    color: WalkInk;
    until?: number;
    o?: number;
    size?: number;
    w?: number;
    align?: "start" | "middle" | "end";
  }[];
};
export type SolutionWalkthrough = {
  title: string;
  breakdown: string[];
  key_points: string[];
  approaches: WalkApproach[];
  code: { line: string; say: string }[];
  frames: WalkFrame[];
  time_complexity: string;
  space_complexity: string;
  complexity_say: string;
};
export type LCTestRunSummary = { id: number; passed: boolean; run_at: string };
/** A Submit saved on the server (newest 10 per problem), so its feedback shows on any device. */
export type LCSubmissionSummary = {
  id: number;
  /** The scorer row this Submit wrote, so legacy time-matched rows can skip it. */
  test_run_id: number | null;
  passed: boolean;
  verdict: string;
  cases_passed: number;
  cases_total: number;
  runtime_ms: number | null;
  elapsed_ms: number | null;
  created_at: string;
  has_feedback: boolean;
};
export type LCSubmissionDetail = LCSubmissionSummary & {
  result: import("./pyodideRunner").RunnerResult;
  code: string;
  language: string;
  feedback: string | null;
};
/** Kojo's notes for one Pattern Trails path a problem belongs to (Solutions tab). */
export type LCLessonNote = {
  path_slug: string;
  title: string;
  topic_title: string;
  summary: string;
  cues: string[];
  template_code: string;
  /** The recorded lecture to watch, or null when the path has none yet. */
  lecture_slug: string | null;
};

export type SolutionWalkthroughResponse = { slug: string; solution_code: string; walkthrough: SolutionWalkthrough };

/** A Kojo pattern lecture (prefix sum, union find...), played by the walkthrough player. */
export type KojoLecture = {
  title: string;
  summary: string;
  theory: { say: string; point: string }[];
  theory_frames: WalkFrame[];
  signals: { signal: string; example: string; say: string }[];
  template: { line: string; say: string }[];
  problem_intro: { say: string; point: string }[];
  frames: WalkFrame[];
  code: { line: string; say: string }[];
  time_complexity: string;
  space_complexity: string;
  complexity_say: string;
};

export type LectureSummary = {
  slug: string;
  title: string;
  category: string;
  summary: string;
  problem_slug: string;
  problem_title: string;
  source: "curated" | "community";
  ready: boolean;
};

export type LectureRequest = {
  id: number;
  topic: string;
  status: "pending" | "done" | "rejected";
  lecture_slug: string | null;
  lecture_title: string | null;
  /** Why it was declined. */
  reason: string | null;
  created_at: string;
  /** Answered, and not opened yet. */
  unseen: boolean;
};

export type LectureListResponse = { lectures: LectureSummary[]; requests: LectureRequest[]; requests_left_today: number };

export type LecturePracticeProblem = { slug: string; title: string; difficulty: "Easy" | "Medium" | "Hard" };

export type LectureResponse = Omit<LectureSummary, "ready"> & {
  lecture: KojoLecture;
  /** Easy to hard, without the problem the lecture solves. Missing from a backend older than this page. */
  practice?: LecturePracticeProblem[];
};

export type LectureTopicRow = { request_id: number; topic: string; asked_by: number; first_asked: string };

export type LectureQueueResponse = { topics: LectureTopicRow[]; lectures: { slug: string; title: string }[] };

export type FolderSearchResult = {
  kind: "folder" | "test";
  id: number;
  title: string;
  folder_id: number;
  folder_name: string | null;
  subject?: string | null;
};

export type FolderSearchResponse = {
  results: FolderSearchResult[];
  has_more: boolean;
};

// ── Pattern Trails (backend routes/pattern_trails.py, schemas/pattern_trails_schema.py) ──

export type PTPattern = { key: string; title: string };

export type PTRedo = {
  id: number;
  problem_slug: string;
  step_id: number | null;
  subtopic_slug: string | null;
  position: number | null;
  gate_item_id: number | null;
  time_limit_s: number;
  interval_index: number;
  due_at: string;
  due: boolean;
  last_result: "failed" | "slow" | "passed";
};

/** Rates are null until there is at least one sample. */
export type PTStats = {
  recognition: number | null;
  picks: number;
  solve_rate: number | null;
  solve_attempts: number;
  weak: boolean;
};

export type PTStepState = "locked" | "open" | "passed";

export type PTSubtopicSummary = {
  slug: string;
  title: string;
  summary: string;
  open: boolean;
  finished: boolean;
  lesson_watched: boolean;
  step_states: PTStepState[];
  passed_count: number;
  stats: PTStats;
  fight?: PTFightSummary | null;
};

export type PTGateState = {
  state: "locked" | "open" | "in_progress" | "cooldown";
  cleared: boolean;
  need: number;
  size: number;
  attempt_id: number | null;
  locked_until: string | null;
  best_correct: number | null;
};

export type PTTopicSummary = {
  slug: string;
  title: string;
  icon_key: string | null;
  subtopics: PTSubtopicSummary[];
  finished: boolean;
  gate: PTGateState;
  stats: PTStats;
  boss?: PTEnemy | null;
};

export type PTWeakest = {
  pattern: PTPattern;
  topic_slug: string;
  /** recognition: solves it when told but misses it unlabeled; solve: misses it either way. */
  kind: "recognition" | "solve";
  recognition: number | null;
  solve_rate: number | null;
};

export type PTMap = {
  topics: PTTopicSummary[];
  current_topic_slug: string | null;
  solved_total: number;
  redos_due: PTRedo[];
  redos_waiting: number;
  weakest: PTWeakest | null;
  player?: PTPlayerSummary | null;
};

export type PTLesson = { lecture_slug: string | null; watched: boolean; watched_at: string | null };

export type PTStep = {
  id: number;
  position: number;
  problem_slug: string;
  difficulty: string;
  time_limit_s: number;
  state: PTStepState;
  locked_reason: string | null;
  attempts: number;
  best_seconds: number | null;
  passed_at: string | null;
  redo: PTRedo | null;
};

export type PTPath = {
  topic_slug: string;
  topic_title: string;
  slug: string;
  title: string;
  summary: string;
  cues: string[];
  template_code: string;
  open: boolean;
  locked_reason: string | null;
  lesson: PTLesson;
  steps: PTStep[];
  finished: boolean;
  solved_count: number;
  next_subtopic_slug: string | null;
  fight?: PTFightSummary | null;
};

export type PTRedoList = { due: PTRedo[]; waiting: PTRedo[] };

/** One gate problem. Never carries the problem slug, title or tags; after the pick it
 * carries the verdict, the right pattern and the cue. */
export type PTGateItem = {
  id: number;
  position: number;
  difficulty: string;
  time_limit_s: number;
  picked_key: string | null;
  correct: boolean | null;
  right_pattern: PTPattern | null;
  cue: string | null;
  kojo_note: string | null;
  solved: boolean | null;
  seconds: number | null;
  /** Null until the pick is in, then the problem the editor opens. */
  problem_slug: string | null;
};

export type PTGateAttempt = {
  attempt_id: number;
  topic_slug: string;
  topic_title: string;
  started_at: string;
  finished_at: string | null;
  picks_made: number;
  correct_count: number;
  need: number;
  passed: boolean | null;
  locked_until: string | null;
  options: PTPattern[];
  items: PTGateItem[];
  boss?: PTEnemy | null;
};

/** A gate item's statement: no title, slug or tags. */
export type PTGateProblem = {
  item_id: number;
  difficulty: string;
  statement_text: string | null;
  content_html: string;
  examples: LeetCodeExample[];
  example_testcases: string[];
  python_snippet: string | null;
};

export type PTPickResponse = {
  item_id: number;
  correct: boolean;
  right_pattern: PTPattern;
  cue: string;
  /** Null when Kojo could not write one; the pick still counts. */
  kojo_note: string | null;
  attempt: PTGateAttempt;
  rewards?: PTRewards | null;
};

export type PTGateSolveResponse = {
  item_id: number;
  solved: boolean;
  slow: boolean;
  redo: PTRedo | null;
  rewards?: PTRewards | null;
};

export type PTStepResult = {
  passed: boolean;
  /** Tests passed in time: the step waits on the write-up. */
  needs_writeup: boolean;
  slow: boolean;
  solved_delta: number;
  walked_to: number | null;
  redo: PTRedo | null;
  path_finished: boolean;
  next_subtopic_opened: string | null;
  gate_opened: boolean;
  path: PTPath;
};

export type PTWriteupPartKey = "approach" | "how_it_works" | "complexity" | "thought_process";
export type PTWriteupGrade = Record<PTWriteupPartKey, { ok: boolean; note: string }> & { summary: string };
export type PTWriteupResponse = { grade: PTWriteupGrade | null; tries_left: number; result: PTStepResult };

// ── Pattern Trails RPG (spec-pattern-trails-rpg.md). The server decides hearts,
// rounds and XP; these only describe what it sent. ─────────────────────────────

export type PTDifficulty = "Easy" | "Medium" | "Hard";
export type PTEnemy = { key: string; name: string; tier: PTDifficulty | "Boss" };
export type PTFightSummary = {
  enemy: PTEnemy;
  rounds: number;
  rounds_won: number;
  defeated: boolean;
  open_fight_id: number | null;
};
export type PTPlayerSummary = { level: number; xp: number; level_start_xp: number; next_level_xp: number };
export type PTRewards = {
  xp: number;
  level_before: number;
  level_after: number;
  leveled_up: boolean;
  helpers: Record<string, number>;
  unlocked: string[];
};
export type PTFighter = { key: string; name: string; sprite: string | null };
export type PTRoundProblem = { slug: string; difficulty: PTDifficulty; time_limit_s: number; source: "real" | "kojo" };
export type PTFight = {
  id: number;
  subtopic_slug: string;
  subtopic_title: string;
  topic_slug: string;
  enemy: PTEnemy;
  fighter: PTFighter;
  round_plan: PTDifficulty[];
  round_index: number;
  rounds: number;
  hearts: number;
  max_hearts: number;
  shield: boolean;
  refight: boolean;
  problem: PTRoundProblem | null;
  round_submits: number;
  round_best_pct: number;
  extra_time_s: number;
  round_started_at: string | null;
  retreats: number;
  defeated: boolean;
  defeated_at: string | null;
  needs_kojo_problem: boolean;
  prefetch_kojo: boolean;
  helpers: Record<string, number>;
};
export type PTFightResultKind = "hit" | "retreat" | "round_won" | "defeated";
export type PTFightSubmitResult = {
  result: PTFightResultKind;
  damage_pct: number;
  hearts_lost: number;
  shield_used: boolean;
  over_time: boolean;
  rewards: PTRewards;
  rematch: PTRedo | null;
  next_subtopic_opened: string | null;
  gate_opened: boolean;
  fight: PTFight;
};
export type PTKojoProblem = { difficulty: PTDifficulty; problem: LCGeneratedCustomProblem };
export type PTCatalogEntry = {
  key: string;
  name: string;
  kind: "helper" | "cosmetic" | "character";
  description: string;
  sprite: string | null;
  slot: "head" | "neck" | "palette" | null;
  unlock: string;
  unlocked: boolean;
  equipped: boolean;
  count: number;
};
export type PTPlayer = {
  level: number;
  xp: number;
  level_start_xp: number;
  next_level_xp: number;
  rounds_won: number;
  first_try_wins: number;
  first_try_rate: number;
  character_key: string;
  helper_cap: number;
  helpers: Record<string, number>;
  catalog: PTCatalogEntry[];
};
export type PTHelperUse = { key: string; left: number; fight: PTFight | null; redo: PTRedo | null };
export type PTRoundWriteupResponse = { grade: PTWriteupGrade | null; rewards: PTRewards };
// Tower Defense (backend: routes/tower_defense.py, spec todo-tower-defense.md section 0)
export type TDBoardKey = "a" | "b" | "c";
export type TDTowerKey = "post" | "yarn" | "jug" | "laser" | "catapult" | "catnip";
export type TDSlot = "head" | "neck" | "paw";
export type TDBoard = {
  key: TDBoardKey;
  name: string;
  unlock_wave: number;
  unlocked: boolean;
  best_wave: number;
  towers_unlocked: TDTowerKey[];
};
export type TDCosmetic = {
  key: string;
  name: string;
  slot: TDSlot;
  sprite: string;
  description: string;
  effect: { type: string; value: number; towers: string[] };
  goal: string;
  progress: number;
  need: number;
  unlocked: boolean;
};
export type TDPins = { head: [number, number]; neck: [number, number]; paw: [number, number] };
export type TDCharacter = { id: number; name: string; pixels: string[]; pins: TDPins; updated_at: string };
export type TDCharacterIn = { name: string; pixels: string[]; pins: TDPins };
export type TDEquipped = { head: string | null; neck: string | null; paw: string | null };
export type TDProfile = {
  level: { level: number; xp: number; level_start_xp: number; next_level_xp: number };
  xp_today: number;
  xp_cap: number;
  stats: {
    total_right: number;
    bosses_beaten: number;
    best_streak: number;
    best_clean_streak: number;
    decks_reviewed: number;
    best_wave: number;
  };
  boards: TDBoard[];
  towers: { key: TDTowerKey; name: string; unlock_wave: number }[];
  cosmetics: TDCosmetic[];
  equipped: TDEquipped;
  characters: TDCharacter[];
  character_id: number | null;
  max_characters: number;
};
export type TDRunCreate = {
  client_run_id: string;
  board: TDBoardKey;
  result: "lost" | "stopped";
  reviewed: boolean;
  waves_cleared: number;
  review_waves: number;
  cards_answered: number;
  right: number;
  best_streak: number;
  clean_streak: number;
  score: number;
  duration_ms: number;
  missed_card_ids: number[];
};
export type TDRun = {
  id: number;
  board: TDBoardKey;
  result: "lost" | "stopped";
  reviewed: boolean;
  waves_cleared: number;
  cards_answered: number;
  right: number;
  accuracy: number;
  best_streak: number;
  score: number;
  duration_ms: number;
  missed_card_ids: number[];
  xp: number;
  created_at: string;
};
export type TDRunSaved = {
  run: TDRun;
  duplicate: boolean;
  rewards: PTRewards;
  xp_today: number;
  xp_cap: number;
  new_best: boolean;
  best_wave: number;
  new_boards: TDBoardKey[];
  new_towers: { board: TDBoardKey; tower: TDTowerKey }[];
  new_cosmetics: string[];
};
export type TDFolderSummary = { best_wave: Partial<Record<TDBoardKey, number>>; best_score: number; runs: TDRun[] };

// Scratch pad calculator (POST /scratchpad/evaluate). ok=false carries a plain reason.
export interface PadCalcResult {
  ok: boolean;
  expression: string | null;
  value: string | null;
  exact: string | null;
  error: string | null;
  error_kind: "unreadable" | "variable" | "syntax" | "math" | "too_big" | null;
}
