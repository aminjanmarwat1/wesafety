import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LedgerSortKey, LedgerTxn } from "@/api/transactions";
import { formatDay } from "../students/studentMeta";
import { DirectionBadge, LedgerStatusCell, RefLink, RoleTag, TypeBadge } from "./TransactionBits";
import { formatLedgerAmount } from "./transactionMeta";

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
  sortKey?: LedgerSortKey;
  sort: LedgerSortKey;
  dir: "asc" | "desc";
  onSort: (key: LedgerSortKey) => void;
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

const time = (v: string) =>
  new Date(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function TransactionsTable({
  rows,
  sort,
  dir,
  selectedId,
  onSort,
  onOpen,
}: {
  rows: LedgerTxn[];
  sort: LedgerSortKey;
  dir: "asc" | "desc";
  selectedId: string | null;
  onSort: (key: LedgerSortKey) => void;
  onOpen: (id: string) => void;
}) {
  const header = { sort, dir, onSort };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1060px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader label="Transaction ID" {...header} className="pl-5" />
              <SortHeader label="Type" {...header} />
              <SortHeader label="User" {...header} />
              <SortHeader label="Reference" {...header} />
              <SortHeader label="Amount" sortKey="amount" align="right" {...header} />
              <SortHeader label="Direction" {...header} />
              <SortHeader label="Status" {...header} />
              <SortHeader label="Date" sortKey="date" {...header} className="pr-5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const muted =
                row.status === "reversed" || row.status === "cancelled" || row.status === "failed";
              return (
                <tr
                  key={row.id}
                  // Clicking anywhere on the row opens the drawer; links inside still navigate.
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a,button")) return;
                    onOpen(row.id);
                  }}
                  className={cn(
                    "cursor-pointer border-b border-border/70 last:border-0 hover:bg-surface/70",
                    selectedId === row.id && "bg-primary-soft/40",
                  )}
                >
                  <td className="py-3 pl-5 pr-3">
                    <button
                      type="button"
                      onClick={() => onOpen(row.id)}
                      className="whitespace-nowrap rounded-sm font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`View transaction ${row.id}`}
                    >
                      {row.id}
                    </button>
                    <p
                      className="max-w-[170px] truncate text-xs text-muted-foreground"
                      title={row.description}
                    >
                      {row.description}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <TypeBadge type={row.type} />
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex max-w-[140px] flex-col">
                      <RefLink
                        refValue={{
                          label: row.user.name,
                          kind: row.user.role,
                          id: row.user.id || null,
                        }}
                        className="truncate font-medium"
                      />
                      <span className="mt-0.5">
                        <RoleTag role={row.user.role} />
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <RefLink
                      refValue={row.reference}
                      className="block max-w-[130px] truncate font-mono text-xs"
                    />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <span
                      className={cn(
                        "tabular whitespace-nowrap font-semibold",
                        muted
                          ? "text-muted-foreground line-through"
                          : row.direction === "credit"
                            ? "text-success"
                            : "text-foreground",
                      )}
                    >
                      {formatLedgerAmount(row.amount, row.unit, row.direction)}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <DirectionBadge direction={row.direction} />
                  </td>
                  <td className="px-3 py-3">
                    <LedgerStatusCell status={row.status} sourceLabel={row.sourceStatusLabel} />
                  </td>
                  <td className="whitespace-nowrap py-3 pl-3 pr-5">
                    <p>{formatDay(row.at)}</p>
                    <p className="text-xs text-muted-foreground">{time(row.at)}</p>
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
