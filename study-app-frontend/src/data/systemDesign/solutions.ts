/**
 * Worked solutions on video, keyed by question: a module id for its design part,
 * or a prompt id from the backend's sd_mock_prompts.json. Links only. A question
 * with no entry has no video yet, never a guessed one.
 */
export type SdSolution = {
  title: string;
  youtubeId: string;
  /** "same" designs this very system; "related" overlaps but answers a different prompt. */
  match: "same" | "related";
};

const bitly: SdSolution = { title: "Design Bitly", youtubeId: "iUU4O1sWtJA", match: "same" };

export const SD_SOLUTIONS: Record<string, SdSolution> = {
  // Module design parts
  bitly,
  // Mock interview prompts
  "url-shortener": bitly,
  "rate-limiter": { title: "Design a distributed rate limiter", youtubeId: "MIJFyUPG4Z4", match: "same" },
  "news-feed": { title: "Design Facebook News Feed", youtubeId: "Qj4-GruzyDU", match: "same" },
  chat: { title: "Design WhatsApp", youtubeId: "cr6p0n0N-VA", match: "same" },
  "ticket-booking": { title: "Design Ticketmaster", youtubeId: "fhdPyoO6aXI", match: "same" },
  "file-storage": { title: "Design Dropbox or Google Drive", youtubeId: "_UZ1ngy-kOI", match: "same" },
  "video-streaming": { title: "Design YouTube", youtubeId: "IUrQ5_g3XKs", match: "same" },
  "top-k": { title: "Top K videos", youtubeId: "y-tA2NW4LNY", match: "same" },
  "web-crawler": { title: "Design a web crawler", youtubeId: "krsuaUp__pM", match: "same" },
  nearby: { title: "Design Yelp", youtubeId: "yz1jtze4qr8", match: "same" },
  "ride-sharing": { title: "Design Uber", youtubeId: "lsKU38RKQSo", match: "same" },
  "ad-clicks": { title: "Design an ad click aggregator", youtubeId: "Zcv_899yqhI", match: "same" },
  "coding-judge": { title: "Design LeetCode", youtubeId: "1xHADtekTNg", match: "same" },
  "order-inventory": { title: "Mock interview: an e-commerce platform", youtubeId: "RuGY_1pap74", match: "related" },
  "collab-editor": { title: "Real-time collaboration explained", youtubeId: "EX5uZV3Tzss", match: "related" },
};

export function solutionFor(questionId: string | null | undefined): SdSolution | null {
  return (questionId && SD_SOLUTIONS[questionId]) || null;
}
