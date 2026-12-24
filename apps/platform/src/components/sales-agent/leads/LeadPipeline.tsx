import { useMemo, useState, type DragEvent } from "react";
import { GripVertical, MoreHorizontal, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LEAD_STATUSES, type LeadStatus, type PipelineColumn, type SalesLead } from "@/api/sales";
import { LEAD_STATUS, PRIORITY, when } from "../dashboard/salesMeta";
import { STAGE_DOT, STAGE_HINT, isClosed, isOverdue, type LeadMode } from "./leadsMeta";

const PAGE = 12;

function LeadCard({
  lead,
  dragging,
  onOpen,
  onMove,
  onRequest,
  onDragStart,
  onDragEnd,
}: {
  lead: SalesLead;
  dragging: boolean;
  onOpen: () => void;
  onMove: (status: LeadStatus) => void;
  onRequest: (mode: LeadMode) => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const p = PRIORITY[lead.priority];
  const converted = lead.status === "converted";
  const overdue = !isClosed(lead) && isOverdue(lead.nextFollowUpAt);
  return (
    <li
      draggable={!converted}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-label={`${lead.name}, ${LEAD_STATUS[lead.status].label}`}
      onClick={(e) => {
        // Menus render in a portal, and React still bubbles their clicks up to here.
        const target = e.target as HTMLElement;
        if (!e.currentTarget.contains(target) || target.closest("button")) return;
        onOpen();
      }}
      className={cn(
        "group relative cursor-pointer rounded-lg border border-border bg-card p-3 transition-[box-shadow,opacity,border-color] duration-150 hover:border-primary/30 hover:shadow-card",
        !converted && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpen}
            className="block max-w-full truncate rounded-sm text-left text-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            {lead.name}
          </button>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{lead.course}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="-mr-1 -mt-1 size-7 shrink-0 text-muted-foreground"
              aria-label={`Actions for ${lead.name}`}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={onOpen}>View details</DropdownMenuItem>
            {!isClosed(lead) ? (
              <>
                <DropdownMenuItem onSelect={() => onRequest("contact")}>
                  Log contact
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onRequest("schedule")}>
                  Schedule follow-up
                </DropdownMenuItem>
              </>
            ) : null}
            {!converted ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                  Move to
                </DropdownMenuLabel>
                {LEAD_STATUSES.filter((s) => s !== lead.status).map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onSelect={() =>
                      s === "converted"
                        ? onRequest("convert")
                        : s === "lost"
                          ? onRequest("lost")
                          : onMove(s)
                    }
                  >
                    <span className={cn("size-2 rounded-full", STAGE_DOT[s])} aria-hidden="true" />
                    {LEAD_STATUS[s].label}
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <dl className="mt-2.5 space-y-1 text-xs text-muted-foreground">
        <div className="flex items-center justify-between gap-2">
          <dt className="sr-only">Phone</dt>
          <dd className="flex min-w-0 items-center gap-1.5 truncate">
            <Phone className="size-3 shrink-0" aria-hidden="true" />
            <span className="tabular truncate">{lead.phone}</span>
          </dd>
          <dt className="sr-only">Source</dt>
          <dd className="shrink-0 rounded bg-muted px-1.5 py-px text-[10.5px]">{lead.source}</dd>
        </div>
      </dl>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs">
        <span className="tabular font-semibold text-foreground">
          {formatCurrency(lead.expectedValue)}
        </span>
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <span className={cn("size-1.5 rounded-full", p.dot)} aria-hidden="true" />
          {p.label}
        </span>
      </div>
      <p
        className={cn(
          "mt-1 truncate text-[11px]",
          overdue ? "font-medium text-destructive" : "text-muted-foreground",
        )}
      >
        {lead.status === "converted"
          ? `Enrolled · ${when(lead.lastContactAt)}`
          : lead.status === "lost"
            ? (lead.lostReason ?? "Closed")
            : lead.nextFollowUpAt
              ? `${overdue ? "Overdue" : "Next"} · ${when(lead.nextFollowUpAt)}`
              : "No follow-up booked"}
      </p>
      {!converted ? (
        <GripVertical
          className="pointer-events-none absolute left-0.5 top-1/2 size-3 -translate-y-1/2 text-subtle-foreground opacity-0 transition-opacity group-hover:opacity-100"
          aria-hidden="true"
        />
      ) : null}
    </li>
  );
}

export function LeadPipeline({
  columns,
  loading,
  onOpen,
  onRequest,
}: {
  columns: PipelineColumn[] | null | undefined;
  loading: boolean;
  onOpen: (lead: SalesLead) => void;
  onRequest: (lead: SalesLead, mode: LeadMode) => void;
}) {
  const { moveLead } = useSalesMutations();
  const [limits, setLimits] = useState<Partial<Record<LeadStatus, number>>>({});
  const [drag, setDrag] = useState<SalesLead | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  // Moves still on their way to the server, so cards don't snap back meanwhile.
  const [pending, setPending] = useState<Record<string, LeadStatus>>({});

  const board = useMemo(() => {
    if (!columns) return null;
    const all = columns.flatMap((c) => c.leads);
    return columns.map((c) => {
      const leads = all.filter((l) => (pending[l.id] ?? l.status) === c.status);
      return {
        ...c,
        leads,
        count: leads.length,
        value: leads.reduce((a, l) => a + l.expectedValue, 0),
      };
    });
  }, [columns, pending]);

  async function move(lead: SalesLead, to: LeadStatus) {
    if (lead.status === to) return;
    if (lead.status === "converted") {
      toast.error("Converted leads already have an order and can't be moved.");
      return;
    }
    if (to === "converted" || to === "lost") {
      onRequest(lead, to === "converted" ? "convert" : "lost");
      return;
    }
    const from = { status: lead.status, stage: lead.stage };
    setPending((p) => ({ ...p, [lead.id]: to }));
    try {
      await moveLead(lead.id, to);
      toast.success(`Moved to ${LEAD_STATUS[to].label}.`, {
        description: lead.name,
        // A reopened lost lead needs its reason back, so that one isn't undoable here.
        ...(from.status !== "lost"
          ? {
              action: {
                label: "Undo",
                onClick: () =>
                  void moveLead(lead.id, from.status, { stage: from.stage }).catch(() =>
                    toast.error("Couldn't undo that move."),
                  ),
              },
            }
          : {}),
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't move the lead.");
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[lead.id];
        return next;
      });
    }
  }

  if (loading || !board)
    return (
      <div className="flex gap-3 overflow-hidden" aria-busy="true">
        {LEAD_STATUSES.slice(0, 5).map((s) => (
          <div key={s} className="w-[272px] shrink-0 space-y-2 rounded-xl bg-surface p-3">
            <Skeleton className="h-5 w-24" />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-32" />
            ))}
          </div>
        ))}
      </div>
    );

  return (
    <div
      className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 scrollbar-slim sm:mx-0 sm:px-0"
      role="list"
      aria-label="Lead pipeline"
    >
      {board.map((c) => {
        const limit = limits[c.status] ?? PAGE;
        const canDrop = drag && drag.status !== c.status && drag.status !== "converted";
        return (
          <section
            key={c.status}
            role="listitem"
            aria-labelledby={`col-${c.status}`}
            data-status={c.status}
            onDragOver={(e) => {
              if (!canDrop) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== c.status) setOver(c.status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              if (drag && canDrop) void move(drag, c.status);
              setDrag(null);
            }}
            className={cn(
              "flex w-[272px] shrink-0 snap-start flex-col rounded-xl border bg-surface/70 transition-colors duration-150",
              over === c.status && canDrop
                ? "border-primary/50 bg-primary-soft/60"
                : "border-border/70",
            )}
          >
            <header className="px-3 pb-2 pt-3">
              <div className="flex items-center gap-2">
                <span
                  className={cn("size-2 rounded-full", STAGE_DOT[c.status])}
                  aria-hidden="true"
                />
                <h3 id={`col-${c.status}`} className="text-[13px] font-semibold">
                  {LEAD_STATUS[c.status].label}
                </h3>
                <span className="tabular rounded-full bg-card px-1.5 text-[11px] font-medium text-muted-foreground">
                  {formatNumber(c.count)}
                </span>
              </div>
              <p className="mt-0.5 flex justify-between text-[11px] text-muted-foreground">
                <span>{STAGE_HINT[c.status]}</span>
                <span className="tabular">{formatCurrency(c.value, { compact: true })}</span>
              </p>
            </header>
            <ul className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
              {c.leads.slice(0, limit).map((l) => (
                <LeadCard
                  key={l.id}
                  lead={l}
                  dragging={drag?.id === l.id}
                  onOpen={() => onOpen(l)}
                  onMove={(s) => void move(l, s)}
                  onRequest={(mode) => onRequest(l, mode)}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", l.id);
                    setDrag(l);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setOver(null);
                  }}
                />
              ))}
              {c.count === 0 ? (
                <li className="grid flex-1 place-items-center rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-subtle-foreground">
                  {canDrop ? "Drop here" : "No leads"}
                </li>
              ) : null}
              {c.count > limit ? (
                <li>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-full text-xs text-muted-foreground"
                    onClick={() => setLimits((m) => ({ ...m, [c.status]: limit + PAGE * 2 }))}
                  >
                    Show {formatNumber(Math.min(PAGE * 2, c.count - limit))} more of{" "}
                    {formatNumber(c.count - limit)}
                  </Button>
                </li>
              ) : null}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
