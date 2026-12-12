import type { QuizFrq, QuizMcq } from "../types";

export const encodingMcq: QuizMcq[] = [
  {
    id: "encoding-evolution-mcq-1",
    prompt: "Old app servers are still running while new ones roll out. The old servers must read records written by the new ones. Which property is that?",
    options: ["Backward compatibility", "Forward compatibility", "Idempotence", "Linearizability"],
    correctIndex: 1,
  },
  {
    id: "encoding-evolution-mcq-2",
    prompt: "In a Protocol Buffers schema, which change is safe?",
    options: [
      "Adding a new required field",
      "Reusing the tag number of a field you deleted last year",
      "Renaming a field while keeping its tag number",
      "Changing an existing field's tag number",
    ],
    correctIndex: 2,
  },
  {
    id: "encoding-evolution-mcq-3",
    prompt: "How does an Avro reader decode data whose bytes contain no field names or tags?",
    options: [
      "It guesses fields from the byte lengths",
      "It uses the writer's schema alongside its own reader's schema and matches fields by name",
      "It requires every reader and writer to use the identical schema forever",
      "It reads the field names from a JSON header in every record",
    ],
    correctIndex: 1,
  },
];

export const encodingFrq: QuizFrq[] = [
  {
    id: "encoding-evolution-frq-1",
    prompt: "Define backward and forward compatibility, and explain why a system needs both during a rolling upgrade.",
    rubric: [
      "Backward: newer code reads data written by older code.",
      "Forward: older code reads data written by newer code.",
      "In a rolling upgrade, old and new versions run at the same time and read each other's data.",
      "Mobile clients that update late make the same situation last much longer.",
    ].join("\n"),
  },
  {
    id: "encoding-evolution-frq-2",
    prompt: "Give three problems with JSON as an encoding that binary schema formats avoid.",
    rubric: [
      "Number ambiguity: no integer versus float distinction, and large integers lose precision in JavaScript.",
      "No binary strings, so bytes are base64 encoded and grow by about a third.",
      "Schemas are optional, so formats are often hardcoded and evolution is ad hoc.",
      "Field names are repeated in every record, so it is larger than a binary format.",
    ].join("\n"),
  },
  {
    id: "encoding-evolution-frq-3",
    prompt: "Explain how field tags let Protocol Buffers evolve, and the two rules for adding and removing fields.",
    rubric: [
      "Encoded data carries numeric tags, not names, so a rename does not change the bytes.",
      "Old code skips an unknown tag, giving forward compatibility for added fields.",
      "Rule for adding: a new field must be optional or have a default, never required.",
      "Rule for removing: only optional fields, and the tag number is never reused.",
    ].join("\n"),
  },
  {
    id: "encoding-evolution-frq-4",
    prompt: "How does a reader find out the writer's schema in Avro? Give two ways.",
    rubric: [
      "A large file of records stores the writer's schema once at the start.",
      "A database stores a schema version number with each record and keeps a table of schema versions.",
      "Over a network connection, both sides can agree on the schema when the connection is set up.",
      "A schema registry maps version ids to schemas, commonly used with message logs such as Kafka.",
    ].join("\n"),
  },
  {
    id: "encoding-evolution-frq-5",
    prompt: "Why are language-specific serialization formats such as Python pickle a bad choice for data that leaves the process?",
    rubric: [
      "They tie the data to one programming language.",
      "Decoding can instantiate arbitrary classes, which is a security risk with untrusted input.",
      "Versioning and forward or backward compatibility are often an afterthought.",
      "They are often inefficient in size and speed.",
    ].join("\n"),
  },
];
