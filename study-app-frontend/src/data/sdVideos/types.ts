import type { BoardStep } from "../../lib/sdBoard";

type Line = { line: string; say: string };
type Point = { point: string; say: string };

export type SdVideoScene =
  | { type: "points"; title: string; points: Point[] }
  | { type: "listing"; label: string; lines: Line[] }
  | { type: "board"; steps: BoardStep[] };

/** One step of the framework: work through it, then the words to use in the room. */
export type SdVideoChapter = {
  name: string;
  scenes: SdVideoScene[];
  sayThis?: { quote: string; say: string };
};

/**
 * A System Design answer Kojo explains, written ahead from the reference design.
 * The last chapter draws the finished design and sums up how it all works together.
 */
export type SdVideo = {
  title: string;
  intro: string;
  /** "interview": Kojo answers as the candidate, in the order and words of a real round. */
  style?: "interview";
  chapters: SdVideoChapter[];
};
