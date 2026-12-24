import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertCircle, Check, ChevronsUpDown, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import type { CreateEnrollmentPayload, EnrollmentDetail } from "@/api/enrollments";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCan } from "@/hooks/useCan";
import {
  useEnrollmentMutations,
  useEnrollmentOptions,
  useEnrollmentStudentSearch,
} from "@/hooks/useAdminEnrollments";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { OPEN_INTAKES } from "@/lib/intakes";
import { ChoiceChips } from "../common/FormBits";

type Status = NonNullable<CreateEnrollmentPayload["status"]>;
type Source = NonNullable<CreateEnrollmentPayload["source"]>;
type Field =
  | "studentId"
  | "courseId"
  | "intake"
  | "enrolledAt"
  | "startDate"
  | "source"
  | "instructorId"
  | "notes"
  | "status";
type Errors = Partial<Record<Field | "form", string | undefined>>;

const DEFAULT_INTAKE = OPEN_INTAKES[0]?.id ?? "";
const COURSE_TRAINER = "__course__";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function FieldMessage({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="flex items-center gap-1.5 text-xs font-medium text-destructive"
    >
      <AlertCircle className="size-3.5 shrink-0" />
      {message}
    </p>
  );
}

/** Create enrollment: student → active course → intake & dates → status. Saved in MySQL. */
export function CreateEnrollmentDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Overrides the default "View" link to the Admin enrollment page. */
  onCreated?: (detail: EnrollmentDetail) => void;
}) {
  const navigate = useNavigate();
  const can = useCan();
  const { create } = useEnrollmentMutations();
  const options = useEnrollmentOptions(open);
  const [studentQuery, setStudentQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const students = useEnrollmentStudentSearch(debounced, open);
  const [student, setStudent] = useState<{
    id: string;
    name: string;
    status: string;
    currentCourseIds: number[];
  } | null>(null);
  const [courseId, setCourseId] = useState("");
  const [intake, setIntake] = useState(DEFAULT_INTAKE);
  const [enrolledAt, setEnrolledAt] = useState(todayIso());
  const [startDate, setStartDate] = useState("");
  const [source, setSource] = useState<Source>("admin");
  const [trainer, setTrainer] = useState(COURSE_TRAINER);
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<Status>("active");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(studentQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [studentQuery]);

  // Fresh form every time the dialog opens.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStudent(null);
      setStudentQuery("");
      setCourseId("");
      setIntake(DEFAULT_INTAKE);
      setEnrolledAt(todayIso());
      setStartDate("");
      setSource("admin");
      setTrainer(COURSE_TRAINER);
      setNotes("");
      setStatus("active");
      setErrors({});
    }
  }

  // Only active courses take new enrollments.
  const courses = (options.data?.courses ?? []).filter((c) => c.status === "active");
  const course = courses.find((c) => String(c.id) === courseId);
  const alreadyEnrolled = Boolean(
    student && course && student.currentCourseIds.includes(course.id),
  );

  function clear(key: keyof Errors) {
    setErrors((prev) => ({ ...prev, [key]: undefined, form: undefined }));
  }

  async function submit() {
    const next: Errors = {};
    if (!student) next.studentId = "Select a student.";
    if (!courseId) next.courseId = "Select a course.";
    else if (alreadyEnrolled)
      next.courseId = "This student already has a current enrollment in this course.";
    if (!enrolledAt) next.enrolledAt = "Choose the enrollment date.";
    else if (enrolledAt > todayIso())
      next.enrolledAt = "The enrollment date can't be in the future.";
    if (startDate && enrolledAt && startDate < enrolledAt)
      next.startDate = "The start date can't be before the enrollment date.";
    setErrors(next);
    const first = (["studentId", "courseId", "enrolledAt", "startDate"] as const).find(
      (key) => next[key],
    );
    if (first) {
      document.getElementById(`ce-${first}`)?.focus();
      return;
    }

    setBusy(true);
    try {
      const detail = await create({
        studentId: student!.id,
        courseId: Number(courseId),
        intake,
        enrolledAt,
        status,
        source,
        ...(startDate ? { startDate } : {}),
        ...(trainer !== COURSE_TRAINER ? { instructorId: Number(trainer) } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      const row = detail.enrollment;
      toast.success(`${row.studentName} is enrolled in ${row.courseTitle}.`, {
        description: `${row.id} · ${row.status === "pending" ? "pending activation" : row.status}`,
        action: onCreated
          ? { label: "View", onClick: () => onCreated(detail) }
          : {
              label: "View",
              onClick: () =>
                void navigate({ to: "/admin/enrollments/$id", params: { id: row.id } }),
            },
      });
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.errors && Object.keys(error.errors).length) {
        setErrors(error.errors as Errors);
      } else {
        setErrors({
          form: error instanceof Error ? error.message : "Couldn't create the enrollment.",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create enrollment</DialogTitle>
          <DialogDescription>
            Place a student on an active course. The enrollment is saved straight away.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {errors.form ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {errors.form}
            </div>
          ) : null}

          {/* 1. Student */}
          <div className="space-y-1.5">
            <Label htmlFor="ce-studentId">
              Student <span className="text-destructive">*</span>
            </Label>
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  id="ce-studentId"
                  type="button"
                  role="combobox"
                  aria-expanded={pickerOpen}
                  aria-invalid={Boolean(errors.studentId)}
                  aria-describedby={errors.studentId ? "ce-studentId-error" : undefined}
                  className={cn(
                    "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    errors.studentId && "border-destructive",
                  )}
                >
                  {student ? (
                    <span className="min-w-0 truncate">
                      {student.name} <span className="text-muted-foreground">· {student.id}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Search by name, ID or email</span>
                  )}
                  <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
                <Command shouldFilter={false}>
                  <CommandInput
                    placeholder="Type a name, ID or email…"
                    value={studentQuery}
                    onValueChange={setStudentQuery}
                  />
                  <CommandList className="max-h-64">
                    <CommandEmpty>
                      {students.loading || students.fetching ? "Searching…" : "No students found."}
                    </CommandEmpty>
                    <CommandGroup>
                      {(students.data ?? []).map((option) => (
                        <CommandItem
                          key={option.id}
                          value={option.id}
                          onSelect={() => {
                            setStudent(option);
                            clear("studentId");
                            setPickerOpen(false);
                          }}
                        >
                          <Check
                            className={cn(
                              "size-4",
                              option.id === student?.id ? "opacity-100" : "opacity-0",
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{option.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {option.id} · {option.email}
                            </span>
                          </span>
                          {option.status !== "active" ? (
                            <span className="text-[10px] uppercase text-muted-foreground">
                              {option.status}
                            </span>
                          ) : null}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <FieldMessage id="ce-studentId-error" message={errors.studentId} />
            {student && student.status !== "active" ? (
              <p className="flex items-center gap-1.5 text-xs text-warning-foreground">
                <Info className="size-3.5 shrink-0" />
                {student.status === "suspended"
                  ? "This student's account is suspended — reinstate it before enrolling."
                  : `This student's account is ${student.status} — they can't sign in until it's active.`}
              </p>
            ) : null}
          </div>

          {/* 2. Course */}
          <div className="space-y-1.5">
            <Label htmlFor="ce-courseId">
              Course <span className="text-destructive">*</span>
            </Label>
            <Select
              value={courseId}
              onValueChange={(value) => {
                if (!value) return;
                setCourseId(value);
                clear("courseId");
              }}
            >
              <SelectTrigger
                id="ce-courseId"
                className={cn("h-10", errors.courseId && "border-destructive")}
                aria-invalid={Boolean(errors.courseId)}
              >
                <SelectValue
                  placeholder={options.loading ? "Loading courses…" : "Select an active course"}
                />
              </SelectTrigger>
              <SelectContent>
                {courses.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.title} · {formatCurrency(c.effectivePrice, { compact: true })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldMessage
              id="ce-courseId-error"
              message={
                errors.courseId ??
                (alreadyEnrolled
                  ? "This student already has a current enrollment in this course."
                  : undefined)
              }
            />
          </div>

          {/* 3. Intake + dates */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ce-intake">Intake</Label>
              <Select value={intake} onValueChange={(v) => v && setIntake(v)}>
                <SelectTrigger id="ce-intake" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OPEN_INTAKES.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldMessage id="ce-intake-error" message={errors.intake} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ce-enrolledAt">
                Enrolled on <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ce-enrolledAt"
                type="date"
                max={todayIso()}
                value={enrolledAt}
                onChange={(e) => {
                  setEnrolledAt(e.target.value);
                  clear("enrolledAt");
                }}
                aria-invalid={Boolean(errors.enrolledAt)}
                className={cn("h-10", errors.enrolledAt && "border-destructive")}
              />
              <FieldMessage id="ce-enrolledAt-error" message={errors.enrolledAt} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ce-startDate">Start date</Label>
              <Input
                id="ce-startDate"
                type="date"
                min={enrolledAt}
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  clear("startDate");
                }}
                aria-invalid={Boolean(errors.startDate)}
                className={cn("h-10", errors.startDate && "border-destructive")}
              />
              <FieldMessage id="ce-startDate-error" message={errors.startDate} />
            </div>
          </div>

          {/* 4. Source + trainer */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ce-source">Source</Label>
              <Select value={source} onValueChange={(v) => v && setSource(v as Source)}>
                <SelectTrigger id="ce-source" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(options.data?.sources ?? [{ id: "admin", label: "Admin" }]).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ce-instructorId">Trainer</Label>
              <Select value={trainer} onValueChange={(v) => v && setTrainer(v)}>
                <SelectTrigger id="ce-instructorId" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={COURSE_TRAINER}>Course's lead instructor</SelectItem>
                  {(options.data?.instructors ?? [])
                    .filter((i) => i.status === "active")
                    .map((i) => (
                      <SelectItem key={i.id} value={String(i.id)}>
                        {i.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <FieldMessage id="ce-instructor-error" message={errors.instructorId} />
            </div>
          </div>

          {/* 5. Status */}
          <ChoiceChips<Status>
            id="ce-status"
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "active", label: "Active", description: "Access starts now" },
              { value: "pending", label: "Pending", description: "Activate later" },
              ...(can("enrollments.complete")
                ? [
                    {
                      value: "completed" as const,
                      label: "Completed",
                      description: "Record a past completion",
                    },
                  ]
                : []),
            ]}
          />

          <div className="space-y-1.5">
            <Label htmlFor="ce-notes">Notes</Label>
            <Textarea
              id="ce-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional"
            />
            <FieldMessage id="ce-notes-error" message={errors.notes} />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Create enrollment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
