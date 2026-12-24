import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  ordersApi,
  type CreateOrderPayload,
  type OrderListParams,
  type RefundPayload,
  type UpdateOrderPayload,
} from "@/api/orders";
import { paymentsApi, type RecordPaymentPayload } from "@/api/payments";
import type { OrderListQuery, OrderListResult } from "@/components/admin/orders/orderTypes";
import type { MockScenario } from "@/services/adminDashboardApi";

/** Pages read and change orders only through these hooks (Core PHP API via src/api/orders.ts). */

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Date preset → date_from / date_to for the API. */
export function dateParams(
  date: OrderListQuery["date"],
): Pick<OrderListParams, "date_from" | "date_to"> {
  const today = new Date();
  const back = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - days);
    return ymd(d);
  };
  switch (date.preset) {
    case "today":
      return { date_from: ymd(today), date_to: ymd(today) };
    case "7d":
      return { date_from: back(6), date_to: ymd(today) };
    case "30d":
      return { date_from: back(29), date_to: ymd(today) };
    case "month":
      return {
        date_from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)),
        date_to: ymd(today),
      };
    case "custom":
      return date.from && date.to ? { date_from: date.from, date_to: date.to } : {};
    default:
      return {};
  }
}

export function toListParams(query: Omit<OrderListQuery, "page" | "pageSize">): OrderListParams {
  return {
    search: query.search.trim() || undefined,
    status: query.status === "all" ? undefined : query.status,
    payment_status: query.paymentStatus === "all" ? undefined : query.paymentStatus,
    course_id: query.courseId === "all" ? undefined : query.courseId,
    payment_method: query.method === "all" ? undefined : query.method,
    affiliate: query.affiliate === "all" ? undefined : query.affiliate,
    sales_agent: query.salesAgent === "all" ? undefined : query.salesAgent,
    ...dateParams(query.date),
    sort: query.sort === "id" ? "number" : query.sort,
    direction: query.dir,
  };
}

export function useOrdersList(query: OrderListQuery, scenario: MockScenario = "default") {
  const result = useQuery({
    queryKey: ["admin-orders", "list", query, scenario],
    queryFn: async (): Promise<OrderListResult> => {
      // `?mock=error|empty` still previews those states without touching the data.
      if (scenario === "error") throw new Error("Preview of the error state.");
      const list = await ordersApi.list({
        ...toListParams(query),
        page: query.page,
        per_page: query.pageSize,
      });
      return {
        items: scenario === "empty" ? [] : list.items,
        total: scenario === "empty" ? 0 : list.pagination.total,
        page: list.pagination.page,
        pageCount: list.pagination.totalPages,
        stats: list.stats,
      };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

/** One server-side page of orders (Super Admin tables); the API response as-is. */
export function useOrdersPage(params: OrderListParams) {
  const result = useQuery({
    queryKey: ["orders", "list", params],
    queryFn: () => ordersApi.list(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

/** Every order matching the filters, fetched page by page (100 per request) for CSV export. */
export async function fetchAllOrders(params: OrderListParams) {
  const first = await ordersApi.list({ ...params, page: 1, per_page: 100 });
  const items = [...first.items];
  for (let page = 2; page <= Math.min(first.pagination.totalPages, 50); page++) {
    items.push(...(await ordersApi.list({ ...params, page, per_page: 100 })).items);
  }
  return items;
}

/** One order with items, payments and timeline; `null` id = nothing loaded (e.g. a closed dialog). */
export function useOrder(id: string | null) {
  const result = useQuery({
    queryKey: ["admin-orders", "detail", id],
    queryFn: async () => {
      try {
        return await ordersApi.get(id!);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    enabled: id !== null,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending && id !== null,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useOrderOptions(enabled = true) {
  const result = useQuery({
    queryKey: ["admin-orders", "options"],
    queryFn: ordersApi.options,
    staleTime: 60_000,
    enabled,
  });
  return { data: result.data, loading: result.isPending && enabled, error: result.isError };
}

/**
 * Every order / payment change. The backend recalculates the money and statuses; afterwards
 * Orders (both portals), Enrollments, Students and Courses caches are refreshed.
 */
export function useOrderMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await Promise.all(
        [
          "admin-orders",
          "orders",
          "admin-enrollments",
          "enrollments",
          "admin-students",
          "students",
          "admin-courses",
          "courses",
          "commissions",
          "wallets",
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key], refetchType: "all" })),
      );
      return result;
    }
    return {
      create: (body: CreateOrderPayload) => run(ordersApi.create(body)),
      update: (id: string, body: UpdateOrderPayload) => run(ordersApi.update(id, body)),
      cancel: (id: string, reason: string) => run(ordersApi.cancel(id, reason)),
      complete: (id: string) => run(ordersApi.complete(id)),
      refund: (id: string, body: RefundPayload) => run(ordersApi.refund(id, body)),
      addPayment: (id: string, body: RecordPaymentPayload) => run(ordersApi.addPayment(id, body)),
      confirmPayment: (paymentId: string) => run(paymentsApi.confirm(paymentId)),
      failPayment: (paymentId: string, reason: string) => run(paymentsApi.fail(paymentId, reason)),
      cancelPayment: (paymentId: string, reason: string) =>
        run(paymentsApi.cancel(paymentId, reason)),
      enrollItem: (id: string, itemId: number) => run(ordersApi.enrollItem(id, itemId)),
    };
  }, [queryClient]);
}

/** The first field error of an API 422 (e.g. "The most that can be paid is …"), else the message. */
export function orderErrorMessage(e: unknown, fallback: string) {
  if (e instanceof ApiError && e.errors) {
    const first = Object.values(e.errors)[0];
    if (first) return first;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}
