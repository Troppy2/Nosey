import type { QuizFrq, QuizMcq } from "../types";

export const reliabilityMcq: QuizMcq[] = [
  {
    id: "reliability-scalability-mcq-1",
    prompt: "In DDIA's terms, what is the difference between a fault and a failure?",
    options: [
      "They mean the same thing",
      "A fault is one component deviating from its spec; a failure is the whole system no longer providing its service",
      "A fault is caused by humans; a failure is caused by hardware",
      "A failure is temporary; a fault is permanent",
    ],
    correctIndex: 1,
  },
  {
    id: "reliability-scalability-mcq-2",
    prompt: "Why does DDIA recommend percentiles over the average response time?",
    options: [
      "Percentiles are cheaper to compute than an average",
      "The average hides how many users saw slow responses; percentiles show the typical case and the tail",
      "Averages are not allowed in service level agreements",
      "Percentiles remove outliers so the numbers look better",
    ],
    correctIndex: 1,
  },
  {
    id: "reliability-scalability-mcq-3",
    prompt: "Twitter moved from building home timelines at read time to pushing tweets into followers' timelines at write time. Why did that help?",
    options: [
      "Writes are cheaper than reads in every database",
      "Timeline reads outnumbered tweet writes by about two orders of magnitude, so moving work to write time reduced total work",
      "It removed the need for any cache",
      "It made posting a tweet faster for celebrities",
    ],
    correctIndex: 1,
  },
];

export const reliabilityFrq: QuizFrq[] = [
  {
    id: "reliability-scalability-frq-1",
    prompt: "Describe DDIA's three kinds of faults and one way to deal with each.",
    rubric: [
      "Hardware faults (disk, RAM, power, network): redundancy, and software designed to tolerate losing a whole machine.",
      "Software errors are correlated across nodes (one bad input crashes all of them): testing, process isolation, crash and restart, monitoring.",
      "Human errors such as configuration mistakes: safe interfaces, sandboxes, quick rollback, gradual rollout, monitoring.",
      "Mentions that the aim is to stop faults becoming failures, not to prevent every fault.",
    ].join("\n"),
  },
  {
    id: "reliability-scalability-frq-2",
    prompt: "What is tail latency amplification, and why does it matter for a service that calls many backends per request?",
    rubric: [
      "When one user request fans out to several backend calls, it waits for the slowest of them.",
      "Even if each backend is rarely slow, the chance that at least one call is slow grows with the number of calls.",
      "So a large share of user requests can see the tail latency of some backend.",
      "This is why high percentiles of backend latency matter, not just the median.",
    ].join("\n"),
  },
  {
    id: "reliability-scalability-frq-3",
    prompt: "Compare scaling up and scaling out. Why was the common advice to keep the database on one node as long as possible?",
    rubric: [
      "Scaling up means a more powerful single machine; scaling out means spreading load over many machines with nothing shared.",
      "One machine is simpler, but high-end machines get very expensive and have a ceiling.",
      "Stateless services scale out easily, but distributing a stateful database adds a lot of complexity.",
      "So the database stayed on one node until cost or availability forced it to be distributed.",
    ].join("\n"),
  },
  {
    id: "reliability-scalability-frq-4",
    prompt: "What are load parameters? Give an example where the right load parameter is not simply requests per second.",
    rubric: [
      "Load parameters are the few numbers that describe the load that matters for this system.",
      "Examples: requests per second, read to write ratio, concurrent users, cache hit rate.",
      "Twitter: the key parameter was the distribution of followers per user, because it set the fan-out cost of each tweet.",
      "Choosing the right parameter shows which growth will hurt and which design change it forces.",
    ].join("\n"),
  },
  {
    id: "reliability-scalability-frq-5",
    prompt: "Name and explain DDIA's three principles of maintainability.",
    rubric: [
      "Operability: make it easy for operations to keep the system healthy (monitoring, predictable behaviour, good defaults).",
      "Simplicity: remove accidental complexity, mainly through good abstractions.",
      "Evolvability: make it easy to change the system as requirements change.",
      "Notes that most of the cost of software is in ongoing maintenance, not initial development.",
    ].join("\n"),
  },
];
