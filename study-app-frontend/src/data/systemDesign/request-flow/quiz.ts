import type { QuizFrq, QuizMcq } from "../types";

export const requestFlowMcq: QuizMcq[] = [
  {
    id: "request-flow-mcq-1",
    prompt: "A user's login session is stored in the memory of the app server that handled the login. What goes wrong once you add a load balancer and more servers?",
    options: [
      "Nothing, the load balancer copies sessions between servers",
      "Later requests may land on a different server that has no session, so the user appears logged out",
      "DNS will stop resolving the domain",
      "The CDN will cache the session and leak it",
    ],
    correctIndex: 1,
  },
  {
    id: "request-flow-mcq-2",
    prompt: "You need to route /api traffic to one pool of servers and /images to another. Which load balancer can do that?",
    options: [
      "A layer 4 balancer, because it is faster",
      "A layer 7 balancer, because it understands HTTP paths and headers",
      "Either, because both read the URL",
      "Neither, routing by path needs DNS",
    ],
    correctIndex: 1,
  },
  {
    id: "request-flow-mcq-3",
    prompt: "A CDN serves an old version of your app's JavaScript after a deploy. What is the usual fix?",
    options: [
      "Set the time to live to zero for every file",
      "Version the file name (for example app.3f2a.js) so the new build is a new URL",
      "Turn the CDN off during deploys",
      "Serve JavaScript only from the origin",
    ],
    correctIndex: 1,
  },
];

export const requestFlowFrq: QuizFrq[] = [
  {
    id: "request-flow-frq-1",
    prompt: "Walk through what happens between a user typing a URL and their browser receiving the page, naming each component.",
    rubric: [
      "DNS resolves the domain to an IP address, usually the load balancer's public address.",
      "The browser connects to the load balancer and sends the HTTP request.",
      "The load balancer forwards it over the private network to a healthy app server.",
      "The app server reads cache or database and responds back through the balancer.",
      "Static assets referenced by the page are fetched from a CDN near the user.",
    ].join("\n"),
  },
  {
    id: "request-flow-frq-2",
    prompt: "What three things does a load balancer give you, and how does it avoid sending traffic to a dead server?",
    rubric: [
      "Capacity: servers can be added to the pool and receive traffic.",
      "Availability: a failed server is removed from rotation so users do not see it.",
      "Security: app servers sit on private addresses and are not exposed directly.",
      "It runs periodic health checks and stops routing to servers that fail them.",
    ].join("\n"),
  },
  {
    id: "request-flow-frq-3",
    prompt: "Compare round robin, least connections and hashing as load balancing strategies.",
    rubric: [
      "Round robin takes turns: simple, fine when requests cost about the same.",
      "Least connections favours the least busy server: better when request cost varies.",
      "Hashing on a key (user id, client address) sends the same caller to the same server, useful for in-memory per-user state.",
      "Hashing can create hot spots when a few callers are very busy, and reshuffles when servers change.",
    ].join("\n"),
  },
  {
    id: "request-flow-frq-4",
    prompt: "Why should the web tier be stateless, and where does the state go instead?",
    rubric: [
      "Any server must be able to handle any request for load balancing and failover to work.",
      "Sticky sessions pin users to servers, making scaling awkward and losing sessions when a server dies.",
      "Session and shared data move to a database or a shared cache such as Redis.",
      "A stateless tier can be scaled up and down freely, including automatically.",
    ].join("\n"),
  },
  {
    id: "request-flow-frq-5",
    prompt: "Describe how a CDN serves an image on a cache miss and a hit, and name two considerations when using one.",
    rubric: [
      "Miss: the edge server fetches the image from the origin (web server or object storage) and caches it for the time to live.",
      "Hit: later nearby requests are served from the edge until the time to live expires.",
      "Cost: data transfer is billed, so rarely used files are not worth caching.",
      "Staleness: long time to live means old content, so version file names or invalidate.",
      "Fallback: clients should be able to reach the origin if the CDN is down.",
    ].join("\n"),
  },
];
