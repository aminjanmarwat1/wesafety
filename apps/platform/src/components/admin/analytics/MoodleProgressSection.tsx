import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Info, Loader2, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type { MoodleProgress, MoodleProgressRow, MoodleProgressState } from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleActions, useMoodleProgress } from "@/hooks/useMoodle";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDateTime } from "../orders/orderMeta";

/**
 * Moodle Progress (Stage L6) — Super Admin portal only. Learner course completion read from the TST LMS (Moodle) by the
 * platform server (read-only), kept apart from TST Platform progress and every KPI, always labelled "Moodle LMS".
 * complete / incomplete are Moodle-confirmed; unavailable means Moodle has no completion data; unknown is never shown
 * as a result. A percentage appears only when Moodle supplied one; Moodle provides no completion date. The page never
 * talks to Moodle: "Sync now" asks the platform server to read Moodle.
 */

const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso) : "—");
const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const STATES: {
  id: MoodleProgressState;
  label: string;
  tone: "success" | "info" | "neutral" | "warning";
  help: string;
}[] = [
  {
    id: "complete",
    label: "Complete",
    tone: "success",
    help: "Moodle confirms the course is complete",
  },
  {
    id: "incomplete",
    label: "Incomplete",
    tone: "info",
    help: "Moodle confirms the course is not yet complete",
  },
  {
    id: "unavailable",
    label: "Unavailable",
    tone: "neutral",
    help: "Moodle has no completion data for it",
  },
  { id: "unknown", label: "Unknown", tone: "warning", help: "Not verified: not shown as a result" },
];
const STATE = Object.fromEntries(STATES.map((s) => [s.id, s])) as Record<
  MoodleProgressState,
  (typeof STATES)[number]
>;

const REASON: Record<string, string> = {
  no_link: "No Moodle link",
  link_unreadable: "Link can't be decrypted",
  not_mapped: "Course mapping inactive",
  mapping_unverified: "Course mapping not verified",
  identity_unverified: "Moodle account not verified",
  not_listed: "Not listed by Moodle",
  withheld: "Withheld by Moodle",
  invalid_answer: "Unusable Moodle answer",
  incomplete_answer: "Incomplete Moodle answer",
  request_failed: "Moodle request failed",
  completion_disabled: "Completion tracking off",
  not_tracked: "Learner not tracked",
  no_criteria: "No completion criteria",
};

