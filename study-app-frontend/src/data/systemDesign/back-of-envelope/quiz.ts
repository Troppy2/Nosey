import type { QuizFrq, QuizMcq } from "../types";

export const estimatesMcq: QuizMcq[] = [
  {
    id: "back-of-envelope-mcq-1",
    prompt: "An app has 50 million daily active users who each post 2 times a day. Roughly how many posts per second is that on average?",
    options: ["About 100", "About 1,000", "About 10,000", "About 100,000"],
    correctIndex: 1,
  },
  {
    id: "back-of-envelope-mcq-2",
    prompt: "A service promises 99.99% availability. About how much downtime does that allow in a year?",
    options: ["About 5 minutes", "About 50 minutes", "About 9 hours", "About 3.5 days"],
    correctIndex: 1,
  },
  {
    id: "back-of-envelope-mcq-3",
    prompt: "Which estimate is usually most useful for deciding how to shape the design?",
    options: [
      "The exact number of servers needed, to the nearest server",
      "The read to write ratio",
      "The size of one database index entry in bytes",
      "The number of lines of code the service will need",
    ],
    correctIndex: 1,
  },
];

export const estimatesFrq: QuizFrq[] = [
  {
    id: "back-of-envelope-frq-1",
    prompt: "Estimate the storage for a photo app: 10 million daily uploads, 2 MB per photo, kept for 5 years. Show your steps and units.",
    rubric: [
      "Per day: 10 million times 2 MB is 20 TB a day.",
      "Per year: 20 TB times about 365 is roughly 7 PB.",
      "Five years: roughly 35 PB, before replication.",
      "Notes that replication or multiple resolutions would multiply this, and that it clearly needs distributed object storage.",
    ].join("\n"),
  },
  {
    id: "back-of-envelope-frq-2",
    prompt: "Why do interviewers value the process of an estimate more than the final number?",
    rubric: [
      "Exact numbers are unknowable in an interview; inputs are assumptions anyway.",
      "The process shows you can break a problem into stated assumptions and simple steps.",
      "Stated assumptions let the interviewer correct you early.",
      "What matters is whether the result lands in the right order of magnitude and changes a design decision.",
    ].join("\n"),
  },
  {
    id: "back-of-envelope-frq-3",
    prompt: "Explain the shortcut of treating a day as 100,000 seconds, and use it to convert 300 million daily requests to requests per second.",
    rubric: [
      "A day has 86,400 seconds, which rounds to 10 to the 5th.",
      "Dividing a daily count by 100,000 gives a per-second figure that is a little low but in the right range.",
      "300 million divided by 100,000 is about 3,000 requests per second.",
      "Peak would be assumed at two to three times that, say 6,000 to 9,000.",
    ].join("\n"),
  },
  {
    id: "back-of-envelope-frq-4",
    prompt: "You estimate 1 GB per second of read bandwidth from your servers. What does that tell you about the design?",
    rubric: [
      "That is a lot of egress for application servers to serve directly from the origin.",
      "Static or repeated content should move to a CDN or edge cache close to users.",
      "A cache in front of the database or storage would cut repeated reads.",
      "It also implies cost, since data transfer out is usually billed.",
    ].join("\n"),
  },
  {
    id: "back-of-envelope-frq-5",
    prompt: "Give three habits that make an estimate easy for the interviewer to follow.",
    rubric: [
      "Write the assumptions down before calculating.",
      "Round numbers aggressively instead of doing exact arithmetic.",
      "Label every unit (MB, TB, per second).",
      "Say what the result means for the design, and skip estimates that would not change it.",
    ].join("\n"),
  },
];
