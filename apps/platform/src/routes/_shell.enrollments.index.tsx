import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle,
  Clock,
  Download,
  Eye,
  GraduationCap,
  Mail,
  MoreHorizontal,
  PauseCircle,
  PenLine,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Timer,
  TrendingUp,
  Undo2,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type { ApiEnrollment, EnrollmentListParams, EnrollmentSort } from "@/api/enrollments";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column, type ServerTableState } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { StatCard } from "@/components/common/StatCard";
import { CreateEnrollmentDialog } from "@/components/admin/enrollments/CreateEnrollmentDialog";
import { EditEnrollmentDialog } from "@/components/admin/enrollments/EditEnrollmentDialog";
import { downloadCsv } from "@/components/admin/students/studentMeta";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEnrollmentMutations, useEnrollmentOptions } from "@/hooks/useAdminEnrollments";
import { useEnrollmentDossier, useEnrollmentsPage } from "@/hooks/useEnrollments";
import { formatDate, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/_shell/enrollments/")({
  head: () => ({
    meta: [
      { title: "All Enrollments — TST Partner Platform" },
      { name: "description", content: "Course enrollments, progress and acquisition source." },
      { property: "og:title", content: "All Enrollments — TST Partner Platform" },
      {
        property: "og:description",
        content: "Track learner progress and which channel brought each enrollment.",
      },
    ],
  }),
  component: EnrollmentsIndexPage,
});

