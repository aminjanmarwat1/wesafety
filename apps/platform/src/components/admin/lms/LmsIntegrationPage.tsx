import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Link2,
  Loader2,
  Plug,
  RefreshCw,
  Search,
  Unlink,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type { LmsMapping, LmsSettings } from "@/api/lms";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import {
  useLmsActions,
  useLmsCourses,
  useLmsEnrollments,
  useLmsLog,
  useLmsMappings,
  useLmsOverview,
  useLmsSettings,
} from "@/hooks/useLms";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatDateTime } from "../orders/orderMeta";
import {
  ManagedCard,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "../settings/SettingsBits";
import { LMS_OPERATION, LMS_STATUS_FILTERS, LMS_SYNC, LMS_VERIFY_MESSAGE } from "./lmsMeta";
import { MoodleCoursesTab } from "./MoodleCoursesTab";
import { MoodleEnrolmentsTab } from "./MoodleEnrolmentsTab";
import { MoodleIntegrationTab } from "./MoodleIntegrationTab";
import { MoodleStatusTab } from "./MoodleStatusTab";

/**
 * External LMS integration. The LMS owns course content, learning progress and completion; TST
 * maps its courses to LMS courses and sends each paid enrollment to the LMS. The Super Admin
 * manages the connection (the API key is stored encrypted and never shown); staff with course /
 * enrollment permissions manage mappings and retries.
 */

const when = (iso: string | null) => (iso ? formatDateTime(iso) : "—");

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

function ConnectionForm({ s }: { s: LmsSettings }) {
  const { saveSettings, testConnection } = useLmsActions();
  const [provider, setProvider] = useState(s.provider);
  const [baseUrl, setBaseUrl] = useState(s.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(s.enabled);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const providerInfo = s.providers.find((p) => p.key === provider);

  async function save() {
    setBusy("save");
    setErrors({});
    try {
      await saveSettings({ provider, baseUrl, enabled, ...(apiKey ? { apiKey } : {}) });
      setApiKey("");
      toast.success("LMS settings saved.");
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.errors).length) setErrors(e.errors);
      toast.error(errorMessage(e, "Couldn't save the LMS settings."));
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    try {
      const r = await testConnection();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't test the connection."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {!s.encryptionReady ? (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft/60 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
          The server has no LMS_ENCRYPTION_KEY yet, so an API key can't be stored. Ask whoever runs
          the server to set it.
        </p>
      ) : null}
      <SettingsCard
        id="lms-connection"
        icon={<Plug className="size-4" />}
        title="LMS connection"
        description="Where TST's server reaches the LMS API. The browser never talks to the LMS."
      >
        <SettingRow
          id="lms-provider"
          label="LMS provider"
          error={errors["provider"]}
          description={
            providerInfo && !providerInfo.adapter
              ? "No adapter yet — it's added once the LMS API documentation is available. The connection can be stored but not switched on."
              : undefined
          }
        >
          <SelectControl
            id="lms-provider"
            value={provider}
            options={s.providers.map((p) => ({ value: p.key, label: p.label }))}
            onChange={setProvider}
          />
        </SettingRow>
        <SettingRow id="lms-baseUrl" label="LMS API base URL" error={errors["baseUrl"]}>
          <Input
            id="lms-baseUrl"
            className="h-10"
            value={baseUrl}
            placeholder="https://lms.example.com/api"
            onChange={(e) => setBaseUrl(e.target.value)}
          />
        </SettingRow>
        <SettingRow
          id="lms-apiKey"
          label="LMS API key"
          error={errors["apiKey"]}
          description={
            s.hasApiKey
              ? `Stored (encrypted): ${s.maskedApiKey}. Leave blank to keep it.${s.keyReadable === false ? " It can't be decrypted with the current server key — enter it again." : ""}`
              : "Stored encrypted on the server and never shown again."
          }
        >
          <Input
            id="lms-apiKey"
            className="h-10"
            type="password"
            autoComplete="off"
            value={apiKey}
            placeholder={s.hasApiKey ? "••••••••" : "Paste the API key"}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </SettingRow>
        <ToggleRow
          id="lms-enabled"
          label="Integration switched on"
          description="When on, every enrollment that becomes active (paid) is sent to the LMS, and learners can start their courses there."
          checked={enabled}
          onChange={setEnabled}
        />
        {errors["enabled"] ? (
          <p className="px-5 pb-4 text-xs font-medium text-destructive">{errors["enabled"]}</p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {s.lastTest ? (
              <span className="inline-flex items-center gap-1.5">
                {s.lastTest.ok ? (
                  <CheckCircle2 className="size-3.5 text-success" />
                ) : (
                  <XCircle className="size-3.5 text-destructive" />
                )}
                Last test {when(s.lastTest.at)} — {s.lastTest.message}
              </span>
            ) : (
              "Not tested yet."
            )}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void test()}
              disabled={busy !== null || !s.configured}
            >
              {busy === "test" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plug className="size-4" />
              )}
              Test connection
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={busy !== null}>
              {busy === "save" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <KeyRound className="size-4" />
              )}
              Save
            </Button>
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}

