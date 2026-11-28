// The path page's fight card: the path's enemy, how far the fight got, and the one way
// in (Fight). Fights are off on phones; the card then says so and keeps the progress.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { startTrailFight } from "../../../lib/api";
import { toast } from "../../../lib/toast";
import { fightEditorUrl } from "../../../lib/trailFight";
import type { PTFight, PTPath } from "../../../lib/types";
import { useMobileShell } from "../../../lib/useMobileShell";
import { Button } from "../../Button";
import { EnemyHp, FightIntro } from "./Fight";
import { PixelSprite, hasSprite } from "./PixelSprite";

export function FightPanel({ path, onWatchLesson }: { path: PTPath; onWatchLesson: () => void }) {
  const navigate = useNavigate();
  const mobile = useMobileShell();
  const [busy, setBusy] = useState(false);
  const [intro, setIntro] = useState<PTFight | null>(null);
  const summary = path.fight;
  if (!summary) return null;
  const enemy = summary.enemy;
  const watched = path.lesson.watched;
  const started = summary.open_fight_id != null;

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

  function enter(fight: PTFight) {
    const url =
      fightEditorUrl(fight) ??
      `/leetcode?${new URLSearchParams({ problem: "pending", trailFight: String(fight.id), trailPath: fight.subtopic_slug })}`;
    navigate(url);
  }

  const line = summary.defeated
    ? `${enemy.name} is beaten. Fight again for XP.`
    : started
      ? `Round ${summary.rounds_won + 1} of ${summary.rounds}. Your progress is saved.`
      : `${summary.rounds} rounds. Each round is one problem from this path.`;

  return (
    <section className="ptf ptf-box ptf-path" aria-labelledby="ptf-path-title" data-tour="pt-fight">
      <div className="ptf-path-art">
        <PixelSprite name="kojo" px={4} className="ptf-bob" />
        {hasSprite(enemy.key) ? <PixelSprite name={enemy.key} px={4} flip className="ptf-bob ptf-bob--slow" /> : null}
      </div>
      <div className="ptf-path-body">
        <h2 id="ptf-path-title" className="ptf-path-title">
          {summary.defeated ? `${enemy.name} defeated` : enemy.name}
        </h2>
        <EnemyHp fight={{ rounds: summary.rounds, round_index: summary.rounds_won, round_best_pct: 0 }} />
        {mobile ? (
          <>
            <p className="ptf-path-sub">
              <b>Fights need a bigger screen.</b> Open this path on a computer to fight {enemy.name}. Your progress is saved.
            </p>
          </>
        ) : (
          <p className="ptf-path-sub">{line}</p>
        )}
      </div>
      {mobile ? null : !watched ? (
        <Button onClick={onWatchLesson}>Watch the lesson first</Button>
      ) : summary.defeated ? (
        <div className="button-row">
          {path.next_subtopic_slug ? <Button onClick={() => navigate(`/pattern-trails/${path.next_subtopic_slug}`)}>Next path</Button> : null}
          <Button variant="secondary" onClick={start} disabled={busy}>
            Fight again
          </Button>
        </div>
      ) : (
        <button type="button" className="ptf-btn" onClick={start} disabled={busy}>
          {started ? "Keep fighting" : "Fight"}
        </button>
      )}
      {intro ? <FightIntro fight={intro} busy={busy} onFight={() => enter(intro)} /> : null}
    </section>
  );
}
