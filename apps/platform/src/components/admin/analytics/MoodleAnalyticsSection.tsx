import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Info,
  Loader2,
  MinusCircle,
  RefreshCw,
  UserCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type {
  MoodleMetricFamily,
  MoodleMetricValue,
  MoodleReportCheck,
  MoodleReporting,
} from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleActions, useMoodleReporting } from "@/hooks/useMoodle";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDateTime } from "../orders/orderMeta";

/**
 * Moodle Analytics (Stage L3) — Super Admin portal only. Aggregate totals read from the TST LMS (Moodle) by the server
 * through Moodle Report Builder reports, kept apart from TST Platform figures and always labelled "Moodle LMS".
 * Only validated counts reach this page, never a learner record. A figure that could not be read is shown as
 * unavailable, never as 0 (0 is a real value). After a failed sync the previous successful snapshot stays on show.
 * The page never talks to Moodle: "Sync Now" asks the platform server to read Moodle.
 */

const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso) : "—");
const count = (n: number) => n.toLocaleString("en-US");

const FAMILIES: { id: MoodleMetricFamily; title: string; icon: ReactNode }[] = [
  { id: "learners", title: "Learners", icon: <UserCheck className="size-4" /> },
  { id: "courses", title: "Courses", icon: <BookOpen className="size-4" /> },
  { id: "enrolments", title: "Enrolments", icon: <GraduationCap className="size-4" /> },
  { id: "completions", title: "Completions", icon: <CheckCircle2 className="size-4" /> },
];

const UNAVAILABLE: Record<Exclude<MoodleMetricValue["status"], "ok">, string> = {
  not_configured: "No Moodle report set",
  not_verified: "Not verified: completion data not confirmed",
};

const CHECK_ICON: Record<MoodleReportCheck["status"], ReactNode> = {
  pass: <CheckCircle2 className="size-3.5 text-success" />,
  warn: <AlertTriangle className="size-3.5 text-warning-foreground" />,
  fail: <XCircle className="size-3.5 text-destructive" />,
  skip: <MinusCircle className="size-3.5 text-muted-foreground" />,
};

