import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  MoreHorizontal,
  Percent,
  Plane,
  Power,
  PowerOff,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AgentRow, AgentSortKey } from "@/api/salesAgents";
import { AgentAvatar, AgentStatusBadge, AttainmentBar } from "./AgentBits";
import type { AgentAction } from "./useAgentActions";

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
  sortKey?: AgentSortKey;
  sort: AgentSortKey;
  dir: "asc" | "desc";
  onSort: (key: AgentSortKey) => void;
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

export function SalesAgentsTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: AgentRow[];
  sort: AgentSortKey;
  dir: "asc" | "desc";
  onSort: (key: AgentSortKey) => void;
  onAction: (action: AgentAction, row: AgentRow) => void;
}) {
  const header = { sort, dir, onSort };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader label="Agent" sortKey="name" {...header} className="pl-5" />
              <SortHeader label="Agent ID" {...header} />
              <SortHeader label="Leads" sortKey="leads" align="right" {...header} />
              <SortHeader label="Sales" sortKey="sales" align="right" {...header} />
              <SortHeader label="Revenue" sortKey="revenue" align="right" {...header} />
              <SortHeader label="Commission" sortKey="commission" align="right" {...header} />
              <SortHeader label="Target" sortKey="target" align="right" {...header} />
              <SortHeader label="Performance" sortKey="attainment" {...header} className="w-40" />
              <SortHeader label="Status" {...header} />
              <th scope="col" className="w-12 px-3 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-border/70 last:border-0 hover:bg-surface/70"
              >
                <td className="py-3 pl-5 pr-3">
                  <div className="flex items-center gap-3">
                    <AgentAvatar id={row.id} name={row.name} size="sm" />
                    <div className="min-w-0 max-w-[170px]">
                      <Link
                        to="/admin/sales-agents/$id"
                        params={{ id: row.id }}
                        className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {row.name}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">{row.region}</p>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-semibold">
                  {row.id}
                </td>
                <td className="tabular px-3 py-3 text-right text-muted-foreground">
                  {formatNumber(row.leads)}
                </td>
                <td className="tabular px-3 py-3 text-right font-medium">
                  {formatNumber(row.sales)}
                </td>
                <td className="tabular whitespace-nowrap px-3 py-3 text-right font-medium">
                  {formatCurrency(row.revenue, { compact: true })}
                </td>
                <td className="px-3 py-3 text-right">
                  <p className="tabular whitespace-nowrap text-muted-foreground">
                    {formatCurrency(row.commission, { compact: true })}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{row.commissionRate}%</p>
                </td>
                <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                  {row.target ? formatCurrency(row.target, { compact: true }) : "—"}
                </td>
                <td className="w-40 px-3 py-3">
                  {row.target ? (
                    <AttainmentBar value={row.attainment} label={`${row.name} target attainment`} />
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  <AgentStatusBadge status={row.status} />
                </td>
                <td className="px-3 py-3 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Actions for ${row.name}`}
                      >
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuItem asChild>
                        <Link to="/admin/sales-agents/$id" params={{ id: row.id }}>
                          <Eye className="size-4" />
                          View profile
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAction("target", row)}>
                        <Target className="size-4" />
                        Set monthly target
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onAction("rate", row)}>
                        <Percent className="size-4" />
                        Change commission rate
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {row.status !== "active" ? (
                        <DropdownMenuItem onSelect={() => onAction("active", row)}>
                          <Power className="size-4" />
                          Mark active
                        </DropdownMenuItem>
                      ) : null}
                      {row.status === "active" ? (
                        <DropdownMenuItem onSelect={() => onAction("on_leave", row)}>
                          <Plane className="size-4" />
                          Mark on leave
                        </DropdownMenuItem>
                      ) : null}
                      {row.status !== "inactive" ? (
                        <DropdownMenuItem
                          onSelect={() => onAction("inactive", row)}
                          className="text-destructive focus:text-destructive"
                        >
                          <PowerOff className="size-4" />
                          Deactivate
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
