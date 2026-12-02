import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmModal } from "../ConfirmModal";
import { MarkdownContent } from "../MarkdownContent";
import { PixelSprite, type SpriteLayer } from "../trails/rpg/PixelSprite";
import type { BoardDef } from "../../lib/towerDefense/boards";
import {
  POWER_UPS,
  TOWERS,
  TOWER_BY_KEY,
  type PowerUpKey,
  type TowerKey,
} from "../../lib/towerDefense/catalog";
import { TDEngine, type Loadout } from "../../lib/towerDefense/engine";
import { CardQueue, type QCard, type Question } from "../../lib/towerDefense/questions";
import { TDRenderer, resolvePalette, type ViewState } from "../../lib/towerDefense/render";
import { describeWave, rng } from "../../lib/towerDefense/waves";
import { prefersReducedMotion } from "../../lib/motion";
import "../../styles/components/tower-defense.css";

export type RunSummary = {
  result: "lost" | "stopped";
  reviewed: boolean;
  wavesCleared: number;
  reviewWaves: number;
  answered: number;
  right: number;
  bestStreak: number;
  cleanStreak: number;
  score: number;
  durationMs: number;
  missedIds: number[];
  /** False when the player left before anything happened; nothing to save. */
  save: boolean;
};

type Hud = {
  coins: number;
  food: number;
  wave: number;
  phase: TDEngine["phase"];
  countdown: number;
  earlyBonus: number;
  streak: number;
  slots: (PowerUpKey | null)[];
  speed: 1 | 2;
  next: string;
  nextBoss: boolean;
  wait: number;
};

type Feedback = { picked: number; right: boolean; coins: number } | null;

const HELPER_NAMES: Record<PowerUpKey, string> = { pip: "Pip", quill: "Quill", moss: "Moss" };

function snapshot(e: TDEngine): Hud {
  return {
    coins: e.coins,
    food: e.food,
    wave: e.plan.wave,
    phase: e.phase,
    countdown: Math.ceil(e.countdown),
    earlyBonus: e.earlyWaveBonus,
    streak: e.streak,
    slots: [...e.slots],
    speed: e.speed,
    next: describeWave(e.plan),
    nextBoss: e.plan.boss,
    wait: e.answerWait(),
  };
}

