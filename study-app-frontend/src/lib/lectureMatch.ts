// Finds lectures that may already cover a topic someone typed. Loose on purpose: it only
// ever suggests (the request form, the Admin list). Closing a request without anyone
// looking uses the strict check in the backend's lecture_requests.py.

const FILLER = new Set([
  "a", "an", "and", "algorithm", "for", "in", "lecture", "leetcode", "of", "on", "pattern", "problem", "question", "technique", "the", "to", "video", "with",
]);

function words(text: string): Set<string> {
  const plain = text.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return new Set(plain.split(" ").map((word) => (word.length > 3 ? word.replace(/s$/, "") : word)).filter((word) => word && !FILLER.has(word)));
}

const within = (small: Set<string>, big: Set<string>) => small.size > 0 && [...small].every((word) => big.has(word));

/** Lectures whose name holds every word of the topic, or whose whole name is inside it,
 *  closest name first. "Sweep algorithm" finds Sweep Line; "segment tree" finds nothing. */
export function matchLectures<T extends { slug: string; title: string }>(topic: string, lectures: T[], limit = 3): T[] {
  const asked = words(topic);
  if (asked.size === 0) return [];
  return lectures
    .map((lecture) => {
      const name = words(lecture.title);
      const short = words(lecture.title.replace(/\([^)]*\)/g, " "));
      const fits = within(asked, name) || within(short, asked);
      return { lecture, off: fits ? Math.abs(short.size - asked.size) : -1 };
    })
    .filter((entry) => entry.off >= 0)
    .sort((a, b) => a.off - b.off)
    .slice(0, limit)
    .map((entry) => entry.lecture);
}
