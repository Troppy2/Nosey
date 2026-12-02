// Which cards a game mode plays: the decks Matching and Tower Defense offer.
import type { Flashcard } from "./types";

export type DeckId = "struggling" | "unseen" | "all" | "custom";

/** A card counts as struggling on evidence, not on one unlucky tap: it has to have
 *  been attempted at least twice and missed more than half the time. Never-attempted
 *  cards are not struggling, they are unseen, and get their own deck. */
const STRUGGLING_MIN_ATTEMPTS = 2;
const STRUGGLING_MAX_RATE = 0.5;

export function isStruggling(card: Flashcard): boolean {
  return (
    card.attempt_count >= STRUGGLING_MIN_ATTEMPTS &&
    card.success_rate != null &&
    card.success_rate < STRUGGLING_MAX_RATE
  );
}

export function isUnseen(card: Flashcard): boolean {
  return card.attempt_count === 0;
}

export function shuffleCards<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** The cards in a deck. Struggling: worst first. All: easiest first, so it ramps up. */
export function deckCards(id: DeckId, all: readonly Flashcard[], customIds: ReadonlySet<number>): Flashcard[] {
  switch (id) {
    case "struggling":
      return all.filter(isStruggling).sort((a, b) => (a.success_rate ?? 0) - (b.success_rate ?? 0));
    case "unseen":
      return shuffleCards(all.filter(isUnseen));
    case "custom":
      return shuffleCards(all.filter((c) => customIds.has(c.id)));
    case "all":
    default:
      return [...all].sort((a, b) => a.difficulty - b.difficulty);
  }
}

/** Plain-text preview of a card front, for picker lists. */
export function cardPreview(text: string, max = 90): string {
  const flat = text.replace(/[#*_`>\[\]]/g, "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}...` : flat;
}
