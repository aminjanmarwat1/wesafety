/**
 * Payments (/api/payments) — the ledger behind an order. Payments and refunds are separate
 * rows; refunds point at the payment they return. A payment is identified by its transaction
 * reference. Status changes go through these actions and the backend recalculates the order.
 */

import { http } from "./client";
import type { OrderDetail } from "./orders";

export type ApiPaymentMethod = "card" | "bank_transfer" | "jazzcash" | "easypaisa" | "cash";
export type ApiPaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "partially_refunded"
  | "cancelled";

export interface ApiPayment {
  id: string;
  type: "payment" | "refund";
  /** For refunds: the payment being returned. */
  parentId: string | null;
  method: ApiPaymentMethod;
  methodLabel: string;
  amount: number;
  refundedAmount: number;
  currency: string;
  status: ApiPaymentStatus;
  reason: string | null;
  notes: string;
  paidAt: string | null;
  refundedAt: string | null;
  createdAt: string;
  createdBy: string | null;
}

export interface RecordPaymentPayload {
  amount: number;
  method: ApiPaymentMethod;
  /** pending = awaiting verification (e.g. a bank deposit slip). Defaults to paid. */
  status?: "pending" | "paid" | "failed";
  /** Transaction / reference number. Never a card number. */
  reference?: string;
  /** YYYY-MM-DD */
  paidAt?: string;
  notes?: string;
}

const path = (id: string) => `/api/payments/${encodeURIComponent(id)}`;

export const paymentsApi = {
  /** Verify a pending payment. The order's payment status and status are recalculated. */
  confirm: (id: string, paidAt?: string) =>
    http.post<OrderDetail>(`${path(id)}/confirm`, paidAt ? { paidAt } : {}),

  /** Reject a pending payment (e.g. deposit not found). */
  fail: (id: string, reason: string) => http.post<OrderDetail>(`${path(id)}/fail`, { reason }),

  cancel: (id: string, reason: string) => http.post<OrderDetail>(`${path(id)}/cancel`, { reason }),

  /** Refund (part of) one payment. */
  refund: (id: string, amount: number, reason: string, note?: string) =>
    http.post<OrderDetail>(`${path(id)}/refund`, { amount, reason, ...(note ? { note } : {}) }),
};
