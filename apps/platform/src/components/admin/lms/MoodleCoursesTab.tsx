import { useState } from "react";
import { BookOpen, Link2, Loader2, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type {
  MoodleCourseMapping,
  MoodleCourseState,
  MoodleCourses,
  MoodleInspection,
  MoodleInspectionStatus,
} from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleActions, useMoodleCatalogue, useMoodleCourses } from "@/hooks/useMoodle";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDateTime } from "../orders/orderMeta";
import { SettingsCard } from "../settings/SettingsBits";

/**
 * Moodle courses (Stage L4) — Super Admin only (LMS → Moodle courses). The Moodle course catalogue, TST Platform →
 * Moodle course mapping, and a read-only enrolment inspection. The browser talks only to the platform API; the
 * platform reads Moodle with the Course enrolment capability. Nothing here creates accounts, enrols, unenrols or
 * changes an enrolment, and nothing is connected to payments or orders.
 */

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const STATE: Record<MoodleCourseState, { label: string; tone: Tone }> = {
  available: { label: "Available", tone: "success" },
  hidden: { label: "Hidden in Moodle", tone: "warning" },
  ended: { label: "Ended", tone: "warning" },
  unverified: { label: "Not verified", tone: "warning" },
  missing: { label: "Not in Moodle", tone: "danger" },
  site: { label: "Site front page", tone: "neutral" },
  not_in_catalogue: { label: "Not in catalogue", tone: "danger" },
};

const STATUS: Record<MoodleInspectionStatus, { label: string; tone: Tone }> = {
  EXISTING: { label: "EXISTING", tone: "warning" },
  NOT_FOUND: { label: "NOT_FOUND", tone: "success" },
  UNKNOWN: { label: "UNKNOWN", tone: "danger" },
};

const CHECK_TONE: Record<string, string> = {
  pass: "text-success",
  fail: "text-destructive",
  warn: "text-warning",
  info: "text-muted-foreground",
  skip: "text-muted-foreground",
};

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const when = (iso: string | null) => (iso ? formatDateTime(iso) : "—");

function wholeNumber(v: string): number | null {
  return /^\d{1,15}$/.test(v.trim()) && Number(v.trim()) >= 1 ? Number(v.trim()) : null;
}

