import { useEffect, useState } from "react";

import "../styles/components/kc-loader.css";

/**
 * KojoCode's loading animations, one per kind of wait:
 * tests (cases being run), review (Kojo reading code), write (a problem being
 * written), curve (complexity being checked).
 */
export type KcLoaderKind = "tests" | "review" | "write" | "curve";

/** The animation on its own, small enough for a button's icon slot. */
export function KcGlyph({ kind }: { kind: KcLoaderKind }) {
  return (
    <span className={`kc-glyph kc-glyph--${kind}`} aria-hidden="true">
      {kind === "curve" ? (
        <svg viewBox="0 0 24 24">
          <path d="M3 3v18h18" />
          <path className="kc-curve" d="M4 20C11 19 17 14 20 4" pathLength={1} />
        </svg>
      ) : (
        <>
          <i />
          <i />
          <i />
          <i />
        </>
      )}
    </span>
  );
}

/** A panel wait: the animation, what is happening, and an optional note. */
export function KcLoader({
  kind,
  title,
  note,
  slowNote,
  slowAfterMs = 18000,
}: {
  kind: KcLoaderKind;
  title: string;
  note?: string;
  /** Replaces `note` once the wait passes `slowAfterMs`. */
  slowNote?: string;
  slowAfterMs?: number;
}) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!slowNote) return;
    const timer = window.setTimeout(() => setSlow(true), slowAfterMs);
    return () => window.clearTimeout(timer);
  }, [slowNote, slowAfterMs]);

  const line = slow ? slowNote : note;
  return (
    <div className="kc-loader" role="status">
      <KcGlyph kind={kind} />
      <strong>{title}</strong>
      {line ? <span>{line}</span> : null}
    </div>
  );
}
