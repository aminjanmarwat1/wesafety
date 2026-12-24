import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { DateRangeValue } from "@/lib/dateRange";
import {
  REPORT_TYPES,
  UNUSED_FILTERS,
  type ReportFilterKey,
  type ReportFilters,
  type ReportOptions,
  type ReportType,
} from "@/api/reports";
import { DateRangeFilter } from "../common/DateRangeFilter";
import { REPORT_META } from "./reportMeta";

function Field({
  id,
  label,
  value,
  allLabel,
  options,
  disabledReason,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  allLabel: string;
  options: { id: string; label: string }[];
  disabledReason: string | null;
  onChange: (v: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Select
        value={disabledReason ? "all" : value}
        onValueChange={onChange}
        disabled={disabledReason !== null}
      >
        <SelectTrigger id={id} className="h-9 text-xs" title={disabledReason ?? undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value="all">{disabledReason ? "Not used" : allLabel}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function ReportFilterBar({
  type,
  filters,
  options,
  onType,
  onChange,
  onReset,
}: {
  type: ReportType | null;
  filters: ReportFilters;
  options: ReportOptions | undefined;
  onType: (type: ReportType | null) => void;
  onChange: (patch: Partial<ReportFilters>) => void;
  onReset: () => void;
}) {
  const unused = (key: ReportFilterKey) =>
    type === null
      ? key === "status"
        ? "Choose a report type to filter by status"
        : null
      : UNUSED_FILTERS[type].includes(key)
        ? `Not used by the ${REPORT_META[type].title}`
        : null;
  const filtered =
    filters.date.preset !== "all" ||
    filters.courseId !== "all" ||
    filters.affiliateId !== "all" ||
    filters.agentId !== "all" ||
    filters.status !== "all";

  return (
    <section
      aria-label="Report filters"
      className="rounded-xl border border-border bg-card p-4 shadow-card"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="min-w-0 space-y-1">
          <label htmlFor="rep-type" className="text-xs font-medium text-muted-foreground">
            Report type
          </label>
          <Select
            value={type ?? "all"}
            onValueChange={(v) => onType(v === "all" ? null : (v as ReportType))}
          >
            <SelectTrigger id="rep-type" className="h-9 text-xs font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All reports</SelectItem>
              {REPORT_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {REPORT_META[t].title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Date range</span>
          <DateRangeFilter
            value={filters.date}
            onChange={(date: DateRangeValue) => onChange({ date })}
            className="w-full"
          />
        </div>
        <Field
          id="rep-course"
          label="Course"
          value={filters.courseId}
          allLabel="All courses"
          options={options?.courses ?? []}
          disabledReason={unused("course")}
          onChange={(courseId) => onChange({ courseId })}
        />
        <Field
          id="rep-affiliate"
          label="Affiliate"
          value={filters.affiliateId}
          allLabel="All affiliates"
          options={options?.affiliates ?? []}
          disabledReason={unused("affiliate")}
          onChange={(affiliateId) => onChange({ affiliateId })}
        />
        <Field
          id="rep-agent"
          label="Sales agent"
          value={filters.agentId}
          allLabel="All sales agents"
          options={options?.agents ?? []}
          disabledReason={unused("agent")}
          onChange={(agentId) => onChange({ agentId })}
        />
        <Field
          id="rep-status"
          label="Status"
          value={filters.status}
          allLabel="All statuses"
          options={type && options ? options.statuses[type] : []}
          disabledReason={unused("status")}
          onChange={(status) => onChange({ status })}
        />
      </div>
      <div className={cn("mt-3 flex items-center justify-between gap-3", !filtered && "hidden")}>
        <p className="text-xs text-muted-foreground">
          Filters apply to the report and its exports.
        </p>
        <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={onReset}>
          <RotateCcw className="size-3.5" />
          Reset filters
        </Button>
      </div>
    </section>
  );
}
