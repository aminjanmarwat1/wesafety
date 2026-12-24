import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  CalendarRange,
  FolderKanban,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { useCan } from "@/hooks/useCan";
import {
  useStudentGroup,
  useStudentGroups,
  useStudentMutations,
  useStudentOptions,
  useStudentsList,
} from "@/hooks/useAdminStudents";
import { cn } from "@/lib/utils";
import {
  FieldError,
  type GroupColor,
  type GroupInput,
  type StudentGroup,
} from "@/services/adminStudentsApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { StudentAvatar } from "./StudentBits";
import { GROUP_COLORS, formatDay } from "./studentMeta";

const NO_INTAKE = "__none";
const EMPTY_GROUP: GroupInput = { name: "", description: "", color: "blue", intake: null };

function GroupFormDialog({
  group,
  open,
  onOpenChange,
}: {
  /** `null` creates a new group. */
  group: StudentGroup | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { createGroup, updateGroup } = useStudentMutations();
  const { intakes } = useStudentOptions();
  const [values, setValues] = useState<GroupInput>(EMPTY_GROUP);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null | undefined>(undefined);

  // Reset the form each time the dialog opens (for a new group or a different one).
  const key = open ? (group?.id ?? null) : undefined;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (open) {
      setValues(
        group
          ? {
              name: group.name,
              description: group.description,
              color: group.color,
              intake: group.intake,
            }
          : EMPTY_GROUP,
      );
      setError(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!values.name.trim()) {
      setError("Group name is required.");
      document.getElementById("group-name")?.focus();
      return;
    }
    setBusy(true);
    try {
      if (group) {
        await updateGroup(group.id, values);
        toast.success(`"${values.name.trim()}" updated.`);
      } else {
        await createGroup(values);
        toast.success(`"${values.name.trim()}" created.`);
      }
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof FieldError || err instanceof Error
          ? err.message
          : "Couldn't save the group.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="rounded-xl sm:max-w-lg">
        <form onSubmit={submit} noValidate className="space-y-5">
          <DialogHeader>
            <DialogTitle>{group ? "Edit group" : "New student group"}</DialogTitle>
            <DialogDescription>
              Use groups for intakes, corporate batches or scholarship cohorts.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="group-name">
                Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="group-name"
                value={values.name}
                maxLength={60}
                onChange={(e) => {
                  setValues({ ...values, name: e.target.value });
                  setError(null);
                }}
                placeholder="e.g. November 2026 Intake"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "group-name-error" : undefined}
                className={cn("h-10", error && "border-destructive")}
              />
              {error ? (
                <p
                  id="group-name-error"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-destructive"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  {error}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="group-description">Description</Label>
              <Textarea
                id="group-description"
                rows={3}
                maxLength={200}
                value={values.description}
                onChange={(e) => setValues({ ...values, description: e.target.value })}
                placeholder="Who is in this group and why"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="group-intake">Linked intake</Label>
                <Select
                  value={values.intake ?? NO_INTAKE}
                  onValueChange={(v) =>
                    setValues({ ...values, intake: v === NO_INTAKE ? null : v })
                  }
                >
                  <SelectTrigger id="group-intake" className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_INTAKE}>None</SelectItem>
                    {intakes.map((intake) => (
                      <SelectItem key={intake.id} value={intake.id}>
                        {intake.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <p id="group-color-label" className="text-sm font-medium">
                  Colour
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby="group-color-label"
                  className="flex h-10 items-center gap-2"
                >
                  {(Object.keys(GROUP_COLORS) as GroupColor[]).map((color) => (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={values.color === color}
                      aria-label={GROUP_COLORS[color].label}
                      onClick={() => setValues({ ...values, color })}
                      className={cn(
                        "size-7 rounded-full outline-none ring-offset-2 ring-offset-background transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
                        GROUP_COLORS[color].dot,
                        values.color === color && "ring-2 ring-foreground",
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {group ? "Save changes" : "Create group"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Only mounted while a group is open, so its query doesn't run in the background. */
function GroupMembersList({ group }: { group: StudentGroup }) {
  const { removeGroupMember } = useStudentMutations();
  const detail = useStudentGroup(group.id);
  const can = useCan();
  const [removing, setRemoving] = useState<string | null>(null);

  async function removeMember(id: string, name: string) {
    setRemoving(id);
    try {
      await removeGroupMember(group.id, id);
      toast.success(`${name} removed from ${group.name}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove the student.");
    } finally {
      setRemoving(null);
    }
  }

  if (detail.loading) return <LoadingState rows={6} />;
  if (detail.error) return <ErrorState onRetry={detail.refetch} />;
  const members = detail.data?.members ?? [];
  if (members.length === 0) {
    return (
      <EmptyState
        icon={<Users className="size-5" />}
        title="No members yet"
        description="Assign students from the students list or their profile."
      />
    );
  }
  return (
    <ul className="divide-y divide-border">
      {members.map((student) => (
        <li key={student.id} className="flex items-center gap-3 px-6 py-3">
          <StudentAvatar id={student.id} name={student.name} size="sm" />
          <div className="min-w-0 flex-1">
            <Link
              to="/admin/students/$id"
              params={{ id: student.id }}
              className="block truncate text-sm font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
            >
              {student.name}
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {student.id} · {student.email}
            </p>
          </div>
          <StatusBadge status={student.status} className="hidden sm:inline-flex" />
          {can("students.groups") ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-destructive"
              aria-label={`Remove ${student.name} from group`}
              disabled={removing === student.id}
              onClick={() => void removeMember(student.id, student.name)}
            >
              {removing === student.id ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <UserMinus className="size-4" />
              )}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Find students by name, email or learner number and add them to the group. */
function AddMembers({ group }: { group: StudentGroup }) {
  const { addGroupMembers } = useStudentMutations();
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQuery(term.trim()), 300);
    return () => clearTimeout(t);
  }, [term]);
  const results = useStudentsList({
    search: query,
    status: "all",
    groupId: "all",
    courseId: "all",
    sort: "name",
    dir: "asc",
    page: 1,
    pageSize: 10,
  });
  const matches = query ? (results.data?.items ?? []).filter((s) => s.groupId !== group.id) : [];

  async function add(id: string, name: string) {
    setAdding(id);
    try {
      await addGroupMembers(group.id, [id]);
      toast.success(`${name} added to ${group.name}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add the student.");
    } finally {
      setAdding(null);
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="group-add-search" className="text-xs">
        Add students
      </Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="group-add-search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search name, email or learner number…"
          className="h-9 bg-card pl-9"
        />
      </div>
      {query ? (
        results.loading ? (
          <p className="text-xs text-muted-foreground">Searching…</p>
        ) : matches.length === 0 ? (
          <p className="text-xs text-muted-foreground">No students to add.</p>
        ) : (
          <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-card scrollbar-slim">
            {matches.map((s) => (
              <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {s.id} · {s.email}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7"
                  disabled={adding === s.id}
                  onClick={() => void add(s.id, s.name)}
                  aria-label={`Add ${s.name} to group`}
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
    </div>
  );
}

/** Members drawer: lists students in the group and lets Admins add or remove them. */
function GroupMembersSheet({
  group,
  onOpenChange,
}: {
  group: StudentGroup | null;
  onOpenChange: (open: boolean) => void;
}) {
  const can = useCan();
  return (
    <Sheet open={group !== null} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md">
        {group ? (
          <>
            <div className="border-b border-border bg-surface/60 p-6 pr-12">
              <div className="flex items-center gap-2">
                <span className={cn("size-2.5 rounded-full", GROUP_COLORS[group.color].dot)} />
                <SheetTitle className="text-base font-semibold">{group.name}</SheetTitle>
              </div>
              <SheetDescription className="mt-1 text-xs">
                {group.description || "No description."}
              </SheetDescription>
            </div>
            <div className="flex-1 overflow-y-auto scrollbar-slim">
              <GroupMembersList group={group} />
            </div>
            <div className="space-y-3 border-t border-border bg-surface/60 p-4">
              {can("students.groups") ? <AddMembers group={group} /> : null}
              <Button asChild variant="outline" className="w-full">
                <Link to="/admin/students" search={{ group: group.id }}>
                  Open in students list
                </Link>
              </Button>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function StudentGroupsPage() {
  const groups = useStudentGroups();
  const { deleteGroup } = useStudentMutations();
  const { intakeLabel } = useStudentOptions();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ group: StudentGroup | null } | null>(null);
  const [viewing, setViewing] = useState<StudentGroup | null>(null);
  const [deleting, setDeleting] = useState<StudentGroup | null>(null);

  const term = search.trim().toLowerCase();
  const visible = (groups.data ?? []).filter(
    (group) =>
      !term ||
      group.name.toLowerCase().includes(term) ||
      group.description.toLowerCase().includes(term),
  );
  const totalMembers = (groups.data ?? []).reduce((sum, group) => sum + group.memberCount, 0);

  return (
    <PageContainer>
      <PageHeader
        title="Student groups"
        description="Organise students into intakes, corporate batches and cohorts."
        actions={
          can("students.groups") ? (
            <Button size="sm" className="h-9" onClick={() => setEditing({ group: null })}>
              <Plus className="size-4" />
              New group
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search groups…"
            aria-label="Search groups"
            className="h-9 bg-card pl-9 pr-9"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        {groups.data ? (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{groups.data.length}</span> groups ·{" "}
            <span className="font-medium text-foreground">{totalMembers}</span> grouped students
          </p>
        ) : null}
      </div>

      {groups.loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((key) => (
            <Skeleton key={key} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : groups.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={groups.refetch} />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-border bg-card shadow-card">
          <EmptyState
            icon={<FolderKanban className="size-5" />}
            title={term ? `No groups match "${search.trim()}"` : "No groups yet"}
            description={
              term
                ? "Try another name."
                : "Create a group to organise students by intake, company or cohort."
            }
            action={
              term ? (
                <Button variant="outline" size="sm" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              ) : (
                <Button size="sm" onClick={() => setEditing({ group: null })}>
                  <Plus className="size-4" />
                  New group
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((group) => (
            <article
              key={group.id}
              className="group relative flex flex-col rounded-xl border border-border bg-card p-5 shadow-card transition-all hover:border-primary/40 hover:shadow-elevated"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn("size-2.5 shrink-0 rounded-full", GROUP_COLORS[group.color].dot)}
                  />
                  <h2 className="truncate text-base font-semibold text-foreground">
                    <button
                      type="button"
                      onClick={() => setViewing(group)}
                      className="text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:underline"
                    >
                      {group.name}
                    </button>
                  </h2>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative z-10 -mr-2 -mt-1 size-8"
                      aria-label={`Actions for ${group.name}`}
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onSelect={() => setViewing(group)}>
                      <Users className="size-4" />
                      View members
                    </DropdownMenuItem>
                    {can("students.groups") ? (
                      <>
                        <DropdownMenuItem onSelect={() => setEditing({ group })}>
                          <Pencil className="size-4" />
                          Edit group
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => setDeleting(group)}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="size-4" />
                          Delete group
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <p className="mt-2 line-clamp-2 flex-1 text-sm text-muted-foreground">
                {group.description || "No description."}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="size-3.5" />
                  <span className="font-semibold text-foreground">{group.memberCount}</span>{" "}
                  {group.memberCount === 1 ? "student" : "students"}
                </span>
                {group.intake ? (
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarRange className="size-3.5" />
                    {intakeLabel(group.intake)}
                  </span>
                ) : null}
                <span className="ml-auto">Created {formatDay(group.createdAt)}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      <GroupFormDialog
        group={editing?.group ?? null}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      />
      <GroupMembersSheet group={viewing} onOpenChange={(open) => !open && setViewing(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        destructive
        title={`Delete "${deleting?.name}"?`}
        description={
          deleting && deleting.memberCount > 0
            ? `The group is archived. Its ${deleting.memberCount} ${deleting.memberCount === 1 ? "student stays" : "students stay"} in the system, just without this group.`
            : "The group is archived. It has no students."
        }
        confirmLabel="Delete group"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteGroup(deleting.id);
            toast.success(`"${deleting.name}" deleted.`);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't delete the group.");
            throw error;
          }
        }}
      />
    </PageContainer>
  );
}
