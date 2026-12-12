import type { QuizFrq, QuizMcq } from "../types";

export const dataflowMcq: QuizMcq[] = [
  {
    id: "dataflow-mcq-1",
    prompt: "A payment RPC times out. Why is blindly retrying it dangerous?",
    options: [
      "The retry will always be slower",
      "The first request may have succeeded before the timeout, so a retry could charge twice unless the operation is idempotent",
      "RPC frameworks forbid retries",
      "A timeout means the server is permanently down",
    ],
    correctIndex: 1,
  },
  {
    id: "dataflow-mcq-2",
    prompt: "Servers are always upgraded before clients. Which compatibility does a service API need?",
    options: [
      "Forward compatibility on requests and backward compatibility on responses",
      "Backward compatibility on requests and forward compatibility on responses",
      "Only backward compatibility, everywhere",
      "None, because servers are upgraded first",
    ],
    correctIndex: 1,
  },
  {
    id: "dataflow-mcq-3",
    prompt: "After a user uploads a video, it must be transcoded into several formats. Which dataflow fits best?",
    options: [
      "A synchronous REST call that waits until every format is ready",
      "Writing the job to a message broker so workers process it asynchronously and can retry",
      "Having the browser transcode the video",
      "Storing the job in the session",
    ],
    correctIndex: 1,
  },
];

export const dataflowFrq: QuizFrq[] = [
  {
    id: "dataflow-frq-1",
    prompt: "Explain what \"data outlives code\" means and why it matters for schema changes.",
    rubric: [
      "Code is replaced quickly on deploy, but stored data stays in whatever format it was written in.",
      "A database may hold records written under many old schemas at once.",
      "Rewriting every old record on each schema change is expensive, so new columns usually default to null for old rows.",
      "So readers must handle old formats indefinitely (backward compatibility).",
    ].join("\n"),
  },
  {
    id: "dataflow-frq-2",
    prompt: "Old code reads a record that has a field it does not know, updates another field, and writes it back. What can go wrong and how do you prevent it?",
    rubric: [
      "Decoding into a model object without the new field and re-encoding can silently drop the unknown field.",
      "The data written by newer code is then lost.",
      "Prevent it by preserving unknown fields when decoding and re-encoding.",
      "This is part of forward compatibility for databases and for republished messages.",
    ].join("\n"),
  },
  {
    id: "dataflow-frq-3",
    prompt: "Why does DDIA say the idea of making a remote call look like a local function call is flawed? Give three differences.",
    rubric: [
      "A network call can fail or time out for reasons outside the request; a local call does not.",
      "After a timeout you cannot tell whether the work happened, so retries need idempotence.",
      "Latency is much higher and highly variable.",
      "Arguments must be encoded into bytes, and the two sides may use different languages and types.",
    ].join("\n"),
  },
  {
    id: "dataflow-frq-4",
    prompt: "List four advantages of sending a message through a broker instead of calling the recipient directly, and one drawback.",
    rubric: [
      "Buffers messages if the recipient is unavailable or overloaded.",
      "Redelivers messages to a process that crashed.",
      "The sender does not need to know the recipient's address.",
      "One message can go to several recipients, and sender and recipient are decoupled.",
      "Drawback: communication is usually one way, so the sender gets no direct response.",
    ].join("\n"),
  },
  {
    id: "dataflow-frq-5",
    prompt: "When would you choose REST, gRPC or a message queue between two components in a design? Give one example of each.",
    rubric: [
      "REST for public or browser-facing APIs: simple, universal, cacheable over HTTP.",
      "gRPC for high-volume traffic between your own services: binary encoding, streaming, explicit remote calls.",
      "A queue when work can happen later, needs retries or fans out, such as notifications or video processing.",
      "Mentions idempotency for retried calls or at-least-once delivery.",
    ].join("\n"),
  },
];
