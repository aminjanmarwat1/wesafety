import {
  Activity,
  ClipboardList,
  Gauge,
  History,
  ListChecks,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { MoodleReadiness, MoodleStatus, MoodleStatusCheck } from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleStatus } from "@/hooks/useMoodle";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDateTime } from "../orders/orderMeta";
import { SettingsCard } from "../settings/SettingsBits";

/**
 * Moodle integration status (Stage L7) — Super Admin only (LMS → Moodle status). The handover screen: readiness of
 * every integration area, the Moodle release and its security support, explicit blockers to production activation,
 * what the TST LMS administrator still has to provide, failed and uncertain operations, and the LMS audit trail.
 * Everything comes from GET /api/lms/moodle/status, which reads the platform's own records and never contacts Moodle.
 * READY appears only after the owner has signed off an area's staging validation (LMS_STAGING_VERIFIED).
 */

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const READINESS: Record<MoodleReadiness, { label: string; tone: Tone }> = {
  ready: { label: "READY", tone: "success" },
  warning: { label: "WARNING", tone: "warning" },
  blocked: { label: "BLOCKED", tone: "danger" },
  not_verified: { label: "NOT VERIFIED", tone: "neutral" },
};

const CHECK: Record<MoodleStatusCheck["status"], { label: string; tone: Tone }> = {
  ok: { label: "OK", tone: "success" },
  ...READINESS,
};

const CAP_STATUS: Record<
  MoodleStatus["capabilities"][number]["status"],
  { label: string; tone: Tone }
> = {
  on: { label: "On", tone: "success" },
  off: { label: "Off", tone: "neutral" },
  unused: { label: "Not used yet", tone: "neutral" },
  blocked: { label: "Blocked", tone: "danger" },
};

const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso) : "—");

function Readiness({ status }: { status: MoodleReadiness }) {
  return <ToneBadge tone={READINESS[status].tone} label={READINESS[status].label} />;
}

