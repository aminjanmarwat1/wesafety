import { Link } from "@tanstack/react-router";
import type { ApiCommissionStatus } from "@/api/commissions";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { STATUS_META } from "./commissionMeta";

export function CommissionStatusBadge({ status }: { status: ApiCommissionStatus }) {
  return <ToneBadge tone={STATUS_META[status].tone} label={STATUS_META[status].label} />;
}

/** Commissions are affiliate-only for now (sales-agent commissions arrive with the Sales module). */
export function TypeBadge() {
  return (
    <span className="inline-flex whitespace-nowrap rounded bg-violet-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-violet-700 dark:bg-violet-950 dark:text-violet-300">
      Affiliate
    </span>
  );
}

export function RecipientLink({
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