function ConnectionTab({ superAdmin }: { superAdmin: boolean }) {
  const settings = useLmsSettings(superAdmin);
  const overview = useLmsOverview();
  if (superAdmin) {
    if (settings.error)
      return <ErrorState title="We couldn't load the LMS settings" onRetry={settings.refetch} />;
    if (!settings.data) return <Skeleton className="h-96 rounded-xl" />;
    return <ConnectionForm key={settings.data.updatedAt ?? "new"} s={settings.data} />;
  }
  const o = overview.data;
  if (overview.error)
    return <ErrorState title="We couldn't load the LMS status" onRetry={overview.refetch} />;
  if (!o) return <Skeleton className="h-48 rounded-xl" />;
  return (
    <ManagedCard
      title="LMS connection"
      items={[
        { label: "Provider", value: o.providerLabel },
        {
          label: "Status",
          value: o.enabled ? "On" : o.configured ? "Set up, switched off" : "Not set up",
        },
        {
          label: "Last connection test",
          value: o.lastTest
            ? `${o.lastTest.ok ? "Passed" : "Failed"} · ${when(o.lastTest.at)}`
            : "—",
        },
        { label: "Courses mapped", value: `${o.courses.mapped} of ${o.courses.total}` },
      ]}
      note="The connection and API key are managed by a Super Admin."
    />
  );
}

// ---------------------------------------------------------------------------
// Course mapping
// ---------------------------------------------------------------------------

