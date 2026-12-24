import type { StudentOrder } from "@/api/learner";
import type { LedgerTxn } from "@/api/transactions";
import type { PaymentRecordStatus } from "../studentMeta";

/** One row of the learner's Payments page — a payment or a refund from the Transactions API. */
export interface StudentPayment {
  /** PMT-… (payment) or RFD-… (refund). */
  id: string;
  kind: "payment" | "refund";
  orderId: string;
  course: string;
  code: string;
  cover: string;
  imageUrl: string | null;
  amount: number;
  /** Payment method (payments only — a refund goes back the same way). */
  method: string;
  status: PaymentRecordStatus;
  /** The source record's own status, e.g. "Partially refunded". */
  statusDetail: string;
  at: string;
}

/** Transactions API row → Payments page row (the course art comes from the learner's orders). */
export function toStudentPayment(t: LedgerTxn, orders: Map<string, StudentOrder>): StudentPayment {
  const refund = t.type === "refund";
  const [first = "", second = ""] = t.description.split(" · ");
  const order = orders.get(t.reference.label);
  const status: PaymentRecordStatus = refund
    ? "refunded"
    : t.sourceStatus === "refunded"
      ? "refunded"
      : t.sourceStatus === "pending"
        ? "pending"
        : t.sourceStatus === "failed" || t.sourceStatus === "cancelled"
          ? "failed"
          : "paid";
  return {
    id: t.id,
    kind: refund ? "refund" : "payment",
    orderId: t.reference.label,
    course: order?.course ?? (refund ? second : first) ?? "Course order",
    code: order?.code ?? "TST",
    cover: order?.cover ?? "blue",
    imageUrl: order?.imageUrl ?? null,
    amount: t.amount,
    method: refund ? "" : second,
    status,
    statusDetail: t.sourceStatusLabel,
    at: t.at,
  };
}
