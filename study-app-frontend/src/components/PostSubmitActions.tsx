import { CheckIcon } from "../icons";
import { Button } from "./Button";
import "../styles/components/post-submit-actions.css";

export type SelfRating = "easy" | "medium" | "hard" | "brutal";

export const SELF_RATING_OPTIONS: ReadonlyArray<{ key: SelfRating; label: string }> = [
  { key: "easy", label: "Easy" },
  { key: "medium", label: "Just right" },
  { key: "hard", label: "Hard" },
  { key: "brutal", label: "Brutal" },
];

/** What the user can do after a submit, as plain buttons instead of prompts: rate how
    hard it felt (re-ratable, the chosen chip stays pressed) and add it to a 3-pass drill.
    `drill` null hides the drill button. */
export function PostSubmitActions({
  rating,
  onRate,
  showRating,
  drill,
  onAddDrill,
}: {
  rating: SelfRating | null;
  onRate: (rating: SelfRating) => void;
  showRating: boolean;
  drill: "add" | "busy" | "added" | null;
  onAddDrill: () => void;
}) {
  if (!showRating && !drill) return null;
  return (
    <div className="lc-post-actions">
      {showRating ? (
        <div className="lc-post-rate" role="group" aria-labelledby="lc-post-rate-label">
          <span id="lc-post-rate-label" className="lc-post-label">How hard was it?</span>
          <div className="lc-post-chips">
            {SELF_RATING_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`lc-post-chip lc-post-chip--${option.key}`}
                aria-pressed={rating === option.key}
                onClick={() => {
                  if (rating !== option.key) onRate(option.key);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {drill ? (
        <Button
          variant="secondary"
          className="lc-post-drill"
          icon={drill === "added" ? <CheckIcon size={15} /> : undefined}
          disabled={drill !== "add"}
          onClick={onAddDrill}
        >
          {drill === "added" ? "In drills" : drill === "busy" ? "Adding drill" : "Add to 3-pass drill"}
        </Button>
      ) : null}
    </div>
  );
}
