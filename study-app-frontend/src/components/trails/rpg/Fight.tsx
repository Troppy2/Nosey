// Pattern Trails fight screens (spec-pattern-trails-rpg.md; approved preview v2): the
// top bar HUD halves used by the editor, the Fight-only intro, the result cards and
// the "Kojo is writing" card. Copy is short and says what happened.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeftIcon } from "../../../icons";
import { fightClock, HELPER_NAMES, hpBlocks, levelProgress, rewardLines, roundLabel, roundsLeft } from "../../../lib/trailFight";
import type { PTFight, PTFightSubmitResult, PTPlayerSummary } from "../../../lib/types";
import { PixelSprite, hasSprite, type SpriteLayer } from "./PixelSprite";
import { ANCHORS } from "./sprites";

/** The fighter's drawing with anchored cosmetics placed at its anchor points. */
export function fighterLayers(
  sprite: string | null | undefined,
  gear: readonly string[] = [],
): SpriteLayer[] {
  const base = hasSprite(sprite) ? sprite : "kojo";
  const anchor = ANCHORS[base];
  if (!anchor) return [{ name: base, x: 0, y: 0 }];
  const layers: SpriteLayer[] = [{ name: base, x: 0, y: 0 }];
  for (const item of gear) {
    if (item === "beanie") {
      layers.push({ name: "beanie-piece", x: anchor.head[0], y: anchor.head[1] });
    } else if (item === "scarf") {
      layers.push({ name: "scarf-piece", x: anchor.neck[0], y: anchor.neck[1] });
    } else if (item === "straw-hat") {
      layers.push({ name: "straw-hat-piece", x: anchor.head[0] - 1, y: anchor.head[1] - 1 });
    }
  }
  return layers;
}

export function Hearts({ hearts, max, px = 3, flashLost = false }: { hearts: number; max: number; px?: number; flashLost?: boolean }) {
  return (
    <span className="ptf-hearts" role="img" aria-label={`${hearts} of ${max} hearts`}>
      {Array.from({ length: max }, (_, i) => (
        <PixelSprite
          key={i}
          name={i < hearts ? "heart-full" : "heart-empty"}
          px={px}
          className={flashLost && i === hearts ? "ptf-flash" : ""}
        />
      ))}
    </span>
  );
}

export function EnemyHp({ fight, big = false }: { fight: Pick<PTFight, "rounds" | "round_index" | "round_best_pct">; big?: boolean }) {
  const blocks = hpBlocks(fight.rounds, fight.round_index, fight.round_best_pct);
  return (
    <span className={`ptf-hp${big ? " ptf-hp--big" : ""}`} role="img" aria-label={`${roundsLeft(fight)} of ${fight.rounds} rounds left`}>
      {blocks.map((b, i) => (
        <i key={i} className={`${b.state === "gone" ? "is-gone" : b.state === "hit" ? "is-hit" : ""}${b.gap ? " is-gap" : ""}`} />
      ))}
    </span>
  );
}

function EnemySprite({ enemyKey, px }: { enemyKey: string; px: number }) {
  return hasSprite(enemyKey) ? <PixelSprite name={enemyKey} px={px} flip /> : null;
}

/** Left half of the fight top bar: back, fighter + hearts, vs, enemy + HP + note. */
export function FightBarStart({
  fight,
  gear,
  note,
  noteGood = false,
  heartLost = false,
  onBack,
}: {
  fight: PTFight;
  gear?: readonly string[];
  note?: string | null;
  noteGood?: boolean;
  heartLost?: boolean;
  onBack: () => void;
}) {
  return (
    <div className="ptf ptf-bar">
      <button type="button" className="lc-back-btn" onClick={onBack} aria-label="Back to the trail">
        <ChevronLeftIcon size={16} />
      </button>
      <PixelSprite name={fighterLayers(fight.fighter.sprite, gear)} px={3} label={fight.fighter.name} />
      <Hearts hearts={fight.hearts} max={fight.max_hearts} flashLost={heartLost} />
      <span className="ptf-vs">vs</span>
      <EnemySprite enemyKey={fight.enemy.key} px={3} />
      <div className="ptf-col">
        <span className="ptf-name">{fight.enemy.name}</span>
        <span className="ptf-hp-row">
          <EnemyHp fight={fight} />
          {note ? <span className={`ptf-note${noteGood ? " ptf-note--good" : ""}`}>{note}</span> : null}
        </span>
      </div>
    </div>
  );
}

const BAR_HELPERS = ["extra-time", "second-chance"] as const;
const HELPER_SPRITE: Record<string, string> = { "extra-time": "hourglass", "second-chance": "heart", "skip-the-wait": "bloom" };

