import { Fragment, useState } from "react";
import { ClipboardCheck, Loader2, Send, ShieldAlert, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import type {
  MoodleEnrolmentFilter,
  MoodleEnrolmentRequest,
  MoodleEnrolmentState,
  MoodleEnrolments,
} from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleActions, useMoodleEnrolments } from "@/hooks/useMoodle";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatDateTime } from "../orders/orderMeta";
import { SettingsCard } from "../settings/SettingsBits";

/**
 * Moodle enrolments (Stage L5) — Super Admin only (LMS → Moodle enrolments). Prepare, validate and (only while the
 * server's enrolment execution switch is on) send one enrolment of an eligible learner who already exists in Moodle,
 * and reconcile uncertain outcomes. The browser talks only to the platform API and decides nothing: every check, the
 * switch and the single Moodle request are on the server. Nothing here creates accounts, unenrols, reactivates or
 * changes an existing enrolment, or changes a platform order.
 */

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const STATE: Record<MoodleEnrolmentState, { label: string; tone: Tone }> = {
  pending: { label: "Pending validation", tone: "neutral" },
  blocked: { label: "Blocked", tone: "danger" },
  ready: { label: "Ready", tone: "info" },
  submitting: { label: "Sending", tone: "warning" },
  succeeded: { label: "Enrolled (confirmed)", tone: "success" },
  failed: { label: "Failed (not applied)", tone: "danger" },
  uncertain: { label: "Uncertain: reconcile", tone: "warning" },
  reconciled_enrolled: { label: "Enrolled (origin unconfirmed)", tone: "info" },
};

const FILTERS: { value: MoodleEnrolmentFilter; label: string }[] = [
  { value: "", label: "All" },
  { value: "attention", label: "Needs reconciliation" },
  { value: "pending", label: "Pending validation" },
  { value: "blocked", label: "Blocked" },
  { value: "ready", label: "Ready" },
  { value: "succeeded", label: "Confirmed successful" },
  { value: "failed", label: "Failed" },
  { value: "reconciled_enrolled", label: "Reconciled (enrolled)" },
];

const CHECK_TONE: Record<string, string> = {
  pass: "text-success",
  fail: "text-destructive",
  info: "text-muted-foreground",
  skip: "text-muted-foreground",
};

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const when = (iso: string | null) => (iso ? formatDateTime(iso) : "—");

function wholeNumber(v: string): number | null {
  return /^\d{1,15}$/.test(v.trim()) && Number(v.trim()) >= 1 ? Number(v.trim()) : null;
}

function stateOf(r: MoodleEnrolmentRequest) {
  return r.stale ? { label: "Stalled: reconcile", tone: "warning" as Tone } : STATE[r.state];
}

// ---------------------------------------------------------------- status banner

