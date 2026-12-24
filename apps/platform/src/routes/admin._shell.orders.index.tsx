import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { OrdersListPage, type OrdersPageState } from "@/components/admin/orders/OrdersListPage";
import {
  ORDER_PAGE_SIZES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from "@/components/admin/orders/orderMeta";
import type { DatePreset, OrderStatus } from "@/components/admin/orders/orderTypes";
import type { ApiPaymentMethod } from "@/api/payments";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";

type PaymentFilter = Exclude<OrdersPageState["paymentStatus"], "all">;

export interface OrdersSearch {
  q?: string | undefined;
  status?: OrderStatus | undefined;
  payment?: PaymentFilter | undefined;
  /** Course database id. */
  course?: number | undefined;
  method?: ApiPaymentMethod | undefined;
  /** Affiliate id, or "none". */
  affiliate?: string | undefined;
  /** Sales agent id, or "none". */
  agent?: string | undefined;
  date?: Exclude<DatePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort?: "amount" | "id" | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Preview only: `?mock=empty` or `?mock=error` shows those states. */
  mock?: "empty" | "error" | undefined;
  /** ?create=true (from Quick Actions) opens the Create order dialog. */
  create?: boolean | undefined;
}

const DATES: Exclude<DatePreset, "all">[] = ["today", "7d", "30d", "month", "custom"];
const PAYMENTS: PaymentFilter[] = ["awaiting_verification", ...PAYMENT_STATUSES];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_SIZE = ORDER_PAGE_SIZES[0];
const positiveId = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
/** A numeric id or "none" (TanStack may hand numbers back already parsed). */
const idOrNone = (value: unknown) =>
  value === "none"
    ? "none"
    : positiveId(value) !== undefined
      ? String(positiveId(value))
      : undefined;

export const Route = createFileRoute("/admin/_shell/orders/")({
  head: () => ({
    meta: [
      { title: "Orders — TST Partner Admin" },
      {
        name: "description",
        content: "Track course purchases, payments, refunds and attribution.",
      },
    ],
  }),
  // Filters live in the URL so the sidebar can link to e.g. ?status=pending, and views can be shared.
  validateSearch: (search: RawSearch): OrdersSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const date = DATES.find((d) => d === search["date"]);
    const from =
      typeof search["from"] === "string" && ISO.test(search["from"]) ? search["from"] : undefined;
    const to =
      typeof search["to"] === "string" && ISO.test(search["to"]) ? search["to"] : undefined;
    const customOk = date !== "custom" || (from && to && from <= to);
    return {
      q: typeof search["q"] === "string" && search["q"].trim() ? search["q"] : undefined,
      status: ORDER_STATUSES.find((s) => s === search["status"]),
      payment: PAYMENTS.find((p) => p === search["payment"]),
      course: positiveId(search["course"]),
      method: PAYMENT_METHODS.find((m) => m === search["method"]),
      affiliate: idOrNone(search["affiliate"]),
      agent: idOrNone(search["agent"]),
      date: customOk ? date : undefined,
      from: customOk && date === "custom" ? from : undefined,
      to: customOk && date === "custom" ? to : undefined,
      sort: search["sort"] === "amount" || search["sort"] === "id" ? search["sort"] : undefined,
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (ORDER_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(search["mock"]),
      create:
        search["create"] === true || search["create"] === "true" || search["create"] === 1
          ? true
          : undefined,
    };
  },
  component: OrdersRoute,
});

const defaultDir = (sort: OrdersPageState["sort"]) => (sort === "id" ? "asc" : "desc");

function toState(search: OrdersSearch): OrdersPageState {
  const sort = search.sort ?? "date";
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    paymentStatus: search.payment ?? "all",
    courseId: search.course ? String(search.course) : "all",
    method: search.method ?? "all",
    affiliate: search.affiliate ?? "all",
    salesAgent: search.agent ?? "all",
    date: { preset: search.date ?? "all", from: search.from, to: search.to },
    sort,
    dir: search.dir ?? defaultDir(sort),
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: OrdersPageState, mock: OrdersSearch["mock"]): OrdersSearch {
  const date = state.date.preset === "all" ? undefined : state.date.preset;
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    payment: state.paymentStatus === "all" ? undefined : state.paymentStatus,
    course: state.courseId === "all" ? undefined : Number(state.courseId),
    method: state.method === "all" ? undefined : state.method,
    affiliate: state.affiliate === "all" ? undefined : state.affiliate,
    agent: state.salesAgent === "all" ? undefined : state.salesAgent,
    date,
    from: date === "custom" ? state.date.from : undefined,
    to: date === "custom" ? state.date.to : undefined,
    sort: state.sort === "date" ? undefined : state.sort,
    dir: state.dir === defaultDir(state.sort) ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function OrdersRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<OrdersPageState>) => {
      navigate({
        search: (prev) => {
          const current = toState(prev);
          const page = "page" in patch ? (patch.page ?? 1) : 1;
          return toSearch({ ...current, ...patch, page }, prev.mock);
        },
        replace: true,
      });
    },
    [navigate],
  );

  // Reset first clears everything but the status, so a sidebar view (e.g. Pending Orders)
  // stays on that view; when the status is the only filter left, Reset clears it too.
  const handleReset = useCallback(() => {
    navigate({
      search: (prev) => {
        const others =
          prev.q ||
          prev.payment ||
          prev.course ||
          prev.method ||
          prev.affiliate ||
          prev.agent ||
          prev.date;
        return { mock: prev.mock, size: prev.size, status: others ? prev.status : undefined };
      },
      replace: true,
    });
  }, [navigate]);

  const clearCreate = useCallback(() => {
    navigate({ search: (prev) => ({ ...prev, create: undefined }), replace: true });
  }, [navigate]);

  return (
    <OrdersListPage
      state={toState(search)}
      scenario={search.mock ?? "default"}
      onChange={handleChange}
      onReset={handleReset}
      createRequested={Boolean(search.create)}
      onCreateOpened={clearCreate}
    />
  );
}
