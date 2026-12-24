import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, MoreHorizontal, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ApiReferral, ReferralListParams } from "@/api/referrals";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDay } from "../students/studentMeta";
import type { ReferralAction } from "./useReferralActions";

export type ReferralSort = NonNullable<ReferralListParams["sort"]>;

function SortHeader({
  label,
  sortKey,
  sort,
  dir,
  onSort,
  align = "left",
  className,
}: {
  label: string;
  sortKey?: ReferralSort;
  sort: ReferralSort;
  dir: "asc" | "desc";
  onSort: (key: ReferralSort) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const active = sortKey !== undefined && sort === sortKey;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn("whitespace-nowrap px-3 py-3 font-semibold", align === "right" ? "text-right" : "text-left", className)}
    >
      {sortKey ? (
        <button
          type="button"
          onClick={() => onSort(sortKey)}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
            align === "right" && "flex-row-reverse",
            active && "text-foreground",
          )}
        >
          {label}
          <Icon className={cn("size-3.5", !active && "opacity-50")} />
        </button>
      ) : (
        label
      )}
    </th>
  );
}

export function ReferralsTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: ApiReferral[];
  sort: ReferralSort;
  dir: "asc" | "desc";
  onSort: (key: ReferralSort) => void;
  onAction: (action: ReferralAction, row: ApiReferral) => void;
}) {
  const can = useCan();
  const header = { sort, dir, onSort };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader label="Referral ID" {...header} className="pl-5" />
              <SortHeader label="Affiliate" sortKey="affiliate" {...header} />
              <SortHeader label="Referred learner" sortKey="student" {...header} />
              <SortHeader label="Referral link" {...header} />
              <SortHeader label="Order" {...header} />
              <SortHeader label="Status" sortKey="status" {...header} />
              <SortHeader label="Revenue" sortKey="revenue" align="right" {...header} />
              <SortHeader label="Date" sortKey="date" {...header} />
              <th scope="col" className="w-12 px-3 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const s = REFERRAL_STAGE[row.status];
              return (
                <tr key={row.id} className="border-b border-border/70 last:border-0 hover:bg-surface/70">
                  <td className="py-3 pl-5 pr-3">
                    <Link
                      to="/admin/referrals/$id"
                      params={{ id: row.id }}
                      className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {row.id}
                    </Link>
                  </td>
                  <td className="px-3 py-3">
                    <div className="max-w-[160px]">
                      <Link to="/admin/affiliates/$id" params={{ id: row.affiliate.id }} className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline">
                        {row.affiliate.name}
                      </Link>
                      <span className="truncate font-mono text-[11px] text-muted-foreground">{row.affiliate.code}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="max-w-[180px]">
                      {row.customer ? (
                        <>
                          <Link to="/admin/students/$id" params={{ id: row.customer.id }} className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline">
                            {row.customer.name}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">{row.customer.email ?? row.customer.id}</p>
                        </>
                      ) : (
                        <span className="text-muted-foreground">{visitorLabel}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <p className="max-w-[160px] truncate text-muted-foreground" title={row.link?.name}>
                      {row.link?.name ?? row.sourceLabel}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">{row.link?.code ?? ""}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-xs">
                    {row.order ? (
                      <Link to="/admin/orders/$id" params={{ id: row.order.id }} className="outline-none hover:text-primary hover:underline focus-visible:underline">
                        {row.order.id}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span title={row.reason ?? s.description}>
                      <ToneBadge tone={s.tone} label={s.label} />
                    </span>
                  </td>
                  <td className="tabular whitespace-nowrap px-3 py-3 text-right">{row.revenue ? formatCurrency(row.revenue, { compact: true }) : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{formatDay(row.date)}</td>
                  <td className="px-3 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${row.id}`}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem asChild>
                          <Link to="/admin/referrals/$id" params={{ id: row.id }}>
                            <Eye className="size-4" />
                            View details
                          </Link>
                        </DropdownMenuItem>
                        {can("referrals.edit") && row.status === "rejected" ? (
                          <DropdownMenuItem onSelect={() => onAction("restore", row)}>
                            <RotateCcw className="size-4" />
                            Restore
                          </DropdownMenuItem>
                        ) : null}
                        {can("referrals.edit") && row.status !== "rejected" ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => onAction("reject", row)} className="text-destructive focus:text-destructive">
                              <XCircle className="size-4" />
                              Reject
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
