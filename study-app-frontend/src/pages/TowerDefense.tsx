import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, CheckIcon } from "../icons";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { MarkdownContent } from "../components/MarkdownContent";
import { PixelSprite, type SpriteLayer } from "../components/trails/rpg/PixelSprite";
import { PixelDots, PixelLoading } from "../components/trails/rpg/PixelLoading";
import { TDGame, type RunSummary } from "../components/towerDefense/TDGame";
import { TDBoardMap } from "../components/towerDefense/TDBoardMap";
import {
  fetchFlashcards,
  fetchFolders,
  fetchTDFolderRuns,
  fetchTDProfile,
  recordFlashcardAttempt,
  saveTDRun,
  scopeKey,
} from "../lib/api";
import { cardPreview, deckCards, isStruggling, isUnseen, type DeckId } from "../lib/flashcardDecks";
import { toast } from "../lib/toast";
import { useMobileShell } from "../lib/useMobileShell";
import { useSettings } from "../lib/useSettings";
import { BOARDS } from "../lib/towerDefense/boards";
import { reviewWaveEstimate, TOWER_BY_KEY, type TowerKey } from "../lib/towerDefense/catalog";
import { KOJO_PINS, dressedLayers, registerDrawnSprite, type Piece } from "../lib/towerDefense/dress";
import { loadoutFrom } from "../lib/towerDefense/engine";
import type { QCard } from "../lib/towerDefense/questions";
import type { Flashcard, Folder, TDBoardKey, TDCosmetic, TDFolderSummary, TDProfile, TDRunSaved } from "../lib/types";
import "../styles/components/tower-defense.css";

const MIN_CARDS = 4;

type Phase = "loading" | "error" | "setup" | "playing" | "results";

const DECKS: { id: DeckId; title: string; blurb: string }[] = [
  { id: "struggling", title: "Cards you keep missing", blurb: "Attempted twice or more, right less than half the time." },
  { id: "unseen", title: "Cards you have not tried", blurb: "Never attempted in any mode." },
  { id: "all", title: "The whole class", blurb: "Every card in this folder." },
  { id: "custom", title: "Pick them yourself", blurb: "Choose exactly which cards come up." },
];

function newRunId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Who you play as, dressed in what you have on, and the powers that brings. */
function usePlayer(profile: TDProfile | null) {
  return useMemo(() => {
    const worn: TDCosmetic[] = [];
    if (profile) {
      for (const slot of ["head", "neck", "paw"] as const) {
        const key = profile.equipped[slot];
        const item = profile.cosmetics.find((c) => c.key === key && c.unlocked);
        if (item) worn.push(item);
      }
    }
    const pieces: Piece[] = worn.map((c) => ({ sprite: c.sprite, slot: c.slot }));
    const drawn = profile?.characters.find((c) => c.id === profile.character_id) ?? null;
    const layers: SpriteLayer[] = drawn
      ? dressedLayers(registerDrawnSprite(drawn.id, drawn.pixels), drawn.pins, pieces)
      : dressedLayers("kojo", KOJO_PINS, pieces);
    return { layers, name: drawn?.name ?? "Kojo", worn, loadout: loadoutFrom(worn.map((c) => c.effect)) };
  }, [profile]);
}

