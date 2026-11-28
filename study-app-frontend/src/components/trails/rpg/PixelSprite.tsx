import { SPRITES } from "./sprites";
import "../../../styles/components/pt-rpg.css";

// Palette character -> tone class (fills are tokens in pt-rpg.css). Same mapping as
// the approved design preview.
const TONES: Record<string, string> = {
  "#": "dark", d: "dark", D: "dark-mid", m: "mid", l: "light", b: "light", w: "lightest", W: "white",
  k: "ink", e: "ink", n: "ink", r: "danger", y: "yarn", c: "caution", i: "water", I: "info",
  s: "storm", p: "lilac", P: "violet", o: "pink",
};

type Run = { x: number; y: number; w: number; tone: string };

const cache = new Map<string, { runs: Run[]; cols: number; rows: number }>();

function runsFor(names: readonly string[]) {
  const id = names.join("+");
  const hit = cache.get(id);
  if (hit) return hit;
  const layers = names.map((name) => SPRITES[name]).filter(Boolean);
  const rows = layers[0]?.length ?? 0;
  const cols = layers[0]?.[0]?.length ?? 0;
  const runs: Run[] = [];
  for (const map of layers) {
    map.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const tone = TONES[row[x]];
        if (!tone) {
          x += 1;
          continue;
        }
        let w = 1;
        while (x + w < row.length && row[x + w] === row[x]) w += 1;
        runs.push({ x, y, w, tone });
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
  name: string | readonly string[];
  px?: number;
  flip?: boolean;
  className?: string;
  label?: string;
}) {
  const names = typeof name === "string" ? [name] : name;
  const { runs, cols, rows } = runsFor(names);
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
