import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SalesLead } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { LEAD_STATUS, PRIORITY, when } from "../dashboard/salesMeta";
import { isClosed, isOverdue, shortDate, type LeadMode } from "./leadsMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

export function LeadTable({
  rows,
  selectedId,
  onOpen,
  onRequest,
}: {
  rows: SalesLead[];
  selectedId: string | null;
  onOpen: (lead: SalesLead) => void;
  onRequest: (lead: SalesLead, mode: LeadMode) => void;
}) {
  return (
    // "relative" keeps the sr-only labels inside the scroll box on narrow screens.
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[1100px] text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className={th}>Lead</th>
            <th className={th}>Course</th>
            <th className={th}>Source</th>
            <th className={th}>Status</th>
            <th className={th}>Priority</th>
            <th className={th}>Assigned Date</th>
            <th className={th}>Last Contact</th>
            <th className={th}>Next Follow-up</th>
            <th className={cn(th, "text-right")}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {rows.map((l) => {
            const s = LEAD_STATUS[l.status];
            const p = PRIORITY[l.priority];
            const closed = isClosed(l);
            const overdue = !closed && isOverdue(l.nextFollowUpAt);
            return (
              <tr
                key={l.id}
                className={cn(
                  "cursor-pointer transition-colors hover:bg-surface",
                  selectedId === l.id && "bg-primary-soft/40",
                )}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (!e.currentTarget.contains(target) || target.closest("button, a")) return;
                  onOpen(l);
                }}
              >
                <td className={td}>
                  <div className="flex items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
                      {initials(l.name)}
                    </span>
                    <span className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpen(l)}
                        className="block whitespace-nowrap rounded-sm text-left font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                      >
                        {l.name}
                      </button>
                      <span className="tabular block whitespace-nowrap text-xs text-muted-foreground">
                        {l.phone}
                      </span>
                    </span>
                  </div>
                </td>
                <td className={cn(td, "max-w-[220px]")}>
                  <span className="line-clamp-1 text-muted-foreground">{l.course}</span>
                </td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{l.source}</td>
                <td className={td}>
                  <ToneBadge tone={s.tone} label={s.label} />
                </td>
                <td className={cn(td, "whitespace-nowrap")}>
                  <span className="inline-flex items-center gap-1.5 text-xs">
                    <span className={cn("size-2 rounded-full", p.dot)} aria-hidden="true" />
                    {p.label}
                  </span>
                </td>
                <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                  {shortDate(l.createdAt)}
                </td>
                <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                  {when(l.lastContactAt)}
                </td>
                <td
                  className={cn(
                    td,
                    "whitespace-nowrap text-xs",
                    overdue && "font-medium text-destructive",
                    closed && "text-muted-foreground",
                  )}
                >
                  {closed ? "—" : when(l.nextFollowUpAt)}
                  {overdue ? <span className="sr-only"> (overdue)</span> : null}
                </td>
                <td className={cn(td, "text-right")}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground"
                        aria-label={`Actions for ${l.name}`}
                      >
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onSelect={() => onOpen(l)}>View details</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onRequest(l, "edit")}>
                        Edit
                      </DropdownMenuItem>
                      {!closed ? (
                        <>
                          <DropdownMenuItem onSelect={() => onRequest(l, "contact")}>
                            Log contact
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => onRequest(l, "schedule")}>
                            Schedule follow-up
                          </DropdownMenuItem>
                        </>
                      ) : null}
                      {l.status !== "converted" ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => onRequest(l, "convert")}>
                            Convert
                          </DropdownMenuItem>
                          {l.status !== "lost" ? (
                            <DropdownMenuItem
                              onSelect={() => onRequest(l, "lost")}
                              className="text-destructive focus:text-destructive"
                            >
                              Mark lost
                            </DropdownMenuItem>
                          ) : null}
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
  );
}
