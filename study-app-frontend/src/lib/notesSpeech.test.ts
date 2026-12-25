import { describe, expect, it } from "vitest";

import { chunkBlocksForSpeech } from "./notesSpeech";

describe("chunkBlocksForSpeech", () => {
  it("never lets one chunk cover two paragraphs", () => {
    const chunks = chunkBlocksForSpeech(["First one.", "Second one."]);
    expect(chunks).toEqual([
      { text: "First one.", blockIndex: 0 },
      { text: "Second one.", blockIndex: 1 },
    ]);
  });

  it("reads a heading with the paragraph under it and marks the paragraph", () => {
    expect(chunkBlocksForSpeech(["## Write path", "Data lands here."])).toEqual([
      { text: "Write path. Data lands here.", blockIndex: 1 },
    ]);
  });

  it("keeps every piece of a long paragraph on the same block", () => {
    const long = "This sentence is here to fill space. ".repeat(60);
    const chunks = chunkBlocksForSpeech(["Intro.", long]);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.slice(1).every((chunk) => chunk.blockIndex === 1)).toBe(true);
  });

  it("skips rules, which have nothing to say", () => {
    expect(chunkBlocksForSpeech(["One.", "---", "Two."]).map((chunk) => chunk.blockIndex)).toEqual([0, 2]);
  });
});