export default function TowerDefense() {
  const { folderId } = useParams();
  const id = folderId ? Number(folderId) : null;
  const { betaMode } = useSettings();
  const phone = useMobileShell();

  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [folder, setFolder] = useState<Folder | null>(null);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [profile, setProfile] = useState<TDProfile | null>(null);
  const [summary, setSummary] = useState<TDFolderSummary | null>(null);
  const [deckId, setDeckId] = useState<DeckId>("all");
  const [customIds, setCustomIds] = useState<Set<number>>(new Set());
  const boardKeyStore = scopeKey("nosey_td_board");
  const [boardKey, setBoardKey] = useState<TDBoardKey>(() => {
    try {
      const saved = localStorage.getItem(boardKeyStore);
      return saved === "a" || saved === "c" ? saved : "b";
    } catch {
      return "b";
    }
  });
  const [deck, setDeck] = useState<QCard[]>([]);
  const [runKey, setRunKey] = useState(0);
  const [result, setResult] = useState<RunSummary | null>(null);
  const [saved, setSaved] = useState<TDRunSaved | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (id == null) return;
    setPhase("loading");
    setError(null);
    try {
      const [folders, flashcards, prof, runs] = await Promise.all([
        fetchFolders(),
        fetchFlashcards(id),
        fetchTDProfile(),
        fetchTDFolderRuns(id),
      ]);
      setFolder(folders.find((f) => f.id === id) ?? null);
      setCards(flashcards);
      setProfile(prof);
      setSummary(runs);
      if (flashcards.filter(isStruggling).length >= MIN_CARDS) setDeckId("struggling");
      setPhase("setup");
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "Could not load this game.");
      setPhase("error");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const player = usePlayer(profile);
  const board = profile?.boards.find((b) => b.key === boardKey && b.unlocked) ?? profile?.boards.find((b) => b.key === "b");
  const towersUnlocked = (board?.towers_unlocked ?? ["post", "yarn", "jug"]) as TowerKey[];
  const chosen = useMemo(() => deckCards(deckId, cards, customIds), [deckId, cards, customIds]);

  const start = () => {
    setDeck(chosen.map((c) => ({ id: c.id, front: c.front, back: c.back })));
    setResult(null);
    setSaved(null);
    setRunKey((k) => k + 1);
    setPhase("playing");
  };

  const onAttempt = useCallback(
    (cardId: number, right: boolean, ms: number) => {
      if (id != null) void recordFlashcardAttempt(id, cardId, right, ms).catch(() => {});
    },
    [id],
  );

  const onFinish = useCallback(
    (run: RunSummary) => {
      setResult(run);
      setPhase("results");
      if (!run.save || id == null || !board) return;
      setSaving(true);
      saveTDRun(id, {
        client_run_id: newRunId(),
        board: board.key,
        result: run.result,
        reviewed: run.reviewed,
        waves_cleared: run.wavesCleared,
        review_waves: run.reviewWaves,
        cards_answered: run.answered,
        right: run.right,
        best_streak: run.bestStreak,
        clean_streak: run.cleanStreak,
        score: run.score,
        duration_ms: run.durationMs,
        missed_card_ids: run.missedIds,
      })
        .then((res) => {
          setSaved(res);
          return Promise.all([fetchTDProfile(), fetchTDFolderRuns(id)]).then(([p, s]) => {
            setProfile(p);
            setSummary(s);
          });
        })
        .catch((exc) => toast.error("Could not save this game", exc instanceof Error ? exc.message : undefined))
        .finally(() => setSaving(false));
    },
    [id, board],
  );

  if (id == null) return <Navigate to="/flashcards" replace />;
  if (!betaMode) return <Navigate to={`/flashcards/${id}`} replace />;

  const back = `/flashcards/${id}/games`;

  if (phone) {
    return (
      <div className="page page-narrow">
        <div className="td-phone ptf">
          <PixelSprite name={["td-yarn"]} px={4} />
          <h1>Play on a bigger screen</h1>
          <p className="muted">Tower defense needs room for the board and your cards side by side. Open it on a laptop or desktop.</p>
          <Link to={back}><Button variant="secondary">Back to games</Button></Link>
        </div>
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <div className="page td-page ptf">
        <PixelLoading label="Setting up the board" />
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="page page-narrow">
        <EmptyState
          icon={<PixelSprite name="td-bowl-empty" px={3} />}
          title="Could not start tower defense"
          body={error ?? "Something went wrong."}
          action={<Button onClick={() => void load()}>Try again</Button>}
        />
      </div>
    );
  }

  if (cards.length < MIN_CARDS) {
    return (
      <div className="page page-narrow">
        <EmptyState
          icon={<PixelSprite name="td-bowl-empty" px={3} />}
          title="Not enough cards yet"
          body={`Tower defense needs at least ${MIN_CARDS} flashcards in this class. Add or make some, then come back.`}
          action={<Link to={back}><Button>Back to games</Button></Link>}
        />
      </div>
    );
  }

  if (phase === "playing" && board) {
    return (
      <div className="td-page td-page--game">
        <TDGame
          key={runKey}
          cards={deck}
          board={BOARDS[board.key]}
          towersUnlocked={towersUnlocked}
          loadout={player.loadout}
          player={player.layers}
          playerName={player.name}
          onAttempt={onAttempt}
          onFinish={onFinish}
        />
      </div>
    );
  }

  if (phase === "results" && result) {
    return (
      <Results
        folderId={id}
        back={back}
        result={result}
        saved={saved}
        saving={saving}
        cards={cards}
        profile={profile}
        player={player.layers}
        onAgain={(next) => {
          if (next) {
            setBoardKey(next);
            try { localStorage.setItem(boardKeyStore, next); } catch { /* private mode */ }
          }
          setPhase("setup");
        }}
      />
    );
  }

  // ── Setup ───────────────────────────────────────────────────────────────────
  const canStart = chosen.length >= MIN_CARDS && !!board;
  const bestHere = summary?.best_wave[board?.key ?? "b"] ?? 0;
  const topWave = Math.max(0, ...(profile?.boards ?? []).map((b) => b.best_wave));
  return (
    <div className="page td-page td-setup ptf">
      <div className="td-setup-head">
        <Link className="flash-back-btn" to={back} aria-label="Back to games" title="Back to games">
          <ArrowLeftIcon size={18} />
        </Link>
        <p className="td-setup-folder">{folder?.name ?? "Tower defense"}</p>
      </div>
      <h1 className="td-setup-title">Tower defense</h1>

      <div className="td-setup-grid">
        <section className="td-setup-main">
          <h2 className="td-h2">Which cards?</h2>
          <div className="td-decks">
            {DECKS.map((d) => {
              const count =
                d.id === "struggling" ? cards.filter(isStruggling).length
                : d.id === "unseen" ? cards.filter(isUnseen).length
                : d.id === "all" ? cards.length
                : customIds.size;
              const tooFew = d.id !== "custom" && count < MIN_CARDS;
              return (
                <button key={d.id} type="button" className={`td-deck${deckId === d.id ? " is-on" : ""}`} disabled={tooFew}
                  aria-pressed={deckId === d.id} onClick={() => setDeckId(d.id)}>
                  <b>{d.title}</b>
                  <span>{d.blurb}</span>
                  <small>{tooFew ? `Needs ${MIN_CARDS} cards` : d.id === "custom" && count === 0 ? "Choose cards" : `${count} cards`}</small>
                </button>
              );
            })}
          </div>
          {deckId === "custom" ? (
            <div className="td-picker">
              <div className="td-picker-head">
                <span>{customIds.size} of {cards.length} chosen{customIds.size < MIN_CARDS ? `, pick at least ${MIN_CARDS}` : ""}</span>
                <span className="td-picker-acts">
                  <button type="button" onClick={() => setCustomIds(new Set(cards.map((c) => c.id)))}>Select all</button>
                  <button type="button" onClick={() => setCustomIds(new Set())}>Clear</button>
                </span>
              </div>
              <ul>
                {cards.map((card) => {
                  const on = customIds.has(card.id);
                  return (
                    <li key={card.id}>
                      <button type="button" className={`td-pick${on ? " is-on" : ""}`} aria-pressed={on}
                        onClick={() => setCustomIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(card.id)) next.delete(card.id);
                          else next.add(card.id);
                          return next;
                        })}>
                        <span className="td-pick-box">{on ? <CheckIcon size={13} /> : null}</span>
                        <span>{cardPreview(card.front)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <h2 className="td-h2">Board</h2>
          <div className="td-boards">
            {(profile?.boards ?? []).map((b) => (
              <button key={b.key} type="button" className={`td-board-pick${board?.key === b.key ? " is-on" : ""}`}
                disabled={!b.unlocked} aria-pressed={board?.key === b.key}
                onClick={() => {
                  setBoardKey(b.key);
                  try { localStorage.setItem(boardKeyStore, b.key); } catch { /* private mode */ }
                }}>
                <TDBoardMap board={BOARDS[b.key]} locked={!b.unlocked} />
                <b>{b.name}</b>
                <span>{BOARD_BLURB[b.key]}</span>
                <small>
                  {b.unlocked
                    ? b.best_wave ? `Best wave ${b.best_wave}` : "Not played yet"
                    : `Opens at wave ${b.unlock_wave} on any board. Your best: ${topWave}`}
                </small>
              </button>
            ))}
          </div>
        </section>

        <aside className="td-setup-side ptf-box">
          <div className="td-playing-as">
            <span className="ptf-bob"><PixelSprite name={player.layers} px={4} flip label={player.name} /></span>
            <div>
              <small>Playing as</small>
              <b>{player.name}</b>
            </div>
          </div>
          {player.worn.length ? (
            <ul className="td-powers">
              {player.worn.map((c) => (
                <li key={c.key}><PixelSprite name={c.sprite} px={3} /><span><b>{c.name}</b> {c.description}</span></li>
              ))}
            </ul>
          ) : (
            <p className="td-side-note">Earn cosmetics in tower defense to give {player.name} powers here.</p>
          )}
          <div className="td-side-towers">
            {TOWER_ORDER.map((key) => (
              <span key={key} className={towersUnlocked.includes(key) ? "" : "is-locked"} title={TOWER_BY_KEY[key].name}>
                <PixelSprite name={TOWER_BY_KEY[key].sprite} px={2} />
              </span>
            ))}
          </div>
          <button type="button" className="ptf-btn td-start" disabled={!canStart} onClick={start}>Start</button>
          <p className="td-side-meta">
            About <span className="ptf-num">{reviewWaveEstimate(chosen.length)}</span> review waves
            {bestHere ? <> &middot; Best wave here <span className="ptf-num">{bestHere}</span></> : null}
            {profile ? <> &middot; XP today <span className="ptf-num">{profile.xp_today} / {profile.xp_cap}</span></> : null}
          </p>
        </aside>
      </div>
    </div>
  );
}

const TOWER_ORDER: TowerKey[] = ["post", "yarn", "jug", "laser", "catapult", "catnip"];

const BOARD_BLURB: Record<TDBoardKey, string> = {
  b: "Stone plots on the bends of one winding road.",
  a: "Build on any patch of grass.",
  c: "Two roads that meet before the bowl.",
};

function Results({
  folderId,
  back,
  result,
  saved,
  saving,
  cards,
  profile,
  player,
  onAgain,
}: {
  folderId: number;
  back: string;
  result: RunSummary;
  saved: TDRunSaved | null;
  saving: boolean;
  cards: Flashcard[];
  profile: TDProfile | null;
  player: SpriteLayer[];
  /** Back to setup; with a board key, that board is picked. */
  onAgain: (board?: TDBoardKey) => void;
}) {
  const missed = cards.filter((c) => result.missedIds.includes(c.id));
  const accuracy = result.answered ? Math.round((result.right / result.answered) * 100) : 0;
  const level = profile?.level;
  const title = result.result === "lost" ? "The food is gone" : result.reviewed ? "Deck reviewed" : "Game over";
  const towerName = (k: string) => TOWER_BY_KEY[k as TowerKey]?.name ?? k;
  const cosmeticName = (k: string) => profile?.cosmetics.find((c) => c.key === k)?.name ?? k;
  const boardName = (k: string) => BOARDS[k as TDBoardKey]?.name ?? k;
  const unlocks = saved
    ? [
        ...saved.new_towers.map((t) => `${towerName(t.tower)} unlocked`),
        ...saved.new_boards.map((b) => `${boardName(b)} board unlocked`),
        ...saved.new_cosmetics.map((c) => `${cosmeticName(c)} earned`),
      ]
    : [];

  return (
    <div className="page page-narrow td-page td-results ptf">
      <div className="ptf-box td-results-box">
        <div className="td-results-head">
          <PixelSprite name={result.result === "lost" ? "td-bowl-empty" : player} px={4} flip={result.result !== "lost"} />
          <div>
            <h1>{title}</h1>
            <p className="muted">
              {result.result === "lost"
                ? "The monsters got to the bowl. Cleared waves still pay XP."
                : result.save ? "Your waves are saved." : "Nothing was saved: no wave was cleared."}
            </p>
          </div>
        </div>
        <dl className="td-stats">
          <div><dt>Waves cleared</dt><dd className="ptf-num">{result.wavesCleared}</dd></div>
          <div><dt>Right</dt><dd className="ptf-num">{accuracy}%</dd></div>
          <div><dt>Best streak</dt><dd className="ptf-num">{result.bestStreak}</dd></div>
          <div><dt>Score</dt><dd className="ptf-num">{result.score}</dd></div>
        </dl>
        {result.save ? (
          saving ? (
            <p className="td-saving">Saving<PixelDots /></p>
          ) : saved ? (
            <div className="td-xp">
              <div className="td-xp-row">
                <span>+<span className="ptf-num">{saved.rewards.xp}</span> XP{saved.rewards.xp === 0 && saved.xp_today >= saved.xp_cap ? " (daily XP reached)" : ""}</span>
                {level ? <span className="ptf-num">Level {level.level} &middot; {level.xp - level.level_start_xp} / {level.next_level_xp - level.level_start_xp}</span> : null}
              </div>
              {level ? (
                <div className="ptf-xpbar"><b style={{ width: `${Math.round(((level.xp - level.level_start_xp) / Math.max(1, level.next_level_xp - level.level_start_xp)) * 100)}%` }} /><span /></div>
              ) : null}
              {saved.new_best ? <p className="td-good">New best on this board: wave <span className="ptf-num">{saved.best_wave}</span></p> : null}
              {unlocks.length ? (
                <ul className="td-unlocks">{unlocks.map((u) => <li key={u}>{u}</li>)}</ul>
              ) : null}
            </div>
          ) : null
        ) : null}
        <div className="td-results-acts">
          {(saved?.new_boards ?? []).map((k) => (
            <button key={k} type="button" className="ptf-btn" onClick={() => onAgain(k)}>Try {boardName(k)}</button>
          ))}
          <button type="button" className={saved?.new_boards.length ? "ptf-btn ptf-btn--ghost" : "ptf-btn"} onClick={() => onAgain()}>Play again</button>
          <Link to={back} className="ptf-btn ptf-btn--ghost td-link-btn">Back to games</Link>
        </div>
      </div>

      {missed.length ? (
        <section className="td-missed">
          <div className="td-missed-head">
            <h2>Cards you missed</h2>
            <Link to={`/flashcards/${folderId}/review?cards=${missed.map((c) => c.id).join(",")}`}>
              <Button variant="secondary">Review missed</Button>
            </Link>
          </div>
          <ul>
            {missed.map((c) => (
              <li key={c.id}>
                <div><MarkdownContent content={c.front} /></div>
                <div className="muted"><MarkdownContent content={c.back} /></div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
