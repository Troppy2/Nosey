import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { KojoSprite } from "../KojoSprite";
import { TrailStop } from "./TrailStop";
import { prefersReducedMotion } from "../../lib/motion";
import {
  easeInOut,
  kojoPoint,
  kojoRest,
  signSide,
  toPercent,
  trailLayout,
  walkDuration,
  type Orientation,
  type Point,
  type TrailLayout,
} from "../../lib/trailLayout";
import type { StopState } from "../../lib/trailView";
import { CELL, pixelBackdrop } from "../../lib/pixelBackdrop";
import { computeSpriteLayout, toneOf } from "./rpg/PixelSprite";
import "../../styles/components/pt-rpg.css";
import "../../styles/pages/pattern-trails.css";

export type SceneStop = {
  key: string;
  kind: "lesson" | "step" | "yarn" | "land" | "summit";
  short: string;
  status: string;
  state: StopState;
  glyph: ReactNode;
  ariaLabel: string;
  /** A waiting (wilted) or due (bloomed) redo beside this stop. */
  redo?: { due: boolean; label: string } | null;
  /** A storm cloud over a weak land (map). */
  storm?: string | null;
};

type Props = {
  stops: SceneStop[];
  orientation: Orientation;
  variant: "path" | "map";
  selected: number;
  onSelect: (index: number) => void;
  /** The stop Kojo rests at. */
  kojoAt: number;
  /** When set, Kojo walks from this stop to `kojoAt`, then `onWalkEnd` runs. */
  walkFrom?: number | null;
  onWalkEnd?: () => void;
  /** Floats up over Kojo once (e.g. "+1 solved"). */
  floatLabel?: string | null;
  label: string;
  /** Cards laid over the sky (title, counter). */
  children?: ReactNode;
};

/** Palette rows drawn as merged rects, one unit per art pixel. */
function Cells({ rows }: { rows: readonly string[] }) {
  const runs = useMemo(() => {
    const out: { x: number; y: number; w: number; tone: string }[] = [];
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        let n = 1;
        while (x + n < row.length && row[x + n] === row[x]) n += 1;
        const tone = toneOf(row[x]);
        if (tone) out.push({ x, y, w: n, tone });
        x += n;
      }
    });
    return out;
  }, [rows]);
  return (
    <>
      {runs.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} className={`ptf-t-${r.tone}`} />
      ))}
    </>
  );
}

/** A registry sprite at scene units (top left), one art pixel per CELL. */
function Piece({ name, x, y, className, style }: { name: string; x: number; y: number; className?: string; style?: CSSProperties }) {
  const { runs } = computeSpriteLayout([name]);
  return (
    <g className={className} style={style}>
      <g transform={`translate(${x} ${y}) scale(${CELL})`}>
        {runs.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={1} className={`ptf-t-${r.tone}`} />
        ))}
      </g>
    </g>
  );
}

function Backdrop({ layout, variant }: { layout: TrailLayout; variant: Props["variant"] }) {
  const art = useMemo(() => pixelBackdrop(layout, variant), [layout, variant]);
  const { width: w, height: h } = layout;
  let flower = 0;
  return (
    <svg className="pt-scene-art" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <g transform={`scale(${CELL})`}>
        <Cells rows={art.grid} />
        <g className="pt-px-rays">
          <Cells rows={art.rays} />
        </g>
      </g>
      {art.decor.map((d, i) => {
        if (d.kind === "cloud") {
          const slow = i % 2 === 1;
          return (
            <g
              key={i}
              className="pt-cloud"
              style={{ animationDuration: `${((slow ? 95 : 70) * w) / 1000}s`, animationDelay: `${(-(slow ? 60 : 20) * w) / 1000 - i * 9}s`, "--pt-travel": `${w + 260}px` } as CSSProperties}
            >
              <Piece name={d.sprite} x={d.x} y={d.y} />
              <Piece name={d.sprite} x={d.x + 56} y={d.y - 16} />
            </g>
          );
        }
        if (d.kind === "flower") {
          flower += 1;
          return <Piece key={i} name={d.sprite} x={d.x} y={d.y} className="pt-px-bob" style={{ animationDelay: `${-((flower * 0.7) % 2.4)}s` }} />;
        }
        return <Piece key={i} name={d.sprite} x={d.x} y={d.y} />;
      })}
      {art.flag ? (
        <Piece name="scene-flag" x={art.flag.x * CELL} y={(art.flag.y - 7) * CELL} className="pt-px-flag" />
      ) : null}
    </svg>
  );
}

