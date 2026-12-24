import { useRef, useState } from "react";
import type { DateRange } from "react-day-picker";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { DateRangePreset, DateRangeValue } from "@/lib/dateRange";

const DATE_LABELS: Record<DateRangePreset, string> = {
  all: "All time",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom range",
};

const toIso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseDay = (iso: string) => {
  const [y = 1970, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const shortDate = (iso: string) =>
  parseDay(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

/** Preset dropdown; "Custom range" opens a calendar to pick start and end dates. */
export function DateRangeFilter({
  value,
  onChange,
  className,
}: {
  value: DateRangeValue;
  onChange: (date: DateRangeValue) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const choosingCustom = useRef(false);
  const today = new Date();
  const label =
    value.preset === "custom" && value.from && value.to
      ? `${shortDate(value.from)} – ${shortDate(value.to)}`
      : DATE_LABELS[value.preset];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* The calendar opens from the date dropdown when "Custom range" is chosen. */}
      <PopoverAnchor asChild>
        <div className="flex">
          <Select
            // An applied custom range isn't the "custom" item's value, so picking
            // "Custom range" again always reopens the calendar to change the dates.
            value={value.preset === "custom" ? "custom-applied" : value.preset}
            onValueChange={(preset) => {
              if (preset === "custom") {
                choosingCustom.current = true;
                setDraft(
                  value.preset === "custom" && value.from && value.to
                    ? { from: parseDay(value.from), to: parseDay(value.to) }
                    : undefined,
                );
                setOpen(true);
              } else onChange({ preset: preset as DateRangePreset });
            }}
          >
            <SelectTrigger className={cn("h-9 text-xs", className)} aria-label="Date">
              <CalendarRange className="mr-1.5 size-3.5 text-muted-foreground" />
              <span className="truncate">{label}</span>
            </SelectTrigger>
            <SelectContent
              onCloseAutoFocus={(event) => {
                // Let focus move into the calendar instead of back to the dropdown.
                if (choosingCustom.current) {
                  event.preventDefault();
                  choosingCustom.current = false;
                }
              }}
            >
              {(Object.keys(DATE_LABELS) as DateRangePreset[]).map((key) => (
                <SelectItem key={key} value={key}>
                  {DATE_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="end"
        className="w-auto p-0"
        // The Select hands focus back to its trigger after closing; don't treat that as
        // leaving the popover. Clicking outside or pressing Esc still closes it.
        onFocusOutside={(event) => event.preventDefault()}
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
              ? `${shortDate(toIso(draft.from))} – ${shortDate(toIso(draft.to))}`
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
