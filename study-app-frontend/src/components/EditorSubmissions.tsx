import { useEffect, useState, type ReactNode } from "react";
import { getLCSubmission, isGuestSession, listLCSubmissions, listLCTestRuns } from "../lib/api";
import { toast } from "../lib/toast";
import type { LCSubmissionDetail, LCSubmissionSummary, LCTestRunSummary } from "../lib/types";
import type { RunnerResult } from "../lib/pyodideRunner";
import { formatDuration, formatRuntime, loadSubmissions, matchSubmissions, parseServerTime, type SubmissionRecord } from "../lib/submissionLog";
import { Button } from "./Button";
import { CollapsibleSection } from "./CollapsibleSection";
import { EmptyState } from "./EmptyState";
import { EditorRunResult, resultTitle } from "./EditorRunResult";
import KojoMascot from "./KojoMascot";
import { InlineLoading, LoadingNotice } from "./Loaders";
import { MarkdownContent } from "./MarkdownContent";
import { SkeletonList } from "./Skeletons";
import { ChevronLeftIcon, HistoryIcon } from "../icons";
import "../styles/components/editor-submissions.css";

const when = (time: number) =>
  new Date(time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** A fence longer than any backtick run in the code, so the code cannot close it. */
function fenced(code: string, language: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${code}\n${fence}`;
}

type Opened = { kind: "local"; at: string } | { kind: "server"; id: number };

/** Server submissions (newest 10) plus the older runs logged before they were saved.
    Those legacy rows only pass/fail and the time, so they open only when this device
    kept a matching local record. */
export function submissionHistory(
  subs: LCSubmissionSummary[],
  runs: LCTestRunSummary[],
  records: SubmissionRecord[],
) {
  const linked = new Set(subs.map((sub) => sub.test_run_id).filter((id): id is number => id != null));
  const oldest = subs.length ? Math.min(...subs.map((sub) => parseServerTime(sub.created_at))) : Infinity;
  const legacy = runs.filter((run) => !linked.has(run.id) && parseServerTime(run.run_at) < oldest);
  const matched = matchSubmissions(legacy, records.filter((record) => Date.parse(record.at) < oldest));
  return { legacy, matched };
}

function KojoFeedback({ text }: { text: string }) {
  return (
    <section className="lc-grade-feedback lc-sub-feedback" aria-label="Kojo's feedback">
      <div className="lc-grade-feedback-header">
        <KojoMascot state="idle" />
        <span>Kojo's feedback</span>
      </div>
      <MarkdownContent content={text} />
    </section>
  );
}

function GradingNotice() {
  return (
    <LoadingNotice
      compact
      title="Kojo is grading your submission"
      estimate="Reading your solution and checking the approach. About 15 seconds."
      slowNote="Still reading. A long solution takes Kojo longer to work through."
      slowAfterMs={18000}
    />
  );
}

function Stats({ runtime, elapsedMs, at }: { runtime?: number | null; elapsedMs?: number | null; at: number }) {
  return (
    <dl className="lc-sub-stats">
      {runtime != null ? <div><dt>Runtime</dt><dd>{formatRuntime(runtime)}</dd></div> : null}
      {elapsedMs != null ? <div><dt>Time spent</dt><dd>{formatDuration(elapsedMs)}</dd></div> : null}
      <div><dt>Submitted</dt><dd>{when(at)}</dd></div>
    </dl>
  );
}

/** Submissions, LeetCode style: a submit opens its result here while Kojo grades it,
    and the history lists every submit with its runtime. Signed-in submits are saved on
    the server with their code and Kojo's feedback, so they open on any device. */
export function EditorSubmissions({
  slug,
  revision,
  latestAt,
  latestId,
  running,
  grading,
  gradeError,
  extras,
}: {
  slug: string;
  revision: number;
  /** The submit made on this visit, opened automatically. */
  latestAt: string | null;
  /** That submit's server id, once it is saved. */
  latestId?: number | null;
  /** A submit is running its test cases right now. */
  running: boolean;
  grading: boolean;
  gradeError: boolean;
  /** Follow-ups for the latest submit (difficulty question, drill offer, up next). */
  extras?: ReactNode;
}) {
  const guest = isGuestSession();
  const [subs, setSubs] = useState<LCSubmissionSummary[] | null>(null);
  const [runs, setRuns] = useState<LCTestRunSummary[]>([]);
  const [records, setRecords] = useState<SubmissionRecord[]>(() => loadSubmissions(slug));
  const [opened, setOpened] = useState<Opened | null>(latestAt ? { kind: "local", at: latestAt } : null);
  const [detail, setDetail] = useState<LCSubmissionDetail | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => setOpened(latestAt ? { kind: "local", at: latestAt } : null), [latestAt]);
  // Feedback lands after grading, so re-read when grading finishes.
  useEffect(() => setRecords(loadSubmissions(slug)), [slug, revision, latestAt, grading]);
  useEffect(() => {
    let live = true;
    setError(false);
    if (!guest)
      Promise.all([listLCSubmissions(slug), listLCTestRuns(slug)])
        .then(([saved, logged]) => {
          if (!live) return;
          setSubs(saved);
          setRuns(logged);
        })
        .catch(() => {
          if (live) {
            setError(true);
            toast.error("Could not load submissions");
          }
        });
    return () => {
      live = false;
    };
  }, [guest, slug, revision, retry, grading]);

  const openId = opened?.kind === "server" ? opened.id : null;
  const openIsGrading = openId != null && openId === latestId && grading;
  useEffect(() => {
    if (openId == null) return;
    let live = true;
    setDetail(null);
    setDetailError(false);
    getLCSubmission(slug, openId)
      .then((value) => live && setDetail(value))
      .catch(() => live && setDetailError(true));
    return () => {
      live = false;
    };
    // Refetched when grading ends so the feedback the server just saved shows up.
  }, [slug, openId, openIsGrading, retry]);

  if (running) return <InlineLoading label="Running your submission" />;

  const back = (
    <Button variant="ghost" className="lc-sub-back" icon={<ChevronLeftIcon size={15} />} onClick={() => setOpened(null)}>
      All submissions
    </Button>
  );

  if (opened?.kind === "server") {
    const latest = opened.id === latestId;
    if (detailError)
      return (
        <div className="lc-sub-detail">
          {back}
          <Button variant="secondary" onClick={() => setRetry((r) => r + 1)}>
            Retry submission
          </Button>
        </div>
      );
    if (!detail)
      return (
        <div className="lc-sub-detail">
          {back}
          <SkeletonList rows={3} label="Reading submission" />
        </div>
      );
    const result = detail.result as RunnerResult;
    return (
      <div className="lc-sub-detail">
        {back}
        <EditorRunResult
          result={result}
          kind="submit"
          aside={<Stats runtime={result.runtime_ms ?? detail.runtime_ms} elapsedMs={detail.elapsed_ms} at={parseServerTime(detail.created_at)} />}
        />
        {detail.code.trim() ? (
          <CollapsibleSection title="Your code" className="lc-sub-code">
            <MarkdownContent content={fenced(detail.code, detail.language)} />
          </CollapsibleSection>
        ) : null}
        {latest && grading ? (
          <GradingNotice />
        ) : detail.feedback ? (
          <KojoFeedback text={detail.feedback} />
        ) : latest && gradeError ? (
          <p className="lc-feedback-note" role="status">Kojo feedback is unavailable right now. Submit again to retry.</p>
        ) : null}
        {latest ? extras : null}
      </div>
    );
  }

  const open = opened?.kind === "local" ? records.find((item) => item.at === opened.at) : undefined;
  if (open) {
    const latest = open.at === latestAt;
    return (
      <div className="lc-sub-detail">
        {back}
        <EditorRunResult
          result={open.result}
          kind="submit"
          aside={<Stats runtime={open.result.runtime_ms} elapsedMs={open.elapsedMs} at={Date.parse(open.at)} />}
        />
        {latest && grading ? (
          <GradingNotice />
        ) : open.feedback ? (
          <KojoFeedback text={open.feedback} />
        ) : latest && gradeError ? (
          <p className="lc-feedback-note" role="status">Kojo feedback is unavailable right now. Submit again to retry.</p>
        ) : null}
        {latest ? extras : null}
      </div>
    );
  }

  if (guest) return <p className="lc-feedback-note">Sign in to keep submission history.</p>;
  if (error)
    return (
      <Button variant="secondary" onClick={() => setRetry((r) => r + 1)}>
        Retry submissions
      </Button>
    );
  if (!subs) return <SkeletonList rows={3} label="Reading submissions" />;
  const { legacy, matched } = submissionHistory(subs, runs, records);
  if (!subs.length && !legacy.length)
    return (
      <EmptyState
        icon={<HistoryIcon size={22} />}
        title="No submissions yet"
        body="Submit your code and each result lands here with its runtime and Kojo's feedback."
      />
    );
  return (
    <div className="lc-sub-history">
      {/* The follow-ups stay reachable after leaving the submission's detail. */}
      {latestAt ? <div className="lc-sub-extras">{extras}</div> : null}
      <div className="lc-sub-row lc-sub-row--head" aria-hidden="true">
        <span>Status</span>
        <span className="lc-sub-runtime">Runtime</span>
        <span>Submitted</span>
      </div>
      <ol className="lc-sub-list">
        {subs.map((sub) => {
          const time = when(parseServerTime(sub.created_at));
          return (
            <li key={"s" + sub.id}>
              <button
                type="button"
                className="lc-sub-row"
                onClick={() => setOpened({ kind: "server", id: sub.id })}
                aria-label={`${sub.verdict}, ${time}. Open details`}
              >
                <span className={"lc-sub-status " + (sub.passed ? "is-ok" : "is-bad")}>
                  {sub.verdict}
                  {sub.cases_total ? <small>{sub.cases_passed} / {sub.cases_total} passed</small> : null}
                </span>
                <span className="lc-sub-runtime">{sub.runtime_ms != null ? formatRuntime(sub.runtime_ms) : "-"}</span>
                <time dateTime={sub.created_at}>{time}</time>
              </button>
            </li>
          );
        })}
        {legacy.map((row) => {
          const record = matched.get(row.id);
          const label = record ? resultTitle(record.result, "submit") : row.passed ? "Accepted" : "Wrong answer";
          const cells = (
            <>
              <span className={"lc-sub-status " + (row.passed ? "is-ok" : "is-bad")}>
                {label}
                {record?.result.cases?.length ? (
                  <small>
                    {record.result.cases.filter((item) => item.passed).length} / {record.result.cases.length} passed
                  </small>
                ) : null}
              </span>
              <span className="lc-sub-runtime">{record?.result.runtime_ms != null ? formatRuntime(record.result.runtime_ms) : "-"}</span>
              <time dateTime={row.run_at}>{when(parseServerTime(row.run_at))}</time>
            </>
          );
          return (
            <li key={"r" + row.id}>
              {record ? (
                <button type="button" className="lc-sub-row" onClick={() => setOpened({ kind: "local", at: record.at })} aria-label={`${label}, ${when(parseServerTime(row.run_at))}. Open details`}>
                  {cells}
                </button>
              ) : (
                <div className="lc-sub-row">{cells}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
