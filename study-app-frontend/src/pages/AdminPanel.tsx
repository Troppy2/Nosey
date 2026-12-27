import { Activity, AlertTriangle, Clock, RefreshCw, Users, Zap } from "lucide-react";
import { ScoreRiseIcon, ShieldIcon } from "../icons";
import { CheckCircleIcon, CrossCircleIcon } from "../icons";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../components/Button";
import { Dropdown } from "../components/Dropdown";
import { Spinner } from "../components/Loaders";
import { SkeletonList, SkeletonStatGrid } from "../components/Skeletons";
import { AdminTokenUsage } from "../components/AdminTokenUsage";
import { AdminLectureRequests } from "../components/AdminLectureRequests";
import { AdminModeration, BanModal } from "../components/AdminModeration";
import {
  adminAuthenticate,
  clearAdminToken,
  fetchAdminStats,
  fetchAdminSurveys,
  fetchAdminUsers,
  getAdminToken,
  getAdminTokenExpiresAt,
  getStoredUser,
  banUser,
  setUserBeta,
  unbanUser,
} from "../lib/api";
import type { AdminStats, AdminSurveysResponse, AdminUserRow } from "../lib/types";

const ADMIN_EMAILS = ["jamesinah34@gmail.com", "jamesinah883@gmail.com"];
const REAUTH_WARN_SECONDS = 60;
const BETA_OPTIONS = [
  { value: "true", label: "True" },
  { value: "false", label: "False" },
];