/** Right half: round, helpers (pacing only), and the clock. */
export function FightBarEnd({
  fight,
  elapsedS,
  busy,
  onHelper,
}: {
  fight: PTFight;
  elapsedS: number;
  busy: boolean;
  onHelper: (key: string) => void;
}) {
  const limit = fight.problem?.time_limit_s ?? 0;
  const clock = fightClock(elapsedS, limit);
  return (
    <div className="ptf ptf-tools">
      <span className="ptf-round">
        Round <span className="ptf-num">{roundLabel(fight)}</span>
      </span>
      {BAR_HELPERS.map((key) => {
        const count = fight.helpers[key] ?? 0;
        const off = busy || !fight.problem || count <= 0 || (key === "second-chance" && fight.shield);
        const title =
          key === "extra-time" ? "Extra time: +5 min on this round" : fight.shield ? "Second chance is up" : "Second chance: your next wrong Submit costs no heart";
        return (
          <button
            key={key}
            type="button"
            className="ptf-box ptf-helper"
            disabled={off}
            title={title}
            aria-label={`${HELPER_NAMES[key]}, ${count} left`}
            onClick={() => onHelper(key)}
          >
            <PixelSprite name={HELPER_SPRITE[key]} px={2} />
            <span>{count}</span>
          </button>
        );
      })}
      <span className={`ptf-box ptf-clock${clock.over ? " is-over" : ""}`} role="timer" aria-label={clock.over ? `Over time by ${clock.text.slice(1)}` : `${clock.text} left`}>
        {fight.problem ? clock.text : "--:--"}
      </span>
    </div>
  );
}

function Overlay({ children, labelledBy }: { children: ReactNode; labelledBy: string }) {
  return createPortal(
    <div className="ptf ptf-overlay" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      {children}
    </div>,
    document.body,
  );
}

/** Numbers in pixel text use the number font (Pixelify draws 5 like S). */
function N({ children }: { children: ReactNode }) {
  return <span className="ptf-num">{children}</span>;
}

function roundsLine(plan: readonly string[], roundIndex: number): ReactNode {
  if (roundIndex > 0)
    return (
      <>
        Round <N>{roundIndex + 1}</N> of <N>{plan.length}</N>
      </>
    );
  const kinds = new Set(plan);
  return (
    <>
      <N>{plan.length}</N> rounds{kinds.size > 1 ? ", easy to hard" : ""}
    </>
  );
}

/** Introduces the enemy and the hearts. One button: Fight. */
export function FightIntro({
  fight,
  gear,
  busy,
  onFight,
}: {
  fight: Pick<PTFight, "enemy" | "fighter" | "hearts" | "max_hearts" | "rounds" | "round_index" | "round_best_pct" | "round_plan">;
  gear?: readonly string[];
  busy?: boolean;
  onFight: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <Overlay labelledBy="ptf-intro-say">
      <div className="ptf-scene">
        <div className="ptf-ground" />
        <div className="ptf-pad" style={{ left: 90, bottom: 150, width: 120 }} />
        <div className="ptf-pad" style={{ right: 90, bottom: 186, width: 130 }} />
        <div className="ptf-who ptf-bob" style={{ left: 104, bottom: 164 }}>
          <PixelSprite name={fighterLayers(fight.fighter.sprite, gear)} px={7} />
        </div>
        <div className="ptf-who ptf-bob ptf-bob--slow" style={{ right: 112, bottom: 200 }}>
          <EnemySprite enemyKey={fight.enemy.key} px={6} />
        </div>
        <div className="ptf-box ptf-card ptf-card--me">
          <div className="ptf-card-name">{fight.fighter.name}</div>
          <Hearts hearts={fight.hearts} max={fight.max_hearts} px={4} />
        </div>
        <div className="ptf-box ptf-card ptf-card--foe">
          <div className="ptf-card-name">{fight.enemy.name}</div>
          <EnemyHp fight={fight} big />
        </div>
        <div className="ptf-box ptf-dialog">
          <div>
            <div className="ptf-say" id="ptf-intro-say">
              {fight.enemy.name} blocks the trail.
            </div>
            <div className="ptf-meta">{roundsLine(fight.round_plan, fight.round_index)}</div>
          </div>
          <button ref={button} type="button" className="ptf-btn" disabled={busy} onClick={onFight}>
            Fight
          </button>
        </div>
      </div>
    </Overlay>
  );
}

