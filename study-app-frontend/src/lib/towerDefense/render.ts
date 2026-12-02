// Canvas 2D drawing for Tower Defense, in the Pattern Trails pixel style. Colors come
// from the app's tokens at runtime (pt-rpg.css tone classes and CSS variables), so
// the board matches the rest of the app. The static board is drawn once per size.

import { computeSpriteLayout, type SpriteLayer } from "../../components/trails/rpg/PixelSprite";
import { COLS, ROWS, along, lastStretch, pathLength } from "./boards";
import { TOWER_BY_KEY } from "./catalog";
import type { Mob, TDEngine, Tower } from "./engine";
import type { TowerKey } from "./catalog";

export const T = 48;
export const W = COLS * T;
export const H = ROWS * T;
const PX = 3;

const TONES = [
  "dark", "dark-mid", "mid", "light", "lightest", "white", "ink", "danger", "yarn", "caution", "water", "info",
  "storm", "lilac", "violet", "pink", "positive", "sky-1", "sky-2", "sky-3", "sun", "light-mid", "ground", "sand",
  "sand-edge", "bark",
];

const EXTRA = {
  ground: "var(--green-light)",
  stripe: "color-mix(in srgb, var(--green-light) 82%, var(--green-mid))",
  speck: "var(--green-light-mid)",
  road: "var(--pt-dirt)",
  roadSpeck: "color-mix(in srgb, var(--pt-dirt) 65%, var(--pt-dirt-edge))",
  edge: "var(--pt-dirt-edge)",
  ink: "var(--ink)",
  storm: "var(--pt-storm)",
  plotShadow: "var(--green-dark-mid)",
  plotFace: "color-mix(in srgb, var(--pt-dirt) 55%, var(--white))",
  plotTop: "color-mix(in srgb, var(--pt-dirt) 20%, var(--white))",
  ready: "var(--green-dark)",
  mat: "var(--pt-petal-pink)",
  matLine: "var(--green-lightest)",
  rangeFill: "color-mix(in srgb, var(--green-dark) 16%, transparent)",
  danger: "var(--accent-danger)",
  yarn: "var(--pt-yarn)",
  white: "var(--white)",
  caution: "var(--accent-caution)",
  positive: "var(--accent-positive)",
  info: "var(--accent-info)",
  lightest: "var(--green-lightest)",
};
type ExtraKey = keyof typeof EXTRA;

export type Palette = { tone: Record<string, string>; c: Record<ExtraKey, string> };

/** Resolve tone classes and tokens to concrete colors. `host` must be in the DOM. */
export function resolvePalette(host: HTMLElement): Palette {
  const wrap = document.createElement("div");
  wrap.className = "ptf";
  wrap.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  wrap.appendChild(svg);
  host.appendChild(wrap);
  const tone: Record<string, string> = {};
  for (const name of TONES) {
    const rect = document.createElementNS(svgNs, "rect");
    rect.setAttribute("class", `ptf-t-${name}`);
    svg.appendChild(rect);
    tone[name] = getComputedStyle(rect).fill;
  }
  const probe = document.createElement("span");
  wrap.appendChild(probe);
  const c = {} as Record<ExtraKey, string>;
  for (const [k, expr] of Object.entries(EXTRA) as [ExtraKey, string][]) {
    probe.style.color = expr;
    c[k] = getComputedStyle(probe).color;
  }
  host.removeChild(wrap);
  return { tone, c };
}

// ── Sprites ───────────────────────────────────────────────────────────────────

type Layers = string | readonly (string | SpriteLayer)[];

class SpriteCache {
  private cache = new Map<string, HTMLCanvasElement>();
  constructor(private readonly pal: Palette) {}

  get(name: Layers, flip = false): HTMLCanvasElement | null {
    const layers = typeof name === "string" ? [name] : name;
    const id = `${JSON.stringify(layers)}|${flip ? 1 : 0}`;
    const hit = this.cache.get(id);
    if (hit) return hit;
    const { runs, cols, rows } = computeSpriteLayout(layers);
    if (!cols) return null;
    const cv = document.createElement("canvas");
    cv.width = cols;
    cv.height = rows;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    for (const r of runs) {
      ctx.fillStyle = this.pal.tone[r.tone] ?? "#000";
      ctx.fillRect(flip ? cols - r.x - r.w : r.x, r.y, r.w, 1);
    }
    this.cache.set(id, cv);
    return cv;
  }
}

// ── Renderer ──────────────────────────────────────────────────────────────────

