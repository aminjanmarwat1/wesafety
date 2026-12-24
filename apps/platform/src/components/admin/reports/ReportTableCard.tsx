import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/states";
import { errorMessage } from "@/api/client";
import type { ReportFilters, ReportTable, ReportType } from "@/api/reports";
import { useReportExport, useReportTable } from "@/hooks/useReports";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { AdminPagination } from "../common/AdminPagination";
import { CellLink } from "./ReportBits";
import { formatValue } from "./reportMeta";

const PAGE_SIZES = [10, 25, 50] as const;

function statusTone(v: string): "success" | "warning" | "danger" | "info" | "neutral" {
  const s = v.toLowerCase();
  if (["completed", "paid", "active", "available", "confirmed"].includes(s)) return "success";
  if (["pending", "under review", "pending approval", "partially paid"].includes(s))
    return "warning";
  if (["approved", "processing"].includes(s)) return "info";
  if (["failed", "rejected", "suspended", "refunded", "reversed"].includes(s)) return "danger";
  return "neutral";
}

/** A report table: sorted and paginated on the server; CSV export has every matching row. */
export function ReportTableCard({
  table,
  type,
  filters,
}: {
  table: ReportTable;
  type: ReportType;
  filters: ReportFilters;
}) {
  const runExport = useReportExport();
  const [state, setState] = useState({
    page: 1,
    pageSize: table.pageSize as number,
    sort: table.sort,
    dir: table.dir,
  });
  const [exporting, setExporting] = useState(false);
  const isInitial =
    state.page === 1 &&
    state.pageSize === table.pageSize &&
    state.sort === table.sort &&
    state.dir === table.dir;
  const q = useReportTable(
    type,
    table.id,
    filters,
    state,
    isInitial
      ? {
          items: table.rows,
          page: table.page,
          pageSize: table.pageSize,
          total: table.total,
          totalPages: table.totalPages,
          sort: table.sort,
          dir: table.dir,
        }
      : undefined,
  );
  const page = q.data;
  const rows = page?.items ?? [];
  const total = page?.total ?? table.total;

  async function exportCsv() {
    setExporting(true);
    try {
      const filename = await runExport({ type, table: table.id }, filters, "csv");
      toast.success(`${filename} downloaded (${total} rows).`);
    } catch (e) {
      toast.error(errorMessage(e, "The export failed. Please try again."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <DataCard
      title={table.title}
      description={`${table.description} · ${total} ${total === 1 ? "row" : "rows"}`}
      padded={false}
      actions={
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          onClick={() => void exportCsv()}
          disabled={!total || exporting}
        >
          <FileText className="size-3.5" />
          CSV
        </Button>
      }
    >
      {total === 0 ? (
        <EmptyState title="Nothing to show" description="No records match these filters." />
      ) : (
        <>
          <div
            className={cn(
              "relative overflow-x-auto scrollbar-slim transition-opacity",
              q.refreshing && "opacity-60",
            )}
            aria-busy={q.refreshing}
          >
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                  {table.columns.map((c, i) => {
                    const active = state.sort === c.key;
                    const Icon = !active ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        aria-sort={
                          active ? (state.dir === "asc" ? "ascending" : "descending") : undefined
                        }
                        className={cn(
                          "whitespace-nowrap px-3 py-3 font-semibold",
                          c.align === "right" ? "text-right" : "text-left",
                          i === 0 && "pl-5",
                          i === table.columns.length - 1 && "pr-5",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setState((s) => ({
                              ...s,
                              page: 1,
                              sort: c.key,
                              dir:
                                s.sort === c.key
                                  ? s.dir === "asc"
                                    ? "desc"
                                    : "asc"
                                  : c.align === "right" || c.format === "date"
                                    ? "desc"
                                    : "asc",
                            }))
                          }
                          className={cn(
                            "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
                            c.align === "right" && "flex-row-reverse",
                            active && "text-foreground",
                          )}
                        >
                          {c.label}
                          <Icon className={cn("size-3.5", !active && "opacity-50")} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, r) => (
                  <tr
                    key={`${String(row[table.columns[0]!.key])}-${r}`}
                    className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                  >
                    {table.columns.map((c, i) => {
                      const raw = row[c.key];
                      const text = formatValue(raw, c.format);
                      const linkId = row[c.linkId ?? c.key];
                      return (
                        <td
                          key={c.key}
                          className={cn(
                            "px-3 py-2.5",
                            c.align === "right" && "tabular whitespace-nowrap text-right",
                            i === 0 && "pl-5 font-medium",
                            i === table.columns.length - 1 && "pr-5",
                            (c.format === "date" || c.key === "id") && "whitespace-nowrap",
                            c.key === "id" && "font-mono text-xs",
                          )}
                        >
                          {c.format === "status" && typeof raw === "string" ? (
                            <ToneBadge
                              label={raw.replace(/^\w/, (x) => x.toUpperCase())}
                              tone={statusTone(raw)}
                            />
                          ) : c.link && typeof linkId === "string" ? (
                            <span className="block max-w-[260px] truncate">
                              <CellLink kind={c.link} id={linkId}>
                                {text}
                              </CellLink>
                            </span>
                          ) : (
                            <span
                              className={cn(c.align !== "right" && "block max-w-[260px] truncate")}
                              title={typeof text === "string" ? text : undefined}
                            >
                              {text}
                            </span>
                          )}
                          {c.sub && row[c.sub] ? (
                            <span className="block max-w-[260px] truncate text-xs font-normal text-muted-foreground">
                              {String(row[c.sub])}
                            </span>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > PAGE_SIZES[0] ? (
            <div className="border-t border-border px-5 py-3">
              <AdminPagination
                label={`${table.title} pagination`}
                page={page?.page ?? state.page}
                pageCount={page?.totalPages ?? 1}
                pageSize={state.pageSize}
                pageSizes={PAGE_SIZES}
                total={total}
                onPageChange={(p) => setState((s) => ({ ...s, page: p }))}
                onPageSizeChange={(n) => setState((s) => ({ ...s, pageSize: n, page: 1 }))}
              />
            </div>
          ) : null}
        </>
      )}
    </DataCard>
  );
}
