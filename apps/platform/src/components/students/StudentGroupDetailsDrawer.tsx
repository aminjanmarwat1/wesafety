import { useEffect, useState } from "react";
import { BookOpen, Loader2, Plus, UserMinus, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ErrorState } from "@/components/common/states";
import { errorMessage } from "@/api/client";
import { initials } from "@/lib/format";
import {
  formatJoined,
  useGroupDetail,
  useStudentActions,
  useStudentsPage,
} from "@/hooks/useStudents";

interface StudentGroupDetailsDrawerProps {
  /** Group code (e.g. GRP-1001) to show, loaded from the API. */
  groupId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Search existing students and add them to the group (students are linked, never copied). */
function AddMembersForm({ groupId, onDone }: { groupId: string; onDone: () => void }) {
  const { addMembers } = useStudentActions();
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQuery(term.trim()), 300);
    return () => clearTimeout(t);
  }, [term]);
  const results = useStudentsPage({ q: query, per_page: 10, sort: "name", dir: "asc" });
  const matches = query ? results.students.filter((s) => s.groupId !== groupId) : [];

  async function add(id: string, name: string) {
    setAdding(id);
    try {
      await addMembers(groupId, [id]);
      toast.success("Student added to group", { description: name });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't add the student."));
    } finally {
      setAdding(null);
    }
  }

  return (
    <div className="rounded-xl border border-primary/30 bg-primary-soft/30 p-4 space-y-3">
      <p className="text-xs font-semibold text-foreground">Add Student to Cohort</p>
      <Input
        placeholder="Search by name, email or learner number…"
        aria-label="Search students to add"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        className="h-9 text-xs bg-card"
      />
      {query ? (
        results.loading ? (
          <p className="text-xs text-muted-foreground">Searching…</p>
        ) : matches.length === 0 ? (
          <p className="text-xs text-muted-foreground">No students to add.</p>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-y-auto scrollbar-slim">
            {matches.map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium">{s.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {s.id} · {s.email}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={adding === s.id}
                  onClick={() => void add(s.id, s.name)}
                  aria-label={`Add ${s.name}`}
                >
                  {adding === s.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  Add
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={onDone} className="h-8 text-xs">
          Done
        </Button>
      </div>
    </div>
  );
}

export function StudentGroupDetailsDrawer({
  groupId,
  open,
  onOpenChange,
}: StudentGroupDetailsDrawerProps) {
  const detail = useGroupDetail(open ? groupId : null);
  const { removeMember } = useStudentActions();
  const [activeTab, setActiveTab] = useState("students");
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const data = detail.data;

  async function handleRemoveStudent(studentId: string, studentName: string) {
    if (!groupId) return;
    setRemoving(studentId);
    try {
      await removeMember(groupId, studentId);
      toast.info("Student removed from group", {
        description: `${studentName} removed from ${data?.group.name ?? "the group"}.`,
      });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't remove the student."));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl md:max-w-2xl p-0 flex flex-col bg-card border-border shadow-2xl"
      >
        {detail.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading group</SheetTitle>
            <Skeleton className="h-16 w-64" />
            <Skeleton className="h-48" />
          </div>
        ) : detail.error || !data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Group unavailable</SheetTitle>
            <ErrorState title="We couldn't load this group" onRetry={detail.refetch} />
          </div>
        ) : (
          <>
            <SheetHeader className="p-6 border-b border-border bg-surface/30">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <Users className="size-6" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <SheetTitle className="text-base font-semibold text-foreground truncate">
                        {data.group.name}
                      </SheetTitle>
                      <StatusBadge status={data.group.status} />
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                      {data.group.description || "No description."}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 mt-4">
                <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                  <p className="text-[11px] text-muted-foreground">Total Students</p>
                  <p className="text-base font-bold text-foreground mt-0.5">
                    {data.members.length}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                  <p className="text-[11px] text-muted-foreground">Courses</p>
                  <p className="text-base font-bold text-foreground mt-0.5">
                    {data.courses.length}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-card p-2.5 text-center">
                  <p className="text-[11px] text-muted-foreground">Created Date</p>
                  <p className="text-xs font-semibold text-muted-foreground mt-1">
                    {formatJoined(data.group.createdAt)}
                  </p>
                </div>
              </div>
            </SheetHeader>

            <div className="flex-1 overflow-y-auto p-6 scrollbar-slim">
              <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList className="w-full grid grid-cols-3 h-10">
                  <TabsTrigger value="students">Students ({data.members.length})</TabsTrigger>
                  <TabsTrigger value="courses">Courses ({data.courses.length})</TabsTrigger>
                  <TabsTrigger value="activity">Activity</TabsTrigger>
                </TabsList>

                {/* Students */}
                <TabsContent value="students" className="space-y-4 m-0">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Group Members
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowAddStudent(!showAddStudent)}
                      className="h-8 text-xs gap-1.5"
                    >
                      <UserPlus className="size-3.5 text-primary" />
                      {showAddStudent ? "Cancel" : "Add Student"}
                    </Button>
                  </div>

                  {showAddStudent && groupId ? (
                    <AddMembersForm groupId={groupId} onDone={() => setShowAddStudent(false)} />
                  ) : null}

                  {data.members.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No students in this group yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.members.map((member) => (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 hover:bg-surface/50 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-xs font-semibold text-secondary-foreground">
                              {initials(member.name)}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-foreground truncate">
                                {member.name}
                              </p>
                              <p className="text-[11px] text-muted-foreground truncate">
                                {member.id} · {member.email}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <StatusBadge status={member.status} />
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => void handleRemoveStudent(member.id, member.name)}
                              disabled={removing === member.id}
                              className="size-7 text-muted-foreground hover:text-destructive"
                              title="Remove from group"
                              aria-label={`Remove ${member.name} from group`}
                            >
                              {removing === member.id ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <UserMinus className="size-3.5" />
                              )}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </TabsContent>

                {/* Courses (taken by the group's members) */}
                <TabsContent value="courses" className="space-y-4 m-0">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Courses Taken by Members
                  </p>
                  {data.courses.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No members are enrolled in a course yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {data.courses.map((course) => (
                        <div
                          key={course.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-border p-3.5 hover:bg-surface/50 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
                              <BookOpen className="size-4" />
                            </span>
                            <div>
                              <p className="text-xs font-semibold text-foreground">
                                {course.title}
                              </p>
                              <p className="text-[11px] text-muted-foreground">{course.id}</p>
                            </div>
                          </div>
                          <span className="text-xs font-medium text-foreground">
                            {course.students} {course.students === 1 ? "student" : "students"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </TabsContent>

                {/* Activity */}
                <TabsContent value="activity" className="space-y-4 m-0">
                  <div className="rounded-xl border border-border bg-surface/30 p-4 space-y-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Recent Cohort Activity
                    </h4>
                    {data.activity.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
                    ) : (
                      <div className="relative pl-5 space-y-4 border-l border-border ml-2 text-xs">
                        {data.activity.map((a) => (
                          <div key={a.id} className="relative">
                            <span className="absolute -left-[25px] top-1 size-2 rounded-full bg-primary ring-4 ring-card" />
                            <p className="font-medium text-foreground">{a.text}</p>
                            <span className="text-muted-foreground/80 text-[10px] font-mono">
                              {formatJoined(a.at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
