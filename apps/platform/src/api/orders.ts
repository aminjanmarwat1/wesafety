/**
 * Orders (/api/orders). The backend owns every amount: item prices are snapshotted from the
 * course when the order is created, totals and payment status are recalculated from the
 * payments ledger, and statuses change only through the actions below.
 * Lifecycle: pending → confirmed (fully paid) → completed; pending → cancelled (nothing paid);
 * confirmed/completed → refunded (fully refunded).
 */

import { http } from "./client";
import type { ApiPayment, ApiPaymentMethod, RecordPaymentPayload } from "./payments";
import type { ApiCourseStatus } from "./courses";

export type ApiOrderStatus = "pending" | "confirmed" | "completed" | "cancelled" | "refunded";
export type ApiOrderPaymentStatus =
  | "unpaid"
  | "partially_paid"
  | "paid"
  | "partially_refunded"
  | "refunded";
export type ApiOrderSource = "direct" | "online" | "admin" | "sales" | "affiliate" | "referral";

export interface ApiOrder {
  id: string;
  uuid: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  status: ApiOrderStatus;
  paymentStatus: ApiOrderPaymentStatus;
  paymentMethod: ApiPaymentMethod | null;
  paymentMethodLabel: string | null;
  source: ApiOrderSource;
  sourceLabel: string;
  currency: string;
  subtotal: number;
  discount: number;
  couponCode: string | null;
  tax: number;
  total: number;
  amountPaid: number;
  amountRefunded: number;
  amountDue: number;
  refundable: number;
  /** Payments recorded but not yet verified. */
  pendingAmount: number;
  itemCount: number;
  /** The first item's course (most orders have one). */
  courseId: number | null;
  courseCode: string | null;
  courseTitle: string | null;
  transactionRef: string | null;
  /** The oldest payment awaiting verification (id = transaction reference). */
  pendingPayment: { id: string; amount: number } | null;
  /** Set by the server from the learner's referral; never chosen on the order. */
  affiliate: { id: number; name: string; code: string } | null;
  /** REF-000123 — the referral this order is attributed to. */
  referralId: string | null;
  attributedAt: string | null;
  salesAgent: { id: number; name: string } | null;
  notes: string;
  cancelReason: string | null;
  /** Reason on the most recent refund, if any. */
  refundReason: string | null;
  placedAt: string;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  refundedAt: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderStats {
  total: number;
  pending: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  refunded: number;
  partiallyRefunded: number;
  paid: number;
  awaitingVerification: number;
  /** Pending orders with part of the total paid. */
  partiallyPaid: number;
  /** Payments rejected or failed (the orders stay open). */
  failedPayments: number;
  revenue: number;
  refundedAmount: number;
  pendingAmount: number;
  cancelledAmount: number;
  settledAmount: number;
}

export interface OrderList {
  items: ApiOrder[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: OrderStats;
}

export type OrderSort = "date" | "amount" | "number" | "student" | "status" | "paid";

export interface OrderListParams {
  search?: string | undefined;
  status?: ApiOrderStatus | undefined;
  payment_status?: ApiOrderPaymentStatus | "awaiting_verification" | "refunded_any" | undefined;
  student_id?: string | undefined;
  course_id?: string | undefined;
  payment_method?: ApiPaymentMethod | undefined;
  source?: ApiOrderSource | undefined;
  affiliate?: string | undefined;
  sales_agent?: string | undefined;
  date_from?: string | undefined;
  date_to?: string | undefined;
  sort?: OrderSort | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface ApiOrderItem {
  id: number;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  courseStatus: ApiCourseStatus;
  listPrice: number | null;
  /** The price actually charged (snapshot), never the current course price. */
  unitPrice: number;
  priceOverridden: boolean;
  quantity: number;
  discount: number;
  tax: number;
  total: number;
  enrollment: { id: string; status: string; enrolledAt: string | null } | null;
}

export interface OrderEvent {
  id: string;
  kind: "created" | "payment" | "paid" | "failed" | "enrollment" | "refund" | "cancel" | "note";
  text: string;
  actor: string;
  at: string;
}

export interface OrderDetail {
  order: ApiOrder;
  customer: { id: string; name: string; email: string; phone: string; status: string };
  items: ApiOrderItem[];
  /** Empty unless the user may view payments (see paymentsVisible). */
  payments: ApiPayment[];
  paymentsVisible: boolean;
  events: OrderEvent[];
}

export interface OrderOptions {
  courses: { id: number; code: string; title: string; status: ApiCourseStatus; price: number; effectivePrice: number }[];
  affiliates: { id: number; name: string; code: string; status: string }[];
  salesAgents: { id: number; name: string }[];
  methods: { id: ApiPaymentMethod; label: string }[];
  sources: { id: ApiOrderSource; label: string }[];
  statuses: ApiOrderStatus[];
  paymentStatuses: ApiOrderPaymentStatus[];
  taxRate: number;
  adminRefundLimit: number;
  canOverridePrice: boolean;
}

export interface StudentOption {
  id: string;
  name: string;
  email: string;
  status: string;
  /** The learner's live affiliate referral — new orders are attributed to it automatically. */
  attribution: { referralId: string; affiliate: { id: string; name: string; code: string } } | null;
}

export interface OrderItemInput {
  courseId: number;
  quantity?: number;
  /** Only honoured for users with orders.override_price. */
  unitPrice?: number;
  discount?: number;
}

export interface CreateOrderPayload {
  studentId: string;
  items: OrderItemInput[];
  paymentMethod?: ApiPaymentMethod;
  /** "affiliate" is set by the server when the learner has a live affiliate referral. */
  source?: ApiOrderSource;
  couponCode?: string;
  notes?: string;
  /** YYYY-MM-DD, defaults to now. */
  placedAt?: string;
  /** Optional first payment recorded with the order. */
  payment?: RecordPaymentPayload;
}

export interface UpdateOrderPayload {
  paymentMethod?: ApiPaymentMethod | null;
  /** Locked once the order is attributed to a referral. */
  source?: ApiOrderSource;
  couponCode?: string;
  notes?: string;
  /** Only while pending with no payments recorded. */
  items?: OrderItemInput[];
}

export interface RefundPayload {
  amount: number;
  reason: string;
  note?: string;
  /** Refund one payment (transaction reference); otherwise the newest payments first. */
  paymentId?: string;
  /** Cancel the linked enrollments once the order is fully refunded. */
  cancelEnrollments?: boolean;
}

const path = (id: string) => `/api/orders/${encodeURIComponent(id)}`;

export const ordersApi = {
  list: (params: OrderListParams = {}) => {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query[key] = String(value);
    }
    return http.get<OrderList>("/api/orders", query);
  },

