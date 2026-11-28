import { SPRITES } from "./sprites";
import "../../../styles/components/pt-rpg.css";

// Palette character -> tone class (fills are tokens in pt-rpg.css). Same mapping as
// the approved design preview.
const TONES: Record<string, string> = {
  "#": "dark", d: "dark", D: "dark-mid", m: "mid", l: "light", b: "light", w: "lightest", W: "white",
  k: "ink", e: "ink", n: "ink", r: "danger", y: "yarn", c: "caution", i: "water", I: "info",
  s: "storm", p: "lilac", P: "violet", o: "pink", g: "positive",
  // Path scene landscape (PathScene)
  1: "sky-1", 2: "sky-2", 3: "sky-3", U: "sun", L: "light", M: "light-mid", G: "ground",
  R: "sand", E: "sand-edge", T: "bark",
};

/** The tone class suffix for a palette character, or undefined for empty. */
export function toneOf(ch: string): string | undefined {
  return TONES[ch];
}

export type SpriteLayer = {
  name: string;
  x?: number;
  y?: number;
};

type Run = { x: number; y: number; w: number; tone: string };

const cache = new Map<string, { runs: Run[]; cols: number; rows: number }>();

export function computeSpriteLayout(layers: readonly (string | SpriteLayer)[]) {
  const items: SpriteLayer[] = layers.map((item) =>
    typeof item === "string" ? { name: item, x: 0, y: 0 } : { name: item.name, x: item.x ?? 0, y: item.y ?? 0 },
  );
  const id = items.map((l) => `${l.name}@${l.x},${l.y}`).join("+");
  const hit = cache.get(id);
  if (hit) return hit;

  const valid = items
    .map((l) => ({ ...l, map: SPRITES[l.name] }))
    .filter((entry): entry is SpriteLayer & { map: readonly string[] } => !!entry.map && entry.map.length > 0);

  if (valid.length === 0) {
    const empty = { runs: [], cols: 0, rows: 0 };
    cache.set(id, empty);
    return empty;
  }

  const minX = Math.min(...valid.map((l) => l.x ?? 0));
  const minY = Math.min(...valid.map((l) => l.y ?? 0));
  const maxX = Math.max(...valid.map((l) => (l.x ?? 0) + l.map[0].length));
  const maxY = Math.max(...valid.map((l) => (l.y ?? 0) + l.map.length));
  const cols = maxX - minX;
  const rows = maxY - minY;

  const runs: Run[] = [];
  for (const entry of valid) {
    const ox = (entry.x ?? 0) - minX;
    const oy = (entry.y ?? 0) - minY;
    entry.map.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const tone = TONES[row[x]];
        if (!tone) {
          x += 1;
          continue;
        }
        let w = 1;
        while (x + w < row.length && row[x + w] === row[x]) w += 1;
        runs.push({ x: x + ox, y: y + oy, w, tone });
        x += w;
      }
    });
  }

  const out = { runs, cols, rows };
  cache.set(id, out);
  return out;
}

export function hasSprite(name: string | null | undefined): name is string {
  return !!name && name in SPRITES;
}

/**
 * Crisp pixel art from the sprite map, one SVG rect run per row segment.
 * `name` can stack layers (a character, then a cosmetic drawn at the same grid).
 * `px` is the size of one art pixel in CSS px (integer scaling only).
 */
export function PixelSprite({
  name,
  px = 3,
  flip = false,
  className = "",
  label,
}: {
  name: string | readonly (string | SpriteLayer)[];
  px?: number;
  flip?: boolean;
  className?: string;
  label?: string;
}) {
  const { runs, cols, rows } = computeSpriteLayout(typeof name === "string" ? [name] : name);
  if (!cols) return null;
  const scale = Math.max(1, Math.round(px));
  return (
    <svg
      className={`ptf-sprite ${className}`.trim()}
      width={cols * scale}
      height={rows * scale}
      viewBox={`0 0 ${cols} ${rows}`}
      shapeRendering="crispEdges"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <g transform={flip ? `translate(${cols} 0) scale(-1 1)` : undefined}>
        {runs.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={1} className={`ptf-t-${r.tone}`} />
        ))}
      </g>
    </svg>
  );
}
