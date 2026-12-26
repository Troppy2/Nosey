import { useState } from "react";

import { solutionFor } from "../data/systemDesign/solutions";
import { ChevronRightIcon } from "../icons";
import "../styles/components/sd-design.css";

/**
 * A worked solution to watch once the design has been graded. Renders nothing for
 * a question without one, and loads YouTube only when opened.
 */
export function SdSolutionVideo({ questionId }: { questionId: string | null | undefined }) {
  const [open, setOpen] = useState(false);
  const solution = solutionFor(questionId);
  if (!solution) return null;
  return (
    <details className="sd-design-reference" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ChevronRightIcon size={16} />
        {solution.match === "same" ? "Watch a solution" : "Watch a related video"}
      </summary>
      {open ? (
        <>
          <p className="small muted sd-solution-title">{solution.title}, by Hello Interview</p>
          <div className="sd-video">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${solution.youtubeId}`}
              title={solution.title}
              allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture"
              allowFullScreen
            />
          </div>
        </>
      ) : null}
    </details>
  );
}