function Production({
  d,
  refetch,
  loading,
}: {
  d: MoodleStatus;
  refetch: () => void;
  loading: boolean;
}) {
  return (
    <div
      data-testid="moodle-status-production"
      data-status={d.production.status}
      className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-foreground">Production activation:</span>
        <Readiness status={d.production.status} />
        <span className="text-muted-foreground">{d.production.message}</span>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={loading}
          onClick={refetch}
        >
          {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Refresh
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        READY = nothing blocks it and its staging validation is signed off · WARNING = usable, needs
        attention · BLOCKED = can't be used now · NOT VERIFIED = nothing blocks it here, but staging
        validation is not signed off. Staging sign-off is a server setting ({d.staging.setting}
        {d.staging.verified.length ? `: ${d.staging.verified.join(", ")}` : ": none"}). Status as of{" "}
        {when(d.generatedAt)}; this screen never contacts Moodle.
      </p>
    </div>
  );
}

function Areas({ d }: { d: MoodleStatus }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section
        data-testid="moodle-status-version"
        data-status={d.version.status}
        className="rounded-xl border border-border bg-card p-4 shadow-card"
      >
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">Moodle version and security support</h3>
          <Readiness status={d.version.status} />
        </div>
        <p className="mt-2 text-sm">
          Release: <span className="font-medium">{d.version.release ?? "not known yet"}</span>
          {d.version.expected ? ` · expected ${d.version.expected}` : ""}
          {d.version.matchesExpected === false ? " (does not match)" : ""}
        </p>
        {d.version.support ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {d.version.support.message}
            {d.version.support.securityEnds
              ? ` Security support ends ${d.version.support.securityEnds}.`
              : ""}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            No connection test has reported a release yet.
          </p>
        )}
      </section>
      {d.areas.map((a) => (
        <section
          key={a.key}
          data-testid="moodle-status-area"
          data-area={a.key}
          data-status={a.status}
          className="rounded-xl border border-border bg-card p-4 shadow-card"
        >
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">{a.label}</h3>
            <Readiness status={a.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{a.summary}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Last success: {when(a.lastSuccessAt)}
          </p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {a.checks.map((k) => (
              <li key={k.label} className="flex items-start gap-2">
                <span className="shrink-0">
                  <ToneBadge tone={CHECK[k.status].tone} label={CHECK[k.status].label} />
                </span>
                <span>
                  <span className="font-medium">{k.label}:</span> {k.message}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Blockers({ d }: { d: MoodleStatus }) {
  return (
    <SettingsCard
      id="moodle-status-blockers"
      icon={<ShieldAlert className="size-4" />}
      title="Blockers to production activation"
      description="Every item must be resolved, and every area's staging validation signed off, before the integration is activated in production."
      flush={false}
    >
      {d.blockers.length ? (
        <ul data-testid="moodle-status-blockers" className="space-y-1.5 text-sm">
          {d.blockers.map((b, i) => (
            <li
              key={`${b.area}:${b.label}:${i}`}
              data-testid="moodle-status-blocker"
              className="flex gap-2"
            >
              <span className="shrink-0 font-medium">
                {b.area} — {b.label}:
              </span>
              <span className="text-muted-foreground">{b.message}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p data-testid="moodle-status-blockers" className="text-sm text-muted-foreground">
          No blockers.
        </p>
      )}
    </SettingsCard>
  );
}

function Requirements({ d }: { d: MoodleStatus }) {
  return (
    <SettingsCard
      id="moodle-status-requirements"
      icon={<ListChecks className="size-4" />}
      title="Outstanding TST LMS administrator requirements"
      description="What the TST LMS team has to provide or confirm. Met items are kept for reference."
      flush={false}
    >
      <ul data-testid="moodle-status-requirements" className="space-y-1.5 text-sm">
        {d.requirements.map((r) => (
          <li key={r.id} className="flex items-start gap-2" data-met={r.met ? "yes" : "no"}>
            <span className="shrink-0">
              <ToneBadge
                tone={r.met ? "success" : "warning"}
                label={r.met ? "Met" : "Outstanding"}
              />
            </span>
            <span>
              <span className="font-medium">{r.id}:</span> {r.text}
            </span>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

function Capabilities({ d }: { d: MoodleStatus }) {
  return (
    <SettingsCard
      id="moodle-status-capabilities"
      icon={<Gauge className="size-4" />}
      title="Capabilities"
      description="Each capability's switch and last test. Change them on LMS → Moodle."
      flush={false}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 pr-3 font-medium">Capability</th>
              <th className="py-1 pr-3 font-medium">Status</th>
              <th className="py-1 pr-3 font-medium">Last test</th>
              <th className="py-1 font-medium">Token</th>
            </tr>
          </thead>
          <tbody>
            {d.capabilities.map((c) => (
              <tr
                key={c.key}
                data-testid="moodle-status-capability"
                data-key={c.key}
                data-status={c.status}
                className="border-t border-border"
              >
                <td className="py-1.5 pr-3">{c.label}</td>
                <td className="py-1.5 pr-3">
                  <ToneBadge tone={CAP_STATUS[c.status].tone} label={CAP_STATUS[c.status].label} />
                </td>
                <td className="py-1.5 pr-3 text-muted-foreground">
                  {c.lastTest
                    ? `${c.lastTest.ok ? "Passed" : "Failed"} ${when(c.lastTest.at)}`
                    : c.testable
                      ? "Never"
                      : "Can't be tested"}
                </td>
                <td className="py-1.5 text-muted-foreground">
                  {c.hasOwnToken
                    ? "Own token"
                    : c.ownTokenRequired
                      ? "Own read-only token required"
                      : "Connection token"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SettingsCard>
  );
}

function Monitoring({ d }: { d: MoodleStatus }) {
  const m = d.monitoring;
  const tiles: [string, number, boolean][] = [
    ["Failed Moodle operations (24 h)", m.failedLast24h, m.failedLast24h > 0],
    ["Failed Moodle operations (7 days)", m.failedLast7d, false],
    ["Uncertain enrolments", m.uncertainEnrolments, m.uncertainEnrolments > 0],
    ["Stalled enrolments", m.stalledEnrolments, m.stalledEnrolments > 0],
    ["Unresolved operations", m.unresolvedOperations, m.unresolvedOperations > 0],
    ["Progress rows with read errors", m.progressRowsWithErrors, m.progressRowsWithErrors > 0],
    ["Syncs running", m.runningSyncs, false],
  ];
  return (
    <SettingsCard
      id="moodle-status-monitoring"
      icon={<Activity className="size-4" />}
      title="Failed and uncertain operations"
      description="Uncertain or stalled enrolments are reconciled on LMS → Moodle enrolments; failures are listed in the LMS sync log."
      flush={false}
    >
      <div
        data-testid="moodle-status-monitoring"
        data-attention={m.attention ? "yes" : "no"}
        className="space-y-3"
      >
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map(([label, n, alert]) => (
            <div key={label} className="rounded-lg border border-border px-3 py-2">
              <div
                className={
                  alert ? "text-lg font-semibold text-destructive" : "text-lg font-semibold"
                }
              >
                {n}
              </div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>
        {m.recentFailures.length ? (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {m.recentFailures.map((f, i) => (
              <li key={i}>
                {when(f.at)} · {f.capability} · {f.operation}
                {f.errorcode ? ` (${f.errorcode})` : ""}: {f.message}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No failed Moodle operation recorded.</p>
        )}
        {m.health.length ? (
          <p className="text-xs text-muted-foreground">
            Last health check: {when(m.health[0]!.at)} ({m.health[0]!.capability},{" "}
            {m.health[0]!.ok ? "passed" : "failed"}).
          </p>
        ) : null}
      </div>
    </SettingsCard>
  );
}

function Audit({ d }: { d: MoodleStatus }) {
  return (
    <SettingsCard
      id="moodle-status-audit"
      icon={<History className="size-4" />}
      title="LMS audit trail"
      description="The latest LMS actions by Super Admins (who and when). The full trail is in the activity log."
      flush={false}
    >
      {d.audit.length ? (
        <ul data-testid="moodle-status-audit" className="space-y-1 text-xs">
          {d.audit.map((a, i) => (
            <li key={i}>
              <span className="text-muted-foreground">{when(a.at)}</span> · {a.actor ?? "System"} ·{" "}
              {a.description}
            </li>
          ))}
        </ul>
      ) : (
        <p data-testid="moodle-status-audit" className="text-xs text-muted-foreground">
          No LMS action recorded yet.
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Retention: LMS sync log {d.retention.syncLogDays} days, health checks{" "}
        {d.retention.healthDays} days, Moodle progress {d.retention.progressDays} days. Clean-up
        runs with database/lms-retention.php.
      </p>
    </SettingsCard>
  );
}

export function MoodleStatusTab() {
  const q = useMoodleStatus();
  if (q.error)
    return (
      <ErrorState title="We couldn't load the Moodle integration status" onRetry={q.refetch} />
    );
  if (!q.data) return <Skeleton className="h-64 rounded-xl" />;
  const d = q.data;
  return (
    <div data-testid="moodle-status" className="space-y-5">
      <Production d={d} refetch={q.refetch} loading={q.loading} />
      <Areas d={d} />
      <Blockers d={d} />
      <Requirements d={d} />
      <Capabilities d={d} />
      <Monitoring d={d} />
      <Audit d={d} />
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5" />
        <ClipboardList className="size-3.5" />
        Operating procedures (health, monitoring, token rotation, backup and recovery, retention):
        docs/architecture/MOODLE_INTEGRATION_OPERATIONS.md.
      </p>
    </div>
  );
}
