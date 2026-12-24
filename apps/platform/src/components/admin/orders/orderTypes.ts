/**
 * View types for the Admin Orders pages. Rows come straight from the Core PHP API
 * (`src/api/orders.ts`); this file adds the list-page query shape.
 */
import type {
  ApiOrder,
  ApiOrderPaymentStatus,
  ApiOrderStatus,
  OrderStats,
} from "@/api/orders";
import type { ApiPaymentMethod } from "@/api/payments";

export type Order = ApiOrder;
export type OrderStatus = ApiOrderStatus;
export type PaymentStatus = ApiOrderPaymentStatus;
export type DatePreset = "all" | "today" | "7d" | "30d" | "month" | "custom";

export interface OrderListQuery {
  search: string;
  status: OrderStatus | "all";
  paymentStatus: PaymentStatus | "awaiting_verification" | "all";
  /** Course database id, as a string. */
  courseId: string | "all";
  method: ApiPaymentMethod | "all";
  /** Affiliate id, or "none". */
  affiliate: string | "all" | "none";
  /** Sales agent (user) id, or "none". */
  salesAgent: string | "all" | "none";
  date: { preset: DatePreset; from?: string | undefined; to?: string | undefined };
  sort: "date" | "amount" | "id";
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface OrderListResult {
  items: Order[];
  total: number;
  page: number;
  pageCount: number;
  stats: OrderStats;
}
