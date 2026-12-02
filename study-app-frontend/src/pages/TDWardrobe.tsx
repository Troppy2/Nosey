import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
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
  const id = folderId ? Number(folderId) : null;
  const { betaMode } = useSettings();
  const phone = useMobileShell();
  const [profile, setProfile] = useState<TDProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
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
  const head = (
    <div className="td-setup-head">
      <Link className="flash-back-btn" to={back} aria-label="Back to tower defense" title="Back to tower defense">
        <ArrowLeftIcon size={18} />
      </Link>
      <p className="td-setup-folder">Tower defense</p>
    </div>
  );

  if (editing && !phone) {
    return (
      <div className="page td-page td-wardrobe ptf">
        {head}
        <h1 className="td-setup-title">{editing.id == null ? "New character" : `Edit ${editing.initial?.name ?? "character"}`}</h1>
        <TDCharacterEditor
          initial={editing.initial}
          worn={player.pieces}
          countLabel={countLabel}
          onSave={saveCharacter}
          onCancel={() => setEditing(null)}
        />
      </div>
    );
  }

  const drawn = profile.characters.find((c) => c.id === profile.character_id) ?? null;
  const canAdd = profile.characters.length < profile.max_characters;

  return (
    <div className="page td-page td-wardrobe ptf">
      {head}
      <h1 className="td-setup-title">Wardrobe</h1>

      <section className="td-chars" aria-label="Who you play as">
        <button type="button" className={`td-char${profile.character_id == null ? " is-on" : ""}`}
          aria-pressed={profile.character_id == null} onClick={() => void choose(null)}>
          <PixelSprite name={dressedLayers("kojo", KOJO_PINS, [])} px={3} flip />
          Kojo
        </button>
        {profile.characters.map((c) => (
          <button key={c.id} type="button" className={`td-char${profile.character_id === c.id ? " is-on" : ""}`}
            aria-pressed={profile.character_id === c.id} onClick={() => void choose(c.id)}>
            <PixelSprite name={registerDrawnSprite(c.id, c.pixels)} px={3} flip />
            {c.name}
          </button>
        ))}
        {canAdd && !phone ? (
          <button type="button" className="td-char td-char--add" onClick={() => setEditing({ id: null, initial: null })}>
            New character
          </button>
        ) : null}
      </section>

      <div className="td-wd-grid">
        <aside className="td-equipped ptf-box">
          <span className="ptf-bob"><PixelSprite name={player.layers} px={5} flip label={player.name} /></span>
          <b className="td-equipped-name">{player.name}</b>
          <div className="td-eq-slots">
            {SLOTS.map((s) => {
              const item = player.worn.find((c) => c.slot === s.key);
              return (
                <div key={s.key} className="td-eq-slot">
                  <span className="td-eq-box">{item ? <PixelSprite name={item.sprite} px={5} label={item.name} /> : null}</span>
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

        <div className="td-cosm-list">
          {SLOTS.map((s) => (
            <section key={s.key} aria-label={s.title}>
              <h2 className="td-h2">{s.title}</h2>
              <div className="td-cosm-grid">
                {profile.cosmetics.filter((c) => c.slot === s.key).map((c) => {
                  const wearing = profile.equipped[c.slot] === c.key && c.unlocked;
                  return (
                    <div key={c.key} className={`td-cosm${c.unlocked ? "" : " is-locked"}${wearing ? " is-worn" : ""}`}>
                      <span className="td-cosm-ic"><PixelSprite name={c.sprite} px={6} /></span>
                      <div>
                        <b>{c.name}</b>
                        <p>{c.description}</p>
                        {wearing ? (
                          <button type="button" className="td-cosm-btn" onClick={() => void wear(c, false)}>Take off</button>
                        ) : c.unlocked ? (
                          <button type="button" className="td-cosm-btn" onClick={() => void wear(c, true)}>Wear</button>
                        ) : (
                          <>
                            <small>{c.goal} &middot; {Math.min(c.progress, c.need)} / {c.need}</small>
                            <span className="td-cosm-bar"><i style={{ width: `${Math.min(100, Math.round((c.progress / Math.max(1, c.need)) * 100))}%` }} /></span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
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
