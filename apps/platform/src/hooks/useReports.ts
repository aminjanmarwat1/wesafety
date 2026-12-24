import { useCallback } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  reportsApi,
  type ExportFormat,
  type ReportFilters,
  type ReportPage,
  type ReportType,
} from "@/api/reports";

/** Pages read reports only through these hooks, never the API directly. */

function view<T>(result: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error?: unknown;
  refetch: () => unknown;
}) {
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

const KEY = "reports";

export function useReportOptions() {
  return view(
    useQuery({
      queryKey: [KEY, "options"],
      queryFn: () => reportsApi.options(),
      staleTime: 5 * 60_000,
      retry: false,
    }),
  );
}

export function useReport(type: ReportType | null, filters: ReportFilters) {
  return view(
    useQuery({
      queryKey: [KEY, "report", type, filters],
      queryFn: () => reportsApi.report(type!, filters),
      enabled: type !== null,
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useReportsOverview(filters: ReportFilters, enabled: boolean) {
  return view(
    useQuery({
      queryKey: [KEY, "overview", filters],
      queryFn: () => reportsApi.overview(filters),
      enabled,
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

/**
 * One report table page, sorted and paginated on the server. The report's first page is used
 * until the user changes page, size or sort.
 */
export function useReportTable(
  type: ReportType,
  table: string,
  filters: ReportFilters,
  page: { page: number; pageSize: number; sort: string; dir: "asc" | "desc" },
  initial: ReportPage | undefined,
) {
  return view(
    useQuery({
      queryKey: [KEY, "table", type, table, filters, page],
      queryFn: () => reportsApi.table(type, table, filters, page),
      ...(initial ? { initialData: initial } : {}),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useRecentExports() {
  return view(
    useQuery({
      queryKey: [KEY, "exports"],
      queryFn: () => reportsApi.recentExports(),
      retry: false,
    }),
  );
}

/** Downloads a report or one table; the server logs it, so "Recent exports" refreshes after. */
export function useReportExport() {
  const queryClient = useQueryClient();
  return useCallback(
    async (
      target: { type: ReportType; table?: string | undefined },
      filters: ReportFilters,
      format: ExportFormat,
    ) => {
      const filename = target.table
        ? await reportsApi.exportTable(target.type, target.table, filters, format)
        : await reportsApi.exportReport(target.type, filters, format);
      await queryClient.invalidateQueries({ queryKey: [KEY, "exports"] });
      return filename;
    },
    [queryClient],
  );
}
