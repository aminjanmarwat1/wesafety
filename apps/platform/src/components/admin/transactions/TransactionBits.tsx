import { useContext, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Banknote,
  Coins,
  CreditCard,
  MinusCircle,
  PlusCircle,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  LedgerDirection,
  LedgerRef,
  LedgerStatus,
  LedgerType,
  LedgerUserRole,
} from "@/api/transactions";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { LedgerPortalContext } from "./ledgerPortal";
import { ROLE_LABEL, STATUS_META, TYPE_META } from "./transactionMeta";

const TYPE_ICON: Record<LedgerType, typeof Coins> = {
  course_payment: CreditCard,
  commission: Coins,
  payout: Banknote,
  wallet_credit: PlusCircle,
  wallet_debit: MinusCircle,
  loyalty_reward: Award,
  adjustment: SlidersHorizontal,
  refund: Undo2,
};

const TYPE_TINT: Record<LedgerType, string> = {
  course_payment: "bg-primary-soft text-primary",
  commission: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  payout: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  wallet_credit: "bg-success-soft text-success",
  wallet_debit: "bg-warning-soft text-warning-foreground",
  loyalty_reward: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  adjustment: "bg-muted text-foreground",
  refund: "bg-destructive/10 text-destructive",
};

export function TypeIcon({ type, size = "sm" }: { type: LedgerType; size?: "sm" | "lg" }) {
  const Icon = TYPE_ICON[type];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-lg",
        size === "lg" ? "size-11" : "size-8",
        TYPE_TINT[type],
      )}
    >
      <Icon className={size === "lg" ? "size-5" : "size-4"} />
    </span>
  );
}

export function TypeBadge({ type }: { type: LedgerType }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <TypeIcon type={type} />
      <span className="text-sm">{TYPE_META[type].label}</span>
    </span>
  );
}

export function LedgerStatusBadge({ status }: { status: LedgerStatus }) {
  return <ToneBadge {...STATUS_META[status]} />;
}

/** The status badge plus the source record's own status when it says more (e.g. "Partially refunded"). */
export function LedgerStatusCell({
  status,
  sourceLabel,
}: {
  status: LedgerStatus;
  sourceLabel: string;
}) {
  const extra = sourceLabel && sourceLabel !== STATUS_META[status].label ? sourceLabel : null;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <LedgerStatusBadge status={status} />
      {extra ? <span className="text-[11px] text-muted-foreground">{extra}</span> : null}
    </span>
  );
}

export function DirectionBadge({ direction }: { direction: LedgerDirection }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        direction === "credit" ? "bg-success-soft text-success" : "bg-muted text-foreground",
      )}
    >
      {direction === "credit" ? (
        <ArrowDownLeft className="size-3" />
      ) : (
        <ArrowUpRight className="size-3" />
      )}
      {direction === "credit" ? "Credit" : "Debit"}
    </span>
  );
}

export function RoleTag({ role }: { role: LedgerUserRole }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
        role === "student"
          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
          : role === "affiliate"
            ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
            : "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  );
}

const linkClass =
  "outline-none hover:text-primary hover:underline focus-visible:underline focus-visible:ring-1 focus-visible:ring-ring rounded-sm";

/** Links a ledger reference to its record (Admin detail pages; Super Admin list pages). */
export function RefLink({
  refValue,
  className,
  children,
}: {
  refValue: LedgerRef;
  className?: string;
  children?: ReactNode;
}) {
  const portal = useContext(LedgerPortalContext);
  const cls = cn(linkClass, className);
  const label = children ?? refValue.label;
  const id = refValue.id;
  if (!id) return <span className={className}>{label}</span>;
  if (portal === "sa")
    return <SuperAdminLink kind={refValue.kind} id={id} cls={cls} label={label} />;
  switch (refValue.kind) {
    case "order":
      return (
        <Link to="/admin/orders/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "commission":
      return (
        <Link to="/admin/commissions/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "payout":
      return (
        <Link to="/admin/payouts/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "referral":
      return (
        <Link to="/admin/referrals/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "enrollment":
      return (
        <Link to="/admin/enrollments/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "redemption":
      return (
        <Link to="/admin/loyalty/redemptions" search={{ rdm: id }} className={cls}>
          {label}
        </Link>
      );
    case "wallet":
      return (
        <Link to="/admin/wallets/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "student":
      return (
        <Link to="/admin/students/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "affiliate":
      return (
        <Link to="/admin/affiliates/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "sales_agent":
      return (
        <Link to="/admin/sales-agents/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    default:
      return <span className={className}>{label}</span>;
  }
}

/** The Super Admin portal opens records from their list pages (students have their own page). */
function SuperAdminLink({
  kind,
  id,
  cls,
  label,
}: {
  kind: LedgerRef["kind"];
  id: string;
  cls: string;
  label: ReactNode;
}) {
  switch (kind) {
    case "student":
      return (
        <Link to="/students/$id" params={{ id }} className={cls}>
          {label}
        </Link>
      );
    case "order":
      return (
        <Link to="/orders" className={cls}>
          {label}
        </Link>
      );
    case "commission":
      return (
        <Link to="/commissions" className={cls}>
          {label}
        </Link>
      );
    case "payout":
      return (
        <Link to="/payouts" className={cls}>
          {label}
        </Link>
      );
    case "wallet":
      return (
        <Link to="/wallets" className={cls}>
          {label}
        </Link>
      );
    case "enrollment":
      return (
        <Link to="/enrollments" className={cls}>
          {label}
        </Link>
      );
    case "referral":
      return (
        <Link to="/referrals" className={cls}>
          {label}
        </Link>
      );
    case "redemption":
      return (
        <Link to="/loyalty/redemptions" className={cls}>
          {label}
        </Link>
      );
    case "affiliate":
      return (
        <Link to="/affiliates" className={cls}>
          {label}
        </Link>
      );
    case "sales_agent":
      return (
        <Link to="/sales-agents" className={cls}>
          {label}
        </Link>
      );
    default:
      return <span>{label}</span>;
  }
}