/** After a round is won, the enemy falls, or the fighter retreats. */
export function FightResult({
  res,
  player,
  gear,
  writeupXp,
  onNext,
  onLeave,
  onWriteup,
}: {
  res: PTFightSubmitResult;
  player: PTPlayerSummary | null;
  gear?: readonly string[];
  /** Bonus XP the write-up would pay; null hides the offer. */
  writeupXp: number | null;
  onNext: () => void;
  onLeave: () => void;
  onWriteup: () => void;
}) {
  const fight = res.fight;
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  const won = res.result === "round_won";
  const defeated = res.result === "defeated";
  const retreat = res.result === "retreat";
  const roundNumber = retreat ? fight.round_index + 1 : fight.round_index;
  const title: ReactNode = defeated ? `${fight.enemy.name} defeated!` : retreat ? `${fight.fighter.name} retreats` : <>Round <N>{roundNumber}</N> won</>;
  const earned = rewardLines(res.rewards);
  const level = player && res.rewards.leveled_up ? player : null;

  return (
    <Overlay labelledBy="ptf-result-title">
      <div className={`ptf-box ptf-result${retreat ? " ptf-result--over" : ""}`}>
        <h3 id="ptf-result-title">{level ? <>Level <N>{level.level}</N>!</> : title}</h3>
        <div className="ptf-hero">
          <PixelSprite name={fighterLayers(fight.fighter.sprite, gear)} px={6} className={retreat ? "" : "ptf-bob"} />
          {retreat ? (
            <Hearts hearts={0} max={fight.max_hearts} px={5} />
          ) : defeated ? null : (
            <div>
              <EnemyHp fight={fight} big />
              <div className="ptf-hero-note">
                <span className="ptf-num">{roundsLeft(fight)}</span> {roundsLeft(fight) === 1 ? "round" : "rounds"} left
              </div>
            </div>
          )}
        </div>
        {level ? <p className="ptf-line">{title}</p> : null}
        {retreat ? (
          <p className="ptf-line">
            {fight.round_index === 1 ? <>Round <N>1</N> stays won. </> : null}
            {fight.round_index > 1 ? <>Rounds <N>1</N> to <N>{fight.round_index}</N> stay won. </> : null}
            Round <N>{roundNumber}</N> starts over with a new problem.
          </p>
        ) : null}
        {res.rewards.xp > 0 ? (
          <div className="ptf-xp">
            <span>XP</span>
            <span className="ptf-num">+{res.rewards.xp}</span>
          </div>
        ) : null}
        {res.over_time ? <p className="ptf-line">Over time, so a smaller win. It comes back as a rematch.</p> : null}
        {player && (defeated || level) ? (
          <>
            <div className="ptf-lv">
              <span>Lv {player.level}</span>
              <span>
                {player.xp} / {player.next_level_xp}
              </span>
            </div>
            <div className="ptf-xpbar" aria-hidden>
              <b style={{ width: `${levelProgress(player.xp, player.level_start_xp, player.next_level_xp)}%` }} />
              <span />
            </div>
          </>
        ) : null}
        {earned.map((line) => (
          <div key={line} className="ptf-earned">
            <span>New helper: {line}</span>
          </div>
        ))}
        {res.rewards.unlocked.length ? (
          <div className="ptf-earned">
            <span>New for {fight.fighter.name}: see your gear on the trail map.</span>
          </div>
        ) : null}
        {retreat && res.rematch ? (
          <div className="ptf-earned ptf-earned--caution">
            <PixelSprite name="bloom" px={3} />
            <span>This problem comes back for a rematch in 1 day.</span>
          </div>
        ) : null}
        <div className="ptf-acts">
          {defeated ? (
            <button ref={button} type="button" className="ptf-btn" onClick={onLeave}>
              Back to the trail
            </button>
          ) : (
            <button ref={button} type="button" className="ptf-btn" onClick={onNext}>
              {retreat ? <>Try round <N>{roundNumber}</N> again</> : "Next round"}
            </button>
          )}
          {!defeated ? (
            <button type="button" className="ptf-btn ptf-btn--ghost" onClick={onLeave}>
              {retreat ? "Back to the trail" : "Stop here"}
            </button>
          ) : null}
          {(won || defeated) && writeupXp ? (
            <button type="button" className="ptf-btn ptf-btn--ghost" onClick={onWriteup}>
              Write-up for <N>+{writeupXp}</N>
            </button>
          ) : null}
        </div>
      </div>
    </Overlay>
  );
}

/** While Kojo writes (and checks) a fresh problem for the round. */
export function KojoWriting({ fight }: { fight: PTFight }) {
  return (
    <Overlay labelledBy="ptf-writing">
      <div className="ptf-box ptf-writing">
        <PixelSprite name="kojo" px={5} className="ptf-bob" />
        <span id="ptf-writing">Kojo is writing round <N>{fight.round_index + 1}</N>...</span>
      </div>
    </Overlay>
  );
}