function Gate({ d }: { d: MoodleCourses }) {
  const c = d.capability;
  return (
    <div
      data-testid="moodle-courses-gate"
      data-can-use={c.canUse ? "yes" : "no"}
      className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ToneBadge tone={c.canUse ? "success" : "neutral"} label={c.canUse ? `${c.label}: ready` : `${c.label}: not in use`} />
        <span className="text-muted-foreground">
          Read-only: nothing here creates Moodle accounts, enrols, unenrols or changes an enrolment.
        </span>
      </div>
      {!c.canUse && c.cannotUseReason ? (
        <p className="mt-2 text-muted-foreground">
          Moodle is not contacted: {c.cannotUseReason} The catalogue copy, mappings and settings below can still be viewed.
        </p>
      ) : null}
      {c.canUse && c.missingFunctions.length ? (
        <p className="mt-2 text-warning">
          The token’s last test did not list {c.missingFunctions.join(", ")}. Ask the TST LMS administrator to add it.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- catalogue

function CatalogueCard({ d }: { d: MoodleCourses }) {
  const { refreshCatalogue, lookupCourse } = useMoodleActions();
  const [search, setSearch] = useState("");
  const [available, setAvailable] = useState(false);
  const [lookupId, setLookupId] = useState("");
  const [busy, setBusy] = useState<"refresh" | "lookup" | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const list = useMoodleCatalogue(search.trim(), available);
  const cat = d.catalogue;
  const catMessage = (cat.message ?? "").replace(/\.\s*$/, ""); // the sentence goes on after it

  async function onRefresh() {
    setBusy("refresh");
    try {
      const r = await refreshCatalogue();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't refresh the Moodle catalogue."));
    } finally {
      setBusy(null);
    }
  }

  async function onLookup() {
    const id = wholeNumber(lookupId);
    setLookupError(null);
    if (id === null) {
      setLookupError("Enter a Moodle course ID (a whole number from 1).");
      return;
    }
    setBusy("lookup");
    try {
      const r = await lookupCourse(id);
      toast.success(`Moodle course ${r.course.id}: ${STATE[r.course.state].label}.`);
      setSearch(String(r.course.id));
    } catch (e) {
      const msg = errorMessage(e, "Couldn't check the Moodle course.");
      setLookupError(msg);
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard
      id="moodle-catalogue"
      icon={<BookOpen className="size-4" />}
      title="Moodle course catalogue"
      description="A read-only copy of the Moodle courses the service account can see: ID, names, category, visibility and dates. No learner data. Refresh it by hand; a failed refresh keeps the previous copy."
      flush={false}
      action={
        <Button size="sm" variant="outline" onClick={onRefresh} disabled={busy !== null || !d.capability.canUse}>
          {busy === "refresh" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Refresh catalogue
        </Button>
      }
    >
      <div className="space-y-4">
        <p data-testid="moodle-catalogue-status" className="text-sm text-muted-foreground">
          {cat.courses} {cat.courses === 1 ? "course" : "courses"} in the copy
          {cat.missing ? `, ${cat.missing} no longer seen in Moodle` : ""}. Last refresh: {when(cat.refreshedAt)}
          {cat.ok === false ? (
            <span className="text-destructive"> — failed: {catMessage}</span>
          ) : cat.ok ? (
            ` — ${catMessage || "succeeded"}`
          ) : (
            " (never refreshed)"
          )}
          . Last successful: {when(cat.successAt)}.
        </p>
        <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              id="moodle-catalogue-search"
              aria-label="Search the Moodle catalogue"
              className="pl-8"
              placeholder="Search by name, short name, category or ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
            Available only
          </label>
          <div className="flex items-start gap-2">
            <Input
              id="moodle-lookup-id"
              aria-label="Moodle course ID to look up"
              inputMode="numeric"
              className="w-32"
              placeholder="Course ID"
              value={lookupId}
              aria-invalid={lookupError ? true : undefined}
              aria-describedby="moodle-lookup-help"
              onChange={(e) => setLookupId(e.target.value)}
            />
            <Button size="sm" variant="outline" onClick={onLookup} disabled={busy !== null || !d.capability.canUse}>
              {busy === "lookup" ? <Loader2 className="size-4 animate-spin" /> : null}
              Look up in Moodle
            </Button>
          </div>
        </div>
        <p id="moodle-lookup-help" className="text-xs text-muted-foreground">
          {lookupError ? <span className="text-destructive">{lookupError} </span> : null}
          Looking up a course reads it live from Moodle and adds it to the copy. Course IDs are only accepted from Moodle.
        </p>
        {list.error ? (
          <ErrorState title="We couldn't load the catalogue copy" onRetry={list.refetch} />
        ) : !list.data ? (
          <Skeleton className="h-24 rounded-lg" />
        ) : list.data.items.length === 0 ? (
          <p data-testid="moodle-catalogue-empty" className="text-sm text-muted-foreground">
            {cat.courses === 0 && !search ? "No courses yet: refresh the catalogue." : "No course matches."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="moodle-catalogue-table" className="w-full text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Course</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Dates</th>
                  <th className="py-2">Mapped to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.data.items.map((c) => (
                  <tr key={c.id} data-course-id={c.id} data-state={c.state}>
                    <td className="py-2 pr-3 tabular-nums">{c.id}</td>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{c.fullname}</div>
                      <div className="text-xs text-muted-foreground">{c.shortname}</div>
                    </td>
                    <td className="py-2 pr-3">{c.categoryName ?? "—"}</td>
                    <td className="py-2 pr-3" title={c.stateMessage}>
                      <ToneBadge tone={STATE[c.state].tone} label={STATE[c.state].label} />
                    </td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground">
                      {c.startDate ? `From ${formatDateTime(c.startDate)}` : "No start date"}
                      <br />
                      {c.endDate ? `Ends ${formatDateTime(c.endDate)}` : "No end date"}
                    </td>
                    <td className="py-2 text-xs">{c.mappedBy ? `${c.mappedBy.code} — ${c.mappedBy.title}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.data.total > list.data.items.length ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Showing {list.data.items.length} of {list.data.total}. Narrow the search to see more.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------- mappings

/** A Moodle course picker: searches the AVAILABLE courses of the catalogue copy. */
function MoodleCoursePicker({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  invalid: boolean;
}) {
  const [search, setSearch] = useState("");
  const list = useMoodleCatalogue(search.trim(), true);
  return (
    <div className="space-y-1">
      <Input
        id={`${id}-search`}
        aria-label="Filter available Moodle courses"
        placeholder="Filter available Moodle courses"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <select
        id={id}
        className={selectClass}
        value={value}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={`${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Choose a Moodle course…</option>
        {(list.data?.items ?? []).map((c) => (
          <option key={c.id} value={String(c.id)} disabled={c.mappedBy !== null}>
            {c.id} — {c.fullname}
            {c.mappedBy ? ` (mapped to ${c.mappedBy.code})` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

function MappingRow({ m, canUse }: { m: MoodleCourseMapping; canUse: boolean }) {
  const { updateMapping } = useMoodleActions();
  const [changing, setChanging] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(input: { moodleCourseId?: number; active?: boolean }, done: string) {
    setBusy(true);
    setError(null);
    try {
      await updateMapping(m.id, input);
      toast.success(done);
      setChanging(false);
      setTarget("");
    } catch (e) {
      const msg = errorMessage(e, "Couldn't save the mapping.");
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const st = STATE[m.moodleCourse.state];
  return (
    <tr data-mapping-id={m.id} data-status={m.status} data-moodle-state={m.moodleCourse.state} className="align-top">
      <td className="py-2 pr-3">
        <div className="font-medium">{m.platformCourse.code}</div>
        <div className="text-xs text-muted-foreground">{m.platformCourse.title}</div>
      </td>
      <td className="py-2 pr-3">
        <div className="font-medium tabular-nums">{m.moodleCourse.id}</div>
        <div className="text-xs text-muted-foreground">{m.moodleCourse.fullname ?? "—"}</div>
      </td>
      <td className="py-2 pr-3">
        <ToneBadge tone={m.status === "active" ? "success" : "neutral"} label={m.status === "active" ? "Active" : "Inactive"} />
      </td>
      <td className="py-2 pr-3" title={m.moodleCourse.stateMessage}>
        <ToneBadge tone={st.tone} label={st.label} />
        {m.needsAttention ? <p className="mt-1 text-xs text-warning">Needs attention: {m.moodleCourse.stateMessage}</p> : null}
      </td>
      <td className="py-2 pr-3 text-xs text-muted-foreground">
        Created by {m.createdBy ?? "—"}, {when(m.createdAt)}
        {m.updatedAt ? (
          <>
            <br />
            Changed by {m.updatedBy ?? "—"}, {when(m.updatedAt)}
          </>
        ) : null}
        {m.history.length ? (
          <details className="mt-1">
            <summary className="cursor-pointer">History ({m.history.length})</summary>
            <ul className="mt-1 space-y-0.5">
              {m.history.map((h, i) => (
                <li key={i}>
                  {when(h.at)} · {h.by ?? "—"} · {h.action}
                  {h.from !== null && h.to !== null && h.from !== h.to ? ` ${h.from} → ${h.to}` : h.to !== null ? ` (${h.to})` : ""}
                  {h.note ? ` — ${h.note}` : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </td>
      <td className="py-2">
        {changing ? (
          <div className="w-64 space-y-2">
            <MoodleCoursePicker id={`moodle-change-${m.id}`} value={target} onChange={setTarget} invalid={!!error} />
            <p id={`moodle-change-${m.id}-help`} className="text-xs text-destructive">
              {error}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy || !target}
                onClick={() =>
                  void save(
                    { moodleCourseId: Number(target), ...(m.status === "inactive" ? { active: true } : {}) },
                    `Mapping of ${m.platformCourse.code} saved.`,
                  )
                }
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setChanging(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy || !canUse} onClick={() => setChanging(true)}>
              Change
            </Button>
            {m.status === "active" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void save({ active: false }, `Mapping of ${m.platformCourse.code} deactivated.`)}
              >
                Deactivate
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !canUse}
                onClick={() => void save({ active: true }, `Mapping of ${m.platformCourse.code} reactivated.`)}
              >
                Reactivate
              </Button>
            )}
            {error ? <p className="w-full text-xs text-destructive">{error}</p> : null}
          </div>
        )}
      </td>
    </tr>
  );
}

function MappingsCard({ d }: { d: MoodleCourses }) {
  const { createMapping } = useMoodleActions();
  const [platform, setPlatform] = useState("");
  const [moodle, setMoodle] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const unmapped = d.platformCourses.filter((c) => c.mappingId === null);

  async function onCreate() {
    setBusy(true);
    setErrors({});
    try {
      await createMapping({ platformCourseId: Number(platform), moodleCourseId: Number(moodle), note: note.trim() || null });
      toast.success("Course mapped. The Moodle course was checked live in Moodle.");
      setPlatform("");
      setMoodle("");
      setNote("");
    } catch (e) {
      if (e instanceof ApiError && e.errors) setErrors(e.errors);
      toast.error(errorMessage(e, "Couldn't map the course."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      id="moodle-mappings"
      icon={<Link2 className="size-4" />}
      title="Course mapping"
      description="Which Moodle course each TST Platform course corresponds to. A Moodle course is checked live in Moodle when it is mapped: it must be visible and not ended. One mapping per platform course and one active mapping per Moodle course. Platform course IDs are never changed."
      flush={false}
    >
      <div className="space-y-5">
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-start">
          <div className="space-y-1">
            <label htmlFor="moodle-map-platform" className="text-sm font-medium">
              TST Platform course
            </label>
            <select
              id="moodle-map-platform"
              className={selectClass}
              value={platform}
              aria-invalid={errors["platformCourseId"] ? true : undefined}
              aria-describedby="moodle-map-platform-help"
              onChange={(e) => setPlatform(e.target.value)}
            >
              <option value="">Choose a course…</option>
              {unmapped.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.code} — {c.title}
                  {c.status !== "published" ? ` (${c.status})` : ""}
                </option>
              ))}
            </select>
            <p id="moodle-map-platform-help" className="text-xs text-destructive">
              {errors["platformCourseId"]}
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="moodle-map-moodle" className="text-sm font-medium">
              Moodle course
            </label>
            <MoodleCoursePicker id="moodle-map-moodle" value={moodle} onChange={setMoodle} invalid={!!errors["moodleCourseId"]} />
            <p id="moodle-map-moodle-help" className="text-xs text-destructive">
              {errors["moodleCourseId"]}
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="moodle-map-note" className="text-sm font-medium">
              Note (optional)
            </label>
            <Input id="moodle-map-note" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button className="md:mt-6" onClick={onCreate} disabled={busy || !platform || !moodle || !d.capability.canUse}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Map course
          </Button>
        </div>
        {d.mappings.length === 0 ? (
          <p data-testid="moodle-mappings-empty" className="text-sm text-muted-foreground">
            No course is mapped yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="moodle-mappings-table" className="w-full text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">TST Platform course</th>
                  <th className="py-2 pr-3">Moodle course</th>
                  <th className="py-2 pr-3">Mapping</th>
                  <th className="py-2 pr-3">In Moodle</th>
                  <th className="py-2 pr-3">Who and when</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.mappings.map((m) => (
                  <MappingRow key={m.id} m={m} canUse={d.capability.canUse} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}

// ---------------------------------------------------------------- inspection

function InspectionResult({ r }: { r: MoodleInspection }) {
  const s = STATUS[r.status];
  return (
    <div
      data-testid="moodle-inspection-result"
      data-status={r.status}
      className="space-y-3 rounded-lg border border-border px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ToneBadge tone={s.tone} label={s.label} />
        {r.state ? (
          <span className="text-sm">
            {r.state === "active" ? "Active enrolment" : r.state === "not_active" ? "Enrolment not active" : "State unclear"}
          </span>
        ) : null}
        <span data-testid="moodle-inspection-enrol" className="text-sm font-medium">
          {r.mayEnrol ? "No enrolment found (Stage L4 never enrols)" : "Future enrolment: blocked"}
        </span>
      </div>
      {r.warning ? (
        <p
          role="alert"
          data-testid="moodle-inspection-warning"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {r.warning}
        </p>
      ) : null}
      <p className="text-sm">{r.message}</p>
      {r.course ? (
        <p className="text-xs text-muted-foreground">
          Moodle course {r.course.id}: {r.course.fullname}
          {r.course.separateGroups ? " · separate groups" : ""}
        </p>
      ) : null}
      <ul className="space-y-1 text-sm">
        {r.checks.map((c) => (
          <li key={c.id} data-check={c.id} data-status={c.status} className="flex gap-2">
            <span className={`w-12 shrink-0 text-xs font-medium uppercase ${CHECK_TONE[c.status] ?? ""}`}>{c.status}</span>
            <span>
              <span className="font-medium">{c.label}:</span> {c.message}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {r.started ? `${r.requests} Moodle requests${r.retries ? `, ${r.retries} retried` : ""}, ${(r.durationMs / 1000).toFixed(1)} s` : "Nothing was sent to Moodle"}{" "}
        · {formatDateTime(r.at)}. Nothing Moodle listed was stored.
      </p>
    </div>
  );
}

function InspectionCard({ d }: { d: MoodleCourses }) {
  const { inspect, saveInspection } = useMoodleActions();
  const v = d.inspection.visibility;
  const [confirmed, setConfirmed] = useState(v.confirmed);
  const [user, setUser] = useState("");
  const [course, setCourse] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"inspect" | "confirm" | null>(null);
  const [result, setResult] = useState<MoodleInspection | null>(null);
  const active = d.mappings.filter((m) => m.status === "active");

  async function onConfirm() {
    setBusy("confirm");
    try {
      await saveInspection(confirmed);
      toast.success(confirmed ? "Participant visibility confirmed." : "Confirmation withdrawn.");
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't save the confirmation."));
    } finally {
      setBusy(null);
    }
  }

  async function onInspect() {
    const uid = wholeNumber(user);
    const cid = wholeNumber(course);
    const errs: Record<string, string> = {};
    if (uid === null) errs["moodleUserId"] = "Enter the Moodle user ID (a whole number from 1).";
    if (cid === null) errs["moodleCourseId"] = "Enter or choose a Moodle course ID.";
    setErrors(errs);
    if (uid === null || cid === null) return;
    setBusy("inspect");
    setResult(null);
    try {
      setResult(await inspect({ moodleUserId: uid, moodleCourseId: cid }));
    } catch (e) {
      if (e instanceof ApiError && e.errors) setErrors(e.errors);
      toast.error(errorMessage(e, "Couldn't inspect the enrolment."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard
      id="moodle-inspection"
      icon={<ShieldCheck className="size-4" />}
      title="Enrolment inspection"
      description="Read-only. Checks whether a Moodle user already has ANY enrolment in a Moodle course: EXISTING (any state), NOT_FOUND, or UNKNOWN when anything can't be verified. EXISTING and UNKNOWN always block enrolment. Existing Moodle enrolments are never treated as created by the TST Platform."
      flush={false}
    >
      <div className="space-y-5">
        <div className="space-y-2 rounded-lg border border-border px-4 py-3">
          <label className="flex items-start gap-2 text-sm">
            <input
              id="moodle-visibility"
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              The TST LMS administrator has confirmed that the Course enrolment service account can see every participant of
              every course (moodle/course:viewparticipants, moodle/course:enrolreview, moodle/user:viewdetails and
              moodle/site:accessallgroups at site level). Moodle hides participants an account may not see, and no web service
              reports these permissions, so without this confirmation NOT_FOUND is never given.
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="outline" onClick={onConfirm} disabled={busy !== null || confirmed === v.confirmed}>
              {busy === "confirm" ? <Loader2 className="size-4 animate-spin" /> : null}
              Save confirmation
            </Button>
            <span data-testid="moodle-visibility-status" className="text-xs text-muted-foreground">
              {v.confirmed
                ? `Confirmed by ${v.by ?? "—"}, ${when(v.at)}.`
                : v.lapsed
                  ? "The earlier confirmation no longer applies: the site address or token changed. Confirm again once checked."
                  : "Not confirmed."}
            </span>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-start">
          <div className="space-y-1">
            <label htmlFor="moodle-inspect-user" className="text-sm font-medium">
              Moodle user ID
            </label>
            <Input
              id="moodle-inspect-user"
              inputMode="numeric"
              value={user}
              aria-invalid={errors["moodleUserId"] ? true : undefined}
              aria-describedby="moodle-inspect-user-help"
              onChange={(e) => setUser(e.target.value)}
            />
            <p id="moodle-inspect-user-help" className="text-xs text-muted-foreground">
              {errors["moodleUserId"] ? <span className="text-destructive">{errors["moodleUserId"]} </span> : null}
              The learner’s numeric user ID in Moodle. It is not stored or logged.
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="moodle-inspect-course" className="text-sm font-medium">
              Moodle course ID
            </label>
            <Input
              id="moodle-inspect-course"
              inputMode="numeric"
              value={course}
              aria-invalid={errors["moodleCourseId"] ? true : undefined}
              aria-describedby="moodle-inspect-course-help"
              onChange={(e) => setCourse(e.target.value)}
            />
            {active.length ? (
              <select
                aria-label="Choose a mapped course"
                className={selectClass}
                value=""
                onChange={(e) => e.target.value && setCourse(e.target.value)}
              >
                <option value="">…or choose a mapped course</option>
                {active.map((m) => (
                  <option key={m.id} value={String(m.moodleCourse.id)}>
                    {m.platformCourse.code} → {m.moodleCourse.id} {m.moodleCourse.fullname ?? ""}
                  </option>
                ))}
              </select>
            ) : null}
            <p id="moodle-inspect-course-help" className="text-xs text-destructive">
              {errors["moodleCourseId"]}
            </p>
          </div>
          <Button className="md:mt-6" onClick={onInspect} disabled={busy !== null}>
            {busy === "inspect" ? <Loader2 className="size-4 animate-spin" /> : null}
            Inspect (read-only)
          </Button>
        </div>
        {result ? <InspectionResult r={result} /> : null}
        <p data-testid="moodle-ownership" className="text-xs text-muted-foreground">
          Enrolments recorded as created by the TST Platform: {d.ownership.owned}. They are recorded only after Moodle confirms
          an enrolment sent from LMS → Moodle enrolments (off unless the server's enrolment execution switch is on).
        </p>
      </div>
    </SettingsCard>
  );
}

export function MoodleCoursesTab() {
  const q = useMoodleCourses();
  if (q.error) return <ErrorState title="We couldn't load Moodle courses" onRetry={q.refetch} />;
  if (!q.data) return <Skeleton className="h-64 rounded-xl" />;
  const d = q.data;
  return (
    <div className="space-y-5">
      <Gate d={d} />
      <CatalogueCard d={d} />
      <MappingsCard d={d} />
      <InspectionCard key={`${d.inspection.visibility.confirmed}:${d.inspection.visibility.at ?? ""}`} d={d} />
    </div>
  );
}
