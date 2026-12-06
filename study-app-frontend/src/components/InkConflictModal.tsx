import { useMemo } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button";
import { exportScratchPadPng, parseScratchPadJson } from "./ScratchPad";
import "../styles/components/ink-conflict-modal.css";

// One question whose scratch work differs between this device's unsaved copy
// (lib/inkBackup) and what the account has saved.
export type InkConflict = {
  id: number;
  label: string;
  local: string;
  server: string;
};

type Props = {
  conflict: InkConflict;
  // How many are left including this one, for "1 of 3".
  remaining: number;
  onChoose: (id: number, keep: "local" | "server") => void;
};

function preview(raw: string): string | null {
  const png = exportScratchPadPng(parseScratchPadJson(raw), { faithful: true });
  return png ? `data:image/png;base64,${png}` : null;
}

// Shown one conflict at a time. No Escape or backdrop close: either choice is
// safe, but closing without one would leave the pad on an arbitrary copy.
export function InkConflictModal({ conflict, remaining, onChoose }: Props) {
  const local = useMemo(() => preview(conflict.local), [conflict.local]);
  const server = useMemo(() => preview(conflict.server), [conflict.server]);

  return createPortal(
    <div className="modal-backdrop">
      <div className="modal-card ink-conflict-modal" role="dialog" aria-modal="true" aria-label="Pick your scratch work">
        <h2>Which scratch work should we keep?</h2>
        <p className="muted">
          {conflict.label} has two versions. Pick the one to keep, the other is removed.
          {remaining > 1 ? ` (${remaining} to check)` : null}
        </p>
        <div className="ink-conflict-options">
          {(
            [
              ["local", "On this device", local],
              ["server", "Saved to your account", server],
            ] as const
          ).map(([keep, title, src]) => (
            <div key={keep} className="ink-conflict-option">
              <span className="ink-conflict-title">{title}</span>
              <div className="ink-conflict-preview">
                {src ? <img src={src} alt={`${title} scratch work`} /> : <span className="muted small">Empty page</span>}
              </div>
              <Button variant={keep === "local" ? "primary" : "secondary"} onClick={() => onChoose(conflict.id, keep)}>
                Keep this one
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