export type ViewState = {
  /** Hovered tile. */
  hover: { x: number; y: number } | null;
  /** Shop tower chosen for building. */
  building: TowerKey | null;
  selected: number | null;
  /** Player sprite layers (Kojo or a drawn character, dressed). */
  player: Layers;
  reducedMotion: boolean;
};

export class TDRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprites: SpriteCache;
  private board: HTMLCanvasElement | null = null;
  private scale = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly pal: Palette,
    private readonly engine: TDEngine,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
    this.sprites = new SpriteCache(pal);
  }

  /** Match the backing store to the element's CSS size. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.round((width * H) / W);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.board = null;
    }
    this.scale = width / W;
  }

  /** Tile under a client point, or null off the board. */
  tileAt(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * COLS);
    const y = Math.floor(((clientY - rect.top) / rect.height) * ROWS);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
    return { x, y };
  }

  private sprite(ctx: CanvasRenderingContext2D, name: Layers, cx: number, bottom: number, opts: { flip?: boolean; alpha?: number; px?: number } = {}): void {
    const img = this.sprites.get(name, opts.flip);
    if (!img) return;
    const px = opts.px ?? PX;
    const w = img.width * px;
    const h = img.height * px;
    const prev = ctx.globalAlpha;
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    ctx.drawImage(img, Math.round(cx - w / 2), Math.round(bottom - h), w, h);
    ctx.globalAlpha = prev;
  }

  private drawBoard(): HTMLCanvasElement {
    const cv = document.createElement("canvas");
    cv.width = this.canvas.width;
    cv.height = this.canvas.height;
    const ctx = cv.getContext("2d") as CanvasRenderingContext2D;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const { c } = this.pal;
    const g = this.engine.g;
    const def = g.def;
    const has = (x: number, y: number) => g.road.has(`${x},${y}`);

    ctx.fillStyle = c.ground;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = c.stripe;
    for (let x = 0; x < W; x += 12) ctx.fillRect(x + 8, 0, 4, H);
    ctx.fillStyle = c.speck;
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (has(x, y)) continue;
        const h = hash(x, y);
        if (h % 5 === 0) ctx.fillRect(x * T + (h % 30) + 6, y * T + (h % 23) + 10, 4, 4);
      }
    }
    // Road, its specks and edges.
    for (const k of g.road) {
      const [x, y] = k.split(",").map(Number);
      ctx.fillStyle = c.road;
      ctx.fillRect(x * T, y * T, T, T);
      const h = hash(x, y);
      ctx.fillStyle = c.roadSpeck;
      ctx.fillRect(x * T + (h % 28) + 8, y * T + (h % 19) + 12, 4, 4);
    }
    ctx.fillStyle = c.edge;
    for (const k of g.road) {
      const [x, y] = k.split(",").map(Number);
      if (!has(x, y - 1)) ctx.fillRect(x * T, y * T, T, 6);
      if (!has(x, y + 1)) ctx.fillRect(x * T, y * T + T - 6, T, 6);
      if (!has(x - 1, y) && x > 0) ctx.fillRect(x * T, y * T, 6, T);
      if (!has(x + 1, y)) ctx.fillRect(x * T + T - 6, y * T, 6, T);
    }
    // Direction marks: small chevrons along each road.
    ctx.globalAlpha = 0.55;
    for (const way of def.paths) {
      const len = pathLength(way);
      for (let d = 1.5; d < len - 1; d += 3) {
        const p = along(way, d);
        const ang = p.dx > 0 ? 0 : p.dx < 0 ? Math.PI : p.dy > 0 ? Math.PI / 2 : -Math.PI / 2;
        ctx.save();
        ctx.translate(p.x * T, p.y * T);
        ctx.rotate(ang);
        ctx.fillRect(-4, -8, 4, 4);
        ctx.fillRect(0, -4, 4, 4);
        ctx.fillRect(-4, 0, 4, 4);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // Dens where monsters come out.
    for (const way of def.paths) {
      const y = way[0][1];
      ctx.fillStyle = c.ink;
      ctx.fillRect(0, y * T + 6, 12, T - 12);
      ctx.fillRect(12, y * T + 10, 4, T - 20);
      ctx.fillStyle = c.storm;
      ctx.fillRect(0, y * T + 2, 16, 4);
      ctx.fillRect(0, y * T + T - 6, 16, 4);
    }
    // Stone plots.
    for (const [x, y] of def.plots ?? []) {
      const bx = x * T + 6;
      const by = y * T + 8;
      const w = T - 12;
      const h = T - 14;
      ctx.fillStyle = c.plotShadow;
      ctx.fillRect(bx, by + 4, w, h);
      ctx.fillStyle = c.plotFace;
      ctx.fillRect(bx, by, w, h);
      ctx.fillStyle = c.plotTop;
      ctx.fillRect(bx, by, w, 4);
      ctx.strokeStyle = c.storm;
      ctx.lineWidth = 3;
      ctx.strokeRect(bx + 1.5, by + 1.5, w - 3, h - 3);
      ctx.fillStyle = c.ground;
      ctx.fillRect(bx - 1, by - 1, 5, 5);
      ctx.fillRect(bx + w - 4, by - 1, 5, 5);
    }
    // Scenery.
    for (const [name, x, y] of def.decor) {
      if (!has(x, y)) this.sprite(ctx, name, (x + 0.5) * T, (y + 1) * T - 4);
    }
    // The bowl's mat.
    const [bx, by] = def.bowl;
    ctx.fillStyle = c.mat;
    ctx.fillRect(bx * T + 2, by * T + 10, T - 4, T - 16);
    ctx.strokeStyle = c.matLine;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(bx * T + 6, by * T + 14, T - 12, T - 24);
    ctx.setLineDash([]);
    return cv;
  }

  draw(view: ViewState): void {
    const ctx = this.ctx;
    const e = this.engine;
    const { c } = this.pal;
    if (!this.board) this.board = this.drawBoard();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const shake = e.shake > 0 && !view.reducedMotion ? (Math.floor(e.now * 40) % 2 ? 2 : -2) : 0;
    ctx.drawImage(this.board, shake * this.scale, 0);
    ctx.setTransform(this.scale, 0, 0, this.scale, shake * this.scale, 0);
    const t = e.now;
    const blink = Math.floor(performance.now() / 400) % 2 === 0;

    // Puddles under everything that walks.
    for (const f of e.fx) {
      if (f.kind !== "puddle") continue;
      ctx.globalAlpha = 0.55 * (1 - f.t / f.dur);
      ctx.fillStyle = c.white;
      ctx.beginPath();
      ctx.ellipse(f.x * T, f.y * T + 6, f.r * T, f.r * T * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Where a monster slipped past: the last stretch blinks red.
    for (const f of e.fx) {
      if (f.kind !== "leak" || !blink) continue;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = c.danger;
      for (const p of lastStretch(e.g.def.paths[f.path])) ctx.fillRect(p.x * T - 6, p.y * T - 6, 12, 12);
      ctx.globalAlpha = 1;
    }

    // Free plots while building: lifted with a blinking plus.
    if (view.building) {
      const affordable = e.coins >= TOWER_BY_KEY[view.building].levels[0].cost;
      if (e.g.def.plots) {
        for (const [x, y] of e.g.def.plots) {
          if (e.towerAt(x, y)) continue;
          ctx.strokeStyle = affordable ? c.ready : c.storm;
          ctx.lineWidth = 3;
          ctx.strokeRect(x * T + 7.5, y * T + 6.5, T - 15, T - 17);
          if (affordable && blink) {
            ctx.fillStyle = c.ready;
            ctx.fillRect(x * T + T / 2 - 2, y * T + 15, 4, 14);
            ctx.fillRect(x * T + T / 2 - 7, y * T + 20, 14, 4);
          }
        }
      }
      const hv = view.hover;
      if (hv && e.canBuildAt(hv.x, hv.y)) {
        const lvl = TOWER_BY_KEY[view.building].levels[0];
        const range = lvl.range + (e.loadout.rangeBonus[view.building] ?? 0);
        this.ring((hv.x + 0.5) * T, (hv.y + 0.5) * T, range * T);
        this.sprite(ctx, TOWER_BY_KEY[view.building].sprite, (hv.x + 0.5) * T, (hv.y + 1) * T - 2, { alpha: 0.55 });
      }
    }

    const sel = e.towers.find((tw) => tw.id === view.selected);
    if (sel) this.ring((sel.x + 0.5) * T, (sel.y + 0.5) * T, e.rangeOf(sel) * T);

    // Towers and monsters, back to front.
    type Drawable = { y: number; draw: () => void };
    const items: Drawable[] = [];
    for (const tw of e.towers) items.push({ y: tw.y + 1, draw: () => this.tower(tw, t) });
    for (const m of e.mobs) items.push({ y: m.y + 0.4, draw: () => this.mob(m, t) });
    items.push({ y: e.g.def.bowl[1] + 1, draw: () => this.bowl(view, t) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();

    if (sel) {
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(sel.x * T + 2.5, sel.y * T + 2.5, T - 5, T - 5);
    }

    // Laser dots: blink twice on the ground before the beam.
    for (const tw of e.towers) {
      if (!tw.dot) continue;
      if (Math.floor(tw.dot.t / 0.1) % 2 === 0) {
        ctx.fillStyle = c.danger;
        ctx.fillRect(tw.dot.x * T - 4, tw.dot.y * T + 8, 8, 8);
      }
    }

    this.shots();
    this.effects(t);
  }

  private ring(x: number, y: number, r: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = this.pal.c.rangeFill;
    ctx.strokeStyle = this.pal.c.ink;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private tower(tw: Tower, t: number): void {
    const ctx = this.ctx;
    const def = TOWER_BY_KEY[tw.key];
    let name = tw.level === 2 && def.sprite2 ? def.sprite2 : def.sprite;
    // Idle frames: the spool spins while it has work, catnip leaves sway.
    if (tw.key === "yarn" && (tw.firing > 0 || Math.floor(t * 4) % 2 === 1)) name = "td-yarn-b";
    if (tw.key === "catnip" && Math.floor(t * 2) % 2 === 1) name = "td-catnip-b";
    let dx = 0;
    let dy = 0;
    if (tw.firing > 0) {
      if (tw.key === "post") dy = -PX; // head kicks back
      if (tw.key === "jug") dx = tw.aimX * PX; // tips toward the target
      if (tw.key === "catapult") dx = tw.aimX * PX * 2; // arm swings
    }
    this.sprite(ctx, name, (tw.x + 0.5) * T + dx, (tw.y + 1) * T - 2 + dy);
    if (tw.level === 2) {
      ctx.fillStyle = this.pal.c.ink;
      ctx.fillRect(tw.x * T + T - 18, tw.y * T + 2, 16, 15);
      ctx.fillStyle = this.pal.c.yarn;
      ctx.font = "16px VT323, monospace";
      ctx.textAlign = "center";
      ctx.fillText("II", tw.x * T + T - 10, tw.y * T + 14);
    }
  }

  private mob(m: Mob, t: number): void {
    const ctx = this.ctx;
    const { c } = this.pal;
    const img = this.sprites.get(m.key);
    if (!img) return;
    const px = m.small ? 2 : PX;
    const cx = m.x * T;
    const bottom = m.y * T + (img.height * px) / 2;
    const hop = Math.floor(t * 4 + m.id) % 2 === 0 ? 0 : -px;
    if (t < m.slowUntil && !m.ignoresSlow) {
      ctx.fillStyle = c.yarn;
      ctx.fillRect(cx - (img.width * px) / 2 - 2, bottom - 4, img.width * px + 4, 5);
      ctx.fillRect(cx - (img.width * px) / 2 + 4, bottom - 8, 4, 4);
    }
    this.sprite(ctx, m.key, cx, bottom + hop, { flip: m.dx > 0, alpha: t < m.hitUntil ? 0.55 : 1, px });
    if (t < m.wetUntil) {
      ctx.fillStyle = c.white;
      ctx.fillRect(cx - 6, bottom - img.height * px + 6, 4, 8);
      ctx.fillRect(cx + 6, bottom - img.height * px + 10, 4, 6);
    }
    const bw = m.boss ? 56 : 32;
    const top = bottom - img.height * px - 10;
    ctx.fillStyle = c.ink;
    ctx.fillRect(cx - bw / 2 - 2, top, bw + 4, 7);
    ctx.fillStyle = c.danger;
    ctx.fillRect(cx - bw / 2, top + 2, Math.max(2, Math.round((bw * Math.max(0, m.hp)) / m.maxHp)), 3);
  }

  private bowl(view: ViewState, t: number): void {
    const e = this.engine;
    const [bx, by] = e.g.def.bowl;
    const name = e.food <= 0 ? "td-bowl-empty" : e.food <= 2 ? "td-bowl-half" : "td-bowl";
    this.sprite(this.ctx, name, (bx + 0.5) * T, (by + 1) * T - 6);
    const bob = !view.reducedMotion && Math.floor(t) % 2 === 1 ? -PX : 0;
    this.sprite(this.ctx, view.player, (bx + 0.5) * T, by * T + 10 + bob, { flip: true });
  }

  private shots(): void {
    const ctx = this.ctx;
    const { c } = this.pal;
    for (const s of this.engine.shots) {
      const f = Math.min(1, s.t / s.dur);
      if (s.kind === "kibble") {
        ctx.fillStyle = c.caution;
        ctx.fillRect(s.x * T - 3, s.y * T - 3, 6, 6);
        ctx.fillStyle = c.yarn;
        ctx.fillRect(s.x * T - 3, s.y * T - 3, 3, 3);
      } else if (s.kind === "milk") {
        const lift = Math.sin(Math.PI * f) * T * 0.9;
        ctx.fillStyle = c.white;
        ctx.fillRect(s.x * T - 5, s.y * T - lift - 5, 10, 10);
        ctx.fillStyle = c.ink;
        ctx.fillRect(s.x * T - 5, s.y * T - lift + 5, 10, 2);
      } else {
        const lift = Math.sin(Math.PI * f) * T * 1.8;
        const img = this.sprites.get("td-fish");
        if (!img) continue;
        ctx.save();
        ctx.translate(s.x * T, s.y * T - lift);
        ctx.rotate(Math.floor(f * 8) * (Math.PI / 2));
        ctx.drawImage(img, (-img.width * PX) / 2, (-img.height * PX) / 2, img.width * PX, img.height * PX);
        ctx.restore();
      }
    }
  }

  private effects(t: number): void {
    const ctx = this.ctx;
    const { c } = this.pal;
    for (const f of this.engine.fx) {
      const k = f.t / f.dur;
      switch (f.kind) {
        case "crumbs":
          ctx.fillStyle = c.caution;
          for (const [ox, oy] of [[-1, -1], [1, -0.6], [0.2, 1]]) ctx.fillRect(f.x * T + ox * k * 12 - 2, f.y * T + oy * k * 12 - 2, 4, 4);
          break;
        case "splash": {
          const r = (f.r ?? 1) * T * (0.3 + 0.7 * k);
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = c.white;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(f.x * T, f.y * T, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = c.white;
          for (let i = 0; i < 6; i += 1) {
            const a = (i / 6) * Math.PI * 2;
            ctx.fillRect(f.x * T + Math.cos(a) * r * 0.8 - 2, f.y * T + Math.sin(a) * r * 0.8 - 2, 4, 4);
          }
          ctx.globalAlpha = 1;
          break;
        }
        case "star": {
          const x = f.x * T;
          const y = f.y * T;
          ctx.fillStyle = c.yarn;
          ctx.fillRect(x - 3, y - 12, 6, 24);
          ctx.fillRect(x - 12, y - 3, 24, 6);
          ctx.fillRect(x - 7, y - 7, 14, 14);
          ctx.fillStyle = c.ink;
          ctx.fillRect(x - 2, y - 2, 4, 4);
          break;
        }
        case "thread": {
          const grow = Math.min(1, k * 2.5);
          ctx.strokeStyle = c.yarn;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(f.x * T, f.y * T);
          ctx.lineTo((f.x + (f.x2 - f.x) * grow) * T, (f.y + (f.y2 - f.y) * grow) * T);
          ctx.stroke();
          break;
        }
        case "beam": {
          const wide = Math.floor(f.t / 0.05) % 2 === 0;
          ctx.strokeStyle = c.danger;
          ctx.lineWidth = (wide ? f.width : f.width * 0.55) * T;
          ctx.beginPath();
          ctx.moveTo(f.x * T, f.y * T);
          ctx.lineTo(f.x2 * T, f.y2 * T);
          ctx.stroke();
          ctx.strokeStyle = c.white;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(f.x * T, f.y * T);
          ctx.lineTo(f.x2 * T, f.y2 * T);
          ctx.stroke();
          break;
        }
        case "pulse": {
          ctx.globalAlpha = 0.6 * (1 - k);
          ctx.strokeStyle = c.positive;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(f.x * T, f.y * T, (f.r ?? 1.5) * T * (0.4 + 0.6 * k), 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case "sparkle":
          ctx.fillStyle = c.positive;
          ctx.globalAlpha = 1 - k;
          ctx.fillRect(f.x * T - 10, f.y * T - k * 24, 4, 4);
          ctx.fillRect(f.x * T + 8, f.y * T - 6 - k * 20, 4, 4);
          ctx.globalAlpha = 1;
          break;
        case "float":
          ctx.font = "22px VT323, monospace";
          ctx.textAlign = "center";
          ctx.lineWidth = 4;
          ctx.strokeStyle = c.ink;
          ctx.fillStyle = f.tone === "coin" ? c.yarn : f.tone === "bad" ? c.danger : c.lightest;
          ctx.strokeText(f.text, f.x * T, f.y * T - k * 26);
          ctx.fillText(f.text, f.x * T, f.y * T - k * 26);
          break;
        case "chirp":
          if (Math.floor(t * 4) % 2 === 0) {
            ctx.fillStyle = c.yarn;
            ctx.fillRect(f.x * T - 18, f.y * T - 30, 6, 6);
            ctx.fillRect(f.x * T + 12, f.y * T - 38, 6, 6);
          }
          break;
        default:
          break;
      }
    }
  }
}

function hash(x: number, y: number): number {
  return ((x * 73856093) ^ (y * 19349663)) >>> 0;
}
