import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  BadgeCheck,
  CheckCircle2,
  Eye,
  Loader,
  MoreHorizontal,
  SearchCheck,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ApiPayout, PayoutActionKey, PayoutOptions, PayoutSort } from "@/api/payouts";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatDay } from "../students/studentMeta";
import { AffiliateLink, MethodIcon, PayoutStatusBadge } from "./PayoutBits";
import { ACTION_LABEL, rowActions } from "./payoutMeta";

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
  sortKey?: PayoutSort;
  sort: PayoutSort;
  dir: "asc" | "desc";
  onSort: (key: PayoutSort) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const active = sortKey !== undefined && sort === sortKey;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(
        "whitespace-nowrap px-3 py-3 font-semibold",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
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

const ACTION_ICON: Record<PayoutActionKey, LucideIcon> = {
  review: SearchCheck,
  approve: BadgeCheck,
  process: Loader,
  complete: CheckCircle2,
  reject: XCircle,
  cancel: Ban,
  fail: XCircle,
};
const DESTRUCTIVE: PayoutActionKey[] = ["reject", "cancel", "fail"];

export function PayoutsTable({
  rows,
  sort,
  dir,
  can,
  onSort,
  onAction,
}: {
  rows: ApiPayout[];
  sort: PayoutSort;
  dir: "asc" | "desc";
  can: PayoutOptions["can"] | undefined;
  onSort: (key: PayoutSort) => void;
  onAction: (action: PayoutActionKey, row: ApiPayout) => void;
}) {
  const header = { sort, dir, onSort };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader label="Reference" {...header} className="pl-5" />
              <SortHeader label="Affiliate" sortKey="affiliate" {...header} />
              <SortHeader label="Amount" sortKey="amount" align="right" {...header} />
              <SortHeader label="Method" {...header} />
              <SortHeader label="Status" sortKey="status" {...header} />
              <SortHeader label="Requested" sortKey="requested" {...header} />
              <SortHeader label="Updated" sortKey="updated" {...header} />
              <th scope="col" className="w-12 px-3 py-3 pr-5 text-right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const actions = rowActions(row, can);
              const primary = actions.filter((a) => !DESTRUCTIVE.includes(a));
              const destructive = actions.filter((a) => DESTRUCTIVE.includes(a));
              return (
                <tr
                  key={row.id}
                  className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                >
                  <td className="py-3 pl-5 pr-3">
                    <Link
                      to="/admin/payouts/$id"
                      params={{ id: row.id }}
                      className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {row.id}
                    </Link>
                    <p className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.source === "staff" ? "Created by staff" : "Affiliate request"}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex max-w-[220px] flex-col">
                      <AffiliateLink
                        id={row.affiliate.id}
                        name={row.affiliate.name}
                        className="font-medium"
                      />
                      <span className="truncate text-xs text-muted-foreground">
                        {row.affiliate.code} · {row.affiliate.id}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <p className="tabular whitespace-nowrap font-semibold">
                      {formatCurrency(row.amount)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">{row.currency}</p>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <MethodIcon method={row.method} className="size-7" />
                      <span className="min-w-0">
                        <span className="block whitespace-nowrap">{row.methodLabel}</span>
                        <span className="block max-w-[170px] truncate text-xs text-muted-foreground">
                          {row.account ?? "—"}
                        </span>
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <PayoutStatusBadge status={row.status} />
                    {row.reason && ["rejected", "cancelled", "failed"].includes(row.status) ? (
                      <p
                        className="mt-1 max-w-[160px] truncate text-[11px] text-muted-foreground"
                        title={row.reason}
                      >
                        {row.reason}
                      </p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                    {formatDay(row.requestedAt ?? "")}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                    {formatDay(row.updatedAt ?? "")}
                    {row.status === "paid" && row.reference ? (
                      <p className="max-w-[140px] truncate font-mono text-[11px]">
                        {row.reference}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 pr-5 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={`Actions for ${row.id}`}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem asChild>
                          <Link to="/admin/payouts/$id" params={{ id: row.id }}>
                            <Eye className="size-4" />
                            View details
                          </Link>
                        </DropdownMenuItem>
                        {primary.map((a) => {
                          const Icon = ACTION_ICON[a];
                          return (
                            <DropdownMenuItem key={a} onSelect={() => onAction(a, row)}>
                              <Icon className="size-4" />
                              {ACTION_LABEL[a]}
                            </DropdownMenuItem>
                          );
                        })}
                        {destructive.length ? <DropdownMenuSeparator /> : null}
                        {destructive.map((a) => {
                          const Icon = ACTION_ICON[a];
                          return (
                            <DropdownMenuItem
                              key={a}
                              onSelect={() => onAction(a, row)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Icon className="size-4" />
                              {ACTION_LABEL[a]}
                            </DropdownMenuItem>
                          );
                        })}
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
