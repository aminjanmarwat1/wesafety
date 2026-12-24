import type { PaymentMethod, PaymentStatus } from "@/api/sales";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "jazzcash", label: "JazzCash" },
  { value: "easypaisa", label: "Easypaisa" },
];

export const METHOD_LABEL = Object.fromEntries(
  PAYMENT_METHODS.map((m) => [m.value, m.label]),
) as Record<PaymentMethod, string>;

export const PAYMENT_STATUSES: PaymentStatus[] = ["paid", "partial", "pending", "refunded"];

/** Quick discount chips in the Create Order drawer. */
export const DISCOUNT_PRESETS = [0, 5, 10, 15];

export const orderDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
