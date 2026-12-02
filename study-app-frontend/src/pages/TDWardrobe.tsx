import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon } from "../icons";
import { Button } from "../components/Button";
import { ConfirmModal } from "../components/ConfirmModal";
import { EmptyState } from "../components/EmptyState";
import { PixelSprite } from "../components/trails/rpg/PixelSprite";
import { PixelLoading } from "../components/trails/rpg/PixelLoading";
import { TDCharacterEditor } from "../components/towerDefense/TDCharacterEditor";
import {
  createTDCharacter,
  deleteTDCharacter,
  fetchTDProfile,
  selectTDCharacter,
  setTDEquipped,
  updateTDCharacter,
} from "../lib/api";
import { toast } from "../lib/toast";
import { useMobileShell } from "../lib/useMobileShell";
import { useSettings } from "../lib/useSettings";
import { KOJO_PINS, dressedLayers, registerDrawnSprite } from "../lib/towerDefense/dress";
import { usePlayer } from "../lib/towerDefense/player";
import type { TDCharacter, TDCharacterIn, TDCosmetic, TDEquipped, TDProfile } from "../lib/types";
import "../styles/components/tower-defense.css";

const SLOTS: { key: keyof TDEquipped; title: string }[] = [
  { key: "head", title: "Head" },
  { key: "neck", title: "Neck" },
  { key: "paw", title: "Held" },
];

type Editing = { id: number | null; initial: TDCharacterIn | null };