export function TDGame({
  cards,
  board,
  towersUnlocked,
  loadout,
  player,
  playerName,
  onAttempt,
  onFinish,
}: {
  cards: QCard[];
  board: BoardDef;
  towersUnlocked: TowerKey[];
  loadout: Loadout;
  player: SpriteLayer[];
  playerName: string;
  onAttempt: (cardId: number, right: boolean, ms: number) => void;
  onFinish: (summary: RunSummary) => void;
}) {
  const engine = useMemo(() => new TDEngine({ board, towersUnlocked, loadout }), [board, towersUnlocked, loadout]);
  const queue = useMemo(() => new CardQueue(cards, rng(Math.floor(Math.random() * 1e9))), [cards]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<TDRenderer | null>(null);
  const viewRef = useRef<ViewState>({ hover: null, building: null, selected: null, player, reducedMotion: prefersReducedMotion() });
  const shownAt = useRef(performance.now());
  const reviewWaveRef = useRef(0);
  const askedRef = useRef(false);
  const finishedRef = useRef(false);
  const resumeAfterQuitRef = useRef(false);

  const [hud, setHud] = useState<Hud>(() => snapshot(engine));
  const [question, setQuestion] = useState<Question>(() => queue.next());
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [building, setBuilding] = useState<TowerKey | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [note, setNote] = useState<{ text: string; helper?: PowerUpKey } | null>(null);
  const [keepGoing, setKeepGoing] = useState<"ask" | "yes" | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [awayPaused, setAwayPaused] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [leakNote, setLeakNote] = useState<string | null>(null);

  viewRef.current.building = building;
  viewRef.current.selected = selected;

  const finish = useCallback(
    (result: "lost" | "stopped") => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      engine.pause();
      const accuracy = engine.answered ? engine.right / engine.answered : 0;
      onFinish({
        result,
        reviewed: queue.reviewed,
        wavesCleared: engine.wavesCleared,
        reviewWaves: reviewWaveRef.current || engine.wave,
        answered: engine.answered,
        right: engine.right,
        bestStreak: engine.bestStreak,
        cleanStreak: engine.bestCleanStreak,
        score: engine.score(accuracy),
        durationMs: Math.round(engine.playTime * 1000),
        missedIds: [...queue.missed],
        save: result === "lost" || engine.wavesCleared >= 1,
      });
    },
    [engine, queue, onFinish],
  );

  const askKeepGoing = useCallback(() => {
    if (askedRef.current) return;
    askedRef.current = true;
    engine.pause();
    setKeepGoing("ask");
  }, [engine]);

  // ── Loop ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = frameRef.current;
    if (!canvas || !host) return;
    const renderer = new TDRenderer(canvas, resolvePalette(host), engine);
    rendererRef.current = renderer;
    renderer.resize();
    const ro = new ResizeObserver(() => renderer.resize());
    ro.observe(canvas);
    void document.fonts?.load("16px VT323");

    let raf = 0;
    let last = performance.now();
    let lastHud = 0;
    const frame = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      engine.step(dt);
      for (const ev of engine.drainEvents()) {
        if (ev.type === "gameOver") finish("lost");
        if (ev.type === "waveCleared" && queue.reviewed && !askedRef.current) askKeepGoing();
        if (ev.type === "leak") {
          setLeakNote(ev.saved ? `The pot lid stopped a ${ev.name}.` : `A ${ev.name} slipped past the last stretch.`);
        }
        if (ev.type === "waveStart") setLeakNote(null);
        if (ev.type === "powerUp") {
          const p = POWER_UPS.find((x) => x.key === ev.key);
          setNote({ text: `${HELPER_NAMES[ev.key]} joined you. ${p?.name} is in slot ${ev.slot + 1}. Press ${ev.slot + 1} to use it.`, helper: ev.key });
        }
      }
      renderer.draw(viewRef.current);
      if (now - lastHud > 100) {
        lastHud = now;
        setHud(snapshot(engine));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [engine, queue, finish, askKeepGoing]);

  // Pause while the tab is hidden (the clock counts only while you play).
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden" && engine.phase !== "paused" && engine.phase !== "over") {
        engine.pause();
        setAwayPaused(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [engine]);

  // ── Answers ───────────────────────────────────────────────────────────────
  const nextCard = useCallback(() => {
    setFeedback(null);
    setQuestion(queue.next());
    shownAt.current = performance.now();
  }, [queue]);

  const pick = (index: number) => {
    if (feedback || engine.phase === "over" || engine.phase === "paused") return;
    const right = index === question.answer;
    const coins = engine.answer(right);
    queue.answer(question.card.id, right);
    onAttempt(question.card.id, right, Math.round(performance.now() - shownAt.current));
    setFeedback({ picked: index, right, coins });
    setReviewedCount(queue.rightOnce.size);
    if (right && queue.reviewed && !reviewWaveRef.current) {
      reviewWaveRef.current = Math.max(1, engine.wave);
      if (engine.phase === "break") askKeepGoing();
    }
    setHud(snapshot(engine));
    if (right) window.setTimeout(nextCard, 650);
  };

  // A wrong answer waits (2s, 1s with the Bell collar) before the next card.
  useEffect(() => {
    if (!feedback || feedback.right) return;
    const id = window.setInterval(() => {
      if (engine.answerWait() <= 0) {
        window.clearInterval(id);
        nextCard();
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [feedback, engine, nextCard]);

  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(null), 4000);
    return () => window.clearTimeout(id);
  }, [note]);

  // ── Board input ───────────────────────────────────────────────────────────
  const onMove = (ev: React.MouseEvent) => {
    viewRef.current.hover = rendererRef.current?.tileAt(ev.clientX, ev.clientY) ?? null;
  };
  const onLeave = () => {
    viewRef.current.hover = null;
  };
  const onClick = (ev: React.MouseEvent) => {
    if (engine.phase === "paused") return;
    const tile = rendererRef.current?.tileAt(ev.clientX, ev.clientY);
    if (!tile) return;
    const existing = engine.towerAt(tile.x, tile.y);
    if (existing) {
      setSelected(existing.id === selected ? null : existing.id);
      setBuilding(null);
      return;
    }
    if (building) {
      if (engine.build(building, tile.x, tile.y)) {
        setHud(snapshot(engine));
        if (engine.coins < TOWER_BY_KEY[building].levels[0].cost) setBuilding(null);
      }
      return;
    }
    setSelected(null);
  };

  const chooseTower = useCallback(
    (key: TowerKey) => {
      if (engine.phase === "paused" || !towersUnlocked.includes(key)) return;
      setSelected(null);
      setBuilding((cur) => (cur === key ? null : key));
    },
    [engine, towersUnlocked],
  );

  const firePowerUp = useCallback(
    (slot: number) => {
      if (engine.phase !== "paused" && engine.usePowerUp(slot)) setHud(snapshot(engine));
    },
    [engine],
  );

  const togglePause = useCallback(() => {
    if (engine.phase === "paused") {
      if (keepGoing === "ask") return;
      engine.resume();
      setAwayPaused(false);
    } else engine.pause();
    setHud(snapshot(engine));
  }, [engine, keepGoing]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLElement && ev.target.closest("input, textarea, [contenteditable]")) return;
      if (confirmQuit || keepGoing === "ask") return;
      const k = ev.key.toLowerCase();
      const tower = TOWERS.find((t) => t.hotkey.toLowerCase() === k);
      if (tower) {
        chooseTower(tower.key);
        return;
      }
      if (/^[1-4]$/.test(k)) firePowerUp(Number(k) - 1);
      if (k === "escape") {
        setBuilding(null);
        setSelected(null);
      }
      if (k === "p") togglePause();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chooseTower, firePowerUp, togglePause, confirmQuit, keepGoing]);

  const selTower = engine.towers.find((t) => t.id === selected) ?? null;
  const paused = hud.phase === "paused";
  const reviewDone = reviewedCount >= queue.total;
  const phaseLabel = reviewDone ? (keepGoing === "yes" ? "Endless" : "Deck reviewed") : `${reviewedCount} / ${queue.total} reviewed`;
  const preparing = hud.phase === "break";

  return (
    <div className="td-game ptf" ref={frameRef}>
      <header className="td-hud">
        <div className="td-hud-grp td-hud-player">
          <div className="td-hud-portrait"><span className="ptf-bob"><PixelSprite name={player} px={3} flip label={playerName} /></span></div>
          <div>
            <div className="td-k">Food</div>
            <div className="td-food" aria-label={`${hud.food} of ${loadout.food} portions`}>
              {Array.from({ length: loadout.food }, (_, i) => (
                <i key={i} className={i < hud.food ? "" : "is-gone"} />
              ))}
            </div>
          </div>
        </div>
        <div className="td-hud-grp td-hud-money">
          <div className="td-coin-mark" aria-hidden="true" />
          <div>
            <div className="td-k">Coins</div>
            <div className="td-v ptf-num td-coins">{hud.coins}</div>
          </div>
        </div>
        <div className="td-hud-grp">
          <div>
            <div className="td-k">Streak <span className="ptf-num">{hud.streak}</span></div>
            <div className="td-streak" aria-label={`Streak ${hud.streak}`}>
              {Array.from({ length: loadout.powerUpEvery }, (_, i) => (
                <i key={i} className={i < hud.streak % loadout.powerUpEvery || (hud.streak > 0 && hud.streak % loadout.powerUpEvery === 0) ? "is-on" : ""} />
              ))}
            </div>
          </div>
        </div>
        <div className="td-spacer" />
        <div className="td-speed" role="group" aria-label="Speed">
          {([1, 2] as const).map((s) => (
            <button key={s} type="button" className={hud.speed === s ? "is-on" : ""} aria-pressed={hud.speed === s}
              onClick={() => { engine.speed = s; setHud(snapshot(engine)); }}>
              {s}x
            </button>
          ))}
          <button type="button" className={paused ? "is-on" : ""} onClick={togglePause} aria-pressed={paused} disabled={keepGoing === "ask"}>
            {paused ? "Play" : "Pause"}
          </button>
        </div>
        <div className="td-hud-grp td-hud-powers" role="group" aria-label="Power-ups">
          <span className="td-k" aria-hidden="true">Power-ups</span>
          <div className="td-slots">
            {hud.slots.map((key, i) =>
              key ? (
                <button key={i} type="button" className="td-slot" onClick={() => firePowerUp(i)} disabled={paused}
                  aria-label={`${POWER_UPS.find((p) => p.key === key)?.name}, slot ${i + 1}`}
                  title={`${POWER_UPS.find((p) => p.key === key)?.name}: ${POWER_UPS.find((p) => p.key === key)?.what}`}>
                  <PixelSprite name={key} px={2} />
                  <kbd>{i + 1}</kbd>
                </button>
              ) : (
                <span key={i} className="td-slot is-empty" aria-hidden="true"><kbd>{i + 1}</kbd></span>
              ),
            )}
          </div>
        </div>
        <button type="button" className="td-quit" disabled={keepGoing === "ask"} onClick={() => {
          resumeAfterQuitRef.current = engine.phase !== "paused";
          engine.pause();
          setHud(snapshot(engine));
          setConfirmQuit(true);
        }}>
          Leave
        </button>
      </header>

      <div className="td-body">
        <div className="td-mapcol">
          <div className={`td-wavebar${preparing && hud.nextBoss ? " is-boss" : ""}`}>
            <h2>Wave <span className="ptf-num">{hud.wave}</span></h2>
            {preparing ? (
              <>
                <div className="td-wave-details">
                  <span>{hud.nextBoss ? "Boss incoming" : hud.next}</span>
                  <span>Starts in <span className="ptf-num">{hud.countdown}s</span></span>
                </div>
                <button type="button" className="ptf-btn td-next-btn" onClick={() => {
                  const bonus = engine.callWave();
                  if (bonus > 0) setNote({ text: `Early wave: +${bonus} coins.` });
                  setHud(snapshot(engine));
                }}>
                  Next wave{hud.earlyBonus > 0 ? <span className="td-wave-bonus">+{hud.earlyBonus} coins</span> : null}
                </button>
              </>
            ) : <p>{paused ? "Paused" : leakNote ?? "Wave in progress"}</p>}
          </div>
          <div className="td-board">
            <canvas
              ref={canvasRef}
              className={`td-canvas${building ? " is-building" : ""}`}
              onMouseMove={onMove}
              onMouseLeave={onLeave}
              onClick={onClick}
              aria-label={`The board. Pick a tower in the shop, then click ${board.plots ? "a stone plot" : "open grass"} to build it.`}
            />
            {selTower && !paused ? (
              <div className="td-tip ptf-box" style={{ left: `${((selTower.x + 0.5) / 16) * 100}%`, top: `${(selTower.y / 10) * 100}%` }}>
                <b>{TOWER_BY_KEY[selTower.key].name}{selTower.level === 2 ? " II" : ""}</b>
                <div className="td-tip-acts">
                  {engine.upgradeCost(selTower) != null ? (
                    <button type="button" disabled={hud.coins < (engine.upgradeCost(selTower) ?? 0)}
                      onClick={() => { engine.upgrade(selTower.id); setHud(snapshot(engine)); }}>
                      Upgrade <span className="ptf-num">{engine.upgradeCost(selTower)}</span>
                    </button>
                  ) : null}
                  <button type="button" onClick={() => { engine.sell(selTower.id); setSelected(null); setHud(snapshot(engine)); }}>
                    Sell <span className="ptf-num">+{engine.sellValue(selTower)}</span>
                  </button>
                </div>
              </div>
            ) : null}
            {paused && keepGoing !== "ask" && !confirmQuit ? (
              <div className="td-overlay">
                <div className="ptf-box td-dialog">
                  <p className="td-dialog-title">{awayPaused ? "Paused while you were away" : "Paused"}</p>
                  <button type="button" className="ptf-btn" onClick={togglePause}>Play</button>
                </div>
              </div>
            ) : null}
            {keepGoing === "ask" ? (
              <div className="td-overlay">
                <div className="ptf-box td-dialog">
                  <p className="td-dialog-title">Every card reviewed. Keep going?</p>
                  <p className="td-dialog-body">The waves keep coming and get harder, with a boss every 5th wave. Cards you missed show up more.</p>
                  <div className="td-dialog-acts">
                    <button type="button" className="ptf-btn ptf-btn--ghost" onClick={() => finish("stopped")}>Stop here</button>
                    <button type="button" className="ptf-btn" onClick={() => { queue.goEndless(); setKeepGoing("yes"); engine.resume(); }}>Keep going</button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
          <div className="td-shop-heading">
            <h2>Tower shop</h2>
            <p>{building ? `Place ${TOWER_BY_KEY[building].name} on ${board.plots ? "a stone plot" : "open grass"}.` : "Pick a tower to build."}</p>
          </div>
          <div className="td-shop">
            {TOWERS.map((t) => {
              const locked = !towersUnlocked.includes(t.key);
              const cost = t.levels[0].cost;
              return (
                <button key={t.key} type="button"
                  className={`td-tower-btn${building === t.key ? " is-on" : ""}${locked ? " is-locked" : ""}${!locked && hud.coins < cost ? " is-poor" : ""}`}
                  disabled={locked || paused} aria-pressed={building === t.key} onClick={() => chooseTower(t.key)}
                  title={locked ? `Unlocks at your best wave ${t.unlockWave} on this board` : `${t.name}: ${t.blurb}`}>
                  <PixelSprite name={t.sprite} px={2} />
                  <span>
                    <b>{t.name}</b>
                    <small>{locked ? `Wave ${t.unlockWave}` : <><span className="ptf-num">{cost}</span> &middot; {t.hotkey}</>}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <aside className="td-cardcol" aria-labelledby="td-flashcard-title">
          <div className="td-card-titlebar">
            <h2 id="td-flashcard-title">Flashcard</h2>
            <span>{phaseLabel}</span>
          </div>
          <div className="td-review-gauge" role="progressbar" aria-label="Cards reviewed" aria-valuenow={reviewedCount} aria-valuemax={queue.total}>
            <span style={{ width: `${100 * reviewedCount / Math.max(1, queue.total)}%` }} />
          </div>
          <QuestionPanel question={question} feedback={feedback} wait={hud.wait} waitTotal={loadout.wrongWaitS} disabled={paused} onPick={pick} />
          {note ? (
            <div className="ptf-box td-drop">
              {note.helper ? <PixelSprite name={note.helper} px={3} /> : null}
              <p>{note.text}</p>
            </div>
          ) : null}
        </aside>
      </div>

      {confirmQuit ? (
        <ConfirmModal
          title="Leave this game?"
          message={engine.wavesCleared > 0 ? "The waves you cleared still count for XP." : "Nothing is saved before the first wave is cleared."}
          confirmLabel="Leave"
          onCancel={() => {
            setConfirmQuit(false);
            if (resumeAfterQuitRef.current) engine.resume();
            setHud(snapshot(engine));
          }}
          onConfirm={() => { setConfirmQuit(false); finish("stopped"); }}
        />
      ) : null}
    </div>
  );
}

function QuestionPanel({
  question,
  feedback,
  wait,
  waitTotal,
  disabled,
  onPick,
}: {
  question: Question;
  feedback: Feedback;
  wait: number;
  waitTotal: number;
  disabled: boolean;
  onPick: (i: number) => void;
}) {
  return (
    <div className={`td-question${disabled ? " is-paused" : ""}`}>
      <div className="td-front">
        <MarkdownContent content={question.card.front} />
      </div>
      <div className="td-options">
        {question.options.map((opt, i) => {
          const state = !feedback ? "" : i === question.answer ? " is-right" : i === feedback.picked ? " is-wrong" : " is-dim";
          return (
            <button key={`${question.card.id}-${i}`} type="button" className={`td-opt${state}`} disabled={disabled || !!feedback} onClick={() => onPick(i)}>
              <span className="td-opt-mark ptf-num">{String.fromCharCode(65 + i)}</span>
              <span className="td-opt-text"><MarkdownContent content={opt} /></span>
            </button>
          );
        })}
      </div>
      <div className="td-qnote" aria-live="polite">
        {feedback?.right ? <span className="td-good">Right. <span className="ptf-num">+{feedback.coins}</span> coins.</span> : null}
        {feedback && !feedback.right ? (
          <>
            <span className="td-bad">Not quite. The right answer is highlighted.</span>
            <span className="td-wait"><b style={{ width: `${Math.max(0, Math.min(1, wait / Math.max(0.1, waitTotal))) * 100}%` }} /></span>
          </>
        ) : null}
      </div>
    </div>
  );
}
