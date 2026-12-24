/**
 * Shared date-range types for Admin pages. The dashboard itself is real now
 * (`src/api/analytics.ts` → GET /api/analytics/dashboard); what's left here are the range
 * types and the development-only ?mock=empty|error preview switch (see previewScenario).
 */

export type DashboardRangePreset = "today" | "7d" | "30d" | "custom";

export interface DashboardRange {
  preset: DashboardRangePreset;
  /** ISO dates (yyyy-mm-dd), only used when preset is "custom". */
  from?: string | undefined;
  to?: string | undefined;
}

/** Development-only switch that previews a page's empty / error state (ignored in production builds). */
export type MockScenario = "default" | "empty" | "error";

/** Parses yyyy-mm-dd as a local date (`new Date("yyyy-mm-dd")` would be UTC midnight). */
export function parseIsoDate(value: string) {
  const [year = 1970, month = 1, day = 1] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}
