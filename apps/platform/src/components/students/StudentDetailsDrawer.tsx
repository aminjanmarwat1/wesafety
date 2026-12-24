import { Link } from "@tanstack/react-router";
import { Calendar, Edit, ExternalLink, Mail, MapPin, Phone } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import { ErrorState } from "@/components/common/states";
import { initials } from "@/lib/format";
import { formatJoined, useStudentDetail } from "@/hooks/useStudents";

interface StudentDetailsDrawerProps {
  /** Learner number of the student to preview (loaded from the API). */
  studentId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function StudentDetailsDrawer({ studentId, open, onOpenChange }: StudentDetailsDrawerProps) {
  const detail = useStudentDetail(open ? studentId : null);
  const student = detail.student;
  const data = detail.data;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md md:max-w-lg p-0 flex flex-col bg-card border-border shadow-2xl"
      >
        {detail.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading student</SheetTitle>
            <Skeleton className="h-14 w-56" />
            <Skeleton className="h-32" />
            <Skeleton className="h-40" />
          </div>
        ) : detail.error || !student || !data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Student unavailable</SheetTitle>
            <ErrorState
              title={detail.notFound ? "Student not found" : "We couldn't load this student"}
              onRetry={detail.refetch}
            />
          </div>
        ) : (
          <>
            <SheetHeader className="p-6 border-b border-border bg-surface/30">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary text-base font-bold text-primary-foreground shadow-sm">
                    {student.avatar ? (
                      <img src={student.avatar} alt="" className="size-full object-cover" />
                    ) : (
                      initials(student.name)
                    )}
                  </span>
                  <div className="min-w-0">
                    <SheetTitle className="text-base font-semibold text-foreground truncate">
                      {student.name}
                    </SheetTitle>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs font-mono font-medium text-muted-foreground">
                        {student.id}
                      </span>
                      <StatusBadge status={student.status} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-5">
                <Button asChild size="sm" className="flex-1 h-9 gap-1.5">
                  <Link
                    to="/students/$id"
                    params={{ id: student.id }}
                    onClick={() => onOpenChange(false)}
                  >
                    <ExternalLink className="size-3.5" />
                    View Full Profile
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="h-9 gap-1.5">
                  <Link
                    to="/students"
                    search={{ id: student.id, tab: "add" }}
                    onClick={() => onOpenChange(false)}
                  >
                    <Edit className="size-3.5" />
                    Edit
                  </Link>
                </Button>
              </div>
            </SheetHeader>

            {/* Scrollable details */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-slim">
              {/* Contact & Demographics */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Contact & Location
                </h4>
                <div className="rounded-xl border border-border bg-surface/30 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2.5 text-foreground">
                    <Mail className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">{student.email}</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-foreground">
                    <Phone className="size-3.5 text-muted-foreground shrink-0" />
                    <span>{student.phone}</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-foreground">
                    <MapPin className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">
                      {[student.city, student.country].filter(Boolean).join(", ") || "—"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 text-foreground">
                    <Calendar className="size-3.5 text-muted-foreground shrink-0" />
                    <span>Registered {student.joinedAt}</span>
                  </div>
                </div>
              </div>

              {/* Key Metrics */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-border bg-surface/30 p-3 text-center">
                  <p className="text-[11px] text-muted-foreground">Courses</p>
                  <p className="mt-1 text-base font-semibold text-foreground">
                    {data.summary.enrolled}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface/30 p-3 text-center">
                  <p className="text-[11px] text-muted-foreground">Total Spend</p>
                  <p className="mt-1 text-xs font-semibold text-foreground">
                    <CurrencyDisplay amount={data.summary.totalSpend} />
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface/30 p-3 text-center">
                  <p className="text-[11px] text-muted-foreground">Points</p>
                  <p className="mt-1 text-base font-semibold text-primary">{data.loyalty.points}</p>
                </div>
              </div>

              {/* Enrolled Courses Preview */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Enrolled Courses ({data.enrollments.length})
                  </h4>
                  <span className="text-xs text-primary font-medium">{student.studentGroup}</span>
                </div>

                {data.enrollments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Not enrolled in any courses yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {data.enrollments.map((course) => (
                      <div
                        key={course.id}
                        className="rounded-xl border border-border p-3.5 space-y-2 hover:border-primary/40 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-foreground line-clamp-1">
                            {course.courseTitle}
                          </p>
                          <StatusBadge status={course.status} className="shrink-0" />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>Staff-recorded progress</span>
                          <span className="font-semibold text-foreground">{course.progress}%</span>
                        </div>
                        <Progress value={course.progress} className="h-1.5" />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Activity */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent Activity
                </h4>
                {data.activity.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
                ) : (
                  <div className="relative pl-4 space-y-3.5 border-l border-border/80 ml-2 text-xs">
                    {data.activity.slice(0, 4).map((act) => (
                      <div key={act.id} className="relative">
                        <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary ring-4 ring-card" />
                        <p className="font-medium text-foreground">{act.text}</p>
                        <p className="text-muted-foreground text-[11px] mt-0.5">
                          {formatJoined(act.at)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