function ProgressRow({ r }: { r: MoodleProgressRow }) {
  const s = STATE[r.state];
  return (
    <tr
      data-testid="moodle-progress-row"
      data-state={r.state}
      data-learner={r.learner.code}
      className="border-t border-border align-top"
    >
      <td className="py-2 pr-3">
        <span className="font-medium text-foreground">{r.learner.code}</span>
        <span className="block text-muted-foreground">{r.learner.name}</span>
      </td>
      <td className="py-2 pr-3">
        <span className="text-foreground">{r.course.code}</span>
        <span className="block text-muted-foreground">{r.course.title}</span>
        {r.enrollment ? (
          <span className="block text-muted-foreground">{r.enrollment.code}</span>
        ) : null}
      </td>
      <td className="py-2 pr-3">
        {r.moodleCourse ? (
          <>
            <span className="text-foreground">Moodle course {r.moodleCourse.id}</span>
            {r.moodleCourse.name ? (
              <span className="block text-muted-foreground">{r.moodleCourse.name}</span>
            ) : null}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="py-2 pr-3">
        <ToneBadge
          tone={s.tone}
          label={
            r.confirmed
              ? s.label
              : `${s.label}${r.reason ? ` · ${REASON[r.reason] ?? r.reason}` : ""}`
          }
        />
      </td>
      <td
        className="py-2 pr-3 whitespace-nowrap tabular-nums"
        data-testid="moodle-progress-percentage"
      >
        {r.confirmed && r.percentage !== null ? (
          `${r.percentage}%`
        ) : (
          <span className="text-muted-foreground">Not provided</span>
        )}
      </td>
      <td className="py-2 pr-3 text-muted-foreground" data-testid="moodle-progress-date">
        {r.state === "complete" ? "Not provided by Moodle" : "—"}
      </td>
      <td className="py-2 pr-3 whitespace-nowrap">{when(r.stateAt)}</td>
      <td className="py-2 text-muted-foreground">
        {r.message}
        {r.lastError ? (
          <span className="mt-1 block text-destructive" data-testid="moodle-progress-error">
            Last read failed ({when(r.lastErrorAt)}): {r.lastError}
            {r.confirmed ? " The result shown is the previous one." : ""}
          </span>
        ) : null}
      </td>
    </tr>
  );
}

function LastSyncNotice({ d }: { d: MoodleProgress }) {
  const last = d.lastSync;
  if (!last || last.status === "succeeded") return null;
  return (
    <div
      role="alert"
      data-testid="moodle-progress-sync-problem"
      className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm"
    >
      <p className="flex items-center gap-2 font-medium text-destructive">
        <XCircle className="size-4" /> The last progress sync{" "}
        {last.status === "partial" ? "was incomplete" : "failed"} ({when(last.finishedAt)})
      </p>
      <p className="mt-1 text-foreground">{last.message}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Rows that could not be read keep their previous result.
      </p>
    </div>
  );
}

function Links({ d }: { d: MoodleProgress }) {
  const { createProgressLink, deleteProgressLink } = useMoodleActions();
  const [student, setStudent] = useState("");
  const [moodleUser, setMoodleUser] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);

  async function onCreate() {
    const next: Record<string, string> = {};
    if (!student) next["studentId"] = "Choose the platform learner.";
    if (!/^\d{1,18}$/.test(moodleUser.trim()) || Number(moodleUser) < 1)
      next["moodleUserId"] = "Enter the existing Moodle user ID (a whole number).";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await createProgressLink({
        studentId: Number(student),
        moodleUserId: Number(moodleUser.trim()),
      });
      toast.success("Learner linked. The Moodle account is verified at the next sync.");
      setStudent("");
      setMoodleUser("");
    } catch (e) {
      const msg = errorMessage(e, "Couldn't link the learner.");
      setErrors(e instanceof ApiError && Object.keys(e.errors).length ? e.errors : { form: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: number) {
    setBusy(true);
    try {
      await deleteProgressLink(id);
      toast.success("Learner link removed with its Moodle progress rows.");
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't remove the link."));
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  return (
    <section
      aria-labelledby="moodle-links-title"
      data-testid="moodle-progress-links"
      className="space-y-3 rounded-lg border border-border p-4"
    >
      <div>
        <h3 id="moodle-links-title" className="text-sm font-medium">
          Learner links
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Progress is matched only through a Moodle user ID you enter for an existing Moodle
          account, never by name. Each sync checks the account first (it exists and its email
          address matches the platform learner&apos;s); until then the learner&apos;s progress is
          unknown. Nothing is created or changed in Moodle.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-[2fr_1fr_auto]">
        <div className="space-y-1">
          <select
            aria-label="Platform learner"
            className={selectClass}
            value={student}
            onChange={(e) => setStudent(e.target.value)}
          >
            <option value="">Choose a platform learner…</option>
            {d.unlinkedLearners.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-destructive">{errors["studentId"]}</p>
        </div>
        <div className="space-y-1">
          <Input
            aria-label="Existing Moodle user ID"
            inputMode="numeric"
            placeholder="Moodle user ID"
            value={moodleUser}
            aria-invalid={errors["moodleUserId"] ? true : undefined}
            onChange={(e) => setMoodleUser(e.target.value)}
          />
          <p className="text-xs text-destructive">{errors["moodleUserId"]}</p>
        </div>
        <Button size="sm" onClick={onCreate} disabled={busy}>
          Link learner
        </Button>
      </div>
      {errors["form"] ? <p className="text-xs text-destructive">{errors["form"]}</p> : null}
      {d.links.length ? (
        <table className="w-full text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 pr-3 font-medium">Learner</th>
              <th className="py-1 pr-3 font-medium">Moodle user ID</th>
              <th className="py-1 pr-3 font-medium">Moodle account</th>
              <th className="py-1 pr-3 font-medium">Linked</th>
              <th className="py-1 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {d.links.map((l) => (
              <tr
                key={l.id}
                data-testid="moodle-progress-link"
                data-learner={l.learner.code}
                data-verify={l.verifyState}
                className="border-t border-border align-top"
              >
                <td className="py-1 pr-3">
                  {l.learner.code} · {l.learner.name}
                </td>
                <td className="py-1 pr-3 tabular-nums">{l.moodleUserId}</td>
                <td className="py-1 pr-3">
                  <ToneBadge
                    tone={
                      l.verifyState === "verified"
                        ? "success"
                        : l.verifyState === "failed"
                          ? "danger"
                          : "neutral"
                    }
                    label={
                      l.verifyState === "verified"
                        ? "Verified"
                        : l.verifyState === "failed"
                          ? "Not verified"
                          : "Not checked yet"
                    }
                  />
                  {l.verifyMessage ? (
                    <span className="mt-0.5 block text-muted-foreground">{l.verifyMessage}</span>
                  ) : null}
                </td>
                <td className="py-1 pr-3 whitespace-nowrap">
                  {when(l.createdAt)}
                  {l.createdBy ? ` · ${l.createdBy}` : ""}
                </td>
                <td className="py-1 text-right whitespace-nowrap">
                  {confirming === l.id ? (
                    <span className="inline-flex items-center gap-1">
                      <span className="text-muted-foreground">
                        Remove the link and its progress rows?
                      </span>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => void onDelete(l.id)}
                      >
                        Remove
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirming(null)}
                      >
                        Cancel
                      </Button>
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setConfirming(l.id)}
                    >
                      Remove link
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-xs text-muted-foreground">No learner is linked yet.</p>
      )}
    </section>
  );
}

function Retention({ d }: { d: MoodleProgress }) {
  const { saveProgressSettings } = useMoodleActions();
  const [days, setDays] = useState(String(d.retention.days));
  const [busy, setBusy] = useState(false);
  async function onSave() {
    setBusy(true);
    try {
      await saveProgressSettings(Number(days));
      toast.success("Moodle progress retention saved.");
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't save the retention period."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-labelledby="moodle-retention-title"
      data-testid="moodle-progress-retention"
      className="space-y-2 rounded-lg border border-border p-4"
    >
      <h3 id="moodle-retention-title" className="text-sm font-medium">
        Retention
      </h3>
      <p className="text-xs text-muted-foreground">
        Progress rows not checked for this many days, and older syncs, are deleted (
        {d.retention.min}–{d.retention.max} days). Last set {when(d.retention.setAt)}
        {d.retention.setBy ? ` by ${d.retention.setBy}` : ""}.
      </p>
      <div className="flex items-center gap-2">
        <Input
          aria-label="Retention in days"
          inputMode="numeric"
          className="w-28"
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
        <span className="text-xs text-muted-foreground">days</span>
        <Button size="sm" variant="outline" onClick={onSave} disabled={busy}>
          Save retention
        </Button>
      </div>
    </section>
  );
}

export function MoodleProgressSection() {
  const [filter, setFilter] = useState<MoodleProgressState | "">("");
  const q = useMoodleProgress(filter);
  const { syncProgress } = useMoodleActions();
  const [busy, setBusy] = useState(false);
  if (q.error) {
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load Moodle progress"
          description="Moodle progress comes from the platform server. Try again."
          onRetry={q.refetch}
        />
      </div>
    );
  }
  const d = q.data;
  if (q.loading || !d) return <Skeleton className="h-96 rounded-xl" aria-busy="true" />;
  const notSynced = Math.max(0, d.scope.total - d.scope.stored);

  async function onSync() {
    setBusy(true);
    try {
      const res = await syncProgress();
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (e) {
      toast.error(
        e instanceof ApiError && e.status === 409
          ? e.message
          : errorMessage(e, "Couldn't sync Moodle progress."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="moodle-progress-title"
      data-testid="moodle-progress"
      className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="moodle-progress-title"
            className="flex flex-wrap items-center gap-2 text-base font-semibold"
          >
            Moodle Progress
            <ToneBadge tone="info" label={`Source: ${d.source.label}`} />
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Course completion read from the TST LMS
            {d.source.siteUrl ? ` (${d.source.siteUrl})` : ""}, read-only. Kept separate from TST
            Platform progress and KPI figures; the period and filters of the other tabs don&apos;t
            apply here.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          <Button
            size="sm"
            onClick={onSync}
            disabled={!d.canSync || busy}
            aria-describedby="moodle-progress-sync-why"
          >
            {busy || d.running ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            {busy || d.running ? "Syncing…" : "Sync now"}
          </Button>
          {!d.canSync && d.cannotSyncReason ? (
            <p
              id="moodle-progress-sync-why"
              data-testid="moodle-progress-why"
              className="max-w-xs text-xs text-muted-foreground sm:text-right"
            >
              {d.cannotSyncReason}{" "}
              <Link to="/lms" className="underline underline-offset-2">
                Set up in LMS → Moodle
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <dl
        className="grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3"
        aria-live="polite"
      >
        <div>
          <dt className="inline">Last successful sync: </dt>
          <dd
            className="inline font-medium text-foreground"
            data-testid="moodle-progress-last-success"
          >
            {d.lastSuccessfulSync ? when(d.lastSuccessfulSync.finishedAt) : "never"}
          </dd>
        </div>
        <div>
          <dt className="inline">Moodle version: </dt>
          <dd className="inline font-medium text-foreground">
            {d.lastSync?.siteRelease ?? d.source.siteRelease ?? "—"}
          </dd>
        </div>
        <div>
          <dt className="inline">Capability: </dt>
          <dd className="inline font-medium text-foreground">
            Progress tracking {d.capability.enabled ? "on" : "off"} (own read-only token)
          </dd>
        </div>
        <div>
          <dt className="inline">Limits per sync: </dt>
          <dd className="inline font-medium text-foreground" data-testid="moodle-progress-limits">
            {d.limits.maxLearners} learners, {d.limits.timeLimitSeconds} seconds
          </dd>
        </div>
      </dl>

      {d.running ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> A progress sync has been running since{" "}
          {when(d.running.startedAt)}.
        </p>
      ) : null}

      <LastSyncNotice d={d} />

      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        role="group"
        aria-label="Moodle progress by status"
      >
        {STATES.map((s) => (
          <div
            key={s.id}
            data-count={s.id}
            className="rounded-lg border border-border bg-background px-4 py-3"
          >
            <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {d.counts[s.id].toLocaleString("en-US")}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">{s.help}</p>
          </div>
        ))}
      </div>
      {notSynced ? (
        <p className="text-xs text-muted-foreground" data-testid="moodle-progress-not-synced">
          {notSynced} learner {notSynced === 1 ? "course has" : "courses have"} not been
          synchronised yet.
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <label htmlFor="moodle-progress-filter" className="text-xs text-muted-foreground">
          Status
        </label>
        <select
          id="moodle-progress-filter"
          className={`${selectClass} w-48`}
          value={filter}
          onChange={(e) => setFilter(e.target.value as MoodleProgressState | "")}
        >
          <option value="">All statuses</option>
          {STATES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {d.rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs" aria-label="Moodle learner progress">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Learner</th>
                <th className="py-1 pr-3 font-medium">Platform course</th>
                <th className="py-1 pr-3 font-medium">Mapped Moodle course</th>
                <th className="py-1 pr-3 font-medium">Completion status</th>
                <th className="py-1 pr-3 font-medium">Moodle progress</th>
                <th className="py-1 pr-3 font-medium">Completion date</th>
                <th className="py-1 pr-3 font-medium">Reported by Moodle</th>
                <th className="py-1 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <ProgressRow key={r.id} r={r} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          data-testid="moodle-progress-empty"
          className="rounded-lg border border-dashed border-border px-4 py-8 text-center"
        >
          <Info className="mx-auto size-5 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">
            No Moodle progress {filter ? "with this status" : "yet"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Rows appear after a sync, for learners with an active or completed platform enrolment in
            a course mapped to Moodle. Nothing is estimated or filled in.
          </p>
        </div>
      )}

      <Links d={d} />
      <Retention key={d.retention.days} d={d} />

      <details className="text-xs" data-testid="moodle-progress-access">
        <summary className="cursor-pointer text-muted-foreground">
          Access history ({d.access.length})
        </summary>
        <ul className="mt-2 space-y-1">
          {d.access.map((a, i) => (
            <li key={i} className="text-muted-foreground">
              <span className="text-foreground">{when(a.at)}</span> · {a.actor ?? "Unknown user"} ·{" "}
              {a.description}
            </li>
          ))}
        </ul>
      </details>

      {d.history.length ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            Sync history ({d.history.length})
          </summary>
          <table className="mt-2 w-full text-left">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Started</th>
                <th className="py-1 pr-3 font-medium">Result</th>
                <th className="py-1 pr-3 font-medium">Learners</th>
                <th className="py-1 pr-3 font-medium">Requests</th>
                <th className="py-1 font-medium">Message</th>
              </tr>
            </thead>
            <tbody>
              {d.history.map((h) => (
                <tr key={h.id} className="border-t border-border align-top">
                  <td className="py-1 pr-3 whitespace-nowrap">{when(h.startedAt)}</td>
                  <td className="py-1 pr-3">
                    <ToneBadge
                      tone={
                        h.status === "succeeded"
                          ? "success"
                          : h.status === "partial"
                            ? "warning"
                            : "danger"
                      }
                      label={
                        h.status === "succeeded"
                          ? "Succeeded"
                          : h.status === "partial"
                            ? "Partial"
                            : "Failed"
                      }
                    />
                  </td>
                  <td className="py-1 pr-3 whitespace-nowrap">{h.learnersRead}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">
                    {h.requests}
                    {h.retries ? ` (${h.retries} retried)` : ""}
                  </td>
                  <td className="py-1 text-muted-foreground">{h.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </section>
  );
}