function Banner({ d }: { d: MoodleEnrolments }) {
  const on = d.execution.allowed;
  return (
    <div
      data-testid="moodle-enrolment-banner"
      data-execution={on ? "on" : "off"}
      className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ToneBadge
          tone={on ? "warning" : "neutral"}
          label={on ? "Enrolment execution: ON" : "Enrolment execution: OFF"}
        />
        <ToneBadge
          tone={d.integrationAllowed ? "success" : "neutral"}
          label={d.integrationAllowed ? "LMS traffic allowed" : "LMS traffic off"}
        />
        <ToneBadge
          tone={d.capability.usable ? "success" : "neutral"}
          label={d.capability.usable ? "Course enrolment: ready" : "Course enrolment: not in use"}
        />
        <ToneBadge
          tone={d.connectionTest.ok && d.connectionTest.fresh ? "success" : "neutral"}
          label={
            d.connectionTest.ok && d.connectionTest.fresh
              ? "Connection test: recent pass"
              : "Connection test: not recent"
          }
        />
        <ToneBadge
          tone={d.role.id !== null ? "success" : "warning"}
          label={d.role.id !== null ? `Role ID ${d.role.id}` : "Role ID not set"}
        />
        <ToneBadge
          tone={d.execution.atomicAvailable ? "success" : "danger"}
          label={
            d.execution.atomicAvailable
              ? "Atomic enrol function: available"
              : "Sending blocked: no atomic enrol function (D7)"
          }
        />
      </div>
      <p className="mt-2 text-muted-foreground">
        {on
          ? "The server allows real enrolment requests. Each is sent once, only after every check passes again, and never retried automatically."
          : `Nothing is sent to Moodle's enrol function: the server switch ${d.execution.setting} is off (it can't be changed here). Requests can be prepared and validated.`}{" "}
        Moodle accounts are never created; existing enrolments are never changed, reactivated or
        removed.
      </p>
      {d.execution.atomicMessage ? (
        <p data-testid="moodle-enrolment-d7" className="mt-1 font-medium text-foreground">
          {d.execution.atomicMessage}
        </p>
      ) : null}
      {!d.capability.usable && d.capability.message ? (
        <p className="mt-1 text-muted-foreground">
          Moodle is not contacted: {d.capability.message}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- role

function RoleCard({ d }: { d: MoodleEnrolments }) {
  const { saveEnrolmentSettings } = useMoodleActions();
  const [value, setValue] = useState(d.role.id !== null ? String(d.role.id) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(clear: boolean) {
    const id = clear ? null : wholeNumber(value);
    setError(null);
    if (!clear && id === null) {
      setError("Enter the Moodle role ID (a whole number from 1).");
      return;
    }
    setBusy(true);
    try {
      await saveEnrolmentSettings(id);
      toast.success(id === null ? "Role ID cleared." : `Role ID ${id} saved.`);
      if (clear) setValue("");
    } catch (e) {
      const msg = errorMessage(e, "Couldn't save the role ID.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      id="moodle-enrolment-role"
      icon={<ShieldAlert className="size-4" />}
      title="Moodle role to assign"
      description="The Moodle role every enrolment assigns: the Student role ID given by the TST LMS administrator. It is never assumed; without it every enrolment is blocked."
      flush={false}
    >
      <div className="flex flex-wrap items-start gap-2">
        <Input
          id="moodle-enrolment-role-id"
          aria-label="Moodle role ID"
          inputMode="numeric"
          className="w-40"
          placeholder="Role ID"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby="moodle-enrolment-role-help"
          onChange={(e) => setValue(e.target.value)}
        />
        <Button size="sm" onClick={() => void save(false)} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Save role ID
        </Button>
        {d.role.id !== null ? (
          <Button size="sm" variant="outline" onClick={() => void save(true)} disabled={busy}>
            Clear
          </Button>
        ) : null}
      </div>
      <p id="moodle-enrolment-role-help" className="mt-2 text-xs text-muted-foreground">
        {error ? <span className="text-destructive">{error} </span> : null}
        {d.role.id !== null
          ? `Set by ${d.role.setBy ?? "—"} on ${when(d.role.setAt)}.`
          : "Not set."}
      </p>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------- prepare

function PrepareCard({ d }: { d: MoodleEnrolments }) {
  const { prepareEnrolment } = useMoodleActions();
  const [enrollment, setEnrollment] = useState("");
  const [moodleUser, setMoodleUser] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function onPrepare() {
    const eid = wholeNumber(enrollment);
    const uid = wholeNumber(moodleUser);
    const next: Record<string, string> = {};
    if (eid === null) next["enrollmentId"] = "Choose a platform enrolment.";
    if (uid === null)
      next["moodleUserId"] = "Enter the learner's existing Moodle user ID (a whole number from 1).";
    setErrors(next);
    if (eid === null || uid === null) return;
    setBusy(true);
    try {
      const r = await prepareEnrolment({ enrollmentId: eid, moodleUserId: uid });
      toast.success(
        r.created
          ? `Request #${r.request.id} prepared. Nothing was sent to Moodle.`
          : `Request #${r.request.id} already exists (same operation ID).`,
      );
      setMoodleUser("");
    } catch (e) {
      const msg = errorMessage(e, "Couldn't prepare the enrolment request.");
      setErrors({ form: msg });
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      id="moodle-enrolment-prepare"
      icon={<UserPlus className="size-4" />}
      title="Prepare an enrolment"
      description="Choose an active platform enrolment whose course is mapped to a Moodle course, and enter the learner's EXISTING Moodle user ID. Preparing sends nothing to Moodle; the same choice always gives the same operation ID."
      flush={false}
    >
      <div className="grid gap-3 md:grid-cols-[2fr_1fr_auto]">
        <div className="space-y-1">
          <select
            id="moodle-enrolment-enrollment"
            aria-label="Platform enrolment"
            className={selectClass}
            value={enrollment}
            aria-describedby="moodle-enrolment-enrollment-help"
            onChange={(e) => setEnrollment(e.target.value)}
          >
            <option value="">Choose a platform enrolment…</option>
            {d.candidates.map((c) => (
              <option key={c.enrollmentId} value={String(c.enrollmentId)}>
                {c.enrollmentCode} · {c.learner.name} ({c.learner.code}) · {c.course.code} → Moodle{" "}
                {c.moodleCourseId}
                {c.order ? ` · ${c.order.number} (${c.order.paymentStatus})` : " · no order"}
                {c.liveRequestId !== null ? ` · request #${c.liveRequestId}` : ""}
              </option>
            ))}
          </select>
          <p id="moodle-enrolment-enrollment-help" className="text-xs text-destructive">
            {errors["enrollmentId"]}
          </p>
        </div>
        <div className="space-y-1">
          <Input
            id="moodle-enrolment-user"
            aria-label="Existing Moodle user ID"
            inputMode="numeric"
            placeholder="Moodle user ID"
            value={moodleUser}
            aria-invalid={errors["moodleUserId"] ? true : undefined}
            aria-describedby="moodle-enrolment-user-help"
            onChange={(e) => setMoodleUser(e.target.value)}
          />
          <p id="moodle-enrolment-user-help" className="text-xs text-destructive">
            {errors["moodleUserId"]}
          </p>
        </div>
        <Button onClick={onPrepare} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Prepare request
        </Button>
      </div>
      {errors["form"] ? <p className="mt-2 text-sm text-destructive">{errors["form"]}</p> : null}
      {!d.candidates.length ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No active platform enrolment has a course mapped to a Moodle course yet (LMS → Moodle
          courses).
        </p>
      ) : null}
    </SettingsCard>
  );
}

// ---------------------------------------------------------------- operations

function Details({ r }: { r: MoodleEnrolmentRequest }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
          Checks (last validation)
        </h4>
        {r.checks.length ? (
          <ul className="space-y-1 text-sm" data-testid={`moodle-enrolment-checks-${r.id}`}>
            {r.checks.map((c) => (
              <li key={c.id}>
                <span className={CHECK_TONE[c.status] ?? ""}>{c.status.toUpperCase()}</span> ·{" "}
                <strong>{c.label}</strong>: {c.message}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Not validated yet.</p>
        )}
      </div>
      <div>
        <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
          Audit history
        </h4>
        <ol className="space-y-1 text-sm" data-testid={`moodle-enrolment-history-${r.id}`}>
          {(r.events ?? []).map((e, i) => (
            <li key={i}>
              <span className="text-muted-foreground">{when(e.at)}</span> ·{" "}
              {e.action.replace(/_/g, " ")} → {STATE[e.stateAfter]?.label ?? e.stateAfter}
              {e.actor ? ` · ${e.actor}` : ""}
              {e.message ? <span className="block text-muted-foreground">{e.message}</span> : null}
            </li>
          ))}
        </ol>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <dt>Prepared</dt>
          <dd>
            {when(r.preparedAt)} · {r.preparedBy ?? "—"}
          </dd>
          <dt>Validated</dt>
          <dd>{when(r.validatedAt)}</dd>
          <dt>Last attempt</dt>
          <dd>
            {when(r.lastAttemptAt)} · {r.lastAttemptBy ?? "—"} · attempts {r.attempts}
          </dd>
          <dt>Moodle confirmed</dt>
          <dd>{when(r.moodleConfirmedAt)}</dd>
          <dt>Completed</dt>
          <dd>{when(r.completedAt)}</dd>
          <dt>Reconciled</dt>
          <dd>
            {when(r.reconciledAt)} · {r.reconciledBy ?? "—"}
          </dd>
          <dt>Ownership</dt>
          <dd>{r.ownershipId !== null ? `Recorded (#${r.ownershipId})` : "Not recorded"}</dd>
        </dl>
      </div>
    </div>
  );
}

function OperationsCard({
  d,
  filter,
  setFilter,
}: {
  d: MoodleEnrolments;
  filter: MoodleEnrolmentFilter;
  setFilter: (f: MoodleEnrolmentFilter) => void;
}) {
  const { validateEnrolment, executeEnrolment, reconcileEnrolment } = useMoodleActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<MoodleEnrolmentRequest | null>(null);

  async function act(r: MoodleEnrolmentRequest, kind: "validate" | "reconcile") {
    setBusy(`${kind}:${r.id}`);
    try {
      if (kind === "validate") {
        const x = await validateEnrolment(r.id);
        if (x.request.state === "ready") toast.success(`Request #${r.id}: every check passed.`);
        else toast.error(`Request #${r.id} is blocked: ${x.request.message ?? ""}`);
      } else {
        const x = await reconcileEnrolment(r.id);
        toast.success(`Request #${r.id}: ${x.outcome.replace(/_/g, " ")}.`);
      }
      setOpen(r.id);
    } catch (e) {
      toast.error(errorMessage(e, "The request could not be completed."));
    } finally {
      setBusy(null);
    }
  }

  async function execute(r: MoodleEnrolmentRequest) {
    try {
      const x = await executeEnrolment(r.id);
      if (x.outcome === "succeeded")
        toast.success(`Request #${r.id}: enrolled in Moodle (confirmed).`);
      else if (x.outcome === "failed")
        toast.error(`Request #${r.id}: Moodle refused; nothing was applied.`);
      else toast.warning(`Request #${r.id}: outcome uncertain. Reconcile it before anything else.`);
      setOpen(r.id);
    } catch (e) {
      toast.error(errorMessage(e, "The enrolment was not sent."));
      setOpen(r.id);
    }
  }

  return (
    <SettingsCard
      id="moodle-enrolment-operations"
      icon={<ClipboardCheck className="size-4" />}
      title="Enrolment operations"
      description="Every enrolment request with its operation ID, platform references, Moodle IDs, state, timestamps and audit history. Super Admin only."
      flush={false}
      action={
        <select
          aria-label="Filter by state"
          className={`${selectClass} w-56`}
          value={filter}
          onChange={(e) => setFilter(e.target.value as MoodleEnrolmentFilter)}
        >
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
              {f.value && f.value !== "attention" ? ` (${d.counts[f.value]})` : ""}
              {f.value === "attention" ? ` (${d.counts.uncertain + d.counts.submitting})` : ""}
            </option>
          ))}
        </select>
      }
    >
      {d.requests.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="moodle-enrolment-table">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Learner / enrolment</th>
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Course mapping</th>
                <th className="py-2 pr-3">Moodle user</th>
                <th className="py-2 pr-3">State</th>
                <th className="py-2 pr-3">Updated</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {d.requests.map((r) => {
                const s = stateOf(r);
                return (
                  <Fragment key={r.id}>
                    <tr
                      className="border-t border-border align-top"
                      data-testid={`moodle-enrolment-row-${r.id}`}
                      data-state={r.state}
                    >
                      <td className="py-2 pr-3">
                        {r.id}
                        <span
                          className="block max-w-[11rem] break-all font-mono text-[11px] text-muted-foreground"
                          title="Operation ID"
                        >
                          {r.operationId}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {r.learner.name}{" "}
                        <span className="text-muted-foreground">({r.learner.code})</span>
                        <span className="block text-xs text-muted-foreground">
                          {r.enrollment.code} · {r.enrollment.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {r.order ? (
                          r.order.number
                        ) : (
                          <span className="text-muted-foreground">No order</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {r.course.code} → Moodle {r.moodleCourseId}
                        <span className="block text-xs text-muted-foreground">
                          mapping{" "}
                          {r.mapping ? `#${r.mapping.id} (${r.mapping.status ?? "—"})` : "removed"}
                        </span>
                      </td>
                      <td className="py-2 pr-3">{r.moodleUserId}</td>
                      <td className="py-2 pr-3">
                        <ToneBadge tone={s.tone} label={s.label} />
                        {r.message ? (
                          <span className="mt-1 block max-w-xs text-xs text-muted-foreground">
                            {r.message}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-xs text-muted-foreground">
                        {when(r.updatedAt)}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          {r.canValidate ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy !== null}
                              onClick={() => void act(r, "validate")}
                            >
                              {busy === `validate:${r.id}` ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : null}
                              Validate
                            </Button>
                          ) : null}
                          {r.canValidate ? (
                            <Button
                              size="sm"
                              disabled={busy !== null || !r.canExecute}
                              title={
                                r.canExecute
                                  ? undefined
                                  : !d.execution.atomicAvailable
                                    ? "Blocked (decision D7): no atomic Moodle enrol function is available."
                                    : "The server's enrolment execution switch is off."
                              }
                              onClick={() => setConfirm(r)}
                            >
                              <Send className="size-4" />
                              Send to Moodle
                            </Button>
                          ) : null}
                          {r.canReconcile ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy !== null}
                              onClick={() => void act(r, "reconcile")}
                            >
                              {busy === `reconcile:${r.id}` ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : null}
                              Reconcile
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setOpen(open === r.id ? null : r.id)}
                          >
                            {open === r.id ? "Hide" : "Details"}
                          </Button>
                        </div>
                        {r.canReconcile && r.reconcileAfter ? (
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Not before {when(r.reconcileAfter)}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                    {open === r.id ? (
                      <tr className="bg-muted/30">
                        <td colSpan={8} className="px-3 py-3">
                          <Details r={r} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="moodle-enrolment-empty">
          No enrolment requests{filter ? " in this view" : " yet"}.
        </p>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Send this enrolment to Moodle?"
        description={
          confirm ? (
            <>
              Request #{confirm.id}: {confirm.learner.name} → Moodle course {confirm.moodleCourseId}{" "}
              (Moodle user {confirm.moodleUserId}). The server checks everything again first and
              sends one request. It is never retried automatically; an uncertain outcome must be
              reconciled.
            </>
          ) : null
        }
        confirmLabel="Send one enrolment request"
        onConfirm={async () => {
          if (confirm) await execute(confirm);
        }}
      />
    </SettingsCard>
  );
}

export function MoodleEnrolmentsTab() {
  const [filter, setFilter] = useState<MoodleEnrolmentFilter>("");
  const q = useMoodleEnrolments(filter);
  if (q.error) return <ErrorState title="We couldn't load Moodle enrolments" onRetry={q.refetch} />;
  if (!q.data) return <Skeleton className="h-64 rounded-xl" />;
  const d = q.data;
  return (
    <div className="space-y-5">
      <Banner d={d} />
      <RoleCard key={`${d.role.id ?? ""}:${d.role.setAt ?? ""}`} d={d} />
      <PrepareCard d={d} />
      <OperationsCard d={d} filter={filter} setFilter={setFilter} />
    </div>
  );
}
