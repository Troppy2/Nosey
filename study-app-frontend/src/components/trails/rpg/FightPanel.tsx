// The path page for a fought path: one pixel scene (design preview v4). The road has a
// stone per round, Kojo stands at the round being fought, the path's enemy blocks it,
// the yarn waits at the end. The text box under the scene is the one way in (Fight).
// Fights are off on phones; the scene then crops around Kojo and says so.
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronLeftIcon } from "../../../icons";
import { startTrailFight } from "../../../lib/api";
import {
  SCENERY,
  SCENE_H,
  SCENE_W,
  SIGN_X,
  YARN_X,
  enemyX,
  kojoX,
  phoneViewBox,
  roadY,
  sceneLandscape,
  stoneStates,
  stoneXs,
} from "../../../lib/pathScene";
import { toast } from "../../../lib/toast";
import { fightEditorUrl } from "../../../lib/trailFight";
import type { PTFight, PTPath } from "../../../lib/types";
import { useMobileShell } from "../../../lib/useMobileShell";
import { EnemyHp, FightIntro } from "./Fight";
import { PixelSprite, computeSpriteLayout, hasSprite, toneOf } from "./PixelSprite";
import { PixelBar, PixelDots } from "./PixelLoading";

type Run = { x: number; y: number; w: number; tone: string };

function landscapeRuns(rows: readonly string[]): Run[] {
  const runs: Run[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const tone = toneOf(row[x]);
      let w = 1;
      while (x + w < row.length && row[x + w] === row[x]) w += 1;
      if (tone) runs.push({ x, y, w, tone });
      x += w;
    }
  });
  return runs;
}

/** A sprite drawn inside the scene grid, centred on x with its last row on `foot`. */
function Art({ name, x, foot, flip = false, className }: { name: string; x: number; foot: number; flip?: boolean; className?: string }) {
  const { runs, cols, rows } = computeSpriteLayout([name]);
  if (!cols) return null;
  const left = Math.round(x - cols / 2);
  const top = foot - rows + 1;
  return (
    <g className={className}>
      <g transform={flip ? `translate(${left + cols} ${top}) scale(-1 1)` : `translate(${left} ${top})`}>
        {runs.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={1} className={`ptf-t-${r.tone}`} />
        ))}
      </g>
    </g>
  );
}

function Scene({ path, mobile }: { path: PTPath; mobile: boolean }) {
  const fight = path.fight!;
  const ground = useMemo(() => landscapeRuns(sceneLandscape()), []);
  const watched = path.lesson.watched;
  const stones = stoneXs(fight.rounds);
  const states = stoneStates(fight);
  const kojo = kojoX(fight, watched);
  const enemy = enemyX(fight);
  const signTop = roadY(SIGN_X) - 3;
  return (
    <svg
      className="ptf-trail-art"
      viewBox={mobile ? phoneViewBox(kojo) : `0 0 ${SCENE_W} ${SCENE_H}`}
      shapeRendering="crispEdges"
      aria-hidden
    >
      {ground.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} className={`ptf-t-${r.tone}`} />
      ))}
      {SCENERY.map(([name, x, foot], i) => (
        <Art key={i} name={name} x={x} foot={foot} />
      ))}
      <Art name="scene-sign" x={SIGN_X} foot={signTop} />
      <Art name={watched ? "scene-check" : "scene-quest"} x={SIGN_X} foot={signTop - 4} />
      {stones.map((x, i) => (
        <g key={x}>
          <Art name={`scene-stone-${states[i]}`} x={x} foot={roadY(x) + 1} />
          <text x={x} y={roadY(x) + 7} textAnchor="middle" className="ptf-trail-num">
            {i + 1}
          </text>
        </g>
      ))}
      <Art name="scene-yarn" x={YARN_X} foot={roadY(YARN_X)} className="ptf-trail-bob ptf-trail-bob--slow" />
      <Art name="kojo" x={kojo} foot={roadY(kojo)} className="ptf-trail-bob" />
      {enemy != null && hasSprite(fight.enemy.key) ? (
        <Art name={fight.enemy.key} x={enemy} foot={roadY(enemy) - 1} flip className="ptf-trail-bob ptf-trail-bob--slow" />
      ) : null}
    </svg>
  );
}

/**
 * The path page while it loads: the same pixel frame, ground and sign as the scene,
 * Kojo hopping by the sign, and pixel bars where the title will land. No stones or
 * enemy yet, so nothing on screen turns out to be wrong once the path arrives.
 */
export function FightPanelLoading() {
  const mobile = useMobileShell();
  const ground = useMemo(() => landscapeRuns(sceneLandscape()), []);
  const kojo = SIGN_X + 14;
  const signTop = roadY(SIGN_X) - 3;
  return (
    <section className={`ptf ptf-trail ptf-trail--loading${mobile ? " ptf-trail--phone" : ""}`} role="status" aria-label="Loading this path">
      <header className="ptf-trail-panel ptf-trail-title">
        <Link to="/pattern-trails" className="ptf-trail-back">
          <ChevronLeftIcon size={14} /> Pattern trails
        </Link>
        <PixelBar className="ptf-px-bar--kicker" />
        <PixelBar className="ptf-px-bar--title" />
        <PixelBar className="ptf-px-bar--sub" />
      </header>
      <div className="ptf-trail-stage">
        <svg className="ptf-trail-art" viewBox={mobile ? phoneViewBox(kojo) : `0 0 ${SCENE_W} ${SCENE_H}`} shapeRendering="crispEdges" aria-hidden>
          {ground.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={1} className={`ptf-t-${r.tone}`} />
          ))}
          {SCENERY.map(([name, x, foot], i) => (
            <Art key={i} name={name} x={x} foot={foot} />
          ))}
          <Art name="scene-sign" x={SIGN_X} foot={signTop} />
          <Art name="kojo" x={kojo} foot={roadY(kojo)} className="ptf-trail-bob" />
        </svg>
        <div className="ptf-trail-panel ptf-trail-count" aria-hidden="true">
          <PixelSprite name="scene-yarn" px={5} />
          <PixelBar className="ptf-px-bar--rounds" />
        </div>
      </div>
      <div className="ptf-trail-dialog">
        <p className="ptf-trail-enemy ptf-loading-line">
          Kojo is finding the path
          <PixelDots />
        </p>
      </div>
    </section>
  );
}

