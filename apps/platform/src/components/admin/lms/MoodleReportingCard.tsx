import { useState } from "react";
import { BarChart3, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type { MoodleMetricKey, MoodleReporting } from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleActions, useMoodleReporting } from "@/hooks/useMoodle";
import { formatDateTime } from "../orders/orderMeta";
import { SettingsCard } from "../settings/SettingsBits";

/**
 * Moodle reporting reports (Stage L3) — Super Admin only. Which Moodle Report Builder report each Moodle Analytics
 * metric is read from. The TST LMS administrator builds one count-only report per metric (request X7); this card
 * stores only its ID. Saving sends nothing to Moodle. Course completions are read only after the Super Admin confirms
 * completion tracking is on in the TST LMS (X6).
 */

type Draft = Record<MoodleMetricKey, string>;

function draftOf(r: MoodleReporting): Draft {
  return Object.fromEntries(r.reports.map((m) => [m.key, m.reportId !== null ? String(m.reportId) : ""])) as Draft;
}

function ReportingForm({ r }: { r: MoodleReporting }) {
  const { saveReports } = useMoodleActions();
  const [draft, setDraft] = useState<Draft>(() => draftOf(r));
  const completions = r.reports.find((m) => m.key === "completions_total");
  const [confirmed, setConfirmed] = useState(completions?.confirmed ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function onSave() {
    setBusy(true);
    setErrors({});
    try {
      const reports = Object.fromEntries(
        r.reports.map((m) => {
          const v = draft[m.key].trim();
          return [m.key, v === "" ? null : /^\d+$/.test(v) ? Number(v) : v];
        }),
      ) as Record<MoodleMetricKey, number | null>;
      await saveReports({ reports, completionsConfirmed: confirmed });
      toast.success("Moodle reporting reports saved. Nothing was sent to Moodle.");
    } catch (e) {
      if (e instanceof ApiError && e.errors) setErrors(e.errors);
      toast.error(errorMessage(e, "Couldn't save the reporting reports."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="grid gap-3 md:grid-cols-2">
        {r.reports.map((m) => {
          const err = errors[`reports.${m.key}`];
          return (
            <div key={m.key} className="space-y-1">
              <label htmlFor={`moodle-report-${m.key}`} className="text-sm font-medium">
                {m.label}
              </label>
              <Input
                id={`moodle-report-${m.key}`}
                inputMode="numeric"
                placeholder="Report ID"
                value={draft[m.key]}
                aria-invalid={err ? true : undefined}
                aria-describedby={`moodle-report-${m.key}-help`}
                onChange={(e) => setDraft((d) => ({ ...d, [m.key]: e.target.value }))}
              />
              <p id={`moodle-report-${m.key}-help`} className="text-xs text-muted-foreground">
                {err ? <span className="text-destructive">{err} </span> : null}
                Source: {m.sources.map((s) => s.name).join(" or ")}. {m.definition}
              </p>
            </div>
          );
        })}
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          Completion tracking is on in the TST LMS and the course completions report counts it (confirmed with the TST
          LMS administrator, X6). Until this is ticked, course completions are not read and show as “not verified”.
          {completions?.confirmedAt ? ` Confirmed ${formatDateTime(completions.confirmedAt)}.` : ""}
          {errors["completionsConfirmed"] ? (
            <span className="block text-destructive">{errors["completionsConfirmed"]}</span>
          ) : null}
        </span>
      </label>
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={onSave} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Save reports
        </Button>
        <p className="text-xs text-muted-foreground">
          Each report is used for one metric only, so nothing is counted twice. Figures are read only by “Sync Now” in
          Analytics → Moodle LMS.
        </p>
      </div>
    </div>
  );
}

export function MoodleReportingCard() {
  const q = useMoodleReporting();
  return (
    <SettingsCard
      id="moodle-reporting"
      icon={<BarChart3 className="size-4" />}
      title="Reporting reports"
      description="Moodle Analytics reads one Moodle Report Builder report per metric: a single count column, no learner rows. Ask the TST LMS administrator to build them (X7) and enter their IDs."
      flush={false}
    >
      {q.error ? (
        <ErrorState title="We couldn't load the reporting set-up" onRetry={q.refetch} />
      ) : !q.data ? (
        <Skeleton className="m-5 h-40 rounded-lg" />
      ) : (
        <ReportingForm key={q.data.reports.map((m) => `${m.key}:${m.reportId ?? ""}:${m.confirmed}`).join("|")} r={q.data} />
      )}
    </SettingsCard>
  );
}