const PAGE_SIZE = 10;
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const initialsOf = (name: string) =>
  name
    .split(" ")
    .map((n) => n[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
const progressTone = (p: number) => (p >= 75 ? "bg-emerald-500" : p >= 30 ? "bg-primary" : "bg-amber-500");

/** Search (debounced), sorting and paging for one server-side table. */
function useServerList(base: EnrollmentListParams, sorts: Record<string, EnrollmentSort>) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const list = useEnrollmentsPage({
    ...base,
    q: q || undefined,
    sort: sort ? sorts[sort.key] : undefined,
    dir: sort?.dir,
    page,
    per_page: PAGE_SIZE,
  });
  const server: ServerTableState = {
    search,
    onSearchChange: setSearch,
    sort,
    onSortChange: (key) => {
      setSort((current) =>
        current?.key === key
          ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
          : { key, dir: key === "student" ? "asc" : "desc" },
      );
      setPage(1);
    },
    page: list.data?.pagination.page ?? page,
    perPage: list.data?.pagination.perPage ?? PAGE_SIZE,
    totalPages: list.data?.pagination.totalPages ?? 1,
    total: list.data?.pagination.total ?? 0,
    onPageChange: setPage,
    refreshing: list.refreshing,
  };
  return { list, server, resetPage: () => setPage(1), filtered: q !== "" };
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function EnrollmentsIndexPage() {
  const [tab, setTab] = useState("all");
  const [creating, setCreating] = useState(false);
  const [dossierId, setDossierId] = useState<string | null>(null);
  const options = useEnrollmentOptions();
  const [status, setStatus] = useState("all");
  const [course, setCourse] = useState("all");
  const [source, setSource] = useState("all");
  const { list, server, resetPage, filtered } = useServerList(
    {
      status: status === "all" ? undefined : (status as EnrollmentListParams["status"]),
      course: course === "all" ? undefined : course,
      source: source === "all" ? undefined : (source as EnrollmentListParams["source"]),
    },
    { student: "student", progress: "progress", started: "started" },
  );
  const stats = list.data?.stats;

  const columns: Column<ApiEnrollment>[] = [
    {
      key: "student",
      header: "Student",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => setDossierId(row.id)}
            className="block truncate text-left font-medium hover:text-primary hover:underline"
          >
            {row.studentName}
          </button>
          <p className="text-xs text-muted-foreground">
            {row.id} • {row.studentEmail}
          </p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course & Cohort",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{row.courseTitle}</p>
          <p className="text-xs text-muted-foreground">
            {row.intakeLabel ? `${row.intakeLabel} intake` : row.categoryName || "No intake"}
          </p>
        </div>
      ),
    },
    {
      key: "progress",
      header: "Staff-recorded progress",
      sortValue: (row) => row.progress,
      render: (row) => (
        <div className="flex items-center gap-2">
          <div className="h-2 w-24 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all ${progressTone(row.progress)}`}
              style={{ width: `${row.progress}%` }}
            />
          </div>
          <span className="tabular text-xs font-medium text-muted-foreground">{row.progress}%</span>
        </div>
      ),
    },
    {
      key: "source",
      header: "Attribution",
      render: (row) => (
        <Badge variant="outline" className="text-xs font-normal">
          {row.sourceLabel}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "started",
      header: "Started",
      sortValue: (row) => row.startedAt ?? row.enrolledAt,
      render: (row) => (
        <span className="text-xs text-muted-foreground">
          {row.startedAt ? formatDate(row.startedAt) : `Enrolled ${formatDate(row.enrolledAt)}`}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDossierId(row.id)}
            className="h-7 text-xs"
          >
            Manage <ArrowRight className="ml-1 size-3" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="All Enrollments"
        description="Comprehensive directory of learner progress, batches, and partner channel acquisitions."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setCreating(true)}>
              <Plus className="mr-1.5 size-4" />
              New Enrollment
            </Button>
            <Button variant="default" onClick={() => setTab("active")}>
              <PlayCircle className="mr-1.5 size-4" />
              Active Enrollments
            </Button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="space-y-6">
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="active">Active</TabsTrigger>
          <TabsTrigger value="completed">Completed</TabsTrigger>
          <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Enrollments"
              value={formatNumber(stats?.total ?? 0)}
              changeLabel={`${formatNumber(stats?.pending ?? 0)} pending · ${formatNumber(stats?.suspended ?? 0)} suspended`}
              icon={<Users className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Active In-Progress"
              value={formatNumber(stats?.active ?? 0)}
              changeLabel="active learners"
              icon={<BookOpen className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Avg. Staff-Recorded Progress"
              value={`${stats?.averageProgress ?? 0}%`}
              changeLabel="staff-entered; not LMS progress"
              icon={<Clock className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Completed"
              value={formatNumber(stats?.completed ?? 0)}
              changeLabel={`${formatNumber(stats?.withCertificate ?? 0)} with a certificate on record`}
              icon={<CheckCircle className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <DataTable
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(row) => row.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.refetch}
            searchPlaceholder="Search by student, email, learner no., course or enrollment ID…"
            filters={
              <>
                <FilterSelect
                  label="Status"
                  value={status}
                  onChange={(v) => {
                    setStatus(v);
                    resetPage();
                  }}
                  options={[
                    { value: "all", label: "All statuses" },
                    ...["active", "pending", "suspended", "completed", "cancelled"].map((s) => ({
                      value: s,
                      label: s.charAt(0).toUpperCase() + s.slice(1),
                    })),
                  ]}
                />
                <FilterSelect
                  label="Course"
                  value={course}
                  onChange={(v) => {
                    setCourse(v);
                    resetPage();
                  }}
                  options={[
                    { value: "all", label: "All courses" },
                    ...(options.data?.courses ?? []).map((c) => ({ value: String(c.id), label: c.title })),
                  ]}
                />
                <FilterSelect
                  label="Source"
                  value={source}
                  onChange={(v) => {
                    setSource(v);
                    resetPage();
                  }}
                  options={[
                    { value: "all", label: "All sources" },
                    ...(options.data?.sources ?? []).map((s) => ({ value: s.id, label: s.label })),
                  ]}
                />
              </>
            }
            server={server}
            emptyTitle={filtered || status !== "all" || course !== "all" || source !== "all" ? "No enrollments match your filters" : "No enrollments found"}
            emptyDescription="Create an enrollment, or enroll a student from their profile."
          />
        </TabsContent>

        <TabsContent value="active">
          <ActiveEnrollmentsPanel onOpenDossier={setDossierId} />
        </TabsContent>

        <TabsContent value="completed">
          <CompletedEnrollmentsPanel onGoToActive={() => setTab("active")} onOpenDossier={setDossierId} />
        </TabsContent>

        <TabsContent value="cancelled">
          <CancelledEnrollmentsPanel onGoToActive={() => setTab("active")} />
        </TabsContent>
      </Tabs>

      <CreateEnrollmentDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(detail) => setDossierId(detail.enrollment.id)}
      />
      <EnrollmentDossier id={dossierId} onClose={() => setDossierId(null)} />
    </PageContainer>
  );
}

/** Progress / extend / cancel / suspend / complete — shared by the panels and the dossier. */
function useEnrollmentOps() {
  const mutations = useEnrollmentMutations();
  const [progressFor, setProgressFor] = useState<ApiEnrollment | null>(null);
  const [progressValue, setProgressValue] = useState(0);
  const [progressNotes, setProgressNotes] = useState("");
  const [extendFor, setExtendFor] = useState<ApiEnrollment | null>(null);
  const [extendDays, setExtendDays] = useState(30);
  const [cancelFor, setCancelFor] = useState<ApiEnrollment | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [editFor, setEditFor] = useState<ApiEnrollment | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (error: unknown, fallback: string) => {
    const first = error instanceof ApiError && error.errors ? Object.values(error.errors)[0] : undefined;
    toast.error(first ?? errorMessage(error, fallback));
  };

  const openProgress = (row: ApiEnrollment) => {
    setProgressFor(row);
    setProgressValue(row.progress);
    setProgressNotes(row.notes);
  };
  const saveProgress = async () => {
    if (!progressFor) return;
    setBusy(true);
    try {
      await mutations.update(progressFor.id, { progress: progressValue, notes: progressNotes.trim() });
      toast.success("Staff-recorded progress updated", {
        description: `${progressFor.studentName}: staff-recorded progress set to ${progressValue}% (not LMS learning progress).`,
      });
      setProgressFor(null);
    } catch (error) {
      fail(error, "Couldn't update the progress.");
    } finally {
      setBusy(false);
    }
  };

  const currentEnd = (row: ApiEnrollment) => day(row.expectedCompletionAt) || new Date().toISOString().slice(0, 10);
  const extendedEnd = (row: ApiEnrollment, days: number) => {
    const d = new Date(`${currentEnd(row)}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const saveExtend = async () => {
    if (!extendFor) return;
    setBusy(true);
    try {
      await mutations.update(extendFor.id, { expectedCompletionDate: extendedEnd(extendFor, extendDays) });
      toast.success("Access Extended", {
        description: `${extendFor.studentName}'s planned completion moved by ${extendDays} days.`,
      });
      setExtendFor(null);
    } catch (error) {
      fail(error, "Couldn't extend the enrollment.");
    } finally {
      setBusy(false);
    }
  };

  const complete = async (row: ApiEnrollment) => {
    try {
      await mutations.complete(row.id);
      toast.success("Enrollment completed", {
        description: `${row.studentName} has completed ${row.courseTitle}. Progress is set to 100%.`,
      });
    } catch (error) {
      fail(error, "Couldn't complete the enrollment.");
    }
  };
  const suspend = async (row: ApiEnrollment) => {
    try {
      await mutations.suspend(row.id);
      toast.info("Enrollment suspended", { description: `${row.studentName}'s access is paused.` });
    } catch (error) {
      fail(error, "Couldn't suspend the enrollment.");
    }
  };
  const activate = async (row: ApiEnrollment) => {
    try {
      await mutations.activate(row.id);
      toast.success(row.status === "pending" ? "Enrollment activated" : "Access restored", {
        description: `${row.studentName} · ${row.courseTitle}`,
      });
    } catch (error) {
      fail(error, "Couldn't activate the enrollment.");
    }
  };

  const openCancel = (row: ApiEnrollment) => {
    setCancelFor(row);
    setCancelReason("");
  };
  const saveCancel = async () => {
    if (!cancelFor) return;
    if (!cancelReason.trim()) {
      toast.error("Please provide a cancellation reason");
      return;
    }
    setBusy(true);
    try {
      await mutations.cancel(cancelFor.id, cancelReason.trim());
      toast.info("Enrollment Cancelled", {
        description: `${cancelFor.studentName}'s enrollment has been cancelled.`,
      });
      setCancelFor(null);
    } catch (error) {
      fail(error, "Couldn't cancel the enrollment.");
    } finally {
      setBusy(false);
    }
  };

  const dialogs = (
    <>
      {/* UPDATE PROGRESS & NOTES */}
      <Dialog open={!!progressFor} onOpenChange={(open) => !open && !busy && setProgressFor(null)}>
        <DialogContent className="max-w-md">
          {progressFor && (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg font-bold">Update Learning Progress</DialogTitle>
                <DialogDescription>
                  Record a staff progress note (not LMS learning progress) for{" "}
                  <strong>{progressFor.studentName}</strong>.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <Label htmlFor="progress-slider" className="font-semibold">
                      Staff-recorded percentage
                    </Label>
                    <span className="text-sm font-bold text-primary">{progressValue}%</span>
                  </div>
                  <input
                    id="progress-slider"
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={progressValue}
                    onChange={(e) => setProgressValue(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-muted accent-primary"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                    <span>0% (Just Started)</span>
                    <span>50% (Midway)</span>
                    <span>100%</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {[25, 50, 75, 100].map((v) => (
                    <Button
                      key={v}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setProgressValue(v)}
                      className="h-7 flex-1 text-xs"
                    >
                      {v}%
                    </Button>
                  ))}
                </div>
                {progressValue === 100 ? (
                  <p className="text-xs text-muted-foreground">
                    Use “Mark Completed” to record the completion date once the course is finished.
                  </p>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="progress-notes" className="text-xs font-semibold">
                    Advisor Note / Log
                  </Label>
                  <Input
                    id="progress-notes"
                    value={progressNotes}
                    onChange={(e) => setProgressNotes(e.target.value)}
                    placeholder="e.g. Cleared Project 2, ready for final assessment..."
                    className="text-xs"
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" size="sm" onClick={() => setProgressFor(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button variant="default" size="sm" onClick={() => void saveProgress()} disabled={busy}>
                  {busy ? "Saving…" : "Save Progress"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* EXTEND PLANNED COMPLETION */}
      <Dialog open={!!extendFor} onOpenChange={(open) => !open && !busy && setExtendFor(null)}>
        <DialogContent className="max-w-md">
          {extendFor && (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg font-bold">Extend Course Access</DialogTitle>
                <DialogDescription>
                  Move the planned completion for <strong>{extendFor.studentName}</strong> in{" "}
                  <strong>{extendFor.courseTitle}</strong>.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-3">
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3 text-xs">
                  <span className="text-muted-foreground">
                    Current deadline{extendFor.expectedCompletionEstimated ? " (estimated)" : ""}:
                  </span>
                  <span className="font-semibold text-foreground">
                    {extendFor.expectedCompletionAt ? formatDate(extendFor.expectedCompletionAt) : "Not set"}
                  </span>
                </div>

                <div>
                  <Label className="mb-2 block text-xs font-semibold">Choose Extension Duration</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {[30, 60, 90].map((n) => (
                      <Button
                        key={n}
                        type="button"
                        variant={extendDays === n ? "default" : "outline"}
                        size="sm"
                        onClick={() => setExtendDays(n)}
                        className="text-xs"
                      >
                        +{n} Days
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
                  <p className="text-muted-foreground">New Planned Completion:</p>
                  <p className="mt-0.5 text-sm font-bold text-primary">
                    {formatDate(extendedEnd(extendFor, extendDays))}
                  </p>
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" size="sm" onClick={() => setExtendFor(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button variant="default" size="sm" onClick={() => void saveExtend()} disabled={busy}>
                  Confirm Extension
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* CANCEL ENROLLMENT */}
      <Dialog open={!!cancelFor} onOpenChange={(open) => !open && !busy && setCancelFor(null)}>
        <DialogContent className="max-w-md">
          {cancelFor && (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg font-bold text-destructive">Cancel Enrollment</DialogTitle>
                <DialogDescription>
                  Are you sure you want to cancel the enrollment for{" "}
                  <strong>{cancelFor.studentName}</strong> in <strong>{cancelFor.courseTitle}</strong>?
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-2">
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="size-4" /> This removes the student's course access.
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    The enrollment and its history are kept. Linked orders aren't changed.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cancel-reason" className="text-xs font-semibold">
                    Reason for Cancellation
                  </Label>
                  <Input
                    id="cancel-reason"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="e.g. Student requested withdrawal, non-payment, switched course..."
                    className="text-xs"
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" size="sm" onClick={() => setCancelFor(null)} disabled={busy}>
                  Keep Active
                </Button>
                <Button variant="destructive" size="sm" onClick={() => void saveCancel()} disabled={busy}>
                  Confirm Cancellation
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <EditEnrollmentDialog enrollment={editFor} onClose={() => setEditFor(null)} />
    </>
  );

  return {
    openProgress,
    openExtend: (row: ApiEnrollment) => {
      setExtendFor(row);
      setExtendDays(30);
    },
    openCancel,
    openEdit: setEditFor,
    complete,
    suspend,
    activate,
    dialogs,
  };
}

/** Full enrollment record (from GET /api/enrollments/{id}). */
function EnrollmentDossier({ id, onClose }: { id: string | null; onClose: () => void }) {
  const dossier = useEnrollmentDossier(id);
  const ops = useEnrollmentOps();
  const detail = dossier.data;
  const e = detail?.enrollment;

  return (
    <>
      <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {dossier.loading ? (
            <div className="space-y-3 py-4" aria-busy="true">
              <Skeleton className="h-8 w-1/2" />
              <Skeleton className="h-24" />
              <Skeleton className="h-40" />
            </div>
          ) : dossier.error || !detail || !e ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              <DialogTitle className="sr-only">Enrollment</DialogTitle>
              We couldn't load this enrollment.{" "}
              <button type="button" className="text-primary underline" onClick={dossier.refetch}>
                Try again
              </button>
            </div>
          ) : (
            <>
              <DialogHeader>
                <div className="flex items-start justify-between pr-6">
                  <div>
                    <Badge variant="outline" className="mb-1 font-mono text-xs">
                      {e.id}
                    </Badge>
                    <DialogTitle className="text-xl font-bold">{detail.student.name}</DialogTitle>
                    <DialogDescription>
                      {detail.student.id} • {detail.student.email} •{" "}
                      {detail.student.phone || "No phone on file"}
                    </DialogDescription>
                  </div>
                  <StatusBadge status={e.status} />
                </div>
              </DialogHeader>

              <div className="space-y-5 py-2">
                <div className="rounded-xl border border-border bg-muted/40 p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {detail.course.category ?? "Course"}
                      </p>
                      <h4 className="text-base font-semibold text-foreground">{detail.course.title}</h4>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Trainer: <strong>{e.instructorName ?? "Unassigned"}</strong> • Intake:{" "}
                        <strong>{e.intakeLabel ?? "—"}</strong>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-2xl font-bold text-primary">{e.progress}%</p>
                      <p className="text-xs text-muted-foreground">platform progress</p>
                    </div>
                  </div>
                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full border border-border/60 bg-background">
                    <div
                      className={`h-full rounded-full transition-all ${progressTone(e.progress)}`}
                      style={{ width: `${e.progress}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  {[
                    ["Enrolled On", formatDate(e.enrolledAt)],
                    ["Started On", e.startedAt ? formatDate(e.startedAt) : "Not yet"],
                    [
                      e.expectedCompletionEstimated ? "Planned Finish (est.)" : "Planned Finish",
                      e.expectedCompletionAt ? formatDate(e.expectedCompletionAt) : "—",
                    ],
                    ["Attribution", e.sourceLabel],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-border bg-card p-3">
                      <p className="text-muted-foreground">{label}</p>
                      <p className="mt-0.5 font-semibold text-foreground">{value}</p>
                    </div>
                  ))}
                </div>

                {e.order ? (
                  <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background p-3 text-xs">
                    <div>
                      <span className="text-muted-foreground">Order:</span>{" "}
                      <span className="font-mono font-medium text-foreground">{e.order.number}</span>
                    </div>
                    <Badge variant="outline" className="text-[11px] capitalize">
                      {e.order.paymentStatus ?? e.order.status}
                    </Badge>
                  </div>
                ) : null}

                <div>
                  <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Course Syllabus
                  </h4>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-card p-2">
                    {detail.course.modules.length > 0 ? (
                      detail.course.modules.map((m, idx) => (
                        <div
                          key={`${m.title}-${idx}`}
                          className="flex items-center justify-between rounded-md p-2 text-xs hover:bg-muted/50"
                        >
                          <div className="flex items-center gap-2">
                            <div className="size-4 shrink-0 rounded-full border border-muted-foreground/30" />
                            <span className="text-foreground">{m.title}</span>
                          </div>
                          {m.durationHours ? (
                            <span className="font-mono text-[11px] text-muted-foreground">{m.durationHours} h</span>
                          ) : null}
                        </div>
                      ))
                    ) : (
                      <p className="p-3 text-center text-xs text-muted-foreground">
                        This course has no syllabus outline yet.
                      </p>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Module completion will sync from the LMS gradebook once it's connected.
                  </p>
                </div>

                {e.notes || e.cancelReason ? (
                  <div className="rounded-lg border border-border/80 bg-muted/20 p-3 text-xs">
                    <p className="mb-1 font-semibold text-foreground">Academic & Advisor Notes</p>
                    {e.cancelReason ? <p className="text-destructive">Cancelled: {e.cancelReason}</p> : null}
                    {e.notes ? <p className="whitespace-pre-line text-muted-foreground">{e.notes}</p> : null}
                  </div>
                ) : null}
              </div>

              <DialogFooter className="flex flex-col items-center gap-2 border-t border-border pt-2 sm:flex-row sm:justify-between">
                {["pending", "active", "suspended"].includes(e.status) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => ops.openCancel(e)}
                    className="w-full text-xs text-destructive hover:bg-destructive/10 sm:w-auto"
                  >
                    <XCircle className="mr-1.5 size-3.5" />
                    Cancel Enrollment
                  </Button>
                ) : (
                  <span />
                )}

                <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                  <Button variant="outline" size="sm" onClick={() => ops.openEdit(e)} className="text-xs">
                    <Pencil className="mr-1.5 size-3.5" />
                    Edit
                  </Button>
                  {e.status === "active" || e.status === "suspended" ? (
                    <Button variant="outline" size="sm" onClick={() => ops.openProgress(e)} className="text-xs">
                      <PenLine className="mr-1.5 size-3.5" />
                      Edit Progress
                    </Button>
                  ) : null}
                  {e.status === "active" ? (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => void ops.complete(e)}
                      className="bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                    >
                      <GraduationCap className="mr-1.5 size-3.5" />
                      Mark Completed
                    </Button>
                  ) : e.status !== "completed" ? (
                    <Button variant="default" size="sm" onClick={() => void ops.activate(e)} className="text-xs">
                      <RotateCcw className="mr-1.5 size-3.5" />
                      {e.status === "suspended" ? "Resume" : e.status === "cancelled" ? "Reactivate" : "Activate"}
                    </Button>
                  ) : null}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      {ops.dialogs}
    </>
  );
}

const STAGES = {
  all: {},
  started: { progress_max: 25 },
  progress: { progress_min: 26, progress_max: 75 },
  near_finish: { progress_min: 76 },
} as const;

function ActiveEnrollmentsPanel({ onOpenDossier }: { onOpenDossier: (id: string) => void }) {
  const options = useEnrollmentOptions();
  const ops = useEnrollmentOps();
  const [stageFilter, setStageFilter] = useState<keyof typeof STAGES>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "suspended">("active");

  const [reminderFor, setReminderFor] = useState<ApiEnrollment | null>(null);
  const [reminderTemplate, setReminderTemplate] = useState("progress");
  const [reminderMessage, setReminderMessage] = useState("");

  const { list, server, resetPage } = useServerList(
    {
      status: statusFilter,
      ...STAGES[stageFilter],
      category: categoryFilter === "all" ? undefined : categoryFilter,
      source: sourceFilter === "all" ? undefined : (sourceFilter as EnrollmentListParams["source"]),
    },
    { student: "student", progress: "progress", expiry: "expected" },
  );
  const stats = list.data?.stats;
  const rows = list.data?.items ?? [];

  const firstName = (row: ApiEnrollment) => row.studentName.split(" ")[0] ?? row.studentName;
  // Drafts never quote a progress figure or module count: learning progress lives in the LMS and the
  // stored percentage is staff-recorded, so it can't be presented to a learner as their progress.
  const reminderText = (template: string, row: ApiEnrollment) =>
    template === "expiry"
      ? `Hi ${firstName(row)}, friendly reminder that your planned completion for "${row.courseTitle}" is ${row.expectedCompletionAt ? formatDate(row.expectedCompletionAt) : "coming up"}. Log in to wrap up your assignments!`
      : template === "congrats"
        ? `Hi ${firstName(row)}, thank you for your work on "${row.courseTitle}". Keep going, and contact us if you need help finishing.`
        : `Hi ${firstName(row)}, a reminder to keep going with "${row.courseTitle}". Our tutors are here to help if you need anything.`;
  const handleOpenReminderModal = (row: ApiEnrollment) => {
    setReminderFor(row);
    setReminderTemplate("progress");
    setReminderMessage(reminderText("progress", row));
  };
  const handleTemplateChange = (template: string) => {
    if (!reminderFor) return;
    setReminderTemplate(template);
    setReminderMessage(reminderText(template, reminderFor));
  };

  const handleExportCSV = () => {
    if (rows.length === 0) {
      toast.info("Nothing to export with the current filters.");
      return;
    }
    downloadCsv(
      `active_enrollments_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Enrollment",
        "Learner No.",
        "Student",
        "Email",
        "Course",
        "Intake",
        "Trainer",
        "Staff-recorded progress %",
        "Started",
        "Planned finish",
        "Source",
        "Status",
      ],
      rows.map((r) => [
        r.id, r.studentId, r.studentName, r.studentEmail, r.courseTitle, r.intakeLabel ?? "",
        r.instructorName ?? "", r.progress, day(r.startedAt), day(r.expectedCompletionAt), r.sourceLabel, r.status,
      ]),
    );
    toast.success("Exported this page", { description: `${rows.length} records downloaded as CSV.` });
  };

  const columns: Column<ApiEnrollment>[] = [
    {
      key: "student",
      header: "Learner",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {initialsOf(row.studentName)}
            <span
              className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-background ${row.status === "active" ? "bg-emerald-500" : "bg-orange-500"}`}
            />
          </div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onOpenDossier(row.id)}
              className="text-left font-medium text-foreground hover:text-primary hover:underline"
            >
              {row.studentName}
            </button>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-mono text-[11px]">{row.id}</span>
              <span>•</span>
              <span className="truncate">{row.studentEmail}</span>
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course & Cohort",
      render: (row) => (
        <div className="min-w-0 max-w-xs">
          {row.categoryName ? (
            <Badge variant="outline" className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {row.categoryName}
            </Badge>
          ) : null}
          <p className="mt-0.5 truncate font-medium text-foreground">{row.courseTitle}</p>
          <p className="truncate text-xs text-muted-foreground">
            {row.intakeLabel ?? "No intake"} •{" "}
            <span className="text-foreground/70">{row.instructorName ?? "Unassigned"}</span>
          </p>
        </div>
      ),
    },
    {
      key: "progress",
      header: "Staff-recorded progress",
      sortValue: (row) => row.progress,
      render: (row) => (
        <div className="min-w-[140px]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">{row.progress}%</span>
            <span className="text-[11px] text-muted-foreground">
              {row.startedAt ? `since ${formatDate(row.startedAt)}` : "not started"}
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all duration-300 ${progressTone(row.progress)}`}
              style={{ width: `${row.progress}%` }}
            />
          </div>
          {row.progress >= 75 ? (
            <span className="mt-1 flex items-center text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <Sparkles className="mr-0.5 size-3" /> Near finish
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "expiry",
      header: "Planned Finish",
      sortValue: (row) => row.expectedCompletionAt ?? "",
      render: (row) => {
        if (!row.expectedCompletionAt) return <span className="text-xs text-muted-foreground">Not set</span>;
        const days = daysUntil(row.expectedCompletionAt);
        return (
          <div>
            <div className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-muted-foreground" />
              <span className="text-xs font-medium text-foreground">
                {formatDate(row.expectedCompletionAt)}
                {row.expectedCompletionEstimated ? " (est.)" : ""}
              </span>
            </div>
            <div className="mt-0.5">
              {days <= 0 ? (
                <Badge variant="destructive" className="text-[10px]">
                  Overdue
                </Badge>
              ) : days <= 14 ? (
                <Badge className="border-amber-500/30 bg-amber-500/15 text-[10px] text-amber-600 dark:text-amber-400">
                  {days} days left
                </Badge>
              ) : (
                <span className={`text-[11px] ${days <= 30 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>
                  {days} days remaining
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: "source",
      header: "Channel Attribution",
      render: (row) => (
        <div className="text-xs">
          <Badge variant="secondary" className="text-[11px] font-normal">
            {row.sourceLabel}
          </Badge>
          {row.status === "suspended" ? (
            <p className="mt-1 text-[11px] font-medium text-orange-600 dark:text-orange-400">Suspended</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => ops.openProgress(row)}
            className="h-8 gap-1 border-primary/20 text-xs hover:border-primary/40 hover:bg-primary/5"
          >
            <PenLine className="size-3.5 text-primary" />
            <span>Staff note</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8">
                <MoreHorizontal className="size-4" />
                <span className="sr-only">Actions for {row.id}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => onOpenDossier(row.id)}>
                <Eye className="mr-2 size-4 text-muted-foreground" />
                View Full Dossier
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => ops.openEdit(row)}>
                <Pencil className="mr-2 size-4 text-muted-foreground" />
                Edit Enrollment
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => ops.openProgress(row)}>
                <PenLine className="mr-2 size-4 text-muted-foreground" />
                Update staff-recorded progress & notes
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => ops.openExtend(row)}>
                <Calendar className="mr-2 size-4 text-muted-foreground" />
                Extend Course Validity
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleOpenReminderModal(row)}>
                <Mail className="mr-2 size-4 text-muted-foreground" />
                Draft Study Nudge
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {row.status === "active" ? (
                <>
                  <DropdownMenuItem
                    onClick={() => void ops.complete(row)}
                    className="font-medium text-emerald-600 dark:text-emerald-400"
                  >
                    <GraduationCap className="mr-2 size-4" />
                    Mark Completed (100%)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void ops.suspend(row)}>
                    <PauseCircle className="mr-2 size-4 text-muted-foreground" />
                    Suspend Access
                  </DropdownMenuItem>
                </>
              ) : (
                <DropdownMenuItem onClick={() => void ops.activate(row)}>
                  <RotateCcw className="mr-2 size-4 text-muted-foreground" />
                  Resume Access
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => ops.openCancel(row)}
                className="text-destructive focus:text-destructive"
              >
                <XCircle className="mr-2 size-4" />
                Cancel / Drop Enrollment
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Active Enrollments"
        description="Learners currently progressing through courses, their progress and planned finish dates."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExportCSV} className="h-9 gap-1.5 text-xs">
              <Download className="size-3.5" />
              Export Active CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (rows[0]) handleOpenReminderModal(rows[0]);
              }}
              className="h-9 gap-1.5 text-xs"
            >
              <Send className="size-3.5" />
              Draft Nudge for First Learner
            </Button>
            <Button variant="default" size="sm" asChild className="h-9 gap-1.5 text-xs shadow-sm">
              <Link to="/students">
                <Users className="size-3.5" />
                Manage Students
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active Learners"
          value={`${formatNumber(stats?.active ?? 0)} Students`}
          changeLabel={`${formatNumber(stats?.suspended ?? 0)} suspended`}
          icon={<Users className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Avg. Staff-Recorded Progress"
          value={`${stats?.averageProgress ?? 0}%`}
          changeLabel="staff-entered; not LMS progress"
          icon={<TrendingUp className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Finishing Within 30 Days"
          value={`${formatNumber(stats?.endingSoon ?? 0)} Students`}
          changeLabel="planned completion soon"
          icon={<Timer className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Staff-Recorded ≥85%"
          value={`${formatNumber(stats?.nearCompletion ?? 0)} Learners`}
          changeLabel="staff-entered; not LMS progress"
          icon={<Award className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <div className="rounded-xl border border-border bg-card p-4 shadow-card">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", `All ${statusFilter === "active" ? "Active" : "Suspended"}`],
                ["started", "Staff-recorded ≤25%"],
                ["progress", "Staff-recorded 26–75%"],
                ["near_finish", "Staff-recorded >75%"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                variant={stageFilter === key ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  setStageFilter(key);
                  resetPage();
                }}
                className="h-8 text-xs font-medium"
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 text-xs">
              <span className="text-muted-foreground">Status:</span>
              <FilterSelect
                label="Filter by Status"
                value={statusFilter}
                onChange={(v) => {
                  setStatusFilter(v as "active" | "suspended");
                  resetPage();
                }}
                options={[
                  { value: "active", label: "Active" },
                  { value: "suspended", label: "Suspended" },
                ]}
              />
            </div>
            <div className="flex items-center gap-1 text-xs">
              <span className="text-muted-foreground">Category:</span>
              <FilterSelect
                label="Filter by Category"
                value={categoryFilter}
                onChange={(v) => {
                  setCategoryFilter(v);
                  resetPage();
                }}
                options={[
                  { value: "all", label: "All" },
                  ...(options.data?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name })),
                ]}
              />
            </div>
            <div className="flex items-center gap-1 text-xs">
              <span className="text-muted-foreground">Source:</span>
              <FilterSelect
                label="Filter by Attribution Source"
                value={sourceFilter}
                onChange={(v) => {
                  setSourceFilter(v);
                  resetPage();
                }}
                options={[
                  { value: "all", label: "All Sources" },
                  ...(options.data?.sources ?? []).map((s) => ({ value: s.id, label: s.label })),
                ]}
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={list.refetch}
              title="Refresh Data"
              className="size-8 text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        searchPlaceholder="Search active learners by name, email, course or enrollment ID…"
        filters={<span />}
        server={server}
        emptyTitle="No active enrollments match your filter"
        emptyDescription="Try selecting another stage or clearing your search filters."
      />

      {/* SEND STUDY NUDGE (messaging isn't connected yet) */}
      <Dialog open={!!reminderFor} onOpenChange={(open) => !open && setReminderFor(null)}>
        <DialogContent className="max-w-md">
          {reminderFor && (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg font-bold">Draft Study Nudge</DialogTitle>
                <DialogDescription>
                  Draft a message for <strong>{reminderFor.studentName}</strong>. Delivery is
                  unavailable. This draft is not saved or sent; copy it to contact the learner
                  yourself.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Message Template</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["progress", "Keep going"],
                        ["expiry", "Planned Finish"],
                        ["congrats", "Thank you"],
                      ] as const
                    ).map(([key, label]) => (
                      <Button
                        key={key}
                        type="button"
                        variant={reminderTemplate === key ? "default" : "outline"}
                        size="sm"
                        onClick={() => handleTemplateChange(key)}
                        className="h-7 text-xs"
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="reminder-body" className="text-xs font-semibold">
                    Notification Content
                  </Label>
                  <textarea
                    id="reminder-body"
                    rows={4}
                    value={reminderMessage}
                    onChange={(e) => setReminderMessage(e.target.value)}
                    className="w-full rounded-md border border-border bg-background p-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" size="sm" onClick={() => setReminderFor(null)}>
                  Cancel
                </Button>
                <Button variant="default" size="sm" disabled className="gap-1.5">
                  Delivery unavailable
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {ops.dialogs}
    </div>
  );
}

function CompletedEnrollmentsPanel({
  onGoToActive,
  onOpenDossier,
}: {
  onGoToActive: () => void;
  onOpenDossier: (id: string) => void;
}) {
  const { list, server } = useServerList(
    { status: "completed" },
    { student: "student", completionDate: "completed" },
  );
  const stats = list.data?.stats;

  const columns: Column<ApiEnrollment>[] = [
    {
      key: "student",
      header: "Graduate",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <Award className="size-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{row.studentName}</p>
            <p className="text-xs text-muted-foreground">
              {row.id} • {row.studentEmail}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "course",
      header: "Completed Course",
      render: (row) => (
        <div className="min-w-0 max-w-xs">
          {row.categoryName ? (
            <Badge variant="outline" className="text-[10px] uppercase text-muted-foreground">
              {row.categoryName}
            </Badge>
          ) : null}
          <p className="mt-0.5 truncate font-medium text-foreground">{row.courseTitle}</p>
          <p className="text-xs text-muted-foreground">
            {row.intakeLabel ?? "No intake"} • {row.instructorName ?? "Unassigned"}
          </p>
        </div>
      ),
    },
    {
      key: "completionDate",
      header: "Graduated On",
      sortValue: (row) => row.completedAt ?? "",
      render: (row) => (
        <div className="text-xs">
          <p className="font-medium text-foreground">{row.completedAt ? formatDate(row.completedAt) : "—"}</p>
          <p className="text-muted-foreground">
            Started {formatDate(row.startedAt ?? row.enrolledAt)}
          </p>
        </div>
      ),
    },
    {
      key: "certificate",
      header: "Credentials",
      render: (row) =>
        row.certificate.status === "issued" ? (
          <Badge className="border-emerald-500/30 bg-emerald-500/15 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
            {row.certificate.code}
          </Badge>
        ) : row.certificate.status === "eligible" ? (
          <Badge variant="outline" className="text-[11px]">
            Certificate not issued yet
          </Badge>
        ) : (
          <span className="text-xs text-muted-foreground">No certificate</span>
        ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button variant="outline" size="sm" onClick={() => onOpenDossier(row.id)} className="h-8 gap-1 text-xs">
            <Eye className="size-3.5 text-primary" />
            View
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Completed Enrollments"
        description="Students who have finished their course, with any certificate on record."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onGoToActive}>
              Active Enrollments
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total Graduates"
          value={formatNumber(stats?.completed ?? 0)}
          changeLabel="completed enrollments"
          icon={<GraduationCap className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Certificates On Record"
          value={formatNumber(stats?.withCertificate ?? 0)}
          changeLabel="issued for completed enrollments"
          icon={<Award className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Average Completion Time"
          value={stats?.averageCompletionDays != null ? `${stats.averageCompletionDays} Days` : "—"}
          changeLabel="from start to completion"
          icon={<CheckCircle className="size-4" />}
          loading={list.loading}
        />
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        searchPlaceholder="Search graduated students, courses or enrollment IDs…"
        filters={<span />}
        server={server}
        emptyTitle="No completed enrollments"
        emptyDescription="Students who finish their course will appear here."
      />
    </div>
  );
}

function CancelledEnrollmentsPanel({ onGoToActive }: { onGoToActive: () => void }) {
  const { activate } = useEnrollmentMutations();
  const { list, server } = useServerList({ status: "cancelled" }, { student: "student" });
  const stats = list.data?.stats;

  const handleReactivate = async (row: ApiEnrollment) => {
    try {
      await activate(row.id);
      toast.success("Enrollment reactivated", {
        description: `${row.studentName}'s access to ${row.courseTitle} is restored.`,
      });
    } catch (error) {
      const first = error instanceof ApiError && error.errors ? Object.values(error.errors)[0] : undefined;
      toast.error(first ?? errorMessage(error, "Couldn't reactivate the enrollment."));
    }
  };

  const columns: Column<ApiEnrollment>[] = [
    {
      key: "student",
      header: "Student",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{row.studentName}</p>
          <p className="text-xs text-muted-foreground">
            {row.id} • {row.studentEmail}
          </p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course & Cohort",
      render: (row) => (
        <div className="min-w-0 max-w-xs">
          <p className="truncate font-medium text-foreground">{row.courseTitle}</p>
          <p className="text-xs text-muted-foreground">{row.intakeLabel ?? "No intake"}</p>
        </div>
      ),
    },
    {
      key: "progress",
      header: "Staff-recorded progress before exit",
      render: (row) => (
        <div className="text-xs">
          <span className="font-semibold text-muted-foreground">{row.progress}%</span>
          <p className="text-[11px] text-muted-foreground">
            {row.cancelledAt ? `Cancelled ${formatDate(row.cancelledAt)}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "reason",
      header: "Exit Reason / Note",
      render: (row) => (
        <p className="max-w-xs truncate text-xs text-muted-foreground">
          {row.cancelReason || row.notes || "No reason recorded."}
        </p>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: () => (
        <Badge variant="destructive" className="text-xs">
          Cancelled
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleReactivate(row)}
            className="h-8 gap-1 text-xs"
          >
            <Undo2 className="size-3.5" />
            Re-enroll
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cancelled Enrollments"
        description="Records of withdrawn or cancelled course enrollments. History is kept."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onGoToActive}>
              Back to Active
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          label="Total Cancelled / Withdrawn"
          value={formatNumber(stats?.cancelled ?? 0)}
          changeLabel="cancelled enrollments"
          icon={<XCircle className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Cancellation Rate"
          value={`${stats?.cancellationRate ?? 0}%`}
          changeLabel="of all enrollments"
          icon={<AlertTriangle className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        searchPlaceholder="Search cancelled students, courses or enrollment IDs…"
        filters={<span />}
        server={server}
        emptyTitle="No cancelled enrollments"
        emptyDescription="All students are currently in good standing."
      />
    </div>
  );
}