  get: (id: string) => http.get<OrderDetail>(path(id)),

  options: () => http.get<OrderOptions>("/api/orders/options"),

  /** Up to 20 students matching the name, email or learner number, with any live affiliate attribution. */
  studentOptions: (q: string) =>
    http.get<StudentOption[]>(
      "/api/orders/student-options",
      q ? { q } : undefined,
    ),

  create: (body: CreateOrderPayload) => http.post<OrderDetail>("/api/orders", body),

  update: (id: string, body: UpdateOrderPayload) => http.put<OrderDetail>(path(id), body),

  /** Only while nothing has been paid; pending payments are cancelled too. */
  cancel: (id: string, reason: string) => http.post<OrderDetail>(`${path(id)}/cancel`, { reason }),

  /** Confirmed (fully paid) → completed. */
  complete: (id: string) => http.post<OrderDetail>(`${path(id)}/complete`),

  refund: (id: string, body: RefundPayload) => http.post<OrderDetail>(`${path(id)}/refund`, body),

  /** Records a payment: pending (awaiting verification), paid or failed. */
  addPayment: (id: string, body: RecordPaymentPayload) =>
    http.post<OrderDetail>(`${path(id)}/payments`, body),

  /** Enrolls the student for one paid item through the Enrollment module (links, never duplicates). */
  enrollItem: (id: string, itemId: number) =>
    http.post<OrderDetail>(`${path(id)}/items/${itemId}/enroll`),
};