function MapDialog({ course, onClose }: { course: LmsMapping | null; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const list = useLmsCourses(query, course !== null);
  const { map } = useLmsActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ lmsId: string; message: string } | null>(null);

  async function choose(lmsId: string, confirmed = false) {
    if (!course) return;
    setBusy(lmsId);
    try {
      await map(course.courseId, lmsId, confirmed);
      toast.success(`${course.title} mapped to LMS course ${lmsId}.`);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === "lms_mapping_in_use")
        setConfirm({ lmsId, message: e.message });
      else toast.error(errorMessage(e, "Couldn't map the course."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Dialog open={course !== null} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="rounded-xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Map to an LMS course</DialogTitle>
            <DialogDescription>
              {course ? `${course.title} (${course.code})` : ""} — choose the LMS course its
              learners are enrolled in.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(search.trim());
            }}
          >
            <Input
              aria-label="Search LMS courses"
              value={search}
              placeholder="Search LMS courses"
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button type="submit" variant="outline">
              <Search className="size-4" />
              Search
            </Button>
          </form>
          <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
            {list.error ? (
              <p className="p-4 text-sm text-destructive">
                {errorMessage(list.errorValue, "The LMS courses couldn't be loaded.")}
              </p>
            ) : !list.data ? (
              <Skeleton className="m-3 h-24" />
            ) : list.data.items.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No LMS courses match.</p>
            ) : (
              <ul className="divide-y divide-border">
                {list.data.items.map((c) => {
                  const taken = c.mappedTo && c.mappedTo.code !== course?.code;
                  const current = course?.mapping?.lmsCourseId === c.id;
                  return (
                    <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{c.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          <span className="font-mono">{c.id}</span>
                          {c.status ? ` · ${c.status}` : ""}
                          {taken ? ` · mapped to ${c.mappedTo!.title}` : ""}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={current ? "outline" : "default"}
                        disabled={Boolean(taken) || busy !== null}
                        onClick={() => void choose(c.id)}
                      >
                        {busy === c.id ? <Loader2 className="size-4 animate-spin" /> : null}
                        {current ? "Refresh" : "Map"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Change this mapping?"
        description={confirm?.message ?? ""}
        confirmLabel="Change mapping"
        onConfirm={async () => {
          if (confirm) await choose(confirm.lmsId, true);
          setConfirm(null);
        }}
      />
    </>
  );
}

function CoursesTab() {
  const can = useCan();
  const q = useLmsMappings();
  const { syncCourses, unmap } = useLmsActions();
  const [mapping, setMapping] = useState<LmsMapping | null>(null);
  const [removing, setRemoving] = useState<{ course: LmsMapping; confirm: string | null } | null>(
    null,
  );
  const [syncing, setSyncing] = useState(false);
  const canEdit = can("courses.edit");

  async function sync() {
    setSyncing(true);
    try {
      const r = await syncCourses();
      toast.success(
        `${r.ok} course${r.ok === 1 ? "" : "s"} synced${r.missing ? `, ${r.missing} missing in the LMS` : ""}${r.failed ? `, ${r.failed} failed` : ""}.`,
      );
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't sync with the LMS."));
    } finally {
      setSyncing(false);
    }
  }

  async function remove(course: LmsMapping, confirmed: boolean) {
    try {
      await unmap(course.courseId, confirmed);
      toast.success(`Mapping of ${course.title} removed.`);
      setRemoving(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "lms_mapping_in_use")
        setRemoving({ course, confirm: e.message });
      else toast.error(errorMessage(e, "Couldn't remove the mapping."));
    }
  }

  if (q.error)
    return <ErrorState title="We couldn't load the course mappings" onRetry={q.refetch} />;
  if (!q.data) return <Skeleton className="h-96 rounded-xl" />;
  const items = q.data.items;
  return (
    <section className="rounded-xl border border-border bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold">TST course ↔ LMS course</h2>
          <p className="text-xs text-muted-foreground">
            Content stays in the LMS — TST keeps only the link, title, status and course URL.
          </p>
        </div>
        {canEdit ? (
          <Button variant="outline" size="sm" onClick={() => void sync()} disabled={syncing}>
            {syncing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Sync course details
          </Button>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-surface/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-5 py-2.5 font-medium">TST course</th>
              <th className="px-3 py-2.5 font-medium">LMS course</th>
              <th className="px-3 py-2.5 font-medium">Sync</th>
              <th className="px-3 py-2.5 font-medium">Learners</th>
              <th className="px-5 py-2.5 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((c) => (
              <tr key={c.courseId}>
                <td className="px-5 py-3">
                  <p className="font-medium">{c.title}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{c.code}</span> · {c.status}
                  </p>
                </td>
                <td className="px-3 py-3">
                  {c.mapping ? (
                    <>
                      <p className="font-medium">{c.mapping.title ?? c.mapping.lmsCourseId}</p>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-mono">{c.mapping.lmsCourseId}</span>
                        {c.mapping.url ? " · has a course link" : " · no course link"}
                      </p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">Not mapped</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  {c.mapping ? (
                    <>
                      <ToneBadge
                        tone={c.mapping.syncStatus === "ok" ? "success" : "danger"}
                        label={
                          c.mapping.syncStatus === "ok"
                            ? "In sync"
                            : c.mapping.syncStatus === "missing"
                              ? "Missing in LMS"
                              : "Sync failed"
                        }
                      />
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {c.mapping.syncError ?? `Synced ${when(c.mapping.lastSyncedAt)}`}
                      </p>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="tabular px-3 py-3 text-xs text-muted-foreground">
                  {c.lmsEnrolled} in LMS · {c.activeEnrollments} active
                </td>
                <td className="px-5 py-3 text-right">
                  {canEdit ? (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => setMapping(c)}>
                        <Link2 className="size-3.5" />
                        {c.mapping ? "Change" : "Map"}
                      </Button>
                      {c.mapping ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          aria-label={`Remove the LMS mapping of ${c.title}`}
                          onClick={() => setRemoving({ course: c, confirm: null })}
                        >
                          <Unlink className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <MapDialog course={mapping} onClose={() => setMapping(null)} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove this LMS mapping?"
        description={
          removing?.confirm ??
          `New enrollments in ${removing?.course.title ?? ""} won't be sent to the LMS until it's mapped again.`
        }
        confirmLabel="Remove mapping"
        destructive
        onConfirm={async () => {
          if (removing) await remove(removing.course, removing.confirm !== null);
        }}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Enrollment sync
// ---------------------------------------------------------------------------

function EnrollmentsTab({ enrollmentsPath }: { enrollmentsPath: string | null }) {
  const can = useCan();
  const [status, setStatus] = useState("problems");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const q = useLmsEnrollments(status, query, page);
  const { retry, syncEnrollments } = useLmsActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [verify, setVerify] = useState<string | null>(null);
  const canEdit = can("enrollments.edit");

  async function retryOne(code: string, confirmed = false) {
    setBusy(code);
    try {
      const r = await retry(code, confirmed);
      const s = r.sync?.status;
      if (s === "enrolled") toast.success(`${code} is enrolled in the LMS.`);
      else
        toast.error(r.sync?.lastError ?? `${code}: ${s ? LMS_SYNC[s].label : "nothing to sync"}.`);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't retry."));
    } finally {
      setBusy(null);
    }
  }

  async function syncAll() {
    setBusy("all");
    try {
      const r = await syncEnrollments();
      toast.success(
        `${r.checked} checked: ${r.enrolled} enrolled, ${r.not_mapped} not mapped, ${r.failed} failed.`,
      );
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't sync the enrollments."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card shadow-card">
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-48">
            <SelectControl
              id="lms-enrollment-status"
              ariaLabel="LMS sync status"
              value={status}
              options={LMS_STATUS_FILTERS.map((f) => ({
                value: f.value,
                label: `${f.label}${q.data ? ` (${q.data.counts[f.value === "all" ? "all" : f.value] ?? 0})` : ""}`,
              }))}
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
            />
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(search.trim());
              setPage(1);
            }}
          >
            <Input
              aria-label="Search enrollments"
              className="h-10 w-56"
              value={search}
              placeholder="Enrollment, learner or course"
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button type="submit" variant="outline">
              <Search className="size-4" />
            </Button>
          </form>
        </div>
        {canEdit ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void syncAll()}
            disabled={busy !== null}
          >
            {busy === "all" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Sync all active enrollments
          </Button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState title="We couldn't load the LMS enrollments" onRetry={q.refetch} />
      ) : !q.data ? (
        <Skeleton className="m-5 h-48" />
      ) : q.data.items.length === 0 ? (
        <EmptyState
          className="py-10"
          icon={<CheckCircle2 className="size-5" />}
          title={status === "problems" ? "Nothing needs attention" : "No enrollments here"}
          description="Enrollments appear once they're active and the integration is switched on."
        />
      ) : (
        <>
          <ul className="divide-y divide-border">
            {q.data.items.map((r) => {
              const m = LMS_SYNC[r.status];
              return (
                <li
                  key={r.enrollment}
                  className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {enrollmentsPath ? (
                        <Link
                          to={enrollmentsPath as "/admin/enrollments/$id"}
                          params={{ id: r.enrollment }}
                          className="font-mono text-xs text-primary hover:underline"
                        >
                          {r.enrollment}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{r.enrollment}</span>
                      )}{" "}
                      · {r.student.name} · {r.course.title}
                    </p>
                    <p
                      className={cn(
                        "text-xs",
                        r.lastError ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {r.lastError ?? m.hint} · {r.attempts} attempt{r.attempts === 1 ? "" : "s"} ·
                      last {when(r.lastAttemptAt)}
                    </p>
                  </div>
                  <ToneBadge tone={m.tone} label={m.label} />
                  {canEdit && r.status !== "enrolled" && r.enrollmentStatus === "active" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() =>
                        r.status === "unknown"
                          ? setVerify(r.enrollment)
                          : void retryOne(r.enrollment)
                      }
                    >
                      {busy === r.enrollment ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3.5" />
                      )}
                      Retry
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {q.data.totalPages > 1 ? (
            <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3 text-xs">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span>
                Page {q.data.page} of {q.data.totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= q.data.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
      <ConfirmDialog
        open={verify !== null}
        onOpenChange={(o) => !o && setVerify(null)}
        title={`Check the LMS before retrying ${verify ?? ""}`}
        description={LMS_VERIFY_MESSAGE}
        confirmLabel="Not enrolled in the LMS — retry"
        destructive
        onConfirm={async () => {
          if (verify) await retryOne(verify, true);
          setVerify(null);
        }}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Log
// ---------------------------------------------------------------------------

function LogTab() {
  const [page, setPage] = useState(1);
  const q = useLmsLog(page);
  if (q.error) return <ErrorState title="We couldn't load the sync log" onRetry={q.refetch} />;
  if (!q.data) return <Skeleton className="h-72 rounded-xl" />;
  return (
    <section className="rounded-xl border border-border bg-card shadow-card">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-sm font-semibold">Sync log</h2>
        <p className="text-xs text-muted-foreground">
          Every call to the LMS and its result. No credentials are ever logged.
        </p>
      </div>
      {q.data.items.length === 0 ? (
        <EmptyState
          className="py-10"
          title="Nothing logged yet"
          description="Connection tests, mappings and enrollments appear here."
        />
      ) : (
        <ul className="divide-y divide-border">
          {q.data.items.map((l) => (
            <li
              key={l.id}
              className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center sm:gap-4"
            >
              <span className="w-40 shrink-0 text-xs text-muted-foreground">{when(l.at)}</span>
              <span className="w-36 shrink-0 font-medium">
                {LMS_OPERATION[l.operation] ?? l.operation}
              </span>
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                {l.entityId ? <span className="font-mono">{l.entityId} · </span> : null}
                {l.message} · {l.actor}
              </span>
              <ToneBadge
                tone={l.status === "ok" ? "success" : l.status === "failed" ? "danger" : "neutral"}
                label={l.status === "ok" ? "OK" : l.status === "failed" ? "Failed" : "Skipped"}
              />
            </li>
          ))}
        </ul>
      )}
      {q.data.totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3 text-xs">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>
            Page {q.data.page} of {q.data.totalPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={page >= q.data.totalPages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function LmsIntegrationPage({ portal }: { portal: "sa" | "admin" }) {
  const overview = useLmsOverview();
  const o = overview.data;
  return (
    <PageContainer>
      <PageHeader
        title="LMS Integration"
        description="Learning happens in the external LMS. TST maps its courses and sends paid enrollments there."
      />
      {o ? (
        <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
          <ToneBadge
            tone={o.enabled ? "success" : o.configured ? "warning" : "neutral"}
            label={
              o.enabled ? "Integration on" : o.configured ? "Set up · switched off" : "Not set up"
            }
          />
          <span className="text-muted-foreground">
            {o.providerLabel} · {o.courses.mapped} of {o.courses.total} courses mapped ·{" "}
            {o.enrollments["enrolled"] ?? 0} learners enrolled · {o.enrollments["problems"] ?? 0}{" "}
            need attention
          </span>
        </div>
      ) : null}
      <Tabs defaultValue="connection">
        <div className="max-w-full overflow-x-auto">
          <TabsList>
            <TabsTrigger value="connection">Connection</TabsTrigger>
            <TabsTrigger value="courses">Course mapping</TabsTrigger>
            <TabsTrigger value="enrollments">Enrollment sync</TabsTrigger>
            <TabsTrigger value="log">Sync log</TabsTrigger>
            {portal === "sa" ? <TabsTrigger value="moodle">Moodle</TabsTrigger> : null}
            {/* Stage L4 — Moodle course catalogue, mapping and read-only enrolment inspection: Super Admin only. */}
            {portal === "sa" ? <TabsTrigger value="moodle-courses">Moodle courses</TabsTrigger> : null}
            {/* Stage L5 — controlled enrolment operations: Super Admin only (never Sales Agents or staff). */}
            {portal === "sa" ? <TabsTrigger value="moodle-enrolments">Moodle enrolments</TabsTrigger> : null}
            {portal === "sa" ? <TabsTrigger value="moodle-status">Moodle status</TabsTrigger> : null}
          </TabsList>
        </div>
        <TabsContent value="connection" className="mt-4">
          <ConnectionTab superAdmin={portal === "sa"} />
        </TabsContent>
        <TabsContent value="courses" className="mt-4">
          <CoursesTab />
        </TabsContent>
        <TabsContent value="enrollments" className="mt-4">
          <EnrollmentsTab enrollmentsPath={portal === "admin" ? "/admin/enrollments/$id" : null} />
        </TabsContent>
        <TabsContent value="log" className="mt-4">
          <LogTab />
        </TabsContent>
        {portal === "sa" ? (
          <TabsContent value="moodle" className="mt-4">
            <MoodleIntegrationTab />
          </TabsContent>
        ) : null}
        {portal === "sa" ? (
          <TabsContent value="moodle-courses" className="mt-4">
            <MoodleCoursesTab />
          </TabsContent>
        ) : null}
        {portal === "sa" ? (
          <TabsContent value="moodle-enrolments" className="mt-4">
            <MoodleEnrolmentsTab />
          </TabsContent>
        ) : null}
        {portal === "sa" ? (
          <TabsContent value="moodle-status" className="mt-4">
            <MoodleStatusTab />
          </TabsContent>
        ) : null}
      </Tabs>
    </PageContainer>
  );
}
