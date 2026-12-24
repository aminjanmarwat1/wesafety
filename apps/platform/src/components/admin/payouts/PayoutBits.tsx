import { Link } from "@tanstack/react-router";
import { Landmark, Smartphone } from "lucide-react";
import type { PayoutMethod, PayoutStatus } from "@/api/payouts";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { PAYOUT_STATUS_META } from "./payoutMeta";

export function PayoutStatusBadge({ status }: { status: PayoutStatus }) {
  return <ToneBadge {...PAYOUT_STATUS_META[status]} />;
}

const METHOD_ICON: Record<PayoutMethod, typeof Landmark> = {
  bank_transfer: Landmark,
  jazzcash: Smartphone,
  easypaisa: Smartphone,
};

export function MethodIcon({ method, className }: { method: PayoutMethod; className?: string }) {
  const Icon = METHOD_ICON[method] ?? Landmark;
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary",
        className,
      )}
      aria-hidden="true"
    >
      <Icon className="size-4" />
    </span>
  );
}

/** Links an affiliate to its Admin profile (Super Admin pages link to their own screens). */
export function AffiliateLink({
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
      to="/admin/affiliates/$id"
      params={{ id }}
      className={cn(
        "truncate outline-none hover:text-primary hover:underline focus-visible:underline",
        className,
      )}
    >
      {name}
    </Link>
  );
}
