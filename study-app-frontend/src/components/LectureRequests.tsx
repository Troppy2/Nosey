import { useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CloseIcon } from "../icons";
import { requestLecture } from "../lib/api";
import { daysAgo } from "../lib/daysAgo";
import { matchLectures } from "../lib/lectureMatch";
import { toast } from "../lib/toast";
import type { LectureListResponse, LectureRequest } from "../lib/types";
import { Button } from "./Button";
import { TextInput } from "./Field";
import { lecturePath } from "./LectureWatch";
import { InlineLoading } from "./Loaders";

type Props = {
  /** null while the page is still loading. */
  data: LectureListResponse | null;
  topicLabel: (category: string) => string;
  initialTopic: string;
  onClose: () => void;
  onSent: (request: LectureRequest) => void;
};

function RequestRow({ request }: { request: LectureRequest }) {
  const ready = request.status === "done" && request.lecture_slug;
  const declined = request.status === "rejected";
  return (
    <li>
      <div>
        <strong>{request.topic}</strong>
        <span>
          {ready ? `Answered by ${request.lecture_title ?? "a lecture"}` : declined ? request.reason ?? "Kojo won't be recording this one." : `Asked ${daysAgo(request.created_at)}`}
        </span>
      </div>
      <span className={`lec-status${ready ? " is-ready" : declined ? " is-declined" : ""}`}>{ready ? "Ready" : declined ? "Not planned" : "Requested"}</span>
      {ready ? <Link className="button button-ghost" to={lecturePath(request.lecture_slug as string)}>Watch</Link> : null}
    </li>
  );
}

/** Ask Kojo for a topic, and see what happened to the ones already asked for. */
export function LectureRequests({ data, topicLabel, initialTopic, onClose, onSent }: Props) {
  const [topic, setTopic] = useState(initialTopic);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server knows an exact match the list here may miss; then the next press insists.
  const [refused, setRefused] = useState(false);
  const inFlight = useRef(false);
  const id = useId();

  const text = topic.trim();
  const matches = text.length > 1 && data ? matchLectures(text, data.lectures.filter((lecture) => lecture.ready)) : [];
  const anyway = matches.length > 0 || refused;
  const left = data?.requests_left_today ?? 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (text.length < 2 || inFlight.current || !data || left === 0) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    try {
      const request = await requestLecture(text, anyway);
      const again = data.requests.some((entry) => entry.id === request.id);
      onSent(request);
      setTopic("");
      setRefused(false);
      if (again) toast.info("You already asked for that", "It's still on Kojo's list.");
      else toast.success("Lecture requested", "You'll see it on this page when it's ready.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't send the request.";
      setError(message);
      setRefused(message.startsWith("Kojo already has"));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <form
        className="lec-panel"
        aria-label="Request a lecture"
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <div className="lec-panel-head">
          <h2>Request a lecture</h2>
          <Button variant="ghost" className="lec-x" aria-label="Close" title="Close" onClick={onClose} icon={<CloseIcon size={18} />} />
        </div>
        <div className="lec-ask">
          <TextInput
            label="What should Kojo teach?"
            id={`${id}-topic`}
            value={topic}
            onChange={(event) => { setTopic(event.target.value); setError(null); setRefused(false); }}
            placeholder="Segment trees"
            maxLength={120}
            autoComplete="off"
            disabled={sending}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${id}-error` : `${id}-left`}
            autoFocus
          />
          <Button type="submit" variant={anyway ? "secondary" : "primary"} disabled={sending || text.length < 2 || !data || left === 0}>
            {sending ? <InlineLoading label="Sending" /> : anyway ? "Ask for it anyway" : "Send request"}
          </Button>
        </div>
        {error ? <p id={`${id}-error`} role="alert" className="lec-ask-error">{error}</p> : null}
        <div role="status">
          {matches.length ? (
            <div className="lec-match">
              <p>Kojo already teaches this</p>
              <ul>
                {matches.map((lecture) => (
                  <li key={lecture.slug}>
                    <div>
                      <strong>{lecture.title}</strong>
                      <span>{topicLabel(lecture.category)}, works through {lecture.problem_title}</span>
                    </div>
                    <Link className="button button-primary" to={lecturePath(lecture.slug)} aria-label={`Watch ${lecture.title}`}>Watch</Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <p id={`${id}-left`} className="lec-ask-left">
          {!data ? "Checking how many requests you have left." : left === 0 ? "No requests left today. You get more within 24 hours." : `${left} ${left === 1 ? "request" : "requests"} left today.`}
        </p>
      </form>

      {data?.requests.length ? (
        <section className="lec-panel" aria-label="Your requests">
          <h2>Your requests</h2>
          <ul className="lec-requests">
            {data.requests.map((request) => <RequestRow key={request.id} request={request} />)}
          </ul>
        </section>
      ) : null}
    </>
  );
}
