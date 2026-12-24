import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CommissionsPage } from "@/components/sales-agent/commissions/CommissionsPage";
import { COMMISSION_STATUSES } from "@/components/sales-agent/dashboard/salesMeta";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import type { CommissionStatus, CommissionsQuery } from "@/api/sales";

interface CommissionsSearch {
  q?: string | undefined;
  status?: CommissionStatus | undefined;
  stage?: "refund_window" | "validation" | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Commission open in the details drawer. */
  commission?: string | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/commissions")({
  head: () => ({
    meta: [
      { title: "Commissions — TST Sales Agent Portal" },
      { name: "description", content: "Track your sales commissions and earnings." },
    ],
  }),
  // Filters and the open commission live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): CommissionsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const commission = search["commission"];
    const status = COMMISSION_STATUSES.find((s) => s === search["status"]);
    const stage = (["refund_window", "validation"] as const).find((s) => s === search["stage"]);
    return {
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      status,
      // A pending sub-step only makes sense with the Pending status.
      stage: status === "pending" ? stage : undefined,
      ...parseDateRangeSearch(search),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      commission:
        typeof commission === "string" && /^COM-\d+$/.test(commission) ? commission : undefined,
    };
  },
  component: CommissionsRoute,
});

function toState(s: CommissionsSearch): CommissionsQuery {
  return {
    q: s.q ?? "",
    status: s.status ?? "all",
    stage: s.stage ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function CommissionsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<CommissionsQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          const custom = next.date.preset === "custom";
          return {
            commission: prev.commission,
            q: next.q.trim() || undefined,
            status: next.status === "all" ? undefined : next.status,
            stage: next.status === "pending" && next.stage !== "all" ? next.stage : undefined,
            date: next.date.preset === "all" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
            page: next.page > 1 ? next.page : undefined,
            size: next.pageSize === 50 || next.pageSize === 100 ? next.pageSize : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({
        search: (prev) => ({ ...prev, commission: id ?? undefined }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <CommissionsPage
      state={toState(search)}
      selectedId={search.commission ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
