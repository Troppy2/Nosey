import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { MaximizeIcon, PlayIcon, RestoreIcon, SpeakerIcon } from "../icons";
import { recordLectureAudio } from "../lib/api";
import type { KojoLecture, LectureResponse } from "../lib/types";
import { buildLectureTimeline, chapterStart, formatClock, type Segment } from "../lib/walkthroughTimeline";
import { Button } from "./Button";
import { Dropdown } from "./Dropdown";
import {
  RecordingNotice,
  SPEEDS,
  Stage,
  VOICE_CHOICES,
  usePopOutHost,
  useVideoPlayback,
  type Builder,
  type Playback,
  type Recorder,
} from "./KojoWalkthrough";
import { MarkdownContent } from "./MarkdownContent";
import "../styles/components/lecture-player.css";

// The lecture page's video: a light player in the page, one still of Kojo's board per
// chapter, and written notes for the chapter on screen. Same playback engine as the popup.

const DONE = 1e6; // seconds: past the end of any scene, so everything is drawn

/** What a chapter looks like finished: its last drawing, else its last scene. */
function posterOf(segments: Segment[], chapter: number): Segment | null {
  const own = segments.filter((segment) => segment.chapter === chapter);
  return own.filter((segment) => segment.scene.type === "ink").pop() ?? own.pop() ?? null;
}

const Still = memo(function Still({ chapter, lecture, poster }: { chapter: number; lecture: KojoLecture; poster: Segment | null }) {
  if (chapter === 1 || chapter === 2) {
    const lines = chapter === 1 ? lecture.signals.slice(0, 3).map((s) => s.signal) : lecture.template.slice(0, 7).map((c) => c.line);
    return (
      <span className={`lec-still-frame${chapter === 2 ? " is-code" : ""}`} aria-hidden="true">
        {lines.map((line, i) => <span key={i}>{line || " "}</span>)}
      </span>
    );
  }
  return <span className="lec-still-frame" aria-hidden="true">{poster ? <Stage seg={poster} progress={1} local={DONE} /> : null}</span>;
});

/** The template with what Kojo says beside each line, where it is short enough to fit. */
export function annotatedCode(lines: { line: string; say: string }[]): string {
  const width = Math.max(0, ...lines.map((entry) => entry.line.length)) + 2;
  return lines
    .map(({ line, say }) => {
      const note = say.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? say;
      return note && line.trim() && note.length <= 56 ? `${line.padEnd(width)}# ${note}` : line;
    })
    .join("\n");
}

const fenced = (code: string) => "```python\n" + code + "\n```";

function ChapterNotes({ chapter, data }: { chapter: number; data: LectureResponse }) {
  const { lecture } = data;
  const points =
    chapter === 0 ? lecture.theory.map((p) => [p.point, p.say])
    : chapter === 1 ? lecture.signals.map((s) => [s.signal, s.example ? `"${s.example}"` : s.say])
    : chapter === 3 ? lecture.problem_intro.map((p) => [p.point, p.say])
    : [];
  return (
    <section className="lec-notes" aria-label="Notes for this chapter">
      <h2>{["Key ideas", "Signs to look for", "Python template", data.problem_title][chapter]}</h2>
      {chapter === 0 && data.summary ? <p className="lec-notes-lead">{data.summary}</p> : null}
      {points.length ? (
        <ul className="lec-points">
          {points.map(([point, detail], i) => <li key={i}><strong>{point}</strong><span>{detail}</span></li>)}
        </ul>
      ) : null}
      {chapter === 2 ? <div className="lec-code"><MarkdownContent content={fenced(annotatedCode(lecture.template))} enableCodeCopy /></div> : null}
      {chapter === 3 ? (
        <p className="lec-cost">
          <span>Time <code>{lecture.time_complexity}</code></span>
          <span>Space <code>{lecture.space_complexity}</code></span>
        </p>
      ) : null}
    </section>
  );
}

