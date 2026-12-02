// The card queue: four-option questions from a folder's flashcards. A missed card
// comes back 3 to 5 cards later; the review is done once every card has been answered
// right at least once; after that the queue keeps going, missed cards twice as often.

export type QCard = { id: number; front: string; back: string };

export type Question = {
  card: QCard;
  /** Back texts, the right one among them. */
  options: string[];
  answer: number;
};

const REINSERT_MIN = 3;
const REINSERT_MAX = 5;

function normal(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Up to 3 wrong backs from other cards, never a duplicate of the right one. */
export function distractors(card: QCard, deck: readonly QCard[], rand: () => number, want = 3): string[] {
  const seen = new Set([normal(card.back)]);
  const out: string[] = [];
  for (const other of shuffled(deck, rand)) {
    if (out.length >= want) break;
    const n = normal(other.back);
    if (other.id === card.id || !n || seen.has(n)) continue;
    seen.add(n);
    out.push(other.back);
  }
  return out;
}

export class CardQueue {
  private queue: number[];
  private readonly byId: Map<number, QCard>;
  readonly rightOnce = new Set<number>();
  readonly missed = new Set<number>();
  private endless = false;

  constructor(
    private readonly deck: readonly QCard[],
    private readonly rand: () => number,
  ) {
    this.byId = new Map(deck.map((c) => [c.id, c]));
    this.queue = shuffled(deck.map((c) => c.id), rand);
  }

  get total(): number {
    return this.deck.length;
  }

  get reviewed(): boolean {
    return this.rightOnce.size >= this.deck.length;
  }

  /** Called after "Keep going": refill forever, missed cards weighted double. */
  goEndless(): void {
    this.endless = true;
  }

  private refill(): void {
    const ids = this.deck.map((c) => c.id);
    const weighted = [...ids, ...ids.filter((id) => this.missed.has(id))];
    this.queue.push(...shuffled(weighted, this.rand));
  }

  next(): Question {
    if (this.queue.length === 0) {
      if (this.endless || !this.reviewed) {
        // Before the review ends, only cards not yet answered right come back.
        if (!this.endless) this.queue.push(...shuffled(this.deck.filter((c) => !this.rightOnce.has(c.id)).map((c) => c.id), this.rand));
        if (this.queue.length === 0) this.refill();
      } else {
        this.refill();
      }
    }
    const id = this.queue.shift() as number;
    const card = this.byId.get(id) as QCard;
    const wrong = distractors(card, this.deck, this.rand);
    const options = shuffled([card.back, ...wrong], this.rand);
    return { card, options, answer: options.indexOf(card.back) };
  }

  /** Record an answer. A wrong one puts the card back 3 to 5 places later. */
  answer(id: number, right: boolean): void {
    if (right) {
      this.rightOnce.add(id);
      return;
    }
    this.missed.add(id);
    const gap = REINSERT_MIN + Math.floor(this.rand() * (REINSERT_MAX - REINSERT_MIN + 1));
    this.queue.splice(Math.min(gap - 1, this.queue.length), 0, id);
  }
}
