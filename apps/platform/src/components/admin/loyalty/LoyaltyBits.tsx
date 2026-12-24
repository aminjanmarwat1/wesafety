import { Link } from "@tanstack/react-router";
import { BadgePercent, BookOpen, ClipboardCheck, GraduationCap, Shirt, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  ActivityType,
  RedemptionStatus,
  RewardCategory,
  RewardStatus,
  TierName,
} from "@/api/loyalty";
import { ToneBadge } from "../affiliates/AffiliateBits";
import {
  ACTIVITY_TYPE_META,
  REDEMPTION_STATUS_META,
  REWARD_STATUS_META,
  TIER_STYLE,
} from "./loyaltyMeta";

export function TierBadge({ tier, className }: { tier: TierName; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
        TIER_STYLE[tier],
        className,
      )}
    >
      {tier}
    </span>
  );
}

export function ActivityTypeBadge({ type }: { type: ActivityType }) {
  return <ToneBadge {...ACTIVITY_TYPE_META[type]} />;
}

export function RedemptionStatusBadge({ status }: { status: RedemptionStatus }) {
  return <ToneBadge {...REDEMPTION_STATUS_META[status]} />;
}

export function RewardStatusBadge({ status }: { status: RewardStatus }) {
  return <ToneBadge {...REWARD_STATUS_META[status]} />;
}

const CATEGORY_ICON: Record<RewardCategory, typeof BookOpen> = {
  discount: BadgePercent,
  exam: ClipboardCheck,
  materials: BookOpen,
  course: GraduationCap,
  session: Video,
  merchandise: Shirt,
};

export function RewardIcon({
  category,
  size = "sm",
}: {
  category: RewardCategory | null;
  size?: "sm" | "lg";
}) {
  const Icon = CATEGORY_ICON[category ?? "discount"];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
        size === "lg" ? "size-11" : "size-8",
      )}
    >
      <Icon className={size === "lg" ? "size-5" : "size-4"} />
    </span>
  );
}

/** Member name linking to their student profile's Loyalty tab. */
export function MemberLink({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <Link
      to="/admin/students/$id"
      params={{ id }}
      search={{ tab: "loyalty" }}
      className={cn(
        "truncate rounded-sm outline-none hover:text-primary hover:underline focus-visible:underline",
        className,
      )}
    >
      {name}
    </Link>
  );
}

export function PointsText({
  points,
  muted,
  className,
}: {
  points: number;
  muted?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "tabular whitespace-nowrap font-semibold",
        muted
          ? "text-muted-foreground line-through"
          : points > 0
            ? "text-success"
            : "text-foreground",
        className,
      )}
    >
      {points > 0 ? "+" : points < 0 ? "−" : ""}
      {Math.abs(points).toLocaleString("en-US")} pts
    </span>
  );
}
