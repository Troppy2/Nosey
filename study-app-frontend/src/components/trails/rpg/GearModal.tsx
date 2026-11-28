// Gear: an RPG character sheet. The hero panel shows the fighter, level and stats; the
// slot grids hold fighters, wardrobe and the helper bag; the detail box acts on the
// selected slot. Everything comes from the server catalog (GET /pattern-trails/player),
// so new registry entries show up with no change here. Locked fighters and gear stay
// hidden behind a "?" slot: the unlock rules are for finding, not for reading.
// Kojo always tutors; a character only fights.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "../../../icons";
import { equipTrailCosmetic, fetchTrailPlayer, selectTrailCharacter } from "../../../lib/api";
import { toast } from "../../../lib/toast";
import { levelProgress } from "../../../lib/trailFight";
import type { PTCatalogEntry, PTPlayer } from "../../../lib/types";
import { InlineLoading } from "../../Loaders";
import { fighterLayers } from "./Fight";
import { PixelSprite } from "./PixelSprite";

function SlotArt({ entry, character }: { entry: PTCatalogEntry; character: string | null }) {
  if (entry.kind === "character") return <PixelSprite name={fighterLayers(entry.sprite)} px={3} />;
  if (entry.kind === "cosmetic" && entry.sprite) return <PixelSprite name={fighterLayers(character, [entry.sprite])} px={3} />;
  return entry.sprite ? <PixelSprite name={entry.sprite} px={4} /> : null;
}

function Slots({
  title,
  entries,
  locked,
  lockedLine,
  selected,
  character,
  onSelect,
}: {
  title: string;
  entries: PTCatalogEntry[];
  locked: number;
  lockedLine: string;
  selected: string | null;
  character: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <section className="ptf-hud-section" aria-label={title}>
      <h3 className="ptf-hud-label">{title}</h3>
      <div className="ptf-hud-slots">
        {entries.map((entry) => {
          const empty = entry.kind === "helper" && entry.count === 0;
          return (
            <button
              key={entry.key}
              type="button"
              className={`ptf-hud-slot${entry.key === selected ? " is-selected" : ""}${entry.equipped ? " is-on" : ""}${empty ? " is-empty" : ""}`}
              aria-pressed={entry.key === selected}
              aria-label={`${entry.name}${entry.equipped ? ", equipped" : ""}${entry.kind === "helper" ? `, ${entry.count} in the bag` : ""}`}
              onClick={() => onSelect(entry.key)}
            >
              <span className="ptf-hud-slot-art">
                <SlotArt entry={entry} character={character} />
              </span>
              {entry.kind === "helper" ? <span className="ptf-hud-count ptf-num">x{entry.count}</span> : null}
              {entry.equipped ? <span className="ptf-hud-on">On</span> : null}
              <span className="ptf-hud-slot-name">{entry.name}</span>
            </button>
          );
        })}
        {locked > 0 ? (
          <div className="ptf-hud-slot is-locked" aria-hidden>
            <span className="ptf-hud-slot-art ptf-hud-mystery">?</span>
            <span className="ptf-hud-slot-name">{locked} more</span>
          </div>
        ) : null}
      </div>
      {locked > 0 ? <p className="ptf-hud-hint">{lockedLine}</p> : null}
    </section>
  );
}