export function FightPanel({ path, onWatchLesson }: { path: PTPath; onWatchLesson: () => void }) {
  const navigate = useNavigate();
  const mobile = useMobileShell();
  const [busy, setBusy] = useState(false);
  const [intro, setIntro] = useState<PTFight | null>(null);
  const fight = path.fight;
  if (!fight) return null;
  const enemy = fight.enemy;
  const watched = path.lesson.watched;
  const started = fight.open_fight_id != null;
  const won = fight.defeated ? fight.rounds : fight.rounds_won;

  async function start() {
    if (busy) return;
    setBusy(true);
    try {
      setIntro(await startTrailFight(path.slug));
    } catch (e) {
      toast.error("Could not start the fight", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function enter(f: PTFight) {
    navigate(
      fightEditorUrl(f) ??
        `/leetcode?${new URLSearchParams({ problem: "pending", trailFight: String(f.id), trailPath: f.subtopic_slug })}`,
    );
  }

  const line = mobile
    ? null
    : fight.defeated
      ? "You caught the yarn. Fight again any time for XP."
      : !watched
        ? `Watch Kojo's lesson, then fight. ${fight.rounds} rounds, one problem each.`
        : started
          ? `Round ${fight.rounds_won + 1} of ${fight.rounds}. Your progress is saved.`
          : `${fight.rounds} rounds. Each round is one problem from this path.`;

  const lessonButton = (
    <button type="button" className="ptf-btn ptf-btn--ghost" onClick={onWatchLesson}>
      Lesson
    </button>
  );

  // Phones can still watch the lesson; only the fight needs a computer.
  const actions = mobile ? (
    <button type="button" className={`ptf-btn${watched ? " ptf-btn--ghost" : ""}`} onClick={onWatchLesson}>
      {watched ? "Lesson" : "Watch the lesson"}
    </button>
  ) : !watched ? (
    <button type="button" className="ptf-btn" onClick={onWatchLesson}>
      Watch the lesson
    </button>
  ) : fight.defeated ? (
    <>
      <button type="button" className="ptf-btn ptf-btn--ghost" onClick={start} disabled={busy}>
        Fight again
      </button>
      <button
        type="button"
        className="ptf-btn"
        onClick={() => navigate(path.next_subtopic_slug ? `/pattern-trails/${path.next_subtopic_slug}` : "/pattern-trails")}
      >
        {path.next_subtopic_slug ? "Next path" : "Back to the map"}
      </button>
    </>
  ) : (
    <>
      {lessonButton}
      <button type="button" className="ptf-btn" onClick={start} disabled={busy}>
        {started ? "Keep fighting" : "Fight"}
      </button>
    </>
  );

  return (
    <section
      className={`ptf ptf-trail${mobile ? " ptf-trail--phone" : ""}`}
      aria-label={`${path.title}. ${won} of ${fight.rounds} rounds won.`}
    >
      <header className="ptf-trail-panel ptf-trail-title" data-tour="pt-path-title">
        <Link to="/pattern-trails" className="ptf-trail-back">
          <ChevronLeftIcon size={14} /> Pattern trails
        </Link>
        <p className="ptf-trail-kicker">{path.topic_title}</p>
        <h1>{path.title}</h1>
        <p className="ptf-trail-sub">
          {fight.defeated ? `${enemy.name} is beaten. The next path is open.` : `Beat ${enemy.name} to open the next path.`}
        </p>
      </header>
      <div className="ptf-trail-stage">
        <Scene path={path} mobile={mobile} />
        <div className="ptf-trail-panel ptf-trail-count">
          <PixelSprite name="scene-yarn" px={5} />
          <div>
            <span className="ptf-num">
              {won}/{fight.rounds}
            </span>
            <small>rounds won</small>
          </div>
        </div>
      </div>
      <div className="ptf-trail-dialog" data-tour="pt-fight">
        <div className="ptf-trail-dialog-body">
          <h2 className="ptf-trail-enemy">
            {fight.defeated ? `${enemy.name} defeated` : enemy.name}
            {fight.defeated ? null : <EnemyHp fight={{ rounds: fight.rounds, round_index: fight.rounds_won, round_best_pct: 0 }} />}
          </h2>
          {mobile ? (
            <p className="ptf-trail-sub">
              <b>Fights need a bigger screen.</b> Open this path on a computer to fight {enemy.name}. Your progress is saved.
            </p>
          ) : (
            <p className="ptf-trail-sub">{line}</p>
          )}
        </div>
        {actions ? <div className="ptf-trail-actions">{actions}</div> : null}
      </div>
      {intro ? <FightIntro fight={intro} busy={busy} onFight={() => enter(intro)} /> : null}
    </section>
  );
}
