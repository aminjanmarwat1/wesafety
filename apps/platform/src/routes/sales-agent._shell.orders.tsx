import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PAYMENT_STATUSES } from "@/components/sales-agent/orders/orderMeta";
import { OrdersPage } from "@/components/sales-agent/orders/OrdersPage";
import type { RawSearch } from "@/lib/adminSearch";
import { DATE_RANGE_PRESETS, ISO_DAY, type DateRangePreset } from "@/lib/dateRange";
import { type OrdersQuery, type PaymentStatus } from "@/api/sales";

interface OrdersSearch {
  q?: string | undefined;
  course?: string | undefined;
  payment?: PaymentStatus | undefined;
  /** Defaults to the last 30 days, like the dashboard. */
  date?: Exclude<DateRangePreset, "30d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Order open in the details drawer. */
  order?: string | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/orders")({
  head: () => ({
    meta: [
      { title: "Orders — TST Sales Agent Portal" },
      { name: "description", content: "Track orders generated through your sales activity." },
    ],
  }),
  // Filters and the open order live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): OrdersSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const order = search["order"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    let date = DATE_RANGE_PRESETS.find(
      (p): p is Exclude<DateRangePreset, "30d"> => p === search["date"] && p !== "30d",
    );
    const custom = date === "custom" && from && to && from <= to;
    if (date === "custom" && !custom) date = undefined;
    return {
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      course:
        typeof search["course"] === "string" && search["course"].trim()
          ? search["course"].trim().slice(0, 200)
          : undefined,
      payment: PAYMENT_STATUSES.find((p) => p === search["payment"]),
      date,
      from: custom ? from : undefined,
      to: custom ? to : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      order: typeof order === "string" && /^ORD-\d+$/.test(order) ? order : undefined,
    };
  },
  component: OrdersRoute,
});

function toState(s: OrdersSearch): OrdersQuery {
  return {
    q: s.q ?? "",
    course: s.course ?? "all",
    payment: s.payment ?? "all",
    date: { preset: s.date ?? "30d", from: s.from, to: s.to },
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function OrdersRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<OrdersQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          const custom = next.date.preset === "custom";
          return {
            order: prev.order,
            q: next.q.trim() || undefined,
            course: next.course === "all" ? undefined : next.course,
            payment: next.payment === "all" ? undefined : next.payment,
            date: next.date.preset === "30d" ? undefined : next.date.preset,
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
      void navigate({ search: (prev) => ({ ...prev, order: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <OrdersPage
      state={toState(search)}
      selectedId={search.order ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