function useFullscreen(): boolean {
  const [on, setOn] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const update = () => setOn(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  return on;
}

type Span = { chapter: number; name: string; start: number; end: number };

function Screen({ playback, spans, popped, onPopOut, onPopIn }: {
  playback: Playback;
  spans: Span[];
  popped: boolean;
  onPopOut?: () => void;
  onPopIn: () => void;
}) {
  const p = playback;
  const fullscreen = useFullscreen();
  const span = spans.find((s) => s.chapter === p.seg.chapter);
  // Resting at a chapter's start there is nothing on the board yet: show it finished.
  const poster = !p.playing && span && Math.abs(p.t - span.start) < 0.01 ? posterOf(p.segments, span.chapter) : null;
  return (
    <section className={`lec-player${popped ? " lec-player--popped" : ""}`} aria-label="Video">
      <div className="lec-screen" onClick={p.togglePlay}>
        {poster ? <Stage seg={poster} progress={1} local={DONE} /> : <Stage seg={p.seg} progress={p.progress} local={p.local} />}
        {p.captions && p.seg.say && !poster ? (
          <p className="walk-caption" aria-live="polite">{p.caption}</p>
        ) : null}
        {p.buffering ? <span className="walk-buffer"><Loader2 size={18} className="spin" /></span> : null}
        <RecordingNotice playback={p} />
      </div>
      <div className="lec-scrub">
        {spans.map((s) => (
          <span
            key={s.chapter}
            className="lec-scrub-part"
            style={{
              left: `${(s.start / p.total) * 100}%`,
              width: `calc(${((s.end - s.start) / p.total) * 100}% - 3px)`,
              "--lec-filled": `${Math.min(1, Math.max(0, (p.t - s.start) / Math.max(0.01, s.end - s.start))) * 100}%`,
            } as CSSProperties}
          />
        ))}
        <input
          type="range"
          min={0}
          max={p.total}
          step={0.1}
          value={p.t}
          onChange={(e) => p.seek(Number(e.target.value))}
          aria-label="Seek"
          aria-valuetext={`${formatClock(p.t)} of ${formatClock(p.total)}${span ? `, ${span.name}` : ""}`}
        />
      </div>
      <div className="lec-bar">
        <button type="button" className="lec-ctl" onClick={p.togglePlay} disabled={!p.recorded} aria-label={p.playing ? "Pause" : "Play"}>
          {p.playing ? "Pause" : <PlayIcon size={18} />}
        </button>
        <span className="lec-time">{formatClock(p.t)} / {formatClock(p.total)}</span>
        <button type="button" className="lec-ctl lec-ctl--push" onClick={() => p.setMuted((m) => !m)} aria-label={p.muted ? "Unmute" : "Mute"} title={p.muted ? "Unmute (m)" : "Mute (m)"}>
          <SpeakerIcon size={18} />
          {p.muted ? <span className="walk-btn-slash" aria-hidden="true" /> : null}
        </button>
        <button type="button" className="lec-ctl" onClick={() => p.setCaptions((c) => !c)} aria-pressed={p.captions} aria-label="Captions" title="Captions (c)">CC</button>
        {popped ? (
          <button type="button" className="lec-ctl" onClick={onPopIn}>Back to page</button>
        ) : (
          <>
            <Dropdown bare label="Playback speed" value={p.speed} options={SPEEDS.map((s) => ({ value: s, label: `${s}x` }))} onChange={p.setSpeed} className="lec-ctl lec-ctl--menu" />
            {p.browserOnly ? (
              <span className="lec-voice-note" title="Videos over five minutes use your browser's voice.">Browser voice</span>
            ) : (
              <Dropdown bare label="Kojo's voice" value={p.voice} options={VOICE_CHOICES} onChange={p.changeVoice} className="lec-ctl lec-ctl--menu lec-ctl--voice" />
            )}
            {onPopOut && !fullscreen ? (
              <button type="button" className="lec-ctl lec-ctl--extra" onClick={onPopOut} title="Watch in a small window that stays on top while you code">Pop out</button>
            ) : null}
            {document.fullscreenEnabled ? (
              <button type="button" className="lec-ctl" onClick={p.toggleFullscreen} aria-label={fullscreen ? "Exit full screen" : "Full screen"} title={fullscreen ? "Exit full screen (f)" : "Full screen (f)"}>
                {fullscreen ? <RestoreIcon size={18} /> : <MaximizeIcon size={18} />}
              </button>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

export function LecturePlayer({ data }: { data: LectureResponse }) {
  const slot = useRef<HTMLDivElement>(null);
  const { host, pip, popOut, popIn } = usePopOutHost(data.title, slot as RefObject<HTMLElement>);
  const build = useCallback<Builder>((spoken) => buildLectureTimeline(data.lecture, data.problem_title, spoken), [data]);
  const record = useCallback<Recorder>((voice, lines) => recordLectureAudio(data.slug, voice, lines), [data.slug]);
  const playback = useVideoPlayback({ audioKey: `lecture:${data.slug}`, build, record, popped: Boolean(pip) });
  const { segments, total, chapters, seek, seg } = playback;

  const starts = chapters.flatMap((name, chapter) => {
    const start = chapterStart(segments, chapter);
    return start === null ? [] : [{ chapter, name, start }];
  });
  const spans: Span[] = starts.map((s, i) => ({ ...s, end: starts[i + 1]?.start ?? total }));
  const now = spans.find((s) => s.chapter === seg.chapter) ?? spans[0];

  return (
    <div className="lec-video">
      <div className="lec-slot" ref={slot}>
        {pip ? (
          <div className="lec-popped-note">
            <p>Playing in the small window.</p>
            <Button variant="secondary" onClick={popIn}>Bring it back here</Button>
          </div>
        ) : null}
      </div>
      {createPortal(<Screen playback={playback} spans={spans} popped={Boolean(pip)} onPopOut={popOut} onPopIn={popIn} />, host)}
      <div className="lec-stills" role="group" aria-label="Chapters">
        {spans.map((s) => (
          <button key={s.chapter} type="button" className="lec-still" aria-current={s === now ? "true" : undefined} onClick={() => seek(s.start)}>
            <Still chapter={s.chapter} lecture={data.lecture} poster={posterOf(segments, s.chapter)} />
            <strong>{s.name}</strong>
            <span className="lec-still-time">{formatClock(s.start)}</span>
          </button>
        ))}
      </div>
      {now ? <ChapterNotes key={now.chapter} chapter={now.chapter} data={data} /> : null}
    </div>
  );
}