export function GearModal({ onClose }: { onClose: () => void }) {
  const [player, setPlayer] = useState<PTPlayer | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    fetchTrailPlayer()
      .then(setPlayer)
      .catch((e) => toast.error("Could not load your gear", e instanceof Error ? e.message : undefined));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const catalog = player?.catalog ?? [];
  const characters = catalog.filter((c) => c.kind === "character");
  const cosmetics = catalog.filter((c) => c.kind === "cosmetic");
  const helpers = catalog.filter((c) => c.kind === "helper");
  const active = characters.find((c) => c.equipped) ?? characters.find((c) => c.key === player?.character_key) ?? null;
  const gear = cosmetics.filter((c) => c.equipped && c.sprite).map((c) => c.sprite as string);
  const current = catalog.find((c) => c.key === (selected ?? active?.key)) ?? null;

  async function act(entry: PTCatalogEntry) {
    if (busy) return;
    setBusy(true);
    try {
      setPlayer(
        entry.kind === "character"
          ? await selectTrailCharacter(entry.key)
          : await equipTrailCosmetic(entry.key, !entry.equipped),
      );
    } catch (e) {
      toast.error("Could not change that", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  function detail(entry: PTCatalogEntry) {
    const note =
      entry.kind === "character"
        ? entry.description || "No bonus. Kojo still tutors every fight."
        : entry.kind === "helper"
          ? `${entry.description} You carry ${entry.count} of ${player?.helper_cap ?? 0}. Use it from the fight bar.`
          : entry.description || "Just for looks.";
    const action =
      entry.kind === "character" ? (
        entry.equipped ? null : (
          <button type="button" className="ptf-btn" disabled={busy} onClick={() => act(entry)}>
            Fight as {entry.name}
          </button>
        )
      ) : entry.kind === "cosmetic" ? (
        <button type="button" className={`ptf-btn${entry.equipped ? " ptf-btn--ghost" : ""}`} disabled={busy} onClick={() => act(entry)}>
          {entry.equipped ? "Take off" : "Wear it"}
        </button>
      ) : null;
    return (
      <div className="ptf-hud-detail" aria-live="polite">
        <div className="ptf-hud-detail-text">
          <b>{entry.name}</b>
          <p>{note}</p>
        </div>
        {action}
      </div>
    );
  }

  const unlocked = (list: PTCatalogEntry[]) => list.filter((c) => c.unlocked);
  const lockedCount = (list: PTCatalogEntry[]) => list.filter((c) => !c.unlocked).length;

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="ptf ptf-hud-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ptf-hud-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="ptf-hud-titlebar">
          <h2 id="ptf-hud-title">Gear</h2>
          <button type="button" className="ptf-hud-close" onClick={onClose} aria-label="Close">
            <CloseIcon size={16} />
          </button>
        </div>
        {!player ? (
          <div className="ptf-hud-loading">
            <InlineLoading label="Loading your gear" />
          </div>
        ) : (
          <div className="ptf-hud-body">
            <aside className="ptf-hud-hero" aria-label="Your fighter">
              <div className="ptf-hud-stage">
                <PixelSprite name={fighterLayers(active?.sprite ?? "kojo", gear)} px={7} className="ptf-bob" />
              </div>
              <div className="ptf-hud-hero-name">{active?.name ?? "Kojo"}</div>
              <div className="ptf-hud-xp">
                <div className="ptf-hud-row">
                  <span>
                    Lv <span className="ptf-num">{player.level}</span>
                  </span>
                  <span className="ptf-num">
                    {player.xp}/{player.next_level_xp} XP
                  </span>
                </div>
                <div className="ptf-xpbar" aria-hidden>
                  <b style={{ width: `${levelProgress(player.xp, player.level_start_xp, player.next_level_xp)}%` }} />
                  <span />
                </div>
              </div>
              <dl className="ptf-hud-stats">
                <div>
                  <dt>Rounds won</dt>
                  <dd className="ptf-num">{player.rounds_won}</dd>
                </div>
                <div>
                  <dt>First try</dt>
                  <dd className="ptf-num">{Math.round(player.first_try_rate * 100)}%</dd>
                </div>
                <div>
                  <dt>Bag</dt>
                  <dd className="ptf-num">
                    {helpers.reduce((n, h) => n + h.count, 0)}/{helpers.length * player.helper_cap}
                  </dd>
                </div>
              </dl>
            </aside>
            <div className="ptf-hud-main">
              <Slots
                title="Fighters"
                entries={unlocked(characters)}
                locked={lockedCount(characters)}
                lockedLine="Solve more problems and beat bosses to unlock new fighters."
                selected={current?.key ?? null}
                character={active?.sprite ?? null}
                onSelect={setSelected}
              />
              <Slots
                title="Wardrobe"
                entries={unlocked(cosmetics)}
                locked={lockedCount(cosmetics)}
                lockedLine="Solve more problems to find more to wear."
                selected={current?.key ?? null}
                character={active?.sprite ?? null}
                onSelect={setSelected}
              />
              <Slots
                title="Bag"
                entries={helpers}
                locked={0}
                lockedLine=""
                selected={current?.key ?? null}
                character={null}
                onSelect={setSelected}
              />
              {current ? detail(current) : null}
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
