// Gear: pick the fighter and the cosmetics it wears. Everything listed comes from the
// server catalog (GET /pattern-trails/player), so new registry entries show up with
// no change here. Kojo always tutors; a character only fights.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "../../../icons";
import { equipTrailCosmetic, fetchTrailPlayer, selectTrailCharacter } from "../../../lib/api";
import { toast } from "../../../lib/toast";
import { levelProgress } from "../../../lib/trailFight";
import type { PTCatalogEntry, PTPlayer } from "../../../lib/types";
import { Button } from "../../Button";
import { InlineLoading } from "../../Loaders";
import { fighterLayers } from "./Fight";
import { PixelSprite } from "./PixelSprite";

function Stage({ entry, character, gear }: { entry: PTCatalogEntry; character: string | null; gear: string[] }) {
  if (entry.kind === "character") return <PixelSprite name={fighterLayers(entry.sprite, gear)} px={4} />;
  if (entry.kind === "cosmetic" && entry.sprite) {
    return <PixelSprite name={fighterLayers(character, [entry.sprite])} px={4} />;
  }
  return entry.sprite ? <PixelSprite name={entry.sprite} px={4} /> : null;
}

export function GearModal({ onClose }: { onClose: () => void }) {
  const [player, setPlayer] = useState<PTPlayer | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetchTrailPlayer()
      .then(setPlayer)
      .catch((e) => toast.error("Could not load your gear", e instanceof Error ? e.message : undefined));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function act(entry: PTCatalogEntry) {
    if (busy) return;
    setBusy(entry.key);
    try {
      setPlayer(
        entry.kind === "character"
          ? await selectTrailCharacter(entry.key)
          : await equipTrailCosmetic(entry.key, !entry.equipped),
      );
    } catch (e) {
      toast.error("Could not change that", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  }

  const catalog = player?.catalog ?? [];
  const characters = catalog.filter((c) => c.kind === "character");
  const cosmetics = catalog.filter((c) => c.kind === "cosmetic");
  const helpers = catalog.filter((c) => c.kind === "helper");
  const active = characters.find((c) => c.equipped) ?? null;
  const gear = cosmetics.filter((c) => c.equipped && c.sprite).map((c) => c.sprite as string);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal-card ptf-gear-card" role="dialog" aria-modal="true" aria-labelledby="ptf-gear-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="ptf-gear-head">
          <h2 id="ptf-gear-title">Gear</h2>
          <Button variant="ghost" icon={<CloseIcon size={16} />} onClick={onClose} aria-label="Close" />
        </div>
        {!player ? (
          <InlineLoading label="Loading your gear" />
        ) : (
          <div className="ptf ptf-gear-body">
            <div className="ptf-gear-level">
              <PixelSprite name={fighterLayers(active?.sprite ?? "kojo", gear)} px={5} className="ptf-bob" />
              <div>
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
                <p className="ptf-gear-note">
                  {player.rounds_won} {player.rounds_won === 1 ? "round" : "rounds"} won, {Math.round(player.first_try_rate * 100)}% on the first Submit
                </p>
              </div>
            </div>
            <h3 className="ptf-gear-section">Fighter</h3>
            <div className="ptf-gear">
              {characters.map((entry) => (
                <div key={entry.key} className={`ptf-gear-item${entry.equipped ? " is-on" : ""}${entry.unlocked ? "" : " is-locked"}`}>
                  <div className="ptf-gear-stage">
                    <Stage entry={entry} character={active?.sprite ?? null} gear={gear} />
                  </div>
                  <span className="ptf-gear-name">{entry.name}</span>
                  <span className="ptf-gear-note">{entry.unlocked ? entry.description || "Kojo still tutors." : entry.unlock}</span>
                  {entry.unlocked && !entry.equipped ? (
                    <Button variant="secondary" disabled={busy != null} onClick={() => act(entry)}>
                      Fight as {entry.name}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <h3 className="ptf-gear-section">Cosmetics</h3>
            <div className="ptf-gear">
              {cosmetics.map((entry) => (
                <div key={entry.key} className={`ptf-gear-item${entry.equipped ? " is-on" : ""}${entry.unlocked ? "" : " is-locked"}`}>
                  <div className="ptf-gear-stage">
                    <Stage entry={entry} character={active?.sprite ?? null} gear={[]} />
                  </div>
                  <span className="ptf-gear-name">{entry.name}</span>
                  <span className="ptf-gear-note">{entry.unlocked ? entry.description || "Ready to wear." : entry.unlock}</span>
                  {entry.unlocked ? (
                    <Button variant={entry.equipped ? "ghost" : "secondary"} disabled={busy != null} onClick={() => act(entry)}>
                      {entry.equipped ? "Take off" : "Wear it"}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <h3 className="ptf-gear-section">Helpers</h3>
            <div className="ptf-gear">
              {helpers.map((entry) => (
                <div key={entry.key} className="ptf-gear-item">
                  <div className="ptf-gear-stage">
                    <Stage entry={entry} character={null} gear={[]} />
                  </div>
                  <span className="ptf-gear-name">
                    {entry.name} <span className="ptf-num">{entry.count}/{player.helper_cap}</span>
                  </span>
                  <span className="ptf-gear-note">{entry.description}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The map's level chip; opens the gear screen. */
export function LevelChip({ level, xp, start, next, onOpen }: { level: number; xp: number; start: number; next: number; onOpen: () => void }) {
  return (
    <button type="button" className="ptf ptf-level-chip" onClick={onOpen} aria-label={`Level ${level}, open gear`}>
      <span className="ptf-level">
        Lv <span className="ptf-num">{level}</span>
        <span className="ptf-xpbar" aria-hidden>
          <b style={{ width: `${levelProgress(xp, start, next)}%` }} />
          <span />
        </span>
      </span>
      <span className="ptf-level-gear">Gear</span>
    </button>
  );
}
