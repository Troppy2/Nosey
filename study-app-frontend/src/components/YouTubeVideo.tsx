import { useEffect, useRef, useState } from "react";

import { loadVideoSpot, useKeepVideoSpot } from "../lib/videoSpot";

const PLAYER_ORIGIN = "https://www.youtube-nocookie.com";
const PLAYING = 1;
const ENDED = 0;
/** The player only answers once its own script is up, so ask until it does. */
const ASK_EVERY_MS = 500;
const MAX_ASKS = 40;

/** A YouTube video that picks up where the user stopped. The parent sizes the frame. */
export function YouTubeVideo({ videoId, title }: { videoId: string; title: string }) {
  return <Player key={videoId} videoId={videoId} title={title} />;
}

function Player({ videoId, title }: { videoId: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const video = `yt:${videoId}`;
  // Fixed for the life of the frame: a new src would reload the video mid-play.
  const [start] = useState(() => Math.floor(loadVideoSpot(video)));
  const spot = useRef<{ seconds: number; duration?: number } | null>(null);
  useKeepVideoSpot(video, () => spot.current);

  // YouTube's player reports its time by message to any page that asks. Reading those
  // directly avoids loading YouTube's own script into Nosey. If it ever stops
  // answering, the video still plays and simply starts from the top.
  useEffect(() => {
    const player = frame.current;
    let ask = 0;
    let state: number | undefined;
    let duration: number | undefined;
    // Before the video plays (and during an ad) the player can report 0, which would
    // wipe the saved spot. Nothing counts until playback has reached the start point.
    let started = false;
    const startAsking = () => {
      let asks = 0;
      window.clearInterval(ask);
      ask = window.setInterval(() => {
        if (++asks > MAX_ASKS) return window.clearInterval(ask);
        player?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: video, channel: "widget" }), PLAYER_ORIGIN);
      }, ASK_EVERY_MS);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== PLAYER_ORIGIN || event.source !== player?.contentWindow) return;
      let info: { currentTime?: unknown; duration?: unknown; playerState?: unknown } | null | undefined;
      try {
        info = (JSON.parse(String(event.data)) as { info?: typeof info } | null)?.info;
      } catch {
        return;
      }
      window.clearInterval(ask);
      if (!info || typeof info !== "object") return;
      if (typeof info.playerState === "number") state = info.playerState;
      if (typeof info.duration === "number" && info.duration > 0) duration = info.duration;
      if (typeof info.currentTime !== "number") return;
      if (!started && state === PLAYING && info.currentTime >= start - 2) started = true;
      if (started) spot.current = { seconds: state === ENDED ? 0 : info.currentTime, duration };
    };
    player?.addEventListener("load", startAsking);
    window.addEventListener("message", onMessage);
    return () => {
      window.clearInterval(ask);
      player?.removeEventListener("load", startAsking);
      window.removeEventListener("message", onMessage);
    };
  }, [video, start]);

  const params = new URLSearchParams({ enablejsapi: "1", origin: window.location.origin });
  if (start > 0) params.set("start", String(start));
  return (
    <iframe
      ref={frame}
      src={`${PLAYER_ORIGIN}/embed/${encodeURIComponent(videoId)}?${params}`}
      title={title}
      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
    />
  );
}
