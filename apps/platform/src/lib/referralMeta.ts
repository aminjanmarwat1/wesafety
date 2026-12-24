/**
 * Shared labels for the real Affiliate / Referral data (portal, Admin and Super Admin pages).
 * Commission figures are real (commissions table); COMMISSION_PENDING remains only for wallet /
 * payout figures that belong to modules that aren't live yet.
 */
import type { ApiAffiliateStatus, PerformanceSeriesPoint } from "@/api/affiliates";
import type { ApiReferralStatus } from "@/api/referrals";

export const COMMISSION_PENDING = "Commission calculation pending";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const REFERRAL_STAGE: Record<ApiReferralStatus, { label: string; tone: Tone; description: string }> = {
  clicked: { label: "Clicked", tone: "neutral", description: "Visited through the link, not signed up yet" },
  registered: { label: "Registered", tone: "info", description: "Signed up — no order yet" },
  qualified: { label: "Qualified", tone: "warning", description: "Placed an order that isn't paid yet" },
  converted: { label: "Converted", tone: "success", description: "Paid an attributed order" },
  rejected: { label: "Rejected", tone: "danger", description: "Not counted (review or self-referral)" },
  expired: { label: "Expired", tone: "neutral", description: "The attribution window ended" },
};
export const REFERRAL_STAGES = Object.keys(REFERRAL_STAGE) as ApiReferralStatus[];

export const AFFILIATE_STATUS: Record<ApiAffiliateStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  suspended: { label: "Suspended", tone: "danger" },
  rejected: { label: "Rejected", tone: "danger" },
  inactive: { label: "Inactive", tone: "neutral" },
};
export const AFFILIATE_STATUSES = Object.keys(AFFILIATE_STATUS) as ApiAffiliateStatus[];

/** API series → the charts' point shape (commission = payable commission earned per bucket). */
export function toChartSeries(points: (Partial<PerformanceSeriesPoint> & { label: string; clicks: number; conversions: number; revenue: number; commission?: number })[]) {
  return points.map((p) => ({
    label: p.label,
    clicks: p.clicks,
    leads: p.leads ?? p.signups ?? 0,
    conversions: p.conversions,
    revenue: p.revenue,
    commission: p.commission ?? 0,
  }));
}

/** "Who signed up" for an anonymous referral row. */
export const visitorLabel = "Visitor (not signed up)";