/**
 * The scene while its stops load: the same sky, hills and road (laid out for `count`
 * stops), Kojo walking in place at the first stop, and `children` over the sky (the
 * pixel caption). Sized exactly like the loaded scene so nothing jumps when it lands.
 */
export function TrailSceneLoading({
  variant,
  orientation,
  count,
  children,
}: {
  variant: Props["variant"];
  orientation: Orientation;
  count: number;
  children?: ReactNode;
}) {
  const linear = variant === "map";
  const margin = linear ? (orientation === "horizontal" ? 160 : undefined) : undefined;
  const layout = useMemo(() => trailLayout(count, orientation, margin, linear), [count, orientation, margin, linear]);
  const vertical = layout.orientation === "vertical";
  const scrolls = linear && !vertical;
  const rest = vertical ? layout.lengths[0] : kojoRest(layout, 0, variant === "map");
  const kojo = toPercent(layout, kojoPoint(layout, rest));
  const style = (
    scrolls
      ? { height: "var(--pt-scroll-h)", width: `calc(var(--pt-scroll-h) * ${layout.width / layout.height})` }
      : { aspectRatio: `${layout.width} / ${layout.height}` }
  ) as CSSProperties;
  const scene = (
    <div className={`pt-scene pt-scene--${variant} pt-scene--${orientation}${linear ? " pt-scene--linear" : ""} pt-scene--loading`} style={style}>
      <Backdrop layout={layout} variant={variant} />
      <div
        className="pt-kojo is-walking"
        style={{ left: kojo.left, top: kojo.top, ...(scrolls ? { width: `${(5600 / layout.width).toFixed(3)}%` } : null) }}
        aria-hidden="true"
      >
        <KojoSprite walking width="100%" />
      </div>
      {scrolls ? null : children}
    </div>
  );
  // The scrolling map is wider than its frame, so the caption sits on the frame.
  return scrolls ? (
    <div className="pt-loading-frame">
      <div className="pt-scroller pt-scroller--loading">{scene}</div>
      {children}
    </div>
  ) : (
    scene
  );
}

/**
 * The pixel scene both Pattern Trails pages use: sky, sun, drifting clouds, hills,
 * flowers and a dirt road sampled from the trail curve (lib/pixelBackdrop.ts), the
 * stops, and Kojo walking it. All
 * ambient motion stops under reduced motion; the walk becomes a jump.
 */
