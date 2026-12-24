import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  parseIsoDate,
  type DashboardRange,
  type DashboardRangePreset,
} from "@/services/adminDashboardApi";

const PRESETS: { value: Exclude<DashboardRangePreset, "custom">; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
];

const MAX_CUSTOM_DAYS = 365;

const toIsoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const shortDate = (value: string) =>
  parseIsoDate(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

export function DashboardRangeFilter({
  value,
  onChange,
}: {
  value: DashboardRange;
  onChange: (range: DashboardRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();

  const segmentClass = (active: boolean) =>
    cn(
      "h-8 rounded-md px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
      active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
    );

  const customLabel =
    value.preset === "custom" && value.from && value.to
      ? `${shortDate(value.from)} – ${shortDate(value.to)}`
      : "Custom";

  function applyCustom() {
    if (!draft?.from || !draft.to) return;
    onChange({ preset: "custom", from: toIsoDate(draft.from), to: toIsoDate(draft.to) });
    setOpen(false);
  }

  const today = new Date();
  const earliest = new Date(today);
  earliest.setDate(today.getDate() - MAX_CUSTOM_DAYS);

  return (
    <div
      role="group"
      aria-label="Date range"
      className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5"
    >
      {PRESETS.map((preset) => (
        <button
          key={preset.value}
          type="button"
          aria-pressed={value.preset === preset.value}
          onClick={() => onChange({ preset: preset.value })}
          className={segmentClass(value.preset === preset.value)}
        >
          {preset.label}
        </button>
      ))}

      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setDraft(
              value.preset === "custom" && value.from && value.to
                ? { from: parseIsoDate(value.from), to: parseIsoDate(value.to) }
                : undefined,
            );
          }
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-pressed={value.preset === "custom"}
            className={cn(
              segmentClass(value.preset === "custom"),
              "inline-flex items-center gap-1.5",
            )}
          >
            <CalendarRange className="size-3.5" />
            {customLabel}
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
                ? `${shortDate(toIsoDate(draft.from))} – ${shortDate(toIsoDate(draft.to))}`
                : "Select a start and end date"}
            </p>
            <Button
              size="sm"
              className="h-8"
              disabled={!draft?.from || !draft.to}
              onClick={applyCustom}
            >
              Apply
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
