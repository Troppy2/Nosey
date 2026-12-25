import { markdownToSpeech, splitForSpeech } from "../components/episodeSpeech";

export type SpokenChunk = { text: string; blockIndex: number };

const isHeading = (block: string) => /^\s*#{1,6}\s[^\n]*$/.test(block.trim());

/**
 * One spoken chunk never crosses a paragraph, so the page can mark the block
 * being read. A heading is read together with the paragraph under it: alone it
 * would be a one-word clip and a highlight that flashes past.
 */
export function chunkBlocksForSpeech(blocks: string[]): SpokenChunk[] {
  const chunks: SpokenChunk[] = [];
  let heading = "";
  blocks.forEach((block, blockIndex) => {
    const spoken = markdownToSpeech(block);
    // Rules and table borders leave only punctuation behind.
    if (!/[\p{L}\p{N}]/u.test(spoken)) return;
    if (isHeading(block)) {
      heading += /[.!?]$/.test(spoken) ? `${spoken} ` : `${spoken}. `;
      return;
    }
    for (const text of splitForSpeech(heading + spoken)) chunks.push({ text, blockIndex });
    heading = "";
  });
  return chunks;
}