function MetricTile({ m }: { m: MoodleMetricValue }) {
  const ok = m.status === "ok" && m.value !== null;
  return (
    <div
      data-metric={m.key}
      data-status={m.status}
      className="rounded-lg border border-border bg-background px-4 py-3"
    >
      <p className="text-xs font-medium text-muted-foreground">{m.label}</p>
      {ok ? (
        <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{count(m.value as number)}</p>
      ) : (
        <p className="mt-1 text-sm font-medium text-muted-foreground">
          Unavailable
          <span className="block text-xs font-normal">
            {m.status === "ok" ? "No value" : UNAVAILABLE[m.status]}
          </span>
        </p>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">
        {m.reportId !== null ? `Moodle report ${m.reportId}` : "Source: Moodle LMS"}
      </p>
    </div>
  );
}

function Checks({ checks }: { checks: MoodleReportCheck[] }) {
  if (!checks.length) return null;
  return (
    <ul aria-label="Consistency checks" className="space-y-1 text-xs text-muted-foreground">
      {checks.map((c) => (
        <li key={c.id} data-check={c.id} data-status={c.status} className="flex items-start gap-2">
          <span className="mt-0.5 shrink-0">{CHECK_ICON[c.status]}</span>
          <span>
            <span className="font-medium text-foreground">{c.label}:</span> {c.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

function FailedSync({ r }: { r: MoodleReporting }) {
  const last = r.lastSync;
  if (!last || last.status !== "failed" || (r.snapshot && last.id < r.snapshot.syncId)) return null;
  const failed = (last.metrics ?? []).filter((m) => m.status === "failed" || m.status === "skipped");
  return (
    <div
      role="alert"
      data-testid="moodle-sync-failed"
      className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm"
    >
      <p className="flex items-center gap-2 font-medium text-destructive">
        <XCircle className="size-4" /> The last Moodle sync failed ({when(last.finishedAt)})
      </p>
      <p className="mt-1 text-foreground">{last.message}</p>
      {failed.length ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {failed.map((m) => (
            <li key={m.key}>
              <span className="font-medium text-foreground">{m.label}</span>
              {m.reportId !== null ? ` (report ${m.reportId})` : ""}: {m.message}
            </li>
          ))}
        </ul>
      ) : null}
      {last.checks?.some((c) => c.status === "fail") ? (
        <div className="mt-2">
          <Checks checks={last.checks.filter((c) => c.status === "fail")} />
        </div>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        {r.snapshot
          ? `Nothing from this sync was saved. The figures below are the previous successful snapshot (${when(r.snapshot.capturedAt)}).`
          : "Nothing from this sync was saved, and there is no earlier snapshot."}
      </p>
    </div>
  );
}

export function MoodleAnalyticsSection() {
  const q = useMoodleReporting();
  const { sync } = useMoodleActions();
  const [busy, setBusy] = useState(false);
  if (q.error) {
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load Moodle analytics"
          description="Moodle figures come from the platform server. Try again."
          onRetry={q.refetch}
        />
      </div>
    );
  }
  const r = q.data;
  if (q.loading || !r) return <Skeleton className="h-96 rounded-xl" aria-busy="true" />;
  const snap = r.snapshot;

  async function onSync() {
    setBusy(true);
    try {
      const res = await sync();
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (e) {
      toast.error(e instanceof ApiError && e.status === 409 ? e.message : errorMessage(e, "Couldn't sync with Moodle."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="moodle-analytics-title"
      data-testid="moodle-analytics"
      className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="moodle-analytics-title" className="flex flex-wrap items-center gap-2 text-base font-semibold">
            Moodle LMS
            <ToneBadge tone="info" label={`Source: ${r.source.label}`} />
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Aggregate totals read from the TST LMS
            {r.source.siteUrl ? ` (${r.source.siteUrl})` : ""}. Kept separate from TST Platform
            figures; the period and filters of the other tabs don't apply here.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          <Button size="sm" onClick={onSync} disabled={!r.canSync || busy} aria-describedby="moodle-sync-why">
            {busy || r.running ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {busy || r.running ? "Syncing…" : "Sync Now"}
          </Button>
          {!r.canSync && r.cannotSyncReason ? (
            <p id="moodle-sync-why" className="max-w-xs text-xs text-muted-foreground sm:text-right">
              {r.cannotSyncReason}{" "}
              <Link to="/lms" className="underline underline-offset-2">
                Set up in LMS → Moodle
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <dl className="grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3" aria-live="polite">
        <div>
          <dt className="inline">Last successful sync: </dt>
          <dd className="inline font-medium text-foreground" data-testid="moodle-last-success">
            {snap ? when(snap.capturedAt) : "never"}
          </dd>
        </div>
        <div>
          <dt className="inline">Reporting period: </dt>
          <dd className="inline font-medium text-foreground">
            {snap ? `Totals as at ${when(snap.period.end)}` : "—"}
          </dd>
        </div>
        <div>
          <dt className="inline">Moodle version: </dt>
          <dd className="inline font-medium text-foreground">{snap?.siteRelease ?? "—"}</dd>
        </div>
      </dl>

      {r.running ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> A sync has been running since {when(r.running.startedAt)}.
        </p>
      ) : null}

      <FailedSync r={r} />

      {!snap ? (
        <div data-testid="moodle-no-data" className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
          <Info className="mx-auto size-5 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No Moodle figures yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            They appear after the first successful sync. Nothing is estimated or filled in.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {FAMILIES.map((f) => {
            const items = snap.metrics.filter((m) => m.family === f.id);
            return (
              <div key={f.id} role="group" aria-label={`Moodle ${f.title.toLowerCase()}`}>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <span className="text-primary">{f.icon}</span>
                  {f.title}
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {items.map((m) => (
                    <MetricTile key={m.key} m={m} />
                  ))}
                </div>
              </div>
            );
          })}
          <Checks checks={snap.checks} />
        </div>
      )}

      {r.history.length ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Sync history ({r.history.length})</summary>
          <table className="mt-2 w-full text-left">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Started</th>
                <th className="py-1 pr-3 font-medium">Result</th>
                <th className="py-1 pr-3 font-medium">Time</th>
                <th className="py-1 pr-3 font-medium">Requests</th>
                <th className="py-1 font-medium">Message</th>
              </tr>
            </thead>
            <tbody>
              {r.history.map((h) => (
                <tr key={h.id} className="border-t border-border align-top">
                  <td className="py-1 pr-3 whitespace-nowrap">{when(h.startedAt)}</td>
                  <td className="py-1 pr-3">
                    <ToneBadge tone={h.status === "succeeded" ? "success" : "danger"} label={h.status === "succeeded" ? "Succeeded" : "Failed"} />
                  </td>
                  <td className="py-1 pr-3 whitespace-nowrap">{h.durationMs !== null ? `${(h.durationMs / 1000).toFixed(1)} s` : "—"}</td>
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
