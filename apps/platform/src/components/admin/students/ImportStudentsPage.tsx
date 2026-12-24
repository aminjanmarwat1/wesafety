import { useMemo, useRef, useState, type DragEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/api/client";
import { studentsApi, type ImportResult } from "@/api/students";
import { useStudentGroups } from "@/hooks/useAdminStudents";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  TARGETS,
  autoMap,
  mappingProblems,
  parseCsv,
  toApiMapping,
  toPreviewRow,
  type Mapping,
  type PreviewRow,
  type TargetField,
} from "./importCsv";
import { downloadCsv } from "./studentMeta";

const STEPS = ["Upload", "Map fields", "Preview", "Import"] as const;
/** Same limits the API enforces. */
const MAX_BYTES = 1024 * 1024;
const MAX_ROWS = 2000;
const UNMAPPED = "__skip";
const NO_GROUP = "__none";

interface ParsedFile {
  name: string;
  size: number;
  /** The raw file text — sent to the API, which parses and validates it. */
  text: string;
  headers: string[];
  rows: string[][];
}

type ImportState =
  | { status: "idle" }
  | { status: "running"; total: number }
  | { status: "finished"; imported: number; skipped: PreviewRow[]; failed: number };

/** API file/mapping errors (422) as one readable message. */
function importError(e: unknown) {
  if (e instanceof ApiError && Object.keys(e.errors).length) return Object.values(e.errors)[0]!;
  return errorMessage(e, "Couldn't check the file. Please try again.");
}

