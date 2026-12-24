import { useCallback, useEffect, useMemo } from "react";
import type { SalesCourse } from "@/api/sales";
import { useSalesMeta, useSalesSettings } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { DEFAULT_SETTINGS } from "@/services/salesAgentPortalApi";

const NO_COURSES: SalesCourse[] = [];

/** The active courses (from the API) in the order chosen in Settings → Sales preferences. */
export function useSalesCourses() {
  const meta = useSalesMeta();
  const q = useSalesSettings();
  const view = q.data?.sales.courseView ?? DEFAULT_SETTINGS.sales.courseView;
  const courses = meta.data?.courses ?? NO_COURSES;
  return useMemo(() => {
    const list = [...courses];
    // The catalogue has no popularity figure, so "popular" lists courses by name too.
    if (view === "name" || view === "popular") list.sort((a, b) => a.title.localeCompare(b.title));
    else list.sort((a, b) => a.price - b.price);
    return list;
  }, [courses, view]);
}

/** Course options for every course picker. */
export function useCourseOptions(withPrice = true) {
  const list = useSalesCourses();
  return useMemo(
    () =>
      list.map((c) => ({
        value: c.title,
        label: withPrice ? `${c.title} · ${formatCurrency(c.price)}` : c.title,
      })),
    [list, withPrice],
  );
}

/** A course's current price by title (0 while the catalogue loads or for an unknown title). */
export function useCoursePrice() {
  const list = useSalesCourses();
  return useCallback((title: string) => list.find((c) => c.title === title)?.price ?? 0, [list]);
}

/** The agent's commission %, pending days and other limits from the API. */
export function useSalesTerms() {
  const meta = useSalesMeta();
  return {
    rate: meta.data?.commissionRate ?? 0,
    pendingDays: meta.data?.pendingDays ?? 7,
    refundWindowDays: meta.data?.refundWindowDays ?? 5,
    minimumPayout: meta.data?.minimumPayout ?? 0,
    canDiscount: meta.data?.canDiscount ?? false,
    batches: meta.data?.batches ?? [],
    loading: meta.loading,
    error: meta.error,
    refetch: meta.refetch,
  };
}

/** The default priority for new leads (Settings → Sales preferences). */
export function useDefaultLeadPriority() {
  const q = useSalesSettings();
  return q.data?.sales.leadPriority ?? DEFAULT_SETTINGS.sales.leadPriority;
}

/**
 * Applies Settings → Display while the Sales Agent portal is open, and undoes it on the
 * way out (so the sign-in page keeps the defaults). Classes go on <html> so dialogs,
 * menus and toasts (portalled to <body>) follow.
 */
export function useSalesDisplayPreferences() {
  const q = useSalesSettings();
  const theme = q.data?.display.theme ?? DEFAULT_SETTINGS.display.theme;
  const density = q.data?.display.density ?? DEFAULT_SETTINGS.display.density;

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      root.classList.toggle("dark", theme === "dark" || (theme === "system" && media.matches));
    apply();
    if (theme === "system") media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      root.classList.remove("dark");
    };
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("table-compact", density === "compact");
    return () => root.classList.remove("table-compact");
  }, [density]);

  return { compact: q.data?.display.compact ?? DEFAULT_SETTINGS.display.compact };
}
