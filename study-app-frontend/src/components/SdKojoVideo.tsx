import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { loadSdVideo } from "../data/sdVideos";
import type { SdVideo } from "../data/sdVideos/types";
import { recordWalkthroughAudio } from "../lib/api";
import { useMobileShell } from "../lib/useMobileShell";
import { buildSdTimeline } from "../lib/walkthroughTimeline";
import { LoadingShell, VideoPlayer, useDialogFocus, usePopOutHost, type Builder, type Recorder } from "./KojoWalkthrough";

/** Kojo explains a System Design question: how to approach it and what to say. */
export default function SdKojoVideo({ questionId, question, onClose }: { questionId: string; question?: string; onClose: () => void }) {
  const [video, setVideo] = useState<SdVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { host, pip, popOut, popIn } = usePopOutHost(video?.title ?? "System Design");
  // A phone has no room for the question beside the board, and the page behind shows it.
  const showQuestion = !useMobileShell() && Boolean(question);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, host, pip, onClose, video);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    loadSdVideo(questionId)
      .then((loaded) => !cancelled && setVideo(loaded))
      .catch(() => !cancelled && setError("The video couldn't load. Check your connection and try again."));
    return () => {
      cancelled = true;
    };
  }, [questionId, attempt]);

  const build = useCallback<Builder>((spoken) => buildSdTimeline(video as SdVideo, spoken), [video]);
  // The "sd-" prefix keeps these recordings apart from the KojoCode problems.
  const record = useCallback<Recorder>((voice, lines) => recordWalkthroughAudio(`sd-${questionId}`, voice, lines), [questionId]);

  return createPortal(
    <div
      ref={dialogRef}
      className={`walk-overlay walk-overlay--lecture${pip ? " walk-overlay--pip" : ""}`}
      role="dialog"
      aria-modal={!pip}
      aria-label={`Kojo explains: ${video?.title ?? "System Design"}`}
    >
      {video ? (
        <VideoPlayer
          audioKey={`sd:${questionId}`}
          kicker="Kojo explains"
          title={video.title}
          build={build}
          record={record}
          statement={showQuestion ? <p>{question}</p> : undefined}
          onClose={onClose}
          popped={!!pip}
          onPopOut={popOut}
          onPopIn={popIn}
        />
      ) : (
        <LoadingShell error={error} copy={{ title: "Loading the video" }} onRetry={() => setAttempt((n) => n + 1)} onClose={onClose} />
      )}
    </div>,
    host,
  );
}
