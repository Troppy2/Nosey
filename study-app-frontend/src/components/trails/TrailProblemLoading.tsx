import { useEffect, useState } from "react";
import { ChevronLeftIcon } from "../../icons";
import type { TrailRun } from "../../lib/trailEditor";
import { PixelLoading } from "./rpg/PixelLoading";

const SLOW_AFTER_MS = 6000;
const LABEL: Record<TrailRun["kind"], string> = {
  fight: "Kojo is walking to the fight",
  gate: "Opening your gate problem",
  redo: "Opening your redo",
  step: "Opening your problem",
};

/** Between a trail page and the editor: what is loading, and a way back. */
export function TrailProblemLoading({ kind, onBack }: { kind: TrailRun["kind"]; onBack: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className="page pt-problem-loading">
      <button type="button" className="lc-back-btn" onClick={onBack}>
        <ChevronLeftIcon size={16} /> {kind === "gate" ? "Gate" : "Trail"}
      </button>
      <div className="ptf ptf-box pt-problem-loading-box">
        <PixelLoading label={LABEL[kind]} />
        <p className="pt-problem-loading-note">
          {slow ? "Still loading. The editor opens by itself." : "The editor opens next. The clock starts when the problem is on screen."}
        </p>
      </div>
    </div>
  );
}