// Pick who you play as in tower defense and dress them. Cosmetics are earned in the
// game; each one has a single power that only works in tower defense.
export default function TDWardrobe() {
  const { folderId } = useParams();
  const navigate = useNavigate();
  const id = folderId ? Number(folderId) : null;
  const { betaMode } = useSettings();
  const phone = useMobileShell();
  const [profile, setProfile] = useState<TDProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [selectedCosmeticKey, setSelectedCosmeticKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TDCharacter | null>(null);
  const [busy, setBusy] = useState(false);
  const player = usePlayer(profile);

  const load = useCallback(async () => {
    setError(null);
    try {
      setProfile(await fetchTDProfile());
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "Could not load the wardrobe.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (id == null) return <Navigate to="/flashcards" replace />;
  if (!betaMode) return <Navigate to={`/flashcards/${id}`} replace />;
  const back = `/flashcards/${id}/games/tower-defense`;

  if (error) {
    return (
      <div className="page page-narrow">
        <EmptyState
          icon={<PixelSprite name="td-bowl-empty" px={3} />}
          title="Could not open the wardrobe"
          body={error}
          action={<Button onClick={() => void load()}>Try again</Button>}
        />
      </div>
    );
  }
  if (!profile) {
    return (
      <div className="page td-page ptf">
        <PixelLoading label="Opening the wardrobe" />
      </div>
    );
  }

  const choose = async (characterId: number | null) => {
    if (profile.character_id === characterId) return;
    const before = profile;
    setProfile({ ...profile, character_id: characterId });
    try {
      await selectTDCharacter(characterId);
    } catch (exc) {
      setProfile(before);
      toast.error("Could not switch characters", exc instanceof Error ? exc.message : undefined);
    }
  };

  const wear = async (item: TDCosmetic, on: boolean) => {
    const next: TDEquipped = { ...profile.equipped, [item.slot]: on ? item.key : null };
    const before = profile;
    setProfile({ ...profile, equipped: next });
    try {
      setProfile({ ...profile, equipped: await setTDEquipped(next) });
    } catch (exc) {
      setProfile(before);
      toast.error(on ? "Could not put that on" : "Could not take that off", exc instanceof Error ? exc.message : undefined);
    }
  };

  const saveCharacter = async (body: TDCharacterIn) => {
    if (!editing) return;
    if (editing.id == null) {
      const made = await createTDCharacter(body);
      await selectTDCharacter(made.id).catch(() => undefined);
      toast.success(`${made.name} is ready to play`);
    } else {
      const saved = await updateTDCharacter(editing.id, body);
      toast.success(`${saved.name} saved`);
    }
    setEditing(null);
    await load();
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await deleteTDCharacter(removing.id);
      toast.success(`${removing.name} deleted`);
      setRemoving(null);
      await load();
    } catch (exc) {
      toast.error("Could not delete this character", exc instanceof Error ? exc.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const countLabel = `${profile.characters.length} of ${profile.max_characters} characters`;
  if (editing && !phone) {
    return (
      <div className="page td-page td-wardrobe ptf">
        <TDCharacterEditor
          title={editing.initial ? `Edit ${editing.initial.name}` : "New character"}
          initial={editing.initial}
          worn={player.pieces}
          countLabel={countLabel}
          onSave={saveCharacter}
          onCancel={() => setEditing(null)}
          onBack={() => navigate(back)}
        />
      </div>
    );
  }

  const drawn = profile.characters.find((c) => c.id === profile.character_id) ?? null;
  const canAdd = profile.characters.length < profile.max_characters;
  const selectedCosmetic = profile.cosmetics.find((item) => item.key === selectedCosmeticKey)
    ?? player.worn[0] ?? profile.cosmetics[0];
  const selectedIsWorn = selectedCosmetic && profile.equipped[selectedCosmetic.slot] === selectedCosmetic.key;

  return (
    <div className="page td-page td-wardrobe ptf">
      <div className="td-gear-frame">
        <header className="ptf-hud-titlebar td-gear-titlebar">
          <h1>Wardrobe</h1>
          <Link className="ptf-hud-close td-gear-back" to={back} aria-label="Back to tower defense" title="Back to tower defense">
            <ArrowLeftIcon size={18} />
          </Link>
        </header>
        <div className="td-wd-grid">
          <aside className="td-equipped" aria-label="Equipped character">
            <div className="ptf-hud-stage td-gear-stage">
              <span className="ptf-bob"><PixelSprite name={player.layers} px={7} flip label={player.name} /></span>
            </div>
            <b className="ptf-hud-hero-name td-equipped-name">{player.name}</b>
            <div className="td-eq-slots">
              {SLOTS.map((s) => {
                const item = player.worn.find((c) => c.slot === s.key);
                return (
                  <div key={s.key} className="td-eq-slot">
                    {item ? (
                      <button type="button" className="td-eq-box" aria-label={`Show equipped ${item.name}`} onClick={() => setSelectedCosmeticKey(item.key)}>
                        <PixelSprite name={item.sprite} px={4} />
                      </button>
                    ) : <span className="td-eq-box is-empty" aria-label={`Empty ${s.title.toLowerCase()} slot`}>+</span>}
                    {s.title}
                  </div>
                );
              })}
            </div>
            {drawn && !phone ? (
              <div className="td-equipped-acts">
                <button type="button" className="ptf-btn" onClick={() => setEditing({ id: drawn.id, initial: { name: drawn.name, pixels: drawn.pixels, pins: drawn.pins } })}>
                  Edit drawing
                </button>
                <button type="button" className="ptf-btn ptf-btn--ghost" onClick={() => setRemoving(drawn)}>Delete</button>
              </div>
            ) : null}
            {phone ? <p className="td-side-note">Draw characters on a laptop or desktop.</p> : null}
          </aside>

          <div className="td-gear-main">
            <section aria-labelledby="td-fighters-heading">
              <h2 id="td-fighters-heading" className="ptf-hud-label">Characters</h2>
              <div className="ptf-hud-slots td-gear-slots">
                <button type="button" className={`ptf-hud-slot${profile.character_id == null ? " is-selected" : ""}`}
                  aria-pressed={profile.character_id == null} onClick={() => void choose(null)}>
                  <span className="ptf-hud-slot-art"><PixelSprite name={dressedLayers("kojo", KOJO_PINS, [])} px={3} flip /></span>
                  <span className="ptf-hud-slot-name">Kojo</span>
                </button>
                {profile.characters.map((c) => (
                  <button key={c.id} type="button" className={`ptf-hud-slot${profile.character_id === c.id ? " is-selected" : ""}`}
                    aria-pressed={profile.character_id === c.id} onClick={() => void choose(c.id)}>
                    <span className="ptf-hud-slot-art"><PixelSprite name={registerDrawnSprite(c.id, c.pixels)} px={3} flip /></span>
                    <span className="ptf-hud-slot-name">{c.name}</span>
                  </button>
                ))}
                {canAdd && !phone ? (
                  <button type="button" className="ptf-hud-slot td-gear-new" onClick={() => setEditing({ id: null, initial: null })}>
                    <span className="ptf-hud-slot-art ptf-hud-mystery" aria-hidden="true">+</span>
                    <span className="ptf-hud-slot-name">New character</span>
                  </button>
                ) : null}
              </div>
            </section>
            <div className="td-gear-categories">
              {SLOTS.map((s) => (
                <section key={s.key} aria-label={`${s.title} gear`}>
                  <h2 className="ptf-hud-label">{s.title}</h2>
                  <div className="ptf-hud-slots td-gear-slots">
                    {profile.cosmetics.filter((c) => c.slot === s.key).map((c) => {
                      const wearing = profile.equipped[c.slot] === c.key && c.unlocked;
                      return (
                        <button key={c.key} type="button"
                          className={`ptf-hud-slot td-gear-item${c.unlocked ? "" : " is-locked-gear"}${selectedCosmetic?.key === c.key ? " is-selected" : ""}`}
                          aria-label={`${c.name}${wearing ? ", equipped" : c.unlocked ? "" : ", locked"}`}
                          aria-pressed={selectedCosmetic?.key === c.key} onClick={() => setSelectedCosmeticKey(c.key)}>
                          <span className="ptf-hud-slot-art"><PixelSprite name={c.sprite} px={4} /></span>
                          {wearing ? <span className="ptf-hud-on">On</span> : null}
                          <span className="ptf-hud-slot-name">{c.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
            {selectedCosmetic ? (
              <div className="ptf-hud-detail td-gear-detail" aria-live="polite">
                <span className="td-gear-detail-icon"><PixelSprite name={selectedCosmetic.sprite} px={5} /></span>
                <div className="ptf-hud-detail-text">
                  <b>{selectedCosmetic.name}</b>
                  <p>{selectedCosmetic.description}</p>
                  {!selectedCosmetic.unlocked ? (
                    <>
                      <p className="td-gear-goal">{selectedCosmetic.goal} &middot; {Math.min(selectedCosmetic.progress, selectedCosmetic.need)} / {selectedCosmetic.need}</p>
                      <progress className="td-gear-progress" max={Math.max(1, selectedCosmetic.need)}
                        value={Math.min(selectedCosmetic.progress, selectedCosmetic.need)} aria-label={`${selectedCosmetic.name} unlock progress`} />
                    </>
                  ) : null}
                </div>
                {selectedCosmetic.unlocked ? (
                  <button type="button" className={`ptf-btn${selectedIsWorn ? " ptf-btn--ghost" : ""}`}
                    onClick={() => void wear(selectedCosmetic, !selectedIsWorn)}>{selectedIsWorn ? "Take off" : "Wear"}</button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {removing ? (
        <ConfirmModal
          title={`Delete ${removing.name}?`}
          message="The drawing is gone for good. Your cosmetics stay, and you play as Kojo until you pick someone else."
          confirmLabel="Delete"
          danger
          busy={busy}
          busyLabel="Deleting"
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}
