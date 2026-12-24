import type {
  ActivitySource,
  ActivityType,
  EntryStatus,
  RedemptionStatus,
  RewardCategory,
  RewardStatus,
  TierName,
} from "@/api/loyalty";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const LOYALTY_PAGE_SIZES = [25, 50, 100] as const;

export const ACTIVITY_TYPE_META: Record<ActivityType, { label: string; tone: Tone }> = {
  earned: { label: "Earned", tone: "success" },
  redeemed: { label: "Redeemed", tone: "info" },
  adjusted: { label: "Adjusted", tone: "warning" },
  reversed: { label: "Reversed", tone: "neutral" },
  returned: { label: "Returned", tone: "info" },
  expired: { label: "Expired", tone: "danger" },
};

export const SOURCE_LABEL: Record<ActivitySource, string> = {
  purchase: "Course purchase",
  completion: "Course completion",
  welcome: "Welcome bonus",
  adjustment: "Admin adjustment",
  redemption: "Reward redemption",
  expiry: "Points expiry",
};

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  posted: "Posted",
};

export const REDEMPTION_STATUS_META: Record<
  RedemptionStatus,
  { label: string; tone: Tone; hint: string }
> = {
  pending: { label: "Pending", tone: "warning", hint: "Waiting for review" },
  approved: { label: "Approved", tone: "info", hint: "Being delivered" },
  completed: { label: "Completed", tone: "success", hint: "Reward issued" },
  rejected: { label: "Rejected", tone: "danger", hint: "Points returned" },
  cancelled: { label: "Cancelled", tone: "neutral", hint: "Cancelled by the member" },
};

export const REWARD_STATUS_META: Record<RewardStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  draft: { label: "Draft", tone: "neutral" },
  archived: { label: "Archived", tone: "neutral" },
};

export const CATEGORY_LABEL: Record<RewardCategory, string> = {
  discount: "Discount",
  exam: "Exam",
  materials: "Study materials",
  course: "Course access",
  session: "Session",
  merchandise: "Merchandise",
};

export const TIER_STYLE: Record<TierName, string> = {
  Bronze: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
  Silver: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  Gold: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  Platinum: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
};

export const ADJUST_REASONS = ["Goodwill", "Missing points", "Correction", "Promotion", "Other"];
export const REJECT_REDEMPTION_REASONS = [
  "Out of stock",
  "Account details couldn't be verified",
  "Suspected misuse of points",
  "Delivery address outside our area",
  "Requested by the member",
  "Other",
];

export const pts = (n: number, signed = false) =>
  `${signed ? (n > 0 ? "+" : n < 0 ? "−" : "") : ""}${Math.abs(n).toLocaleString("en-US")} pts`;

export const dateTime = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
