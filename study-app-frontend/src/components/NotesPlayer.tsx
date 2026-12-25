import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { RetryIcon, SpeakerIcon } from "../icons";
import { cancelNarration, NARRATION_VOICE, prefetchNarration, speakNarration } from "../lib/narration";
import { scopeKey } from "../lib/api";
import { maxRateForVoice, useNarrationVoice } from "../lib/useNarrationVoice";
import "../styles/components/notes-voice.css";
import { useMobileShell } from "../lib/useMobileShell";
import { easeChunkProgress, formatClock, formatRate } from "../pages/LearningModuleLesson";
import { chunkBlocksForSpeech } from "../lib/notesSpeech";
import { prefersReducedMotion } from "../lib/motion";

const RATE_MIN = 0.5;
const RATE_MAX = 3;
const RATE_STEP = 0.05;
const RATE_KEY = "nosey_lm_rate";
const SEEK_KEYS = new Set(["Home", "End", "PageUp", "PageDown"]);

function savedRate(): number {
  try {
    const saved = Number(localStorage.getItem(scopeKey(RATE_KEY)));
    return saved >= RATE_MIN && saved <= RATE_MAX ? saved : 1;
  } catch {
    return 1;
  }
}

export type SpokenBlock = { index: number; playing: boolean };

/**
 * The learning module's docked player (play, seek, clock, restart, speed) for
 * one markdown article. `hideAfterId` names the element that follows the
 * article: once it is on screen the dock tucks away, unless audio is playing.
 *
 * `blocks` are the article's paragraphs as rendered. `onBlockChange` says which
 * one is being read (null before the first play and after the end), and the
 * element with id `blockIdPrefix` + index is kept in view while it plays.
 */
