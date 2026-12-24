import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ArrowUpDown, Ban, CircleCheck, Copy, Eye, MoreHorizontal, Percent, Power, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AffiliateListItem, AffiliateSort } from "@/api/affiliates";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber } from "@/lib/format";
import { AFFILIATE_STATUS } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { formatDay } from "../students/studentMeta";
import { AffiliateAvatar, ToneBadge } from "./AffiliateBits";
import { formatRate } from "./affiliateMeta";
import type { AffiliateAction, AffiliateTarget } from "./useAffiliateActions";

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
  sortKey?: AffiliateSort;
  sort: AffiliateSort;
  dir: "asc" | "desc";
  onSort: (key: AffiliateSort) => void;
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

export const targetOf = (row: AffiliateListItem | { id: string; name: string; status: AffiliateListItem["status"]; code: string; commissionRate: number | null }): AffiliateTarget => ({
  id: row.id,
  name: row.name,
  status: row.status,
  referralCode: row.code,
  commissionRate: row.commissionRate,
});

export function AffiliatesTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: AffiliateListItem[];
  sort: AffiliateSort;
  dir: "asc" | "desc";
  onSort: (key: AffiliateSort) => void;
  onAction: (action: AffiliateAction, target: AffiliateTarget) => void;
}) {
  const can = useCan();
  const header = { sort, dir, onSort };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader label="Affiliate" sortKey="name" {...header} className="pl-5" />
              <SortHeader label="Affiliate ID" {...header} />
              <SortHeader label="Clicks" sortKey="clicks" align="right" {...header} />
              <SortHeader label="Leads" sortKey="leads" align="right" {...header} />
              <SortHeader label="Sign-ups" sortKey="signups" align="right" {...header} />
              <SortHeader label="Conversions" sortKey="conversions" align="right" {...header} />
              <SortHeader label="Revenue" sortKey="revenue" align="right" {...header} />
              <SortHeader label="Status" sortKey="status" {...header} />
              <SortHeader label="Joined" sortKey="joined" {...header} />
              <th scope="col" className="w-12 px-3 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const s = AFFILIATE_STATUS[row.status];
              const t = targetOf(row);
              return (
                <tr key={row.id} className="border-b border-border/70 last:border-0 hover:bg-surface/70">
                  <td className="py-3 pl-5 pr-3">
                    <div className="flex items-center gap-3">
                      <AffiliateAvatar id={row.id} name={row.name} size="sm" />
                      <div className="min-w-0 max-w-[180px]">
                        <Link
                          to="/admin/affiliates/$id"
                          params={{ id: row.id }}
                          className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                        >
                          {row.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <p className="whitespace-nowrap font-mono text-xs font-semibold">{row.id}</p>
                    <p className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">{row.code}</p>
                  </td>
                  <td className="tabular px-3 py-3 text-right text-muted-foreground">{formatNumber(row.metrics.clicks)}</td>
                  <td className="tabular px-3 py-3 text-right text-muted-foreground">{formatNumber(row.metrics.leads)}</td>
                  <td className="tabular px-3 py-3 text-right text-muted-foreground">{formatNumber(row.metrics.signups)}</td>
                  <td className="px-3 py-3 text-right">
                    <p className="tabular font-medium">{formatNumber(row.metrics.conversions)}</p>
                    <p className="tabular text-[11px] text-muted-foreground">{row.metrics.signups ? formatRate(row.metrics.conversionRate) : "—"}</p>
                  </td>
                  <td className="tabular whitespace-nowrap px-3 py-3 text-right font-medium">{formatCurrency(row.metrics.revenue, { compact: true })}</td>
                  <td className="px-3 py-3">
                    <span title={row.statusReason ?? undefined}>
                      <ToneBadge tone={s.tone} label={s.label} />
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{formatDay(row.joinedAt)}</td>
                  <td className="px-3 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${row.name}`}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem asChild>
                          <Link to="/admin/affiliates/$id" params={{ id: row.id }}>
                            <Eye className="size-4" />
                            View profile
                          </Link>
                        </DropdownMenuItem>
                        {row.status === "active" ? (
                          <DropdownMenuItem onSelect={() => onAction("copyLink", t)}>
                            <Copy className="size-4" />
                            Copy referral link
                          </DropdownMenuItem>
                        ) : null}
                        {can("affiliates.edit") && (row.status === "active" || row.status === "pending") ? (
                          <DropdownMenuItem onSelect={() => onAction("rate", t)}>
                            <Percent className="size-4" />
                            Change commission rate
                          </DropdownMenuItem>
                        ) : null}
                        {can("affiliates.approve") && (row.status === "pending" || row.status === "rejected") ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => onAction("approve", t)}>
                              <CircleCheck className="size-4" />
                              Approve
                            </DropdownMenuItem>
                            {row.status === "pending" ? (
                              <DropdownMenuItem onSelect={() => onAction("reject", t)} className="text-destructive focus:text-destructive">
                                <XCircle className="size-4" />
                                Reject
                              </DropdownMenuItem>
                            ) : null}
                          </>
                        ) : null}
                        {can("affiliates.suspend") && (row.status === "suspended" || row.status === "inactive") ? (
                          <DropdownMenuItem onSelect={() => onAction("reactivate", t)}>
                            <RotateCcw className="size-4" />
                            Reactivate
                          </DropdownMenuItem>
                        ) : null}
                        {can("affiliates.suspend") && row.status === "active" ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => onAction("suspend", t)} className="text-destructive focus:text-destructive">
                              <Ban className="size-4" />
                              Suspend
                            </DropdownMenuItem>
                          </>
                        ) : null}
                        {can("affiliates.delete") && row.status !== "inactive" && row.status !== "rejected" ? (
                          <DropdownMenuItem onSelect={() => onAction("deactivate", t)} className="text-destructive focus:text-destructive">
                            <Power className="size-4" />
                            Deactivate
                          </DropdownMenuItem>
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
