import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertIcon, CheckIcon, CloseIcon, LectureIcon, PlayIcon, SearchIcon } from "../icons";
import { fetchLectures, markLectureAnswerSeen, scopeKey } from "../lib/api";
import type { LectureListResponse, LectureRequest, LectureSummary } from "../lib/types";
import { Button } from "./Button";
import { Dropdown } from "./Dropdown";
import { EmptyState } from "./EmptyState";
import { LectureRequests } from "./LectureRequests";
import { lecturePath } from "./LectureWatch";
import { SkeletonList } from "./Skeletons";
import "../styles/components/lecture-library.css";

type Props = {
  categoryLabels: Map<string, string>;
  /** The topic to land on when there is no earlier scroll position (Back from a lecture). */
  focusCategory?: string | null;
};

type Browse = { query: string; category: string };

const BROWSE_KEY = "nosey_lecture_browse";
const SCROLL_KEY = "nosey_lecture_return_scroll";

function readBrowse(): Browse {
  try {
    const saved = JSON.parse(sessionStorage.getItem(scopeKey(BROWSE_KEY)) ?? "null") as Partial<Browse> | null;
    return {
      query: typeof saved?.query === "string" ? saved.query : "",
      category: typeof saved?.category === "string" ? saved.category : "",
    };
  } catch {
    return { query: "", category: "" };
  }
}

/** An answer to one of the user's requests that they have not opened yet. */
function AnswerRow({ request, onDismiss }: { request: LectureRequest; onDismiss: () => void }) {
  if (request.status === "done" && request.lecture_slug) {
    return (
      <div className="lec-answer">
        <CheckIcon size={20} />
        <div>
          <strong>The lecture you asked for is ready</strong>
          <span>You asked for "{request.topic}". Kojo recorded {request.lecture_title ?? "it"}.</span>
        </div>
        <Link className="button button-primary" to={lecturePath(request.lecture_slug)}><PlayIcon size={16} /><span>Watch</span></Link>
      </div>
    );
  }
  return (
    <div className="lec-answer lec-answer--declined">
      <AlertIcon size={20} />
      <div>
        <strong>Kojo won't be recording "{request.topic}"</strong>
        {request.reason ? <span>{request.reason}</span> : null}
      </div>
      <Button variant="ghost" className="lec-x" aria-label="Dismiss" title="Dismiss" onClick={onDismiss} icon={<CloseIcon size={18} />} />
    </div>
  );
}

