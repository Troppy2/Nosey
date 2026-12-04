/** Turning a highlighted passage into flashcards (selection toolbar, Kojo panel). */

/** Selections longer than this are cut: the passage is the source, not a whole chapter. */
export const MAX_SELECTION_CHARS = 4000;

/** One card per idea the passage can hold: a phrase gets one, a long paragraph up to five. */
export function cardCountFor(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words <= 25) return 1;
  if (words <= 80) return 2;
  if (words <= 200) return 3;
  return 5;
}

/** Kojo writes the cards from the passage alone, so nothing the student did not select sneaks in. */
export function selectionCardPrompt(text: string): string {
  const passage = text.trim().slice(0, MAX_SELECTION_CHARS);
  return [
    "Make flashcards from ONLY the passage the student highlighted below.",
    "Each card tests one fact, term, or idea that the passage states.",
    "Do not add facts that are not in the passage, except to answer a question the passage asks.",
    "Front: a question or term. Back: the answer, in plain words.",
    "Every card must make sense on its own: never write \"that\", \"this\" or \"it\" for something the card does not name.",
    "",
    "Passage:",
    passage,
  ].join("\n");
}
