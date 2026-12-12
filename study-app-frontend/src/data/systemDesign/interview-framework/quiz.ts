import type { QuizFrq, QuizMcq } from "../types";

export const frameworkMcq: QuizMcq[] = [
  {
    id: "interview-framework-mcq-1",
    prompt: "The interviewer says \"design a ride sharing app\". What should you do first?",
    options: [
      "Draw the services you expect to need so the interviewer sees progress",
      "Ask questions to pin down the core features and the scale, and write down any assumptions",
      "Estimate the storage needed for five years of rides",
      "Pick a database, since every other choice depends on it",
    ],
    correctIndex: 1,
  },
  {
    id: "interview-framework-mcq-2",
    prompt: "Which of these is a non-functional requirement?",
    options: [
      "Riders can request a ride",
      "Drivers can accept or decline a request",
      "A rider should be matched to a driver within a few seconds, even at peak",
      "Riders can see a history of their trips",
    ],
    correctIndex: 2,
  },
  {
    id: "interview-framework-mcq-3",
    prompt: "Twenty minutes in, you have a working high-level design. What is the best use of the deep-dive phase?",
    options: [
      "Add sharding, a message queue and a second cache so the design looks complete",
      "Re-draw the diagram more neatly",
      "Walk through the non-functional requirements, show where the simple design breaks, and fix each with a named trade-off",
      "Explain the internals of the database engine you chose",
    ],
    correctIndex: 2,
  },
];

export const frameworkFrq: QuizFrq[] = [
  {
    id: "interview-framework-frq-1",
    prompt: "Name the steps of the interview framework in order, and say roughly how long each should take in a 45 minute round.",
    rubric: [
      "Requirements (functional and non-functional), about 5 minutes.",
      "Estimates only where they change the design, a few minutes.",
      "Core entities, about 2 minutes, then the API, about 5 minutes.",
      "High-level design with the data model, about 10 to 15 minutes.",
      "Deep dives against the non-functional requirements, about 10 to 15 minutes, then a short wrap up.",
    ].join("\n"),
  },
  {
    id: "interview-framework-frq-2",
    prompt: "Why split requirements into functional and non-functional ones? Give an example of each for a URL shortener.",
    rubric: [
      "Functional requirements say what users can do; non-functional ones say how well the system must do it (scale, latency, availability, consistency).",
      "The non-functional list drives the deep dives, so it decides which components you add later.",
      "Functional example: users create a short link; opening it redirects to the long URL.",
      "Non-functional example: redirects return in well under 100 ms, the service stays available, and short codes are unique.",
    ].join("\n"),
  },
  {
    id: "interview-framework-frq-3",
    prompt: "What is over-engineering in a system design interview, and why do interviewers treat it as a red flag?",
    rubric: [
      "Adding components the requirements do not need, such as sharding, queues or extra caches for a small system.",
      "Every component has a cost in complexity, operations and failure modes; adding it without a reason ignores the trade-off.",
      "It suggests the candidate designs from habit rather than from requirements.",
      "A good answer starts simple and adds pieces only when a named requirement calls for them.",
    ].join("\n"),
  },
  {
    id: "interview-framework-frq-4",
    prompt: "Why should the high-level design come before any deep dive?",
    rubric: [
      "It proves the whole request flow works end to end, so there is a complete design even if time runs out.",
      "It shows the interviewer the shape of the system, so they can steer you to the parts they care about.",
      "Going deep first risks spending most of the time on one component and never delivering a working system.",
      "Deep dives are clearer once you can point at the exact box in a working design that needs to change.",
    ].join("\n"),
  },
  {
    id: "interview-framework-frq-5",
    prompt: "List three things you can do in the wrap up to leave a good final impression.",
    rubric: [
      "Recap the design and the key decisions in a sentence or two.",
      "Name the current bottleneck and what you would change next, or how the design changes at ten times the load.",
      "Mention failure handling (a server or network fault) and operations (monitoring, alerting, rollout).",
      "Never claim the design is perfect; admitting limits shows judgment.",
    ].join("\n"),
  },
];