function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatFeatureName(feature: string): string {
  return feature.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatProviderName(provider: string): string {
  const map: Record<string, string> = {
    groq: "Groq",
    openai: "OpenAI",
    claude: "Claude (Anthropic)",
    nvidia: "NVIDIA (Nemotron)",
    ollama: "Ollama (retired)",
    gemini: "Gemini",
    minimax: "MiniMax (OpenRouter)",
  };
  return map[provider.toLowerCase()] ?? provider;
}

function formatDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function TimeRemaining({ expiresAt }: { expiresAt: number }) {
  const [secsLeft, setSecsLeft] = useState(() => Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));

  useEffect(() => {
    const id = setInterval(() => {
      const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setSecsLeft(left);
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const mins = Math.floor(secsLeft / 60);
  const secs = secsLeft % 60;
  const isWarning = secsLeft <= REAUTH_WARN_SECONDS;

  return (
    <span className={`admin-session-timer${isWarning ? " admin-session-timer--warn" : ""}`}>
      <Clock size={13} />
      {secsLeft === 0 ? "Expired" : `${mins}:${String(secs).padStart(2, "0")} remaining`}
    </span>
  );
}

function DailyActivityBar({ count, max }: { count: number; max: number }) {
  const pctWidth = max > 0 ? Math.max(2, Math.round((count / max) * 100)) : 0;
  return (
    <div className="admin-activity-bar-wrap">
      <div className="admin-activity-bar" style={{ width: `${pctWidth}%` }} />
    </div>
  );
}

export default function AdminPanel() {
  const navigate = useNavigate();
  const user = getStoredUser();
  const [authed, setAuthed] = useState(() => !!getAdminToken());
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(() => getAdminTokenExpiresAt());

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [surveys, setSurveys] = useState<AdminSurveysResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reauthing, setReauthing] = useState(false);
  const [betaUpdating, setBetaUpdating] = useState<AdminUserRow["id"] | null>(null);
  const [betaError, setBetaError] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<AdminUserRow | null>(null);
  const [unbanning, setUnbanning] = useState<AdminUserRow["id"] | null>(null);

  function replaceUser(updated: AdminUserRow) {
    setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
  }

  async function handleUnban(u: AdminUserRow) {
    setBetaError(null);
    setUnbanning(u.id);
    try {
      replaceUser(await unbanUser(u.id));
    } catch (e) {
      setBetaError(e instanceof Error ? e.message : "Failed to unban");
    } finally {
      setUnbanning(null);
    }
  }

  // Ban / Unban cell shared by both rosters (GH #173). Admins cannot be banned.
  function banCell(u: AdminUserRow) {
    if (u.is_admin) return <span className="muted">-</span>;
    if (u.banned_at) {
      return (
        <span className="admin-ban-cell">
          <span className="admin-badge admin-badge--red" title={u.ban_reason ?? undefined}>
            Banned
          </span>
          <Button variant="ghost" onClick={() => void handleUnban(u)} disabled={unbanning === u.id}>
            Unban
          </Button>
        </span>
      );
    }
    return (
      <Button variant="danger-outline" onClick={() => setBanTarget(u)}>
        Ban
      </Button>
    );
  }

  async function handleSetBeta(u: AdminUserRow, isBeta: boolean) {
    if (isBeta === u.is_beta) return;
    setBetaError(null);
    setBetaUpdating(u.id);
    try {
      const updated = await setUserBeta(u.id, isBeta);
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (e) {
      setBetaError(e instanceof Error ? e.message : "Failed to update beta access");
    } finally {
      setBetaUpdating(null);
    }
  }

  const expiredCheckRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!user || !ADMIN_EMAILS.includes(user.email.toLowerCase())) {
      navigate("/settings", { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    if (!authed) return;
    expiredCheckRef.current = setInterval(() => {
      if (!getAdminToken()) {
        setAuthed(false);
        setReauthing(true);
      }
    }, 5000);
    return () => {
      if (expiredCheckRef.current) clearInterval(expiredCheckRef.current);
    };
  }, [authed]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);

    // Load each section independently so one failing endpoint does not blank the
    // whole panel. Previously this used Promise.all, so a single 500 (e.g. the
    // surveys endpoint) took down stats, users, and surveys together.
    const [statsRes, usersRes, surveysRes] = await Promise.allSettled([
      fetchAdminStats(),
      fetchAdminUsers(),
      fetchAdminSurveys(),
    ]);

    const reasonMessage = (r: PromiseSettledResult<unknown>): string =>
      r.status === "rejected"
        ? r.reason instanceof Error
          ? r.reason.message
          : String(r.reason)
        : "";

    // A single admin token backs all three calls, so an expired/invalid session
    // fails them all with an auth error. Re-authenticate rather than showing
    // per-section errors.
    const results: PromiseSettledResult<unknown>[] = [statsRes, usersRes, surveysRes];
    const authExpired = results.some((r) => {
      const msg = reasonMessage(r).toLowerCase();
      return msg.includes("expired") || msg.includes("invalid");
    });
    if (authExpired) {
      setAuthed(false);
      setReauthing(true);
      setLoading(false);
      return;
    }

    if (statsRes.status === "fulfilled") setStats(statsRes.value);
    if (usersRes.status === "fulfilled") setUsers(usersRes.value);
    if (surveysRes.status === "fulfilled") setSurveys(surveysRes.value);

    // Surface any non-auth failures as a non-fatal banner while the sections that
    // did load still render.
    const failures: string[] = [];
    if (statsRes.status === "rejected") failures.push(`Stats (${reasonMessage(statsRes)})`);
    if (usersRes.status === "rejected") failures.push(`Users (${reasonMessage(usersRes)})`);
    if (surveysRes.status === "rejected") failures.push(`Feature surveys (${reasonMessage(surveysRes)})`);
    setLoadError(
      failures.length ? `Some sections failed to load: ${failures.join("; ")}` : null,
    );

    setLoading(false);
  }, []);

  useEffect(() => {
    if (authed) void loadData();
  }, [authed, loadData]);

  async function handleAuth() {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const resp = await adminAuthenticate();
      setExpiresAt(Date.now() + resp.expires_in_seconds * 1000);
      setAuthed(true);
      setReauthing(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  }

  function handleSignOut() {
    clearAdminToken();
    navigate("/settings");
  }

  if (!user || !ADMIN_EMAILS.includes(user.email.toLowerCase())) {
    return null;
  }

  if (!authed || reauthing) {
    return (
      <div className="page page-narrow">
        <div className="admin-auth-screen">
          <div className="admin-auth-icon">
            <ShieldIcon size={40} />
          </div>
          <h1>Admin access</h1>
          <p className="muted">
            {reauthing
              ? "Your admin session expired. Re-authenticate to continue."
              : "Verify your identity to enter the admin panel. Sessions last 5 minutes."}
          </p>
          {authError ? (
            <div className="admin-auth-error">
              <AlertTriangle size={15} />
              <span>{authError}</span>
            </div>
          ) : null}
          <div className="admin-auth-actions">
            <Button onClick={() => void handleAuth()} disabled={authLoading}>
              {authLoading ? "Verifying..." : "Authenticate"}
            </Button>
            <Button variant="secondary" onClick={handleSignOut}>
              Cancel
            </Button>
          </div>
          <p className="muted small admin-auth-note">
            Sessions are single-device. Opening the admin panel on another device or tab will invalidate this session.
          </p>
        </div>
      </div>
    );
  }

  const maxDailyCount = stats ? Math.max(...stats.daily_counts.map((d) => d.count), 1) : 1;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Admin panel</h1>
          <p className="muted">Platform overview, feature health, and LLM provider stats.</p>
        </div>
        <div className="toolbar">
          {expiresAt ? <TimeRemaining expiresAt={expiresAt} /> : null}
          <Button
            variant="secondary"
            icon={loading ? <Spinner size="sm" label="Refreshing" /> : <RefreshCw size={15} />}
            onClick={() => void loadData()}
            disabled={loading}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </Button>
          <Button variant="secondary" onClick={() => void handleAuth()} disabled={authLoading}>
            {authLoading ? "Renewing..." : "Renew session"}
          </Button>
          <Button variant="danger-outline" onClick={handleSignOut}>
            Exit
          </Button>
        </div>
      </header>

      {loadError ? (
        <div className="admin-error-banner">
          <AlertTriangle size={16} />
          <span>{loadError}</span>
        </div>
      ) : null}

      {stats ? (
        <>
          {/* Overview cards */}
          <section className="admin-stats-grid">
            <div className="admin-stat-card">
              <Users size={20} className="admin-stat-icon" />
              <p className="admin-stat-value">{stats.total_users.toLocaleString()}</p>
              <p className="admin-stat-label">Total users</p>
            </div>
            <div className="admin-stat-card">
              <Activity size={20} className="admin-stat-icon" />
              <p className="admin-stat-value">{stats.active_users_7d.toLocaleString()}</p>
              <p className="admin-stat-label">Active users (7d)</p>
            </div>
            <div className="admin-stat-card">
              <ScoreRiseIcon size={20} className="admin-stat-icon" />
              <p className="admin-stat-value">{stats.total_usage_events.toLocaleString()}</p>
              <p className="admin-stat-label">Feature calls logged</p>
            </div>
            <div className="admin-stat-card">
              <Zap size={20} className="admin-stat-icon" />
              <p className="admin-stat-value">{stats.total_tokens_used.toLocaleString()}</p>
              <p className="admin-stat-label">Tokens used (all time)</p>
            </div>
          </section>

          <AdminTokenUsage />

          {/* Feature usage ranked */}
          {stats.feature_stats.length > 0 ? (
            <section className="admin-section">
              <h2 className="admin-section-title">Feature usage</h2>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th>Calls</th>
                      <th>Errors</th>
                      <th>Error rate</th>
                      <th>Avg response</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.feature_stats.map((fs) => {
                      const healthy = fs.error_rate < 0.05;
                      const degraded = fs.error_rate >= 0.05 && fs.error_rate < 0.2;
                      return (
                        <tr key={fs.feature}>
                          <td>{formatFeatureName(fs.feature)}</td>
                          <td>{fs.call_count.toLocaleString()}</td>
                          <td>{fs.error_count.toLocaleString()}</td>
                          <td>
                            <span
                              className={`admin-badge ${
                                healthy
                                  ? "admin-badge--green"
                                  : degraded
                                  ? "admin-badge--yellow"
                                  : "admin-badge--red"
                              }`}
                            >
                              {pct(fs.error_rate)}
                            </span>
                          </td>
                          <td>{formatMs(fs.avg_ms)}</td>
                          <td>
                            {healthy ? (
                              <span className="admin-health admin-health--ok">
                                <CheckCircleIcon size={13} /> OK
                              </span>
                            ) : degraded ? (
                              <span className="admin-health admin-health--warn">
                                <AlertTriangle size={13} /> Degraded
                              </span>
                            ) : (
                              <span className="admin-health admin-health--error">
                                <CrossCircleIcon size={13} /> Failing
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* LLM provider health */}
          {stats.provider_stats.length > 0 ? (
            <section className="admin-section">
              <h2 className="admin-section-title">LLM provider health</h2>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Provider</th>
                      <th>Calls</th>
                      <th>Successes</th>
                      <th>Failures</th>
                      <th>Success rate</th>
                      <th>Avg response</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.provider_stats.map((ps) => (
                      <tr key={ps.provider}>
                        <td>
                          <strong>{formatProviderName(ps.provider)}</strong>
                        </td>
                        <td>{ps.call_count.toLocaleString()}</td>
                        <td className="admin-cell-green">{ps.success_count.toLocaleString()}</td>
                        <td className="admin-cell-red">{ps.error_count.toLocaleString()}</td>
                        <td>
                          <span
                            className={`admin-badge ${
                              ps.success_rate >= 0.95
                                ? "admin-badge--green"
                                : ps.success_rate >= 0.8
                                ? "admin-badge--yellow"
                                : "admin-badge--red"
                            }`}
                          >
                            {pct(ps.success_rate)}
                          </span>
                        </td>
                        <td>{formatMs(ps.avg_ms)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* Daily activity */}
          {stats.daily_counts.length > 0 ? (
            <section className="admin-section">
              <h2 className="admin-section-title">Daily activity (last 14 days)</h2>
              <div className="admin-table-wrap">
                <table className="admin-table admin-activity-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Events</th>
                      <th style={{ width: "100%" }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.daily_counts.map((dc) => (
                      <tr key={dc.date}>
                        <td className="admin-cell-date">{formatDate(dc.date)}</td>
                        <td className="admin-cell-count">{dc.count.toLocaleString()}</td>
                        <td>
                          <DailyActivityBar count={dc.count} max={maxDailyCount} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* Error breakdown */}
          {stats.error_breakdown.length > 0 ? (
            <section className="admin-section">
              <h2 className="admin-section-title">Error breakdown</h2>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Error type</th>
                      <th>Feature</th>
                      <th>Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.error_breakdown.map((eb, i) => (
                      <tr key={i}>
                        <td>
                          <span className="admin-badge admin-badge--red">{eb.error_type}</span>
                        </td>
                        <td>{formatFeatureName(eb.feature)}</td>
                        <td>{eb.count.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

        </>
      ) : loading ? (
        <>
          <SkeletonStatGrid count={4} label="Loading admin stats" />
          <SkeletonList rows={5} label="Loading user roster" />
        </>
      ) : null}

      {/* Feature surveys */}
      {surveys && surveys.summary.length > 0 ? (
        <section className="admin-section">
          <h2 className="admin-section-title">Feature surveys</h2>
          <div className="admin-survey-grid">
            {surveys.summary.map((s) => (
              <div key={s.feature} className="admin-survey-card">
                <span className="admin-survey-feature">{formatFeatureName(s.feature)}</span>
                <div className="admin-survey-score">
                  <strong className="admin-survey-rating">
                    {s.avg_rating.toFixed(1)}
                    <span className="admin-survey-rating-max">/5</span>
                  </strong>
                  <div
                    className="admin-rating-meter"
                    style={{ "--fill": `${(s.avg_rating / 5) * 100}%` } as CSSProperties}
                    aria-hidden="true"
                  >
                    <span className="admin-rating-meter-track">★★★★★</span>
                    <span className="admin-rating-meter-fill">★★★★★</span>
                  </div>
                </div>
                <span className="muted small">
                  {s.count} response{s.count === 1 ? "" : "s"}
                </span>
              </div>
            ))}
          </div>
          {surveys.recent.some((r) => r.comment) ? (
            <div className="admin-survey-comments">
              <h3 className="admin-survey-comments-title">Recent comments</h3>
              {surveys.recent
                .filter((r) => r.comment)
                .slice(0, 15)
                .map((r) => (
                  <div key={r.id} className="admin-survey-comment">
                    <div className="admin-survey-comment-head">
                      <span className="admin-badge admin-badge--muted">{formatFeatureName(r.feature)}</span>
                      <span
                        className="admin-rating-meter admin-rating-meter--sm"
                        style={{ "--fill": `${(r.rating / 5) * 100}%` } as CSSProperties}
                        aria-label={`${r.rating} out of 5`}
                      >
                        <span className="admin-rating-meter-track" aria-hidden="true">★★★★★</span>
                        <span className="admin-rating-meter-fill" aria-hidden="true">★★★★★</span>
                      </span>
                      <span className="admin-cell-date">{new Date(r.created_at).toLocaleDateString()}</span>
                    </div>
                    <p className="admin-survey-comment-text">{r.comment}</p>
                  </div>
                ))}
            </div>
          ) : null}
        </section>
      ) : surveys && surveys.summary.length === 0 && !loading ? (
        <section className="admin-section">
          <h2 className="admin-section-title">Feature surveys</h2>
          <p className="muted small">No survey responses yet.</p>
        </section>
      ) : null}

      {authed ? <AdminLectureRequests /> : null}

      {authed ? <AdminModeration onUserChanged={replaceUser} /> : null}

      {banTarget ? (
        <BanModal
          email={banTarget.email}
          onCancel={() => setBanTarget(null)}
          onConfirm={async (reason) => {
            replaceUser(await banUser(banTarget.id, reason));
            setBanTarget(null);
          }}
        />
      ) : null}

      {/* Authenticated user roster */}
      {(() => {
        const realUsers = users.filter((u) => !u.email.endsWith("@nosey.guest"));
        const guestUsers = users.filter((u) => u.email.endsWith("@nosey.guest"));
        return (
          <>
            <section className="admin-section">
              <h2 className="admin-section-title">Authenticated users ({realUsers.length})</h2>
              {betaError ? <p className="admin-error small">{betaError}</p> : null}
              {realUsers.length === 0 && !loading ? (
                <p className="muted small">No authenticated users found.</p>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table admin-users-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Verified</th>
                        <th>Admin</th>
                        <th>Beta</th>
                        <th>Status</th>
                        <th>Joined</th>
                      </tr>
                    </thead>
                    <tbody>
                      {realUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="admin-cell-id">#{u.id}</td>
                          <td>{u.full_name ?? <span className="muted">-</span>}</td>
                          <td className="admin-cell-email">{u.email}</td>
                          <td>
                            <span className={`admin-badge ${u.email_verified ? "admin-badge--green" : "admin-badge--muted"}`}>
                              {u.email_verified ? "Yes" : "No"}
                            </span>
                          </td>
                          <td>
                            {u.is_admin ? (
                              <span className="admin-badge admin-badge--blue">Admin</span>
                            ) : (
                              <span className="muted">-</span>
                            )}
                          </td>
                          <td>
                            {u.is_admin ? (
                              <span className="admin-badge admin-badge--green" title="Admins always have beta access">
                                Yes (admin)
                              </span>
                            ) : (
                              <Dropdown
                                bare
                                label={`Beta access for ${u.email}`}
                                className={`admin-beta-select ${u.is_beta ? "admin-beta-select--on" : ""}`}
                                value={u.is_beta ? "true" : "false"}
                                options={BETA_OPTIONS}
                                onChange={(value) => handleSetBeta(u, value === "true")}
                                disabled={betaUpdating === u.id}
                                title="Set beta access for this user"
                              />
                            )}
                          </td>
                          <td>{banCell(u)}</td>
                          <td className="admin-cell-date">
                            {new Date(u.created_at).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="admin-section">
              <h2 className="admin-section-title">Guest sessions ({guestUsers.length})</h2>
              {guestUsers.length === 0 && !loading ? (
                <p className="muted small">No guest sessions found.</p>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table admin-users-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Token (email)</th>
                        <th>Status</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {guestUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="admin-cell-id">#{u.id}</td>
                          <td className="admin-cell-email">{u.email}</td>
                          <td>{banCell(u)}</td>
                          <td className="admin-cell-date">
                            {new Date(u.created_at).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        );
      })()}
    </div>
  );
}
