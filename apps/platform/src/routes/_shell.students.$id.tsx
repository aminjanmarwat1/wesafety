import { useState } from "react";
import { createFileRoute, Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import {
  ArrowLeft,
  Loader2,
  MoreHorizontal,
  Pencil,
  ShieldAlert,
  Trash2,
  UserCheck,
} from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ErrorState } from "@/components/common/states";
import { StudentProfileTabs } from "@/components/students/StudentProfileTabs";
import { StudentDeleteModal } from "@/components/students/StudentDeleteModal";
import { errorMessage } from "@/api/client";
import { initials } from "@/lib/format";
import { useStudentActions, useStudentDetail } from "@/hooks/useStudents";

const studentProfileSearchSchema = z.object({
  tab: z.string().optional(),
});

export const Route = createFileRoute("/_shell/students/$id")({
  validateSearch: studentProfileSearchSchema,
  head: () => ({
    meta: [
      { title: "Student Profile — TST Partner Platform" },
      {
        name: "description",
        content: "Student profile, enrolled courses, orders and loyalty history.",
      },
      { property: "og:title", content: "Student Profile — TST Partner Platform" },
    ],
  }),
  component: StudentProfilePage,
});

function StudentProfilePage() {
  const { id } = useParams({ from: "/_shell/students/$id" });
  const search = useSearch({ from: "/_shell/students/$id" });
  const navigate = useNavigate();
  const detail = useStudentDetail(id);
  const actions = useStudentActions();
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const student = detail.student;
  const data = detail.data;

  if (detail.loading) {
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-10 w-96 rounded-lg" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </PageContainer>
    );
  }

  if (!student || !data) {
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card p-12 text-center space-y-4">
          {detail.notFound ? (
            <>
              <p className="text-base font-semibold text-foreground">Student Not Found</p>
              <p className="text-sm text-muted-foreground">
                No student record exists with learner number <span className="font-mono">{id}</span>
                . They may have been archived.
              </p>
            </>
          ) : (
            <ErrorState title="We couldn't load this student" onRetry={detail.refetch} />
          )}
          <Button asChild variant="outline" size="sm">
            <Link to="/students">Return to All Students</Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  async function handleToggleSuspend() {
    if (!student) return;
    const nextStatus = student.status === "suspended" ? "active" : "suspended";
    setBusy(true);
    try {
      await actions.setStatus(student.id, nextStatus);
      toast.success(
        nextStatus === "suspended" ? "Student account suspended" : "Student account reactivated",
        { description: `${student.name} is now marked as ${nextStatus}.` },
      );
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't update the status."));
    } finally {
      setBusy(false);
    }
  }

  const location = [student.city, student.country].filter(Boolean).join(", ") || "—";

  return (
    <PageContainer>
      <div className="mb-4">
        <Link
          to="/students"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Back to Students Directory
        </Link>
      </div>

      {/* Profile Header Card */}
      <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
          <div className="flex items-start gap-4">
            <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-primary text-xl font-bold text-primary-foreground shadow-sm">
              {student.avatar ? (
                <img src={student.avatar} alt="" className="size-full object-cover" />
              ) : (
                initials(student.name)
              )}
            </span>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-foreground truncate">
                  {student.name}
                </h1>
                <StatusBadge status={student.status} />
              </div>
              <p className="text-xs font-mono font-medium text-muted-foreground">
                ID: {student.id} • Group:{" "}
                <span className="text-foreground font-semibold">{student.studentGroup}</span>
              </p>
              {student.bio && (
                <p className="text-xs text-muted-foreground pt-1 max-w-xl line-clamp-2">
                  {student.bio}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button asChild size="sm" variant="outline" className="h-9 gap-1.5">
              <Link to="/students" search={{ id: student.id, tab: "add" }}>
                <Pencil className="size-3.5" />
                Edit Student
              </Link>
            </Button>

            <Button
              size="sm"
              variant={student.status === "suspended" ? "outline" : "secondary"}
              onClick={() => void handleToggleSuspend()}
              disabled={busy}
              className="h-9 gap-1.5"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : student.status === "suspended" ? (
                <>
                  <UserCheck className="size-3.5 text-success" />
                  Reactivate Student
                </>
              ) : (
                <>
                  <ShieldAlert className="size-3.5 text-destructive" />
                  Suspend Student
                </>
              )}
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-9" aria-label="More actions">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={() => setDeleteModalOpen(true)}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="mr-2 size-4" />
                  Delete Student
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Profile Demographics Row */}
        <div className="grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
          <div>
            <span className="text-[11px] text-muted-foreground block">Full Name</span>
            <span className="font-semibold text-foreground mt-0.5 block truncate">
              {student.name}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Email</span>
            <span className="font-medium text-foreground mt-0.5 block truncate">
              {student.email}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Phone</span>
            <span className="font-medium text-foreground mt-0.5 block">{student.phone}</span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Date of Birth</span>
            <span className="font-medium text-foreground mt-0.5 block">
              {student.dateOfBirth || "—"}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Location</span>
            <span className="font-medium text-foreground mt-0.5 block truncate">{location}</span>
          </div>
          <div>
            <span className="text-[11px] text-muted-foreground block">Registration Date</span>
            <span className="font-medium text-foreground mt-0.5 block">{student.joinedAt}</span>
          </div>
        </div>
      </div>

      {/* Tabs (Overview, Courses, Orders, Activity, Referrals, Loyalty) */}
      <div className="mt-6">
        <StudentProfileTabs detail={data} defaultTab={search.tab || "overview"} />
      </div>

      <StudentDeleteModal
        student={student}
        open={deleteModalOpen}
        onOpenChange={setDeleteModalOpen}
        onConfirm={async (studentId) => {
          try {
            await actions.archive(studentId);
            toast.success("Student archived", {
              description: "Their orders, payments and enrollments were kept.",
            });
            await navigate({ to: "/students" });
          } catch (e) {
            toast.error(errorMessage(e, "Couldn't delete the student."));
          }
        }}
      />
    </PageContainer>
  );
}