export function NotesPlayer({
  blocks,
  blockIdPrefix,
  onBlockChange,
  hideAfterId,
}: {
  blocks: string[];
  blockIdPrefix: string;
  onBlockChange: (block: SpokenBlock | null) => void;
  hideAfterId: string;
}) {
  const spoken = useMemo(() => chunkBlocksForSpeech(blocks), [blocks]);
  const chunks = useMemo(() => spoken.map((chunk) => chunk.text), [spoken]);
  const wordsBefore = useMemo(() => {
    const totals = [0];
    for (const chunk of chunks) totals.push(totals[totals.length - 1] + chunk.split(/\s+/).filter(Boolean).length);
    return totals;
  }, [chunks]);
  const isMobileShell = useMobileShell();

  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [frac, setFrac] = useState(0);
  const [dragPos, setDragPos] = useState<number | null>(null);
  const [rate, setRate] = useState(savedRate);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voiceBoxRef = useRef<HTMLDivElement | null>(null);
  const { supported: deviceVoices, options: voiceOptions, voiceURI, voice, voiceRef, select: saveVoice } = useNarrationVoice();
  const rateMax = maxRateForVoice(voice);
  const [pastArticle, setPastArticle] = useState(false);
  const speedRef = useRef<HTMLDivElement | null>(null);
  const rateRef = useRef(rate);
  // Each start or stop bumps this so a clip that ends late does nothing.
  const sessionRef = useRef(0);

  const stop = useCallback(() => {
    sessionRef.current += 1;
    cancelNarration();
    setPlaying(false);
  }, []);

  useEffect(() => stop, [stop]);

  const blockIndex = playing || pos > 0 ? spoken[pos]?.blockIndex : undefined;
  useEffect(() => {
    onBlockChange(blockIndex === undefined ? null : { index: blockIndex, playing });
  }, [blockIndex, playing, onBlockChange]);

  // Follow the reading, but only move the page when the paragraph is not
  // already comfortably on screen.
  useEffect(() => {
    if (!playing || blockIndex === undefined) return;
    const el = document.getElementById(blockIdPrefix + blockIndex);
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top >= 80 && bottom <= window.innerHeight - 100) return;
    const tall = bottom - top > window.innerHeight * 0.6;
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: tall ? "start" : "center" });
  }, [blockIndex, playing, blockIdPrefix]);

  const playFrom = useCallback(
    (start: number) => {
      sessionRef.current += 1;
      const session = sessionRef.current;
      setPlaying(true);
      const speak = (index: number) => {
        if (sessionRef.current !== session) return;
        const text = chunks[index];
        if (text === undefined) {
          // Finishing the audio never marks the notes read: that is the learner's call.
          setPlaying(false);
          setPos(0);
          return;
        }
        setPos(index);
        prefetchNarration(chunks[index + 1], NARRATION_VOICE);
        speakNarration({
          text,
          voice: NARRATION_VOICE,
          deviceVoice: voiceRef.current,
          rate: rateRef.current,
          onEnd: () => speak(index + 1),
          onError: () => {
            if (sessionRef.current === session) setPlaying(false);
          },
        });
      };
      speak(start);
    },
    [chunks, voiceRef],
  );

  const secondsFor = (words: number) => ((words / 170) * 60) / rate;
  const chunkSeconds = secondsFor((wordsBefore[pos + 1] ?? 0) - (wordsBefore[pos] ?? 0));

  // There is no playback clock, so the bar moves on the estimated chunk length.
  useEffect(() => {
    setFrac(0);
    if (!playing || chunkSeconds <= 0) return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      setFrac(easeChunkProgress((performance.now() - started) / 1000 / chunkSeconds));
    }, 250);
    return () => window.clearInterval(timer);
  }, [pos, playing, chunkSeconds]);

  useEffect(() => {
    const update = () => {
      const next = document.getElementById(hideAfterId);
      setPastArticle(!!next && window.scrollY > 8 && next.getBoundingClientRect().top < window.innerHeight * 0.6);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [hideAfterId]);

  // A saved 3x carried onto a voice that tops out at 2x would show a speed nobody hears.
  useEffect(() => {
    if (rate <= rateMax) return;
    setRate(rateMax);
    rateRef.current = rateMax;
    try {
      localStorage.setItem(scopeKey(RATE_KEY), String(rateMax));
    } catch {
      // Losing the preference is not worth an error.
    }
  }, [rate, rateMax]);

  useEffect(() => {
    if (!voiceOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!voiceBoxRef.current?.contains(e.target as Node)) setVoiceOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVoiceOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [voiceOpen]);

  useEffect(() => {
    if (!speedOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!speedRef.current?.contains(e.target as Node)) setSpeedOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSpeedOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [speedOpen]);

  // Dragging only moves the marker (commit false). Release jumps the audio.
  function seekTo(index: number, commit: boolean) {
    const target = Math.min(Math.max(index, 0), Math.max(chunks.length - 1, 0));
    if (!commit) return;
    setDragPos(null);
    if (playing) playFrom(target);
    else setPos(target);
  }

  function changeRate(value: number, commit: boolean) {
    const next = Math.min(rateMax, Math.max(RATE_MIN, value));
    setRate(next);
    rateRef.current = next;
    try {
      localStorage.setItem(scopeKey(RATE_KEY), String(next));
    } catch {
      // Losing the preference is not worth an error.
    }
    if (commit && playing) playFrom(pos);
  }

  function pickVoice(uri: string) {
    const chosen = voiceOptions.find((v) => v.voiceURI === uri) ?? null;
    // playFrom reads this ref, and state would only update after the restart.
    voiceRef.current = chosen;
    saveVoice(uri);
    // Like a speed change: restart the current chunk so the new voice is heard now.
    if (playing) playFrom(pos);
  }

  // A short line in the chosen device voice. The Nosey voice is not previewed: that would ask the server for a new clip.
  function previewVoice() {
    stop();
    speakNarration({
      text: "This is how the notes will sound.",
      voice: NARRATION_VOICE,
      deviceVoice: voiceRef.current,
      rate: rateRef.current,
    });
  }

  if (chunks.length === 0) return null;

  const last = chunks.length - 1;
  const position = Math.min(dragPos ?? pos + frac, last);
  const elapsed = secondsFor(wordsBefore[pos] ?? 0) + frac * chunkSeconds;
  const seekPercent = last > 0 ? (position / last) * 100 : 0;
  const hidden = pastArticle && !playing;

  return (
    <div className="lm-audio-player" data-hidden={hidden}>
      <div className="lm-dock-rail" role="group" aria-label="Listen to these notes">
        <button
          className="lm-dock-toggle"
          type="button"
          onClick={() => (playing ? stop() : playFrom(pos))}
          aria-label={playing ? "Pause narration" : "Play narration"}
        >
          {playing ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <input
          className="lm-dock-seek"
          type="range"
          min={0}
          max={last}
          step="any"
          value={position}
          aria-label="Seek position in the narration"
          style={{ "--seek-pct": `${seekPercent}%` } as CSSProperties}
          onChange={(e) => setDragPos(Number(e.target.value))}
          onPointerUp={(e) => seekTo(Math.round(Number(e.currentTarget.value)), true)}
          onKeyDown={(e) => {
            const delta =
              e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : 0;
            if (!delta) return;
            e.preventDefault();
            seekTo(pos + delta, true);
          }}
          onKeyUp={(e) => {
            if (SEEK_KEYS.has(e.key)) seekTo(Math.round(Number(e.currentTarget.value)), true);
          }}
        />
        <span className="lm-dock-clock">
          {formatClock(elapsed)} / {formatClock(secondsFor(wordsBefore[chunks.length] ?? 0))}
        </span>
        {!isMobileShell && pos > 0 ? (
          <button
            className="lm-dock-restart"
            type="button"
            onClick={() => (playing ? playFrom(0) : setPos(0))}
            aria-label="Start over from the beginning"
            title="Start over"
          >
            <RetryIcon size={15} />
          </button>
        ) : null}
        {deviceVoices ? (
          <div className="lm-dock-speed lm-dock-voice" ref={voiceBoxRef}>
            <button
              className={`lm-dock-voice-btn ${voiceOpen ? "is-open" : ""}`}
              type="button"
              onClick={() => {
                setSpeedOpen(false);
                setVoiceOpen((open) => !open);
              }}
              aria-expanded={voiceOpen}
              aria-haspopup="dialog"
              aria-label={`Narration voice: ${voice ? voice.name : "Nosey voice"}. Change voice.`}
              title="Voice"
            >
              <SpeakerIcon size={16} />
            </button>
            {voiceOpen ? (
              <div className="lm-dock-voice-pop" role="dialog" aria-label="Narration voice">
                <div className="lm-dock-speed-head">
                  <span>Voice</span>
                  <button className="lm-dock-speed-reset" type="button" onClick={previewVoice} disabled={!voice}>
                    Preview
                  </button>
                </div>
                <ul className="lm-dock-voice-list" role="listbox" aria-label="Narration voice">
                  {[{ voiceURI: "", name: "Nosey voice", lang: "AI" }, ...voiceOptions].map((option) => (
                    <li key={option.voiceURI || "nosey"} role="presentation">
                      <button
                        type="button"
                        role="option"
                        aria-selected={voiceURI === option.voiceURI}
                        className={voiceURI === option.voiceURI ? "is-active" : ""}
                        onClick={() => pickVoice(option.voiceURI)}
                      >
                        <span>{option.name}</span>
                        <small>{option.voiceURI ? option.lang : "AI generated"}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="lm-dock-speed" ref={speedRef}>
          <button
            className={`lm-dock-rate-chip ${speedOpen ? "is-open" : ""}`}
            type="button"
            onClick={() => {
              setVoiceOpen(false);
              setSpeedOpen((open) => !open);
            }}
            aria-expanded={speedOpen}
            aria-haspopup="dialog"
            aria-label={`Playback speed: ${formatRate(rate)}. Open speed control.`}
          >
            {formatRate(rate)}
          </button>
          {speedOpen ? (
            <div className="lm-dock-speed-pop" role="dialog" aria-label="Playback speed">
              <div className="lm-dock-speed-head">
                <span>Speed</span>
                <button
                  className="lm-dock-speed-reset"
                  type="button"
                  onClick={() => changeRate(1, true)}
                  disabled={rate === 1}
                >
                  Reset
                </button>
              </div>
              <input
                className="lm-dock-speed-range"
                type="range"
                min={RATE_MIN}
                max={rateMax}
                step={RATE_STEP}
                value={rate}
                autoFocus
                aria-label="Playback speed"
                aria-valuetext={formatRate(rate)}
                style={{ "--seek-pct": `${((rate - RATE_MIN) / (rateMax - RATE_MIN)) * 100}%` } as CSSProperties}
                onChange={(e) => changeRate(Number(e.target.value), false)}
                onPointerUp={(e) => changeRate(Number(e.currentTarget.value), true)}
                onKeyUp={(e) => changeRate(Number(e.currentTarget.value), true)}
              />
              <div className="lm-dock-speed-scale">
                <span>{formatRate(RATE_MIN)}</span>
                <strong>{formatRate(rate)}</strong>
                <span>{formatRate(rateMax)}</span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
