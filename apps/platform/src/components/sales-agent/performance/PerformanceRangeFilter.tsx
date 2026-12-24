import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { isoDay, parseIsoDay } from "@/lib/affiliatePortal";
import type { PerformancePreset, PerformanceRange } from "@/api/sales";

const PRESETS: { value: Exclude<PerformancePreset, "custom">; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
  { value: "90d", label: "3 Months" },
  { value: "year", label: "This Year" },
];
const MAX_CUSTOM_DAYS = 365;

const shortDate = (value: string) =>
  new Date(parseIsoDay(value)).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

/** Segmented range control (same look as the dashboard's) with 3 Months and This Year. */
export function PerformanceRangeFilter({
  value,
  onChange,
}: {
  value: PerformanceRange;
  onChange: (range: PerformanceRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const segment = (active: boolean) =>
    cn(
      "h-8 shrink-0 rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
      active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
    );
  const today = new Date();
  const earliest = new Date(today);
  earliest.setDate(today.getDate() - MAX_CUSTOM_DAYS);

  return (
    <div
      role="group"
      aria-label="Date range"
      className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-surface p-0.5 scrollbar-slim"
    >
      {PRESETS.map((p) => (
        <button
          key={p.value}
          type="button"
          aria-pressed={value.preset === p.value}
          onClick={() => onChange({ preset: p.value })}
          className={segment(value.preset === p.value)}
        >
          {p.label}
        </button>
      ))}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next)
            setDraft(
              value.preset === "custom" && value.from && value.to
                ? { from: new Date(parseIsoDay(value.from)), to: new Date(parseIsoDay(value.to)) }
                : undefined,
            );
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-pressed={value.preset === "custom"}
            className={cn(segment(value.preset === "custom"), "inline-flex items-center gap-1.5")}
          >
            <CalendarRange className="size-3.5" />
            {value.preset === "custom" && value.from && value.to
              ? `${shortDate(value.from)} – ${shortDate(value.to)}`
              : "Custom"}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-auto p-0">
          <Calendar
            mode="range"
            numberOfMonths={1}
            selected={draft}
            onSelect={setDraft}
            disabled={{ after: today, before: earliest }}
            defaultMonth={draft?.from ?? today}
          />
          <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2.5">
            <p className="text-xs text-muted-foreground">
              {draft?.from && draft.to
                ? `${shortDate(isoDay(draft.from.getTime()))} – ${shortDate(isoDay(draft.to.getTime()))}`
                : "Select a start and end date"}
            </p>
            <Button
              size="sm"
              className="h-8"
              disabled={!draft?.from || !draft.to}
              onClick={() => {
                if (!draft?.from || !draft.to) return;
                onChange({
                  preset: "custom",
                  from: isoDay(draft.from.getTime()),
                  to: isoDay(draft.to.getTime()),
                });
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
