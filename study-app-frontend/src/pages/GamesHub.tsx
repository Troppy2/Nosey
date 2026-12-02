import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeftIcon } from "../icons";
import { Skeleton } from "../components/Skeletons";
import { PixelSprite } from "../components/trails/rpg/PixelSprite";
import { fetchFolders } from "../lib/api";
import { useSettings } from "../lib/useSettings";
import type { Folder } from "../lib/types";
import "../styles/components/tower-defense.css";

const MIN_CARDS = 4;

// Game modes for one class folder: one tile per game. Tower defense is the first.
export default function GamesHub() {
  const { folderId } = useParams();
  const id = folderId ? Number(folderId) : null;
  const { betaMode } = useSettings();
  const [folder, setFolder] = useState<Folder | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchFolders()
      .then((all) => setFolder(all.find((f) => f.id === id) ?? null))
      .catch(() => setFolder(null))
      .finally(() => setLoading(false));
  }, [id]);

  if (id == null) return <Navigate to="/flashcards" replace />;
  if (!betaMode) return <Navigate to={`/flashcards/${id}`} replace />;

  const cards = folder?.flashcard_count ?? 0;
  const ready = loading || cards >= MIN_CARDS;

  const art = (
    <div className="td-tile-art" aria-hidden="true">
      <PixelSprite name="td-post" px={3} />
      <PixelSprite name="off-by-one" px={3} />
      <PixelSprite name="td-bowl" px={3} />
    </div>
  );
  const body = (
    <div className="td-tile-body">
      <b>Tower defense</b>
      <p>Answer cards for coins. Build towers. Keep the monsters out of Kojo's food.</p>
      <small>{ready ? "Play" : `Needs ${MIN_CARDS} cards, this class has ${cards}`}</small>
    </div>
  );

  return (
    <div className="page page-narrow td-hub">
      <header className="page-header mode-header">
        <Link className="flash-back-btn" to={`/flashcards/${id}`} aria-label="Back to modes" title="Back to modes">
          <ArrowLeftIcon size={18} />
        </Link>
        {loading ? (
          <div className="mode-header-loading" role="status" aria-label="Loading this class">
            <Skeleton width="90px" height="0.7rem" />
            <Skeleton width="220px" height="1.5rem" />
          </div>
        ) : (
          <div>
            <span className="eyebrow">{folder?.name ?? "Class folder"}</span>
            <h1>Game modes</h1>
            <p className="muted">Play with your flashcards.</p>
          </div>
        )}
      </header>
      <section className="td-tiles ptf">
        {ready ? (
          <Link className="td-tile" to={`/flashcards/${id}/games/tower-defense`}>{art}{body}</Link>
        ) : (
          <div className="td-tile is-disabled" aria-disabled="true">{art}{body}</div>
        )}
      </section>
    </div>
  );
}