function Stepper({
  step,
  onJump,
  locked,
}: {
  step: number;
  onJump: (step: number) => void;
  locked: boolean;
}) {
  return (
    <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="Import progress">
      {STEPS.map((label, index) => {
        const done = index < step;
        const current = index === step;
        const canJump = done && !locked;
        return (
          <li key={label}>
            <button
              type="button"
              disabled={!canJump}
              onClick={() => onJump(index)}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex w-full flex-col items-start gap-2 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                canJump && "cursor-pointer",
              )}
            >
              <span
                className={cn(
                  "h-1 w-full rounded-full",
                  done || current ? "bg-primary" : "bg-muted",
                )}
              />
              <span className="flex items-center gap-2 text-xs font-medium sm:text-sm">
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                    done
                      ? "bg-primary text-primary-foreground"
                      : current
                        ? "border-2 border-primary text-primary"
                        : "border border-border text-muted-foreground",
                  )}
                >
                  {done ? <Check className="size-3" /> : index + 1}
                </span>
                <span
                  className={cn(
                    "hidden sm:inline",
                    current ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {label}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Panel({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card shadow-card">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="p-5">{children}</div>
      {footer ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface/60 px-5 py-3">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

export function ImportStudentsPage() {
  const groups = useStudentGroups();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState(0);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [summary, setSummary] = useState<ImportResult["summary"] | null>(null);
  const [ignoredColumns, setIgnoredColumns] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [filter, setFilter] = useState<"all" | "ready" | "issues">("all");
  const [defaultGroup, setDefaultGroup] = useState(NO_GROUP);
  const [run, setRun] = useState<ImportState>({ status: "idle" });

  const ready = useMemo(() => preview?.filter((row) => row.ok) ?? [], [preview]);
  const problems = mapping ? mappingProblems(mapping) : [];

  function loadText(text: string, name: string, size: number) {
    const table = parseCsv(text);
    if (table.length < 2) {
      setFileError("The file needs a header row and at least one student.");
      return;
    }
    if (table.length - 1 > MAX_ROWS) {
      setFileError(
        `Import up to ${formatNumber(MAX_ROWS)} students at a time. Split the file and try again.`,
      );
      return;
    }
    const [headers, ...rows] = table as [string[], ...string[][]];
    setFileError(null);
    setFile({ name, size, text, headers: headers.map((h) => h.trim()), rows });
    setMapping(autoMap(headers));
    setPreview(null);
    setRun({ status: "idle" });
  }

  async function handleFile(selected: File | undefined) {
    if (!selected) return;
    if (!/\.csv$/i.test(selected.name)) {
      setFileError("Upload a .csv file. In Excel, use File › Save As › CSV.");
      return;
    }
    if (selected.size > MAX_BYTES) {
      setFileError("That file is over 1 MB. Split it into smaller files.");
      return;
    }
    try {
      loadText(await selected.text(), selected.name, selected.size);
    } catch {
      setFileError("We couldn't read that file.");
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files[0]);
  }

  /** The API parses and validates every row; nothing is saved in a preview. */
  async function goToPreview() {
    if (!file || !mapping || problems.length > 0) return;
    setPreviewing(true);
    try {
      const result = await studentsApi.importCsv({
        csv: file.text,
        mapping: toApiMapping(mapping),
        dryRun: true,
        defaultGroupId: defaultGroup === NO_GROUP ? null : defaultGroup,
      });
      setPreview(result.rows.map(toPreviewRow));
      setSummary(result.summary);
      setIgnoredColumns(result.ignoredColumns);
      setFilter("all");
      setStep(2);
    } catch (e) {
      toast.error(importError(e));
    } finally {
      setPreviewing(false);
    }
  }

  /** Re-validated by the API, then the valid rows are saved in one transaction. */
  async function startImport() {
    if (!preview || !file || !mapping) return;
    setStep(3);
    setRun({ status: "running", total: ready.length });
    try {
      const result = await studentsApi.importCsv({
        csv: file.text,
        mapping: toApiMapping(mapping),
        dryRun: false,
        defaultGroupId: defaultGroup === NO_GROUP ? null : defaultGroup,
      });
      const rows = result.rows.map(toPreviewRow);
      setRun({
        status: "finished",
        imported: result.summary.imported,
        failed: 0,
        skipped: rows.filter((row) => !row.ok),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-students"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-student-groups"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
      if (result.summary.imported > 0)
        toast.success(
          `${formatNumber(result.summary.imported)} ${result.summary.imported === 1 ? "student" : "students"} imported.`,
        );
    } catch (e) {
      setRun({ status: "finished", imported: 0, failed: ready.length, skipped: [] });
      toast.error(importError(e));
    }
  }

  function reset() {
    setStep(0);
    setFile(null);
    setMapping(null);
    setPreview(null);
    setSummary(null);
    setIgnoredColumns([]);
    setRun({ status: "idle" });
    setFileError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function downloadSkipped(rows: PreviewRow[]) {
    downloadCsv(
      "students-import-skipped.csv",
      ["Line", "First name", "Last name", "Email", "Phone", "City", "Issues"],
      rows.map((row) => [
        row.line,
        row.firstName,
        row.lastName,
        row.email,
        row.phone,
        row.city,
        row.issues.join("; "),
      ]),
    );
  }

  const visibleRows = (preview ?? []).filter((row) =>
    filter === "ready" ? row.ok : filter === "issues" ? !row.ok || row.issues.length > 0 : true,
  );
  const issueCount = (preview ?? []).filter((row) => !row.ok).length;
  const warningCount = (preview ?? []).filter((row) => row.ok && row.issues.length > 0).length;

  return (
    <PageContainer className="max-w-5xl">
      <PageHeader
        title="Import students"
        description="Add many students at once from a CSV file."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/students">
              <ArrowLeft className="size-4" />
              All students
            </Link>
          </Button>
        }
      />

      <Stepper step={step} onJump={setStep} locked={run.status !== "idle"} />

      {step === 0 ? (
        <Panel
          title="Upload a CSV file"
          description="One student per row, with a header row. Up to 2,000 students and 1 MB per file."
          footer={
            <>
              <Button
                variant="link"
                size="sm"
                className="h-auto px-0"
                onClick={() =>
                  downloadCsv(
                    "students-import-template.csv",
                    ["First Name", "Last Name", "Email", "Phone", "City", "Group", "Course"],
                    [],
                  )
                }
              >
                <Download className="size-3.5" />
                Download template
              </Button>
              <Button onClick={() => setStep(1)} disabled={!file}>
                Continue
                <ArrowRight className="size-4" />
              </Button>
            </>
          }
        >
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
              dragging ? "border-primary bg-primary-soft/60" : "border-border bg-surface/40",
            )}
          >
            <span className="grid size-12 place-items-center rounded-xl bg-primary-soft text-primary">
              <Upload className="size-5" />
            </span>
            <p className="mt-4 text-sm font-medium text-foreground">Drag and drop your CSV here</p>
            <p className="mt-1 text-xs text-muted-foreground">or</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
                Choose file
              </Button>
              {/* Development only: never offer demo students on a live system. */}
              {import.meta.env.DEV ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void import("@/components/admin/students/sampleCsv").then(({ SAMPLE_CSV }) =>
                      loadText(SAMPLE_CSV, "sample-students.csv", SAMPLE_CSV.length),
                    )
                  }
                >
                  Use sample data
                </Button>
              ) : null}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Choose CSV file"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </div>

          {fileError ? (
            <p
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              {fileError}
            </p>
          ) : null}

          {file ? (
            <div className="mt-4 flex items-center gap-3 rounded-lg border border-border px-4 py-3">
              <FileSpreadsheet className="size-5 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatNumber(file.rows.length)} rows · {file.headers.length} columns ·{" "}
                  {(file.size / 1024).toFixed(1)} KB
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Remove file"
                onClick={reset}
              >
                <X className="size-4" />
              </Button>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {step === 1 && file && mapping ? (
        <Panel
          title="Map your columns"
          description="We matched what we could. Check each field and choose which column fills it."
          footer={
            <>
              <Button variant="ghost" onClick={() => setStep(0)}>
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <Button
                onClick={() => void goToPreview()}
                disabled={problems.length > 0 || previewing}
              >
                {previewing ? <Loader2 className="size-4 animate-spin" /> : null}
                Preview import
                <ArrowRight className="size-4" />
              </Button>
            </>
          }
        >
          {problems.length > 0 ? (
            <div
              role="alert"
              className="mb-4 space-y-1 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning-foreground"
            >
              {problems.map((problem) => (
                <p key={problem} className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" />
                  {problem}
                </p>
              ))}
            </div>
          ) : null}
          <div className="divide-y divide-border rounded-lg border border-border">
            {TARGETS.map((target) => {
              const index = mapping[target.key];
              const sample =
                index >= 0
                  ? file.rows
                      .slice(0, 3)
                      .map((row) => row[index] ?? "")
                      .filter(Boolean)
                      .join(", ")
                  : "";
              return (
                <div
                  key={target.key}
                  className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-4"
                >
                  <div>
                    <Label htmlFor={`map-${target.key}`} className="text-sm">
                      {target.label}
                    </Label>
                    <p className="text-[11px] text-muted-foreground">{target.hint}</p>
                  </div>
                  <Select
                    value={index >= 0 ? String(index) : UNMAPPED}
                    onValueChange={(value) =>
                      setMapping({
                        ...mapping,
                        [target.key as TargetField]: value === UNMAPPED ? -1 : Number(value),
                      })
                    }
                  >
                    <SelectTrigger id={`map-${target.key}`} className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNMAPPED}>Don't import</SelectItem>
                      {file.headers.map((header, i) => (
                        <SelectItem key={`${header}-${i}`} value={String(i)}>
                          {header || `Column ${i + 1}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="truncate text-xs text-muted-foreground" title={sample}>
                    {sample ? `e.g. ${sample}` : "—"}
                  </p>
                </div>
              );
            })}
          </div>
        </Panel>
      ) : null}

      {step === 2 && preview ? (
        <Panel
          title="Preview and check"
          description="Rows with errors are skipped. Warnings still import."
          footer={
            <>
              <Button variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeft className="size-4" />
                Back
              </Button>
              <Button onClick={() => void startImport()} disabled={ready.length === 0}>
                Import {formatNumber(ready.length)} {ready.length === 1 ? "student" : "students"}
                <ArrowRight className="size-4" />
              </Button>
            </>
          }
        >
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              {
                label: "Total rows",
                value: summary?.total ?? preview.length,
                tone: "text-foreground",
              },
              { label: "Valid", value: summary?.valid ?? ready.length, tone: "text-success" },
              { label: "Invalid", value: summary?.invalid ?? 0, tone: "text-destructive" },
              {
                label: "Duplicates",
                value: summary?.duplicates ?? 0,
                tone: "text-warning-foreground",
              },
            ].map((stat) => (
              <div key={stat.label} className="rounded-lg border border-border px-4 py-3">
                <p className={cn("tabular text-xl font-semibold", stat.tone)}>
                  {formatNumber(stat.value)}
                </p>
                <p className="text-xs text-muted-foreground">{stat.label}</p>
              </div>
            ))}
          </div>

          <div className="mb-4 grid grid-cols-1 gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="import-group" className="text-xs">
                Add everyone to a group
              </Label>
              <Select value={defaultGroup} onValueChange={setDefaultGroup}>
                <SelectTrigger id="import-group" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_GROUP}>No group (use the file's Group column)</SelectItem>
                  {groups.data?.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                A group in the file takes priority.
              </p>
            </div>
            <label
              htmlFor="import-welcome"
              className="flex items-start gap-3 self-center opacity-60"
            >
              <Checkbox id="import-welcome" checked={false} disabled className="mt-0.5" />
              <span>
                <span className="block text-sm font-medium">Send welcome emails</span>
                <span className="block text-xs text-muted-foreground">
                  Email sending isn't set up yet. Imported students get a login account without a
                  password.
                </span>
              </span>
            </label>
          </div>
          {ignoredColumns.length > 0 ? (
            <p className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <AlertTriangle className="mt-px size-3.5 shrink-0" />
              Not imported (no matching field): {ignoredColumns.join(", ")}
            </p>
          ) : null}

          <div role="tablist" aria-label="Filter rows" className="mb-3 flex gap-1">
            {(
              [
                ["all", `All (${preview.length})`],
                ["ready", `Ready (${ready.length})`],
                ["issues", `Issues (${issueCount + warningCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  filter === key
                    ? "bg-primary-soft text-primary"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-h-[420px] overflow-auto rounded-lg border border-border scrollbar-slim">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                    Line
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                    Email
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                    City
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                    Group / course
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-semibold">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr
                    key={row.line}
                    className={cn(
                      "border-b border-border/70 last:border-0 align-top",
                      !row.ok && "bg-destructive-soft/40",
                    )}
                  >
                    <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                      {row.line}
                    </td>
                    <td className="px-3 py-2.5 font-medium">
                      {`${row.firstName} ${row.lastName}`.trim() || "—"}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2.5 text-muted-foreground">
                      {row.email || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">{row.city || "—"}</td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {[row.groupLabel, row.courseLabel].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.issues.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                          <CheckCircle2 className="size-3.5" />
                          Ready
                        </span>
                      ) : (
                        <ul
                          className={cn(
                            "space-y-0.5 text-xs font-medium",
                            row.ok ? "text-warning-foreground" : "text-destructive",
                          )}
                        >
                          {row.issues.map((issue) => (
                            <li key={issue} className="flex items-start gap-1">
                              {row.ok ? (
                                <AlertTriangle className="mt-px size-3.5 shrink-0" />
                              ) : (
                                <AlertCircle className="mt-px size-3.5 shrink-0" />
                              )}
                              {issue}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                      Nothing to show here.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      {step === 3 ? (
        <Panel
          title={run.status === "finished" ? "Import complete" : "Importing students…"}
          description={
            run.status === "finished"
              ? "Here's what happened."
              : "Keep this page open until it finishes."
          }
          footer={
            run.status === "finished" ? (
              <>
                <Button variant="ghost" onClick={reset}>
                  <RotateCcw className="size-4" />
                  Import another file
                </Button>
                <Button asChild>
                  <Link to="/admin/students">View students</Link>
                </Button>
              </>
            ) : undefined
          }
        >
          {run.status === "running" ? (
            <div className="py-6" aria-live="polite">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 font-medium">
                  <Loader2 className="size-4 animate-spin text-primary" />
                  Importing {formatNumber(run.total)} {run.total === 1 ? "student" : "students"}…
                </span>
              </div>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Import progress"
              >
                <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
              </div>
            </div>
          ) : run.status === "finished" ? (
            <div className="space-y-4" aria-live="polite">
              <div className="flex items-center gap-3 rounded-lg border border-success/20 bg-success-soft px-4 py-3">
                <CheckCircle2 className="size-5 shrink-0 text-success" />
                <p className="text-sm font-medium text-foreground">
                  {formatNumber(run.imported)}{" "}
                  {run.imported === 1 ? "student was" : "students were"} imported.
                </p>
              </div>
              {run.failed > 0 ? (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive"
                >
                  <AlertCircle className="size-4 shrink-0" />
                  The import failed and nothing was saved. Try again.
                </p>
              ) : null}
              {run.skipped.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {formatNumber(run.skipped.length)}
                    </span>{" "}
                    {run.skipped.length === 1 ? "row was" : "rows were"} skipped (invalid or
                    duplicate).
                  </p>
                  <Button variant="outline" size="sm" onClick={() => downloadSkipped(run.skipped)}>
                    <Download className="size-4" />
                    Download skipped rows
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </Panel>
      ) : null}
    </PageContainer>
  );
}
