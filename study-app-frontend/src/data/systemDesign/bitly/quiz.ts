import type { QuizFrq, QuizMcq } from "../types";

export const bitlyMcq: QuizMcq[] = [
  {
    id: "bitly-mcq-1",
    prompt: "Short codes use the 62 characters 0-9, a-z and A-Z. What is the shortest length that covers 365 billion links?",
    options: ["5 characters", "6 characters", "7 characters", "10 characters"],
    correctIndex: 2,
  },
  {
    id: "bitly-mcq-2",
    prompt: "The product team wants a count of every click on every short link. Which redirect should the service return?",
    options: [
      "301, because browsers cache it",
      "302, because each click comes back to the service",
      "200 with the long URL in the body",
      "404, so the browser retries",
    ],
    correctIndex: 1,
  },
  {
    id: "bitly-mcq-3",
    prompt: "Each app server gets codes by asking a central counter for a block of 1,000 numbers at a time. What problem does this solve?",
    options: [
      "Hash collisions between long URLs",
      "Guessable sequential codes",
      "The central counter being hit on every single create",
      "Browsers caching the redirect",
    ],
    correctIndex: 2,
  },
];

export const bitlyFrq: QuizFrq[] = [
  {
    id: "bitly-frq-1",
    prompt: "Compare generating codes by hashing the long URL with assigning a unique number and encoding it in base 62.",
    rubric: [
      "Hashing: the same long URL gives the same code, so duplicates are free, and no coordination is needed.",
      "But truncating a hash to seven characters causes collisions, which need a store lookup and retry (a Bloom filter can speed up the check).",
      "Unique number plus base 62: no collisions by construction, short codes.",
      "But it needs a way to generate unique numbers across servers (counter, ranges), and sequential codes are guessable.",
    ].join("\n"),
  },
  {
    id: "bitly-frq-2",
    prompt: "Estimate writes per second, reads per second and ten-year storage for 100 million new links a day, 10 reads per write, 100 bytes per link.",
    rubric: [
      "Writes: 100 million divided by about 86,400 seconds is roughly 1,160 per second.",
      "Reads: ten times that, roughly 11,600 per second, higher at peak.",
      "Ten years: 100 million times 365 times 10 is 365 billion links.",
      "Storage: 365 billion times 100 bytes is about 365 TB, so the store must partition.",
    ].join("\n"),
  },
  {
    id: "bitly-frq-3",
    prompt: "How would you keep redirects fast at very high read volume?",
    rubric: [
      "Cache code to long URL in a shared cache such as Redis, filled on read; links rarely change so hit rates are high.",
      "Invalidate the cached key when a link is deleted or expires.",
      "Keep the app servers stateless behind a load balancer and add replicas for reads.",
      "Optionally serve the hottest redirects from a CDN or edge cache.",
    ].join("\n"),
  },
  {
    id: "bitly-frq-4",
    prompt: "How should click analytics be recorded without hurting redirect latency?",
    rubric: [
      "Do not write to the analytics store inside the redirect request.",
      "Emit a click event to a queue or log and return the redirect immediately.",
      "Consumers aggregate counts asynchronously into the analytics store.",
      "A slow or failing analytics pipeline then cannot slow or break redirects.",
    ].join("\n"),
  },
  {
    id: "bitly-frq-5",
    prompt: "How would you partition the link table as it grows to hundreds of terabytes, and why that key?",
    rubric: [
      "Partition by the short code, for example by a hash of it.",
      "Every redirect looks up exactly one code, so it touches exactly one partition.",
      "Codes are spread evenly, so load and data are balanced across partitions.",
      "Replicate each partition for read capacity and to survive machine failures.",
    ].join("\n"),
  },
];
