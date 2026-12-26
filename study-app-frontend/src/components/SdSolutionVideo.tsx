import { Suspense, lazy, useState } from "react";

import { hasSdVideo } from "../data/sdVideos";
import { solutionFor } from "../data/systemDesign/solutions";
import { ChevronRightIcon, PlayIcon } from "../icons";
import { Button } from "./Button";
import "../styles/components/sd-design.css";

const SdKojoVideo = lazy(() => import("./SdKojoVideo"));

/**
 * A worked solution to watch once the design has been graded: Hello Interview on
 * YouTube, or Kojo explaining it where they have no match. Renders nothing for a
 * question without either, and loads a video only when opened.
 */
export function SdSolutionVideo({ questionId, question }: { questionId: string | null | undefined; question?: string }) {
  const [open, setOpen] = useState(false);
  const [watching, setWatching] = useState(false);
  const solution = solutionFor(questionId);
  return (
    <>
      {hasSdVideo(questionId) ? (
        <div>
          <Button type="button" variant="secondary" icon={<PlayIcon size={16} />} onClick={() => setWatching(true)}>
            Watch Kojo explain it
          </Button>
          {watching ? (
            <Suspense fallback={null}>
              <SdKojoVideo questionId={questionId} question={question} onClose={() => setWatching(false)} />
            </Suspense>
          ) : null}
        </div>
      ) : null}
      {solution ? (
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
      ) : null}
    </>
  );
}
