import { useRef, useState } from "react";
import type { DateRange } from "react-day-picker";
import { CalendarRange, GitCompare, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AnalyticsFilters,
  AnalyticsOptions,
  Channel,
  CompareMode,
  PeriodPreset,
} from "@/api/analytics";
import { CHANNEL_LABEL, COMPARE_LABEL, PERIOD_LABEL } from "./analyticsMeta";

const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDay = (s: string) => {
  const [y = 1970, m = 1, d = 1] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const short = (s: string) =>
  parseDay(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

function PeriodFilter({
  value,
  onChange,
}: {
  value: AnalyticsFilters["period"];
  onChange: (v: AnalyticsFilters["period"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const choosingCustom = useRef(false);
  const today = new Date();
  const label =
    value.preset === "custom" && value.from && value.to
      ? `${short(value.from)} – ${short(value.to)}`
      : PERIOD_LABEL[value.preset];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="flex">
          <Select
            value={value.preset === "custom" ? "custom-applied" : value.preset}
            onValueChange={(p) => {
              if (p === "custom") {
                choosingCustom.current = true;
                setDraft(
                  value.preset === "custom" && value.from && value.to
                    ? { from: parseDay(value.from), to: parseDay(value.to) }
                    : undefined,
                );
                setOpen(true);
              } else onChange({ preset: p as PeriodPreset });
            }}
          >
            <SelectTrigger id="an-period" className="h-9 w-full text-xs">
              <CalendarRange className="mr-1.5 size-3.5 text-muted-foreground" />
              <span className="truncate">{label}</span>
            </SelectTrigger>
            <SelectContent
              onCloseAutoFocus={(e) => {
                if (choosingCustom.current) {
                  e.preventDefault();
                  choosingCustom.current = false;
                }
              }}
            >
              {(Object.keys(PERIOD_LABEL) as PeriodPreset[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {PERIOD_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-auto p-0"
        onFocusOutside={(e) => e.preventDefault()}
      >
        <Calendar
          mode="range"
          numberOfMonths={1}
          selected={draft}
          onSelect={setDraft}
          disabled={{ after: today }}
          defaultMonth={today}
        />
        <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2.5">
          <p className="text-xs text-muted-foreground">
            {draft?.from && draft.to
              ? `${short(toIso(draft.from))} – ${short(toIso(draft.to))}`
              : "Select a start and end date"}
          </p>
          <Button
            size="sm"
            className="h-8"
            disabled={!draft?.from || !draft.to}
            onClick={() => {
              if (!draft?.from || !draft.to) return;
              onChange({ preset: "custom", from: toIso(draft.from), to: toIso(draft.to) });
              setOpen(false);
            }}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Pick({
  id,
  label,
  value,
  allLabel,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  allLabel: string;
  options: { id: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-9 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value="all">{allLabel}</SelectItem>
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

export function AnalyticsFilterBar({
  filters,
  options,
  onChange,
  onReset,
}: {
  filters: AnalyticsFilters;
  options: AnalyticsOptions | undefined;
  onChange: (patch: Partial<AnalyticsFilters>) => void;
  onReset: () => void;
}) {
  const filtered =
    filters.courseId !== "all" ||
    filters.affiliateId !== "all" ||
    filters.agentId !== "all" ||
    filters.channel !== "all" ||
    filters.period.preset !== "90d" ||
    filters.compare !== "previous";
  return (
    <section
      aria-label="Analytics filters"
      className="rounded-xl border border-border bg-card p-4 shadow-card"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="min-w-0 space-y-1">
          <label htmlFor="an-period" className="block text-xs font-medium text-muted-foreground">
            Date
          </label>
          <PeriodFilter value={filters.period} onChange={(period) => onChange({ period })} />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="an-compare" className="block text-xs font-medium text-muted-foreground">
            Compare with
          </label>
          <Select
            value={filters.compare}
            onValueChange={(v) => onChange({ compare: v as CompareMode })}
          >
            <SelectTrigger id="an-compare" className="h-9 text-xs">
              <GitCompare className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(COMPARE_LABEL) as CompareMode[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {COMPARE_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Pick
          id="an-course"
          label="Course"
          value={filters.courseId}
          allLabel="All courses"
          options={options?.courses ?? []}
          onChange={(courseId) => onChange({ courseId })}
        />
        <Pick
          id="an-affiliate"
          label="Affiliate"
          value={filters.affiliateId}
          allLabel="All affiliates"
          options={options?.affiliates ?? []}
          onChange={(affiliateId) => onChange({ affiliateId })}
        />
        <Pick
          id="an-agent"
          label="Sales agent"
          value={filters.agentId}
          allLabel="All sales agents"
          options={options?.agents ?? []}
          onChange={(agentId) => onChange({ agentId })}
        />
        <div className="min-w-0 space-y-1">
          <label htmlFor="an-channel" className="block text-xs font-medium text-muted-foreground">
            Channel
          </label>
          <Select
            value={filters.channel}
            onValueChange={(v) => onChange({ channel: v as Channel })}
          >
            <SelectTrigger id="an-channel" className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(CHANNEL_LABEL) as Channel[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {CHANNEL_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {filtered ? (
        <div className="mt-3 flex justify-end">
          <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={onReset}>
            <RotateCcw className="size-3.5" />
            Reset
          </Button>
        </div>
      ) : null}
    </section>
  );
}
