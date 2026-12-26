import type { SdVideo } from "./types";

/** Videos Kojo explains, by question id (same ids as SD_SOLUTIONS). Loaded when opened. */
const VIDEOS: Record<string, () => Promise<SdVideo>> = {
  "interview-framework": () => import("./interview-framework").then((m) => m.pollingApp),
};

export const SD_VIDEO_IDS = Object.keys(VIDEOS);

export function hasSdVideo(questionId: string | null | undefined): questionId is string {
  return Boolean(questionId && Object.prototype.hasOwnProperty.call(VIDEOS, questionId));
}

export const loadSdVideo = (questionId: string): Promise<SdVideo> => VIDEOS[questionId]();
