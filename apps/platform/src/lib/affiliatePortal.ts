/** Shared types and small helpers for the Affiliate portal pages (data comes from `src/api/*`). */

export type AffiliateRangePreset = "today" | "7d" | "30d" | "month" | "3m" | "year" | "custom";

export interface AffiliateRange {
  preset: AffiliateRangePreset;
  /** YYYY-MM-DD, custom only. */
  from?: string | undefined;
  to?: string | undefined;
}

export interface Totals {
  clicks: number;
  leads: number;
  conversions: number;
  revenue: number;
  commission: number;
}

export interface SeriesPoint extends Totals {
  label: string;
}

export type LinkStatus = "active" | "disabled";
export type ReferralStatus = "pending" | "converted" | "rejected";

export type TransactionType = "commission" | "payout" | "reward" | "adjustment" | "refund";
export type TransactionStatus = "completed" | "pending" | "processing" | "rejected";

export interface AffiliateTransaction {
  id: string;
  type: TransactionType;
  description: string;
  /** Positive = money in, negative = money out. */
  amount: number;
  /** Wallet balance after this entry; null while a commission is still in validation. */
  balance: number | null;
  status: TransactionStatus;
  date: string;
  /** Commission or payout this entry belongs to. */
  ref: string | null;
}

/** A validation error a settings form can pin to one field. */
export class AffiliateFieldError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

/** Local calendar day as YYYY-MM-DD. */
export const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const parseIsoDay = (iso: string) => {
  const [y = 1970, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};
