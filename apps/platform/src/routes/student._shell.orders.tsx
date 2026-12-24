import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { StudentOrdersPage } from "@/components/student/orders/StudentOrdersPage";
import { EMPTY_ORDER_FILTERS, type OrdersState } from "@/components/student/studentMeta";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import type { OrderStatus } from "@/api/learner";

const ORDER_STATUSES: readonly OrderStatus[] = ["paid", "pending", "refunded", "cancelled"];

interface OrdersSearch {
  q?: string | undefined;
  status?: OrderStatus | undefined;
  course?: string | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Order open in the details drawer. */
  order?: string | undefined;
}

const text = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined;

export const Route = createFileRoute("/student/_shell/orders")({
  head: () => ({
    meta: [
      { title: "My Orders — TST Learner Portal" },
      { name: "description", content: "View your course purchases and order history." },
    ],
  }),
  // Filters and the open order live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): OrdersSearch => {
    const order = search["order"];
    return {
      q: text(search["q"]),
      status: ORDER_STATUSES.find((s) => s === search["status"]),
      course: text(search["course"]),
      ...parseDateRangeSearch(search),
      order: typeof order === "string" && /^ORD-[A-Z0-9-]{1,20}$/i.test(order) ? order : undefined,
    };
  },
  component: OrdersRoute,
});

function toState(s: OrdersSearch): OrdersState {
  return {
    q: s.q ?? EMPTY_ORDER_FILTERS.q,
    status: s.status ?? "all",
    course: s.course ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
  };
}

function OrdersRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<OrdersState>) =>
      void navigate({
        search: (prev) => {
          const next = { ...toState(prev), ...patch };
          const custom = next.date.preset === "custom";
          return {
            order: prev.order,
            q: next.q.trim() || undefined,
            status: next.status === "all" ? undefined : next.status,
            course: next.course === "all" ? undefined : next.course,
            date: next.date.preset === "all" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, order: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <StudentOrdersPage
      state={toState(search)}
      selectedId={search.order ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
