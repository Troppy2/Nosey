import { describe, expect, it } from "vitest";
import { cardCountFor, MAX_SELECTION_CHARS, selectionCardPrompt } from "./selectionCards";

describe("selection flashcards", () => {
  it("scales the card count with the passage", () => {
    expect(cardCountFor("ATP synthase")).toBe(1);
    expect(cardCountFor("word ".repeat(50))).toBe(2);
    expect(cardCountFor("word ".repeat(150))).toBe(3);
    expect(cardCountFor("word ".repeat(400))).toBe(5);
  });

  it("puts the passage in the prompt and caps its length", () => {
    const prompt = selectionCardPrompt(`  Glycolysis yields 2 ATP.  `);
    expect(prompt).toContain("Passage:\nGlycolysis yields 2 ATP.");
    const passage = selectionCardPrompt("x".repeat(MAX_SELECTION_CHARS + 500)).split("Passage:\n")[1];
    expect(passage).toHaveLength(MAX_SELECTION_CHARS);
  });
});
