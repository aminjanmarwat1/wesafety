import { useContext, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Award, Banknote, Coins, Megaphone } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";
import type { LinkKind, ReportType } from "@/api/reports";
import { REPORT_META } from "./reportMeta";
import { ReportPortal } from "./reportPortal";

const ICON: Record<ReportType, typeof Coins> = {
  sales: ArrowLeftRight,
  affiliates: Megaphone,
  commissions: Coins,
  payouts: Banknote,
  loyalty: Award,
};

export function ReportIcon({ type, size = "sm" }: { type: ReportType; size?: "sm" | "lg" }) {
  const Icon = ICON[type];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-lg",
        size === "lg" ? "size-10" : "size-8",
        REPORT_META[type].tint,
      )}
    >
      <Icon className={size === "lg" ? "size-5" : "size-4"} />
    </span>
  );
}

export function Sparkline({ data, id }: { data: number[]; id: string }) {
  return (
    <ResponsiveContainer width="100%" height={44}>
      <AreaChart
        data={data.map((v, i) => ({ i, v }))}
        margin={{ top: 4, bottom: 0, left: 0, right: 0 }}
      >
        <defs>
          <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area
          type="monotone"
          dataKey="v"
          stroke="var(--color-primary)"
          strokeWidth={1.75}
          fill={`url(#spark-${id})`}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

const linkCls =
  "rounded-sm outline-none hover:text-primary hover:underline focus-visible:underline";

/** A table cell value that links to its record, when the report knows the record. */
export function CellLink({
  kind,
  id,
  children,
}: {
  kind: LinkKind;
  id: string;
  children: ReactNode;
}) {
  const portal = useContext(ReportPortal);
  if (portal === "sa") {
    // The Super Admin portal has a student profile page; other records are listed in their modules.
    return kind === "student" ? (
      <Link to="/students/$id" params={{ id }} className={linkCls}>
        {children}
      </Link>
    ) : (
      <>{children}</>
    );
  }
  switch (kind) {
    case "order":
      return (
        <Link to="/admin/orders/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "student":
      return (
        <Link to="/admin/students/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "course":
      return (
        <Link to="/admin/courses/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "commission":
      return (
        <Link to="/admin/commissions/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "payout":
      return (
        <Link to="/admin/payouts/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "reward":
      return (
        <Link to="/admin/loyalty/rewards/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "redemption":
      return (
        <Link to="/admin/loyalty/redemptions" search={{ rdm: id }} className={linkCls}>
          {children}
        </Link>
      );
    case "affiliate":
      return (
        <Link to="/admin/affiliates/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "sales_agent":
      return (
        <Link to="/admin/sales-agents/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
    case "partner":
      return id.startsWith("AGT-") ? (
        <Link to="/admin/sales-agents/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      ) : (
        <Link to="/admin/affiliates/$id" params={{ id }} className={linkCls}>
          {children}
        </Link>
      );
  }
}
