import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CustomersPage } from "@/components/sales-agent/customers/CustomersPage";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import { type CustomerStatus, type CustomerType, type CustomersQuery } from "@/api/sales";

interface CustomersSearch {
  q?: string | undefined;
  course?: string | undefined;
  status?: CustomerStatus | undefined;
  type?: CustomerType | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/customers/")({
  head: () => ({
    meta: [
      { title: "Customers — TST Sales Agent Portal" },
      {
        name: "description",
        content: "Manage customers generated through your sales activity.",
      },
    ],
  }),
  // Filters live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): CustomersSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    return {
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      course:
        typeof search["course"] === "string" && search["course"].trim()
          ? search["course"].trim().slice(0, 200)
          : undefined,
      status: (["active", "inactive"] as const).find((s) => s === search["status"]),
      type: (["new", "repeat"] as const).find((t) => t === search["type"]),
      ...parseDateRangeSearch(search),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
    };
  },
  component: CustomersRoute,
});

function toState(s: CustomersSearch): CustomersQuery {
  return {
    q: s.q ?? "",
    course: s.course ?? "all",
    status: s.status ?? "all",
    type: s.type ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function CustomersRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<CustomersQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          const custom = next.date.preset === "custom";
          return {
            q: next.q.trim() || undefined,
            course: next.course === "all" ? undefined : next.course,
            status: next.status === "all" ? undefined : next.status,
            type: next.type === "all" ? undefined : next.type,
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
  return <CustomersPage state={toState(search)} onChange={onChange} />;
}
