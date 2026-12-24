import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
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
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiError, errorMessage } from "@/api/client";
import { studentsApi, type ImportResult } from "@/api/students";
import { useGroupsList } from "@/hooks/useStudents";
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
} from "../admin/students/importCsv";
import { downloadCsv } from "../admin/students/studentMeta";

/** Same limits as the API. */
const MAX_BYTES = 1024 * 1024;
const MAX_ROWS = 2000;
const UNMAPPED = "__skip";
const NO_GROUP = "__none";

interface ParsedFile {
  name: string;
  size: number;
  text: string;
  headers: string[];
  rows: string[][];
}

function importError(e: unknown) {
  if (e instanceof ApiError && Object.keys(e.errors).length) return Object.values(e.errors)[0]!;
  return errorMessage(e, "Couldn't check the file. Please try again.");
}

/**
 * Upload CSV → map columns → server-side validation preview → confirm → import.
 * Nothing is written until the final step; the API re-validates on import.
 */
export function ImportStudentsWizard() {
  const queryClient = useQueryClient();
  const groups = useGroupsList();
  const inputRef = useRef<HTMLInputElement>(null);
  const [currentStep, setCurrentStep] = useState(1);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [defaultGroup, setDefaultGroup] = useState(NO_GROUP);
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [summary, setSummary] = useState<ImportResult["summary"] | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const problems = mapping ? mappingProblems(mapping) : [];

  function loadText(text: string, name: string, size: number) {
    const table = parseCsv(text);
    if (table.length < 2)
      return setFileError("The file needs a header row and at least one student.");
    if (table.length - 1 > MAX_ROWS)
      return setFileError(`Import up to ${MAX_ROWS.toLocaleString()} students at a time.`);
    const [headers, ...rows] = table as [string[], ...string[][]];
    setFileError(null);
    setFile({ name, size, text, headers: headers.map((h) => h.trim()), rows });
    setMapping(autoMap(headers));
    setPreview(null);
    setResult(null);
  }

  async function handleFile(selected: File | undefined) {
    if (!selected) return;
    if (!/\.csv$/i.test(selected.name))
      return setFileError("Upload a .csv file. In Excel, use File › Save As › CSV.");
    if (selected.size > MAX_BYTES)
      return setFileError("That file is over 1 MB. Split it into smaller files.");
    try {
      loadText(await selected.text(), selected.name, selected.size);
    } catch {
      setFileError("We couldn't read that file.");
    }
  }

  async function runPreview() {
    if (!file || !mapping || problems.length) return;
    setChecking(true);
    try {
      const r = await studentsApi.importCsv({
        csv: file.text,
        mapping: toApiMapping(mapping),
        dryRun: true,
        defaultGroupId: defaultGroup === NO_GROUP ? null : defaultGroup,
      });
      setPreview(r.rows.map(toPreviewRow));
      setSummary(r.summary);
      setIgnored(r.ignoredColumns);
      setCurrentStep(3);
    } catch (e) {
      toast.error(importError(e));
    } finally {
      setChecking(false);
    }
  }

  async function handleFinalImport() {
    if (!file || !mapping) return;
    setImporting(true);
    try {
      const r = await studentsApi.importCsv({
        csv: file.text,
        mapping: toApiMapping(mapping),
        dryRun: false,
        defaultGroupId: defaultGroup === NO_GROUP ? null : defaultGroup,
      });
      setResult(r);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["students"] }),
        queryClient.invalidateQueries({ queryKey: ["student-groups"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-students"] }),
      ]);
      toast.success("Import completed successfully!", {
        description: `${r.summary.imported} new ${r.summary.imported === 1 ? "student" : "students"} imported.`,
      });
    } catch (e) {
      toast.error(importError(e));
    } finally {
      setImporting(false);
    }
  }

  function reset() {
    setCurrentStep(1);
    setFile(null);
    setMapping(null);
    setPreview(null);
    setSummary(null);
    setResult(null);
    setFileError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  const counts = summary ?? { total: 0, valid: 0, invalid: 0, duplicates: 0, imported: 0 };
  const done = result !== null;

  return (
    <div className="max-w-4xl space-y-6 pb-12">
      {/* Wizard Step Progress Tracker */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-card">
        <div className="grid grid-cols-4 gap-2">
          {[
            { num: 1, label: "Upload File", sub: "CSV file" },
            { num: 2, label: "Map Fields", sub: "Column alignment" },
            { num: 3, label: "Preview", sub: "Server validation" },
            { num: 4, label: "Import", sub: "Confirm & commit" },
          ].map((s) => {
            const isCompleted = currentStep > s.num || done;
            const isCurrent = currentStep === s.num && !done;
            return (
              <button
                type="button"
                key={s.num}
                disabled={!(s.num < currentStep) || done || importing}
                onClick={() => setCurrentStep(s.num)}
                className={`flex items-center gap-3 p-2 rounded-lg text-left transition-colors ${
                  isCurrent
                    ? "bg-primary-soft/60 text-primary border border-primary/20"
                    : isCompleted
                      ? "text-foreground hover:bg-surface/50"
                      : "text-muted-foreground opacity-60"
                }`}
              >
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    isCompleted
                      ? "bg-success text-success-foreground"
                      : isCurrent
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {isCompleted ? <Check className="size-3.5" /> : s.num}
                </span>
                <div className="min-w-0 hidden sm:block">
                  <p className="text-xs font-semibold truncate">{s.label}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{s.sub}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 1: Upload File */}
      {currentStep === 1 && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">Step 1: Upload File</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Upload your student roster as a CSV file with a header row.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "students-import-template.csv",
                  ["First Name", "Last Name", "Email", "Phone", "City", "Group", "Course"],
                  [],
                )
              }
              className="h-8 text-xs gap-1.5"
            >
              <Download className="size-3.5" />
              Download Template
            </Button>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFile(e.dataTransfer.files[0]);
            }}
            className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border p-10 text-center hover:border-primary/60 hover:bg-primary-soft/10 transition-colors"
          >
            <span className="grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary shadow-xs">
              <UploadCloud className="size-7" />
            </span>
            <h4 className="mt-4 text-sm font-semibold text-foreground">
              Drag and drop your roster here, or browse files
            </h4>
            <p className="mt-1 text-xs text-muted-foreground">
              CSV files up to 1 MB (max {MAX_ROWS.toLocaleString()} students per batch)
            </p>
            <div className="mt-5 flex gap-2">
              <Button size="sm" onClick={() => inputRef.current?.click()} className="text-xs">
                Select File from Computer
              </Button>
              {/* Development only: never offer demo students on a live system. */}
              {import.meta.env.DEV ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs"
                  onClick={() =>
                    void import("@/components/admin/students/sampleCsv").then(({ SAMPLE_CSV }) =>
                      loadText(SAMPLE_CSV, "sample-students.csv", SAMPLE_CSV.length),
                    )
                  }
                >
                  Use sample data
                </Button>
              ) : null}
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Choose CSV file"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
            </div>
          </div>

          {fileError ? (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              {fileError}
            </p>
          ) : null}

          {file && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-surface/40 p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-lg bg-success-soft text-success">
                  <FileSpreadsheet className="size-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold text-foreground">{file.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {(file.size / 1024).toFixed(1)} KB • {file.rows.length} rows •{" "}
                    {file.headers.length} columns
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-success inline-flex items-center gap-1">
                <CheckCircle2 className="size-3.5" />
                Ready to map
              </span>
            </div>
          )}

          <div className="flex justify-end pt-4">
            <Button onClick={() => setCurrentStep(2)} disabled={!file} className="h-10 px-6 gap-2">
              Continue to Field Mapping
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: Map Fields */}
      {currentStep === 2 && file && mapping && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
          <div className="border-b border-border pb-4">
            <h3 className="text-base font-semibold text-foreground">Step 2: Map File Fields</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Match columns from your file to student profile fields.
            </p>
          </div>

          {problems.length > 0 ? (
            <div
              role="alert"
              className="space-y-1 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning-foreground"
            >
              {problems.map((p) => (
                <p key={p} className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" />
                  {p}
                </p>
              ))}
            </div>
          ) : null}

          <div className="space-y-3">
            {TARGETS.map((f) => (
              <div
                key={f.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border p-3.5 bg-surface/20"
              >
                <div>
                  <p className="text-xs font-semibold text-foreground">{f.label}</p>
                  <p className="text-[11px] text-muted-foreground">{f.hint}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">maps to</span>
                  <Select
                    value={mapping[f.key] >= 0 ? String(mapping[f.key]) : UNMAPPED}
                    onValueChange={(val) =>
                      setMapping({
                        ...mapping,
                        [f.key as TargetField]: val === UNMAPPED ? -1 : Number(val),
                      })
                    }
                  >
                    <SelectTrigger
                      className="h-9 w-48 text-xs font-medium bg-card"
                      aria-label={`Column for ${f.label}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNMAPPED}>-- Do Not Import --</SelectItem>
                      {file.headers.map((h, i) => (
                        <SelectItem key={`${h}-${i}`} value={String(i)}>
                          {h || `Column ${i + 1}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border p-3.5 bg-surface/20">
              <div>
                <p className="text-xs font-semibold text-foreground">Default group</p>
                <p className="text-[11px] text-muted-foreground">
                  Used when a row has no group of its own
                </p>
              </div>
              <Select value={defaultGroup} onValueChange={setDefaultGroup}>
                <SelectTrigger
                  className="h-9 w-48 text-xs font-medium bg-card"
                  aria-label="Default group"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_GROUP}>No group</SelectItem>
                  {groups.data?.items.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-border">
            <Button variant="outline" onClick={() => setCurrentStep(1)} className="gap-2">
              <ArrowLeft className="size-4" />
              Back
            </Button>
            <Button
              onClick={() => void runPreview()}
              disabled={problems.length > 0 || checking}
              className="gap-2"
            >
              {checking ? <Loader2 className="size-4 animate-spin" /> : null}
              Preview Records
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: Preview Records */}
      {currentStep === 3 && preview && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">Step 3: Preview Records</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Every row was checked by the server. Nothing has been saved yet.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">
                {counts.valid} Valid
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-foreground">
                {counts.duplicates} Duplicate
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-destructive-soft px-2 py-0.5 text-xs font-semibold text-destructive">
                {counts.invalid} Invalid
              </span>
            </div>
          </div>

          {ignored.length > 0 ? (
            <p className="flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <AlertTriangle className="mt-px size-3.5 shrink-0" />
              Not imported (no matching field): {ignored.join(", ")}
            </p>
          ) : null}

          <div className="overflow-hidden rounded-xl border border-border">
            <div className="max-h-[420px] overflow-auto scrollbar-slim">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-border font-semibold text-muted-foreground uppercase">
                    <th className="px-3 py-3 w-10">Row</th>
                    <th className="px-3 py-3">Student Name</th>
                    <th className="px-3 py-3">Email</th>
                    <th className="px-3 py-3">Phone</th>
                    <th className="px-3 py-3">Course</th>
                    <th className="px-3 py-3">Group</th>
                    <th className="px-3 py-3">Validation Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.map((r) => (
                    <tr key={r.line} className="hover:bg-surface/40 align-top">
                      <td className="px-3 py-2.5 font-mono text-muted-foreground">{r.line}</td>
                      <td className="px-3 py-2.5 font-medium text-foreground">
                        {`${r.firstName} ${r.lastName}`.trim() || "—"}
                      </td>
                      <td
                        className={`px-3 py-2.5 ${
                          r.status === "invalid"
                            ? "text-destructive font-semibold"
                            : "text-muted-foreground"
                        }`}
                      >
                        {r.email || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">{r.phone || "—"}</td>
                      <td className="px-3 py-2.5 text-foreground">{r.courseLabel || "—"}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{r.groupLabel || "—"}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            r.status === "valid"
                              ? "bg-success-soft text-success"
                              : r.status === "duplicate"
                                ? "bg-warning-soft text-warning-foreground"
                                : "bg-destructive-soft text-destructive"
                          }`}
                        >
                          {r.status === "valid" ? (
                            <CheckCircle2 className="size-3" />
                          ) : (
                            <AlertCircle className="size-3" />
                          )}
                          {r.status === "valid"
                            ? "Valid"
                            : r.status === "duplicate"
                              ? "Duplicate (Skipped)"
                              : "Invalid"}
                        </span>
                        {r.issues.length ? (
                          <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                            {r.issues.map((issue) => (
                              <li key={issue}>{issue}</li>
                            ))}
                          </ul>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-border">
            <Button variant="outline" onClick={() => setCurrentStep(2)} className="gap-2">
              <ArrowLeft className="size-4" />
              Back
            </Button>
            <Button
              onClick={() => setCurrentStep(4)}
              disabled={counts.valid === 0}
              className="gap-2"
            >
              Proceed to Final Import
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 4: Import & Summary */}
      {currentStep === 4 && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-card space-y-6">
          <div className="border-b border-border pb-4">
            <h3 className="text-base font-semibold text-foreground">Step 4: Execute Import</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              The server re-checks every row and saves the valid ones in one transaction.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            {[
              {
                label: "Total Rows",
                value: counts.total,
                tone: "border-border",
                text: "text-foreground",
              },
              {
                label: "Valid Records",
                value: counts.valid,
                tone: "border-success/30 bg-success-soft/30",
                text: "text-success",
              },
              {
                label: "Invalid Records",
                value: counts.invalid,
                tone: "border-destructive/30 bg-destructive-soft/30",
                text: "text-destructive",
              },
              {
                label: "Duplicate Records",
                value: counts.duplicates,
                tone: "border-warning/30 bg-warning-soft/30",
                text: "text-warning-foreground",
              },
            ].map((c) => (
              <div key={c.label} className={`rounded-xl border p-4 text-center ${c.tone}`}>
                <p className={`text-xs font-semibold uppercase tracking-wider ${c.text}`}>
                  {c.label}
                </p>
                <p className={`mt-2 text-3xl font-bold ${c.text}`}>{c.value}</p>
              </div>
            ))}
          </div>

          {done && result ? (
            <div className="rounded-xl border border-success/40 bg-success-soft/20 p-6 text-center space-y-4">
              <span className="mx-auto grid size-12 place-items-center rounded-full bg-success text-success-foreground">
                <Check className="size-6" />
              </span>
              <div>
                <h4 className="text-base font-bold text-foreground">Batch Import Complete!</h4>
                <p className="text-xs text-muted-foreground mt-1">
                  {result.summary.imported} new student{" "}
                  {result.summary.imported === 1 ? "record was" : "records were"} created
                  {result.summary.invalid + result.summary.duplicates > 0
                    ? ` · ${result.summary.invalid + result.summary.duplicates} skipped`
                    : ""}
                  .
                </p>
              </div>
              <div className="flex justify-center gap-3 pt-2">
                <Button asChild className="gap-2">
                  <Link to="/students">View All Students</Link>
                </Button>
                <Button variant="outline" onClick={reset}>
                  Import Another Batch
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-surface/30 p-4 space-y-2 text-xs">
                <p className="font-semibold text-foreground">Import Actions to be Performed:</p>
                <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                  <li>Create a student record and learner account for each valid row</li>
                  <li>Generate unique learner numbers automatically</li>
                  <li>Add students to their groups and enroll matched courses</li>
                  <li>Log the import to the activity audit trail</li>
                </ul>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-border">
                <Button
                  variant="outline"
                  onClick={() => setCurrentStep(3)}
                  disabled={importing}
                  className="gap-2"
                >
                  <ArrowLeft className="size-4" />
                  Back to Preview
                </Button>
                <Button
                  onClick={() => void handleFinalImport()}
                  disabled={importing || counts.valid === 0}
                  className="gap-2 px-6 h-10"
                >
                  {importing ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Importing {counts.valid} Students…
                    </>
                  ) : (
                    <>
                      <Sparkles className="size-4" />
                      Import {counts.valid} {counts.valid === 1 ? "Student" : "Students"}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
