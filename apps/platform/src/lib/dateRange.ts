/** Date-range filters shared by Admin list pages (Orders, Transactions). */
export type DateRangePreset = "all" | "today" | "7d" | "30d" | "month" | "custom";

export interface DateRangeValue {
  preset: DateRangePreset;
  /** YYYY-MM-DD, only for "custom". */
  from?: string | undefined;
  to?: string | undefined;
}

export const DATE_RANGE_PRESETS: DateRangePreset[] = [
  "all",
  "today",
  "7d",
  "30d",
  "month",
  "custom",
];
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const DAY = 86_400_000;

const parseDay = (iso: string) => {
  const [y = 1970, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};

/** [start, end) in ms for a range, or null for "all time". Custom ranges include the end day. */
export function dateRangeBounds(date: DateRangeValue): [number, number] | null {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = today.getTime() + DAY;
  switch (date.preset) {
    case "all":
      return null;
    case "today":
      return [today.getTime(), end];
    case "7d":
      return [end - 7 * DAY, end];
    case "30d":
      return [end - 30 * DAY, end];
    case "month":
      return [new Date(today.getFullYear(), today.getMonth(), 1).getTime(), end];
    case "custom":
      if (!date.from || !date.to) return null;
      return [parseDay(date.from), parseDay(date.to) + DAY];
  }
}

/** Reads preset/from/to search params, dropping an incomplete or reversed custom range. */
export function parseDateRangeSearch(search: Record<string, unknown>) {
  const raw = search["date"];
  const preset = DATE_RANGE_PRESETS.find(
    (p): p is Exclude<DateRangePreset, "all"> => p === raw && p !== "all",
  );
  const from =
    typeof search["from"] === "string" && ISO_DAY.test(search["from"]) ? search["from"] : undefined;
  const to =
    typeof search["to"] === "string" && ISO_DAY.test(search["to"]) ? search["to"] : undefined;
  if (preset === "custom" && !(from && to && from <= to))
    return { date: undefined, from: undefined, to: undefined };
  return {
    date: preset,
    from: preset === "custom" ? from : undefined,
    to: preset === "custom" ? to : undefined,
  };
}
