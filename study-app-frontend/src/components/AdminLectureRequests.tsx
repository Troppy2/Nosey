import { useCallback, useEffect, useState } from "react";
import { declineLectureTopic, fetchLectureQueue, markLectureTopicReady } from "../lib/api";
import { daysAgo } from "../lib/daysAgo";
import { matchLectures } from "../lib/lectureMatch";
import { toast } from "../lib/toast";
import type { LectureQueueResponse, LectureTopicRow } from "../lib/types";
import { Button } from "./Button";
import { Dropdown } from "./Dropdown";
import { TextInput } from "./Field";
import { SkeletonList } from "./Skeletons";
import "../styles/components/admin-lecture-requests.css";

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

function TopicRow({ row, lectures, onAnswered }: {
  row: LectureTopicRow;
  lectures: LectureQueueResponse["lectures"];
  onAnswered: () => void;
}) {
  const [suggested] = useState(() => matchLectures(row.topic, lectures, 1)[0]?.slug ?? "");
  const [lecture, setLecture] = useState(suggested);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function answer(send: () => Promise<{ answered: number }>, done: string) {
    if (busy) return;
    setBusy(true);
    try {
      const { answered } = await send();
      toast.success(done, `${people(answered)} will see it on the Lectures page.`);
      onAnswered();
    } catch (err) {
      toast.error("That didn't save", err instanceof Error ? err.message : "Try again.");
      setBusy(false);
    }
  }

  return (
    <li>
      <div className="alr-topic">
        <strong>{row.topic}</strong>
        <span>{people(row.asked_by)}, {row.asked_by > 1 ? "first asked " : ""}{daysAgo(row.first_asked)}{suggested ? ". Matches a lecture you already have" : ""}</span>
      </div>
      <Dropdown
        bare
        label={`Lecture that answers ${row.topic}`}
        value={lecture}
        placeholder="Choose a lecture"
        options={lectures.map((entry) => ({ value: entry.slug, label: entry.title }))}
        onChange={setLecture}
        disabled={busy}
        className="input"
      />
      <div className="alr-actions">
        <Button disabled={!lecture || busy} onClick={() => answer(() => markLectureTopicReady(row.request_id, lecture), "Marked as ready")}>Mark as ready</Button>
        <Button variant="ghost" disabled={busy} aria-expanded={declining} onClick={() => setDeclining((open) => !open)}>{declining ? "Cancel" : "Decline"}</Button>
      </div>
      {declining ? (
        <form
          className="alr-decline"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length >= 3) void answer(() => declineLectureTopic(row.request_id, reason.trim()), "Request declined");
          }}
        >
          <TextInput
            label="Reason (the people who asked will read it)"
            id={`alr-reason-${row.request_id}`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={200}
            disabled={busy}
            autoFocus
          />
          <Button type="submit" variant="secondary" disabled={busy || reason.trim().length < 3}>Decline request</Button>
        </form>
      ) : null}
    </li>
  );
}

/** Topics people asked Kojo to teach. Adding a lecture with the same name closes them by
 *  itself; this list is for the rest. */
export function AdminLectureRequests() {
  const [data, setData] = useState<LectureQueueResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await fetchLectureQueue());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load lecture requests.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const waiting = data?.topics.length ?? 0;
  return (
    <section className="admin-section">
      <h2 className="admin-section-title">Lecture requests</h2>
      {error ? (
        <div className="alr-error" role="alert"><p>{error}</p><Button variant="secondary" onClick={() => void load()}>Try again</Button></div>
      ) : !data ? (
        <SkeletonList rows={3} label="Loading lecture requests" />
      ) : waiting === 0 ? (
        <p className="muted small">Nothing waiting. New requests show up here.</p>
      ) : (
        <>
          <p className="muted small">{waiting} {waiting === 1 ? "topic" : "topics"} waiting. Asks for the same topic are grouped, and answering one tells everyone who asked.</p>
          <ul className="alr-list">
            {data.topics.map((row) => <TopicRow key={row.request_id} row={row} lectures={data.lectures} onAnswered={() => void load()} />)}
          </ul>
        </>
      )}
    </section>
  );
}