export function TrailScene({
  stops,
  orientation,
  variant,
  selected,
  onSelect,
  kojoAt,
  walkFrom = null,
  onWalkEnd,
  floatLabel = null,
  label,
  children,
}: Props) {
  // The map spreads few lands over the middle instead of pinning them to the edges.
  // The map is one linear road (user, 2026-11-28), like a single path. Its ends keep
  // room for the summit mountain (110 units either side of the last stop).
  const linear = variant === "map";
  const margin = linear ? (orientation === "horizontal" ? 160 : undefined) : undefined;
  const layout = useMemo(() => trailLayout(stops.length, orientation, margin, linear), [stops.length, orientation, margin, linear]);
  const ahead = variant === "map";
  const vertical = layout.orientation === "vertical";
  const uid = useId().replace(/:/g, "");
  const maskId = `pt-walked-${uid}`;
  // Where Kojo rests at a stop. Wide trails: on the trail, just behind the stop
  // (just past it on the map). Tall trails: the signs hang beside the stops on
  // the side the trail arrives from, so Kojo steps off to the stop's open side.
  const restDistance = useCallback(
    (i: number) => (vertical ? layout.lengths[Math.min(Math.max(i, 0), layout.points.length - 1)] : kojoRest(layout, i, ahead)),
    [layout, vertical, ahead],
  );
  const restOffset = useCallback(
    (i: number): Point => (vertical ? { x: (signSide(layout, i) === "right" ? -1 : 1) * 76, y: 10 } : { x: 0, y: 0 }),
    [layout, vertical],
  );
  const start = walkFrom != null && walkFrom !== kojoAt ? walkFrom : kojoAt;
  const [distance, setDistance] = useState(() => restDistance(start));
  const [offset, setOffset] = useState<Point>(() => restOffset(start));
  const [walking, setWalking] = useState(false);
  const [facingLeft, setFacingLeft] = useState(false);
  const [floating, setFloating] = useState<string | null>(null);
  const endRef = useRef(onWalkEnd);
  endRef.current = onWalkEnd;

  // Rest in place when the layout changes (rotation, resize across the phone line).
  useLayoutEffect(() => {
    if (walkFrom != null) return;
    setDistance(restDistance(kojoAt));
    setOffset(restOffset(kojoAt));
  }, [kojoAt, walkFrom, restDistance, restOffset]);

  useEffect(() => {
    if (walkFrom == null || walkFrom === kojoAt) return;
    const from = restDistance(walkFrom);
    const to = restDistance(kojoAt);
    const offFrom = restOffset(walkFrom);
    const offTo = restOffset(kojoAt);
    const done = () => {
      setDistance(to);
      setOffset(offTo);
      setWalking(false);
      if (floatLabel) setFloating(floatLabel);
      endRef.current?.();
    };
    if (prefersReducedMotion()) {
      done();
      return;
    }
    const duration = walkDuration(walkFrom, kojoAt);
    let raf = 0;
    let t0 = 0;
    let lastX = kojoPoint(layout, from).x + offFrom.x;
    setWalking(true);
    const tick = (now: number) => {
      if (!t0) t0 = now;
      const t = Math.min((now - t0) / duration, 1);
      const e = easeInOut(t);
      const d = from + (to - from) * e;
      const off = { x: offFrom.x + (offTo.x - offFrom.x) * e, y: offFrom.y + (offTo.y - offFrom.y) * e };
      const x = kojoPoint(layout, d).x + off.x;
      if (Math.abs(x - lastX) > 0.3) setFacingLeft(x < lastX);
      lastX = x;
      setDistance(d);
      setOffset(off);
      if (t < 1) raf = requestAnimationFrame(tick);
      else done();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // A walk plays once per (from, to); later prop churn must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkFrom, kojoAt, layout]);

  // At rest Kojo faces the trail: the way it goes next on a wide trail, back
  // toward it when standing beside a stop on a tall one.
  useEffect(() => {
    if (walking) return;
    if (offset.x !== 0) {
      setFacingLeft(offset.x > 0);
      return;
    }
    const here = kojoPoint(layout, distance);
    const next = kojoPoint(layout, distance + 12);
    if (Math.abs(next.x - here.x) > 0.3) setFacingLeft(next.x < here.x);
  }, [walking, distance, offset, layout]);

  const base = kojoPoint(layout, distance);
  const kojo = toPercent(layout, { x: base.x + offset.x, y: base.y + offset.y });
  const walked = Math.max(0, Math.min(distance + 30, layout.total));
  // A wide linear map is taller than its frame is wide: it keeps a fixed height and
  // scrolls sideways (wheel or drag) instead of shrinking to fit.
  const scrolls = linear && !vertical;
  const sceneStyle = (
    scrolls
      ? { height: "var(--pt-scroll-h)", width: `calc(var(--pt-scroll-h) * ${layout.width / layout.height})` }
      : { aspectRatio: `${layout.width} / ${layout.height}` }
  ) as CSSProperties;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; left: number; moved: boolean } | null>(null);

  // Open on Kojo: centre the stop Kojo rests at, smoothly once the page is up.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !scrolls) return;
    const x = kojoPoint(layout, restDistance(kojoAt)).x / layout.width;
    const target = x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTo({ left: Math.max(0, target), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [scrolls, layout, kojoAt, restDistance]);

  // The wheel walks the road: vertical wheel turns into sideways scroll until an end,
  // then the page scrolls as usual. Needs a non-passive listener to stop the page.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !scrolls) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY > 0 && el.scrollLeft < max - 1) || (e.deltaY < 0 && el.scrollLeft > 0)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scrolls]);

  const drag = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      dragRef.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) > 5) {
        d.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.classList.add("is-dragging");
      }
      if (d.moved) e.currentTarget.scrollLeft = d.left - dx;
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.classList.remove("is-dragging");
      // Keep the drag's end from also clicking a stop.
      if (dragRef.current?.moved) window.addEventListener("click", (c) => c.stopPropagation(), { capture: true, once: true });
      dragRef.current = null;
    },
  };

  const scene = (
    <div className={`pt-scene pt-scene--${variant} pt-scene--${orientation}${linear ? " pt-scene--linear" : ""}`} style={sceneStyle} role="group" aria-label={label}>
      <Backdrop layout={layout} variant={variant} />
      <svg className="pt-scene-art pt-scene-trail" shapeRendering="crispEdges" viewBox={`0 0 ${layout.width} ${layout.height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse">
            <path d={layout.d} pathLength={layout.total || 1} className="pt-walked-mask" style={{ strokeDasharray: `${walked} ${layout.total + 1}` }} />
          </mask>
        </defs>
        <path d={layout.d} className="pt-trail-steps" mask={`url(#${maskId})`} />
        {stops.map((s, i) =>
          s.redo ? (
            <Piece
              key={`redo-${s.key}`}
              name={s.redo.due ? "scene-flower-gold" : "scene-flower-wilt"}
              x={layout.points[i].x + (layout.orientation === "horizontal" ? 32 : signSide(layout, i) === "right" ? -44 : 16)}
              y={layout.points[i].y + (layout.orientation === "horizontal" ? (signSide(layout, i) === "above" ? 20 : -54) : 24)}
              className={s.redo.due ? "pt-px-bob" : undefined}
            />
          ) : null,
        )}
        {stops.map((s, i) =>
          s.storm ? (
            <Piece key={`storm-${s.key}`} name="scene-storm" x={layout.points[i].x - 40} y={layout.points[i].y - 118} className="pt-px-bob pt-px-bob--slow" />
          ) : null,
        )}
      </svg>
      {variant === "path" ? (
        <div className="pt-butterfly" aria-hidden="true">
          <svg width="26" height="20" viewBox="0 0 26 20">
            <g className="pt-wings">
              <ellipse cx="7" cy="8" rx="6" ry="7" />
              <ellipse cx="19" cy="8" rx="6" ry="7" />
            </g>
            <rect x="12" y="3" width="2" height="14" rx="1" className="pt-butterfly-body" />
          </svg>
        </div>
      ) : null}
      {stops.map((s, i) => (
        <TrailStop
          key={s.key}
          position={toPercent(layout, layout.points[i])}
          side={signSide(layout, i)}
          kind={s.kind}
          state={s.state}
          glyph={s.glyph}
          short={s.short}
          status={s.status}
          note={s.storm ?? s.redo?.label ?? null}
          noteTone={s.redo?.due ? "positive" : "caution"}
          selected={selected === i}
          ariaLabel={s.ariaLabel}
          onSelect={() => onSelect(i)}
        />
      ))}
      <div
        className={`pt-kojo${walking ? " is-walking" : ""}${facingLeft ? " is-left" : ""}`}
        // On the scrolling map Kojo keeps the size of a 1000-unit scene (56 units).
        style={{ left: kojo.left, top: kojo.top, ...(scrolls ? { width: `${(5600 / layout.width).toFixed(3)}%` } : null) }}
        aria-hidden="true"
      >
        <KojoSprite walking={walking} width="100%" />
      </div>
      {floating ? (
        <div className="pt-float" style={{ left: kojo.left, top: kojo.top }} aria-hidden="true" onAnimationEnd={() => setFloating(null)}>
          {floating}
        </div>
      ) : null}
      {children}
    </div>
  );
  if (!scrolls) return scene;
  return (
    <div ref={scrollerRef} className="pt-scroller" {...drag} onPointerCancel={drag.onPointerUp}>
      {scene}
    </div>
  );
}