export function LectureLibrary({ categoryLabels, focusCategory }: Props) {
  const [data, setData] = useState<LectureListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [browse, setBrowse] = useState(readBrowse);
  // null = browsing; a string = the request screen, starting from that topic.
  const [requesting, setRequesting] = useState<string | null>(null);
  const placed = useRef(false);
  const requestButton = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchLectures()
      .then((res) => {
        if (cancelled) return;
        setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't load lectures.");
      });
    return () => { cancelled = true; };
  }, [reload]);

  useEffect(() => {
    try {
      sessionStorage.setItem(scopeKey(BROWSE_KEY), JSON.stringify(browse));
    } catch { /* Browsing still works when storage is unavailable. */ }
  }, [browse]);

  // Back from a lecture: the place in the list it was opened from, else its topic.
  useEffect(() => {
    if (!data || placed.current) return;
    placed.current = true;
    let top: string | null = null;
    try {
      top = sessionStorage.getItem(scopeKey(SCROLL_KEY));
      sessionStorage.removeItem(scopeKey(SCROLL_KEY));
    } catch { /* Scroll restoration is optional. */ }
    requestAnimationFrame(() => {
      if (top !== null && Number.isFinite(Number(top))) window.scrollTo({ top: Number(top), behavior: "instant" });
      else if (focusCategory) document.getElementById(`${id}-${focusCategory}`)?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }, [data, focusCategory, id]);

  const lectures = (data?.lectures ?? []).filter((lecture) => lecture.ready);
  const order = [...categoryLabels.keys()];
  const label = (category: string) => categoryLabels.get(category) ?? category;
  const topics = [...new Set(lectures.map((lecture) => lecture.category))].sort((a, b) => {
    const [ai, bi] = [order.indexOf(a), order.indexOf(b)];
    return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi);
  });
  const search = browse.query.trim().toLowerCase();
  const shown = (lecture: LectureSummary) =>
    (!browse.category || lecture.category === browse.category) &&
    [lecture.title, lecture.summary, lecture.problem_title, label(lecture.category)].some((text) => text.toLowerCase().includes(search));
  const groups = topics
    .map((category) => ({ category, lectures: lectures.filter((lecture) => lecture.category === category && shown(lecture)) }))
    .filter((group) => group.lectures.length > 0);
  const unseen = data?.requests.filter((request) => request.unseen) ?? [];
  const answers = [...unseen.filter((request) => request.status === "done"), ...unseen.filter((request) => request.status !== "done")];

  function rememberPlace() {
    try {
      sessionStorage.setItem(scopeKey(SCROLL_KEY), String(window.scrollY));
    } catch { /* Opening a lecture does not depend on storage. */ }
  }

  function dismiss(request: LectureRequest) {
    markLectureAnswerSeen({ request_id: request.id }).catch(() => undefined);
    setData((current) => current && {
      ...current,
      requests: current.requests.map((entry) => (entry.id === request.id ? { ...entry, unseen: false } : entry)),
    });
  }

  function closeRequest() {
    setRequesting(null);
    requestAnimationFrame(() => requestButton.current?.querySelector("button")?.focus({ preventScroll: true }));
  }

  return (
    <div className="lec-library">
      <header className="lec-header">
        <div>
          <h1>Lectures</h1>
          <p>Kojo teaches one pattern at a time, then solves a problem with it.</p>
        </div>
        {requesting === null ? (
          <div ref={requestButton}><Button variant="secondary" onClick={() => setRequesting("")}>Request a lecture</Button></div>
        ) : null}
      </header>

      {requesting !== null ? (
        <LectureRequests
          data={data}
          topicLabel={label}
          initialTopic={requesting}
          onClose={closeRequest}
          onSent={(request) => setData((current) => current && {
            ...current,
            requests: [request, ...current.requests.filter((entry) => entry.id !== request.id)],
            requests_left_today: current.requests.some((entry) => entry.id === request.id)
              ? current.requests_left_today
              : Math.max(0, current.requests_left_today - 1),
          })}
        />
      ) : (
        <>
          {answers.map((request) => <AnswerRow key={request.id} request={request} onDismiss={() => dismiss(request)} />)}

          <div className="lc-category-tools lec-toolbar">
            <div className="lc-search">
              <SearchIcon size={16} />
              <input
                value={browse.query}
                onChange={(event) => setBrowse((current) => ({ ...current, query: event.target.value }))}
                placeholder="Search lectures"
                aria-label="Search lectures"
              />
            </div>
            <Dropdown
              label="Topic"
              bare
              value={browse.category}
              options={[{ value: "", label: "All topics" }, ...topics.map((category) => ({ value: category, label: label(category) }))]}
              onChange={(category) => setBrowse((current) => ({ ...current, category }))}
              disabled={!data}
              className="lec-topic-filter"
            />
          </div>

          {error ? (
            <EmptyState
              icon={<LectureIcon size={28} />}
              title="Couldn't load lectures"
              body={error}
              action={<Button variant="secondary" onClick={() => setReload((count) => count + 1)}>Try again</Button>}
            />
          ) : !data ? (
            <SkeletonList rows={7} label="Loading lectures" />
          ) : groups.length === 0 ? (
            <EmptyState
              icon={<LectureIcon size={28} />}
              title="No matching lectures"
              body={search ? "Kojo can add it to the list." : "Ask Kojo for the first one."}
              action={(
                <div className="lec-empty-actions">
                  <Button onClick={() => setRequesting(browse.query.trim())}>{search ? "Request it" : "Request a lecture"}</Button>
                  {search || browse.category ? <Button variant="secondary" onClick={() => setBrowse({ query: "", category: "" })}>Clear search</Button> : null}
                </div>
              )}
            />
          ) : (
            groups.map((group) => (
              <section key={group.category} id={`${id}-${group.category}`} className="lec-group" aria-label={label(group.category)}>
                <h2>
                  {label(group.category)}
                  <small>{group.lectures.length} {group.lectures.length === 1 ? "lecture" : "lectures"}</small>
                </h2>
                <ul>
                  {group.lectures.map((lecture) => (
                    <li key={lecture.slug}>
                      <Link className="lec-row" to={lecturePath(lecture.slug)} onClick={rememberPlace}>
                        <strong>{lecture.title}</strong>
                        <span>{lecture.problem_title}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}
