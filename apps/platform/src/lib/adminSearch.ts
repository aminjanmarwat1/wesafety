import type {
  DashboardRange,
  DashboardRangePreset,
  MockScenario,
} from "@/services/adminDashboardApi";

/** URL search params shared by Admin pages that filter by date range. */
export interface RangeSearch {
  range?: DashboardRangePreset | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Development only: `?mock=empty` or `?mock=error` previews those states (see previewScenario). */
  mock?: Exclude<MockScenario, "default"> | undefined;
}

/** Raw, unvalidated search params as TanStack Router hands them to `validateSearch`. */
export type RawSearch = Partial<Record<string, unknown>>;

/**
 * `?mock=empty` / `?mock=error` previews a page's empty or error state — development builds only.
 * In production the parameter is ignored, so a shared link can never hide real data.
 */
export function previewScenario(raw: unknown): "empty" | "error" | undefined {
  if (!import.meta.env.DEV) return undefined;
  return raw === "empty" || raw === "error" ? raw : undefined;
}

const PRESETS: DashboardRangePreset[] = ["today", "7d", "30d", "custom"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The default (30 days) is left out of the URL to keep links short. */
export function rangeToSearch(range: DashboardRange): Pick<RangeSearch, "range" | "from" | "to"> {
  return {
    range: range.preset === "30d" ? undefined : range.preset,
    from: range.preset === "custom" ? range.from : undefined,
    to: range.preset === "custom" ? range.to : undefined,
  };
}

export function searchToRange(search: RangeSearch): DashboardRange {
  return { preset: search.range ?? "30d", from: search.from, to: search.to };
}

export function parseRangeSearch(search: RawSearch): RangeSearch {
  const { range: rawRange, from: rawFrom, to: rawTo, mock: rawMock } = search;
  const range = PRESETS.find((preset) => preset === rawRange);
  const from = typeof rawFrom === "string" && ISO_DATE.test(rawFrom) ? rawFrom : undefined;
  const to = typeof rawTo === "string" && ISO_DATE.test(rawTo) ? rawTo : undefined;
  const mock = previewScenario(rawMock);

  // A custom range without valid dates falls back to the default range.
  if (range === "custom" && !(from && to && from <= to)) return { mock };
  return range === "custom" ? { range, from, to, mock } : { range, mock };
}
