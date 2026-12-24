import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  Eye,
  MoreHorizontal,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ApiCommission, CommissionSort } from "@/api/commissions";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatDay } from "../students/studentMeta";
import { CommissionStatusBadge, RecipientLink } from "./CommissionBits";
import type { CommissionAction } from "./useCommissionActions";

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
  sortKey?: CommissionSort;
  sort: CommissionSort;
  dir: "asc" | "desc";
  onSort: (key: CommissionSort) => void;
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

export function CommissionsTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: ApiCommission[];
  sort: CommissionSort;
  dir: "asc" | "desc";
  onSort: (key: CommissionSort) => void;
  onAction: (action: CommissionAction, row: ApiCommission) => void;
}) {
  const can = useCan();
  const header = { sort, dir, onSort };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader label="Commission ID" {...header} className="pl-5" />
              <SortHeader label="Affiliate" sortKey="affiliate" {...header} />
              <SortHeader label="Order" {...header} />
              <SortHeader label="Course" {...header} />
              <SortHeader label="Basis" sortKey="amount" align="right" {...header} />
              <SortHeader label="Commission" sortKey="commission" align="right" {...header} />
              <SortHeader label="Status" sortKey="status" {...header} />
              <SortHeader label="Date" sortKey="date" {...header} />
              <th scope="col" className="w-12 px-3 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const voided = row.status === "cancelled" || row.status === "reversed";
              const reduced = !voided && row.reversedAmount > 0;
              return (
                <tr
                  key={row.id}
                  className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                >
                  <td className="py-3 pl-5 pr-3">
                    <Link
                      to="/admin/commissions/$id"
                      params={{ id: row.id }}
                      className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {row.id}
                    </Link>
                  </td>
                  <td className="px-3 py-3">
                    <div className="max-w-[140px]">
                      <RecipientLink
                        id={row.affiliate.id}
                        name={row.affiliate.name}
                        className="block font-medium"
                      />
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {row.affiliate.code}
                      </p>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <Link
                      to="/admin/orders/$id"
                      params={{ id: row.order.id }}
                      className="whitespace-nowrap font-mono text-xs outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {row.order.id}
                    </Link>
                    <p className="max-w-[120px] truncate text-xs text-muted-foreground">
                      {row.customer?.name ?? "—"}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <p
                      className="max-w-[140px] truncate text-muted-foreground"
                      title={row.course?.title}
                    >
                      {row.course?.title ?? "—"}
                    </p>
                  </td>
                  <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                    {formatCurrency(row.basis, { compact: true })}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <p
                      className={cn(
                        "tabular whitespace-nowrap font-semibold",
                        voided && "text-muted-foreground line-through",
                      )}
                    >
                      {formatCurrency(voided ? row.amount : row.payable)}
                    </p>
                    <p className="whitespace-nowrap text-[11px] text-muted-foreground">
                      {row.rateSummary}
                      {reduced ? ` · −${formatCurrency(row.reversedAmount)} refunded` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <CommissionStatusBadge status={row.status} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                    {formatDay(row.earnedAt)}
                  </td>
                  <td className="px-3 py-3 text-right">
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
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem asChild>
                          <Link to="/admin/commissions/$id" params={{ id: row.id }}>
                            <Eye className="size-4" />
                            View details
                          </Link>
                        </DropdownMenuItem>
                        {row.status === "pending" && can("commissions.edit") ? (
                          <DropdownMenuItem onSelect={() => onAction("approve", row)}>
                            <BadgeCheck className="size-4" />
                            Approve early
                          </DropdownMenuItem>
                        ) : null}
                        {voided &&
                        row.voidSource !== "refund" &&
                        row.voidSource !== "order_cancelled" &&
                        can("commissions.reverse") ? (
                          <DropdownMenuItem onSelect={() => onAction("restore", row)}>
                            <RotateCcw className="size-4" />
                            Restore
                          </DropdownMenuItem>
                        ) : null}
                        {(row.status === "pending" || row.status === "available") &&
                        can("commissions.reverse") ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => onAction("reverse", row)}
                              className="text-destructive focus:text-destructive"
                            >
                              <XCircle className="size-4" />
                              {row.status === "pending" ? "Cancel" : "Reverse"}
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
