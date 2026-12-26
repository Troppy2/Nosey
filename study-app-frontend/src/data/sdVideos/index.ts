import type { SdVideo } from "./types";

/** Videos Kojo explains, by question id (same ids as SD_SOLUTIONS). Loaded when opened. */
const VIDEOS: Record<string, () => Promise<SdVideo>> = {
  // Module practices
  "back-of-envelope": () => import("./back-of-envelope").then((m) => m.photoEstimate),
  "caching": () => import("./caching").then((m) => m.productCache),
  "consistent-hashing": () => import("./consistent-hashing").then((m) => m.sessionRing),
  "dataflow": () => import("./dataflow").then((m) => m.orderEvents),
  "encoding-evolution": () => import("./encoding-evolution").then((m) => m.orderSchema),
  "interview-framework": () => import("./interview-framework").then((m) => m.pollingApp),
  "reliability-scalability": () => import("./reliability-scalability").then((m) => m.ticketRush),
  "request-flow": () => import("./request-flow").then((m) => m.newsSite),
  // End of unit and mock interview questions: Kojo answers as the candidate
  "coding-judge": () => import("./coding-judge").then((m) => m.codingJudge),
  "collab-editor": () => import("./collab-editor").then((m) => m.collabEditor),
  "continue-watching": () => import("./continue-watching").then((m) => m.continueWatching),
  "exchange-ledger": () => import("./exchange-ledger").then((m) => m.walletLedger),
  "job-scheduler": () => import("./job-scheduler").then((m) => m.jobScheduler),
  "nearby": () => import("./nearby").then((m) => m.nearbyPlaces),
  "notifications": () => import("./notifications").then((m) => m.notifications),
  "order-inventory": () => import("./order-inventory").then((m) => m.checkout),
  "paste-bin": () => import("./paste-bin").then((m) => m.pasteBin),
  "rate-limiter": () => import("./rate-limiter").then((m) => m.rateLimiter),
  "video-streaming": () => import("./video-streaming").then((m) => m.videoStreaming),
};

export const SD_VIDEO_IDS = Object.keys(VIDEOS);

export function hasSdVideo(questionId: string | null | undefined): questionId is string {
  return Boolean(questionId && Object.prototype.hasOwnProperty.call(VIDEOS, questionId));
}

export const loadSdVideo = (questionId: string): Promise<SdVideo> => VIDEOS[questionId]();
