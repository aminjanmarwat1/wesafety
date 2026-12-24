import type { ApiPaymentMethod, ApiPaymentStatus } from "@/api/payments";
import { downloadCsv, formatDay } from "../students/studentMeta";
import type { Order, OrderStatus, PaymentStatus } from "./orderTypes";

export const ORDER_PAGE_SIZES = [10, 25, 50] as const;

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; className: string; dot: string }> = {
  pending: {
    label: "Pending",
    className: "bg-warning-soft text-warning-foreground border-warning/25",
    dot: "bg-warning",
  },
  confirmed: {
    label: "Paid",
    className: "bg-success-soft text-success border-success/20",
    dot: "bg-success",
  },
  completed: {
    label: "Completed",
    className: "bg-success-soft text-success border-success/20",
    dot: "bg-success",
  },
  refunded: {
    label: "Refunded",
    className: "bg-destructive-soft text-destructive border-destructive/20",
    dot: "bg-destructive",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-muted text-muted-foreground border-border",
    dot: "bg-muted-foreground",
  },
};

export const ORDER_STATUSES = Object.keys(ORDER_STATUS_META) as OrderStatus[];

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: "Unpaid",
  partially_paid: "Partially paid",
  paid: "Paid in full",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};
export const PAYMENT_STATUSES = Object.keys(PAYMENT_STATUS_LABEL) as PaymentStatus[];

export const PAYMENT_ROW_STATUS: Record<ApiPaymentStatus, { label: string; className: string }> = {
  pending: { label: "Awaiting verification", className: "bg-warning-soft text-warning-foreground" },
  paid: { label: "Paid", className: "bg-success-soft text-success" },
  failed: { label: "Rejected", className: "bg-destructive-soft text-destructive" },
  refunded: { label: "Refunded", className: "bg-destructive-soft text-destructive" },
  partially_refunded: { label: "Partly refunded", className: "bg-info-soft text-info" },
  cancelled: { label: "Cancelled", className: "bg-muted text-muted-foreground" },
};

export const METHOD_LABEL: Record<ApiPaymentMethod, string> = {
  card: "Card",
  bank_transfer: "Bank transfer",
  jazzcash: "JazzCash",
  easypaisa: "Easypaisa",
  cash: "Cash",
};
export const PAYMENT_METHODS = Object.keys(METHOD_LABEL) as ApiPaymentMethod[];

export const REFUND_REASONS = [
  "Requested by student",
  "Duplicate payment",
  "Schedule clash",
  "Course cancelled or rescheduled",
  "Service issue",
  "Other",
];

export const CANCEL_REASONS = [
  "Payment not received",
  "Requested by student",
  "Duplicate order",
  "Created by mistake",
  "Other",
];

export const REJECT_REASONS = [
  "Deposit not found on the bank statement",
  "Amount doesn't match",
  "Unreadable or invalid proof",
  "Duplicate submission",
  "Other",
];

/** Which actions the lifecycle allows (the API enforces the same rules). */
export const canRefund = (o: Pick<Order, "status" | "refundable">) =>
  (o.status === "pending" || o.status === "confirmed" || o.status === "completed") && o.refundable > 0;
export const canCancel = (o: Pick<Order, "status" | "amountPaid" | "amountRefunded">) =>
  (o.status === "pending" || o.status === "confirmed") && o.amountPaid - o.amountRefunded <= 0;
export const canComplete = (o: Pick<Order, "status">) => o.status === "confirmed";
export const canRecordPayment = (o: Pick<Order, "status" | "amountDue" | "pendingAmount">) =>
  (o.status === "pending" || o.status === "confirmed") && o.amountDue - o.pendingAmount > 0;

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function exportOrdersCsv(orders: Order[], filename: string) {
  downloadCsv(
    filename,
    [
      "Order ID",
      "Date",
      "Student ID",
      "Student",
      "Email",
      "Course",
      "Items",
      "Subtotal",
      "Discount",
      "Tax",
      "Total",
      "Paid",
      "Refunded",
      "Method",
      "Status",
      "Payment status",
      "Source",
      "Affiliate",
      "Sales agent",
      "Transaction",
    ],
    orders.map((o) => [
      o.id,
      formatDay(o.placedAt),
      o.studentId,
      o.studentName,
      o.studentEmail,
      o.courseTitle ?? "",
      o.itemCount,
      o.subtotal,
      o.discount,
      o.tax,
      o.total,
      o.amountPaid,
      o.amountRefunded,
      o.paymentMethodLabel ?? "",
      ORDER_STATUS_META[o.status].label,
      PAYMENT_STATUS_LABEL[o.paymentStatus],
      o.sourceLabel,
      o.affiliate?.name ?? "",
      o.salesAgent?.name ?? "",
      o.transactionRef ?? "",
    ]),
  );
}
