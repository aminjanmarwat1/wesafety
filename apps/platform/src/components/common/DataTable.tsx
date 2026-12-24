import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { EmptyState, ErrorState, LoadingState } from "./states";

export type Column<T> = {
  key?: string | undefined;
  id?: string | undefined;
  header: string;
  align?: "left" | "right" | undefined;
  className?: string | undefined;
  sortValue?: ((row: T) => string | number) | undefined;
  render?: ((row: T) => ReactNode) | undefined;
  cell?: ((row: T) => ReactNode) | undefined;
  accessor?: keyof T | string | undefined;
};

type DataTableProps<T> = {
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  loading?: boolean | undefined;
  error?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  searchPlaceholder?: string | undefined;
  searchIn?: ((row: T) => string) | undefined;
  filters?: ReactNode | undefined;
  toolbarActions?: ReactNode | undefined;
  bulkActions?: ReactNode | undefined;
  rowActions?: ((row: T) => ReactNode) | undefined;
  emptyTitle?: string | undefined;
  emptyDescription?: string | undefined;
  emptyAction?: ReactNode | undefined;
  pageSize?: number | undefined;
  selectable?: boolean | undefined;
  /**
   * Server-side mode: `rows` is already the current page; search, sort and paging are
   * reported through these callbacks instead of being applied in the browser. Columns
   * are sortable when they have a `sortValue` (only its presence matters here).
   */
  server?: ServerTableState | undefined;
};

export interface ServerTableState {
  search: string;
  onSearchChange: (search: string) => void;
  sort: { key: string; dir: "asc" | "desc" } | null;
  onSortChange: (key: string) => void;
  page: number;
  perPage: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
  /** Dims the rows while the next page loads. */
  refreshing?: boolean | undefined;
}

export function DataTable<T>({
  columns,
  rows = [],
  getRowId,
  loading = false,
  error = false,
  onRetry,
  searchPlaceholder = "Search…",
  searchIn,
  filters,
  toolbarActions,
  bulkActions,
  rowActions,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your search or filters.",
  emptyAction,
  pageSize = 8,
  selectable = false,
  server,
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);

  const visibleColumns = useMemo(() => {
    return (columns ?? [])
      .map((column) => {
        const key = column.key ?? column.id ?? column.header;
        const render =
          column.render ??
          column.cell ??
          ((row: T) => {
            if (column.accessor && typeof column.accessor === "string") {
              return String((row as Record<string, unknown>)[column.accessor] ?? "");
            }
            return null;
          });
        return { ...column, key, render };
      })
      .filter((column) => !hidden.includes(column.key));
  }, [columns, hidden]);

  const filtered = useMemo(() => {
    const list = rows ?? [];
    if (server || !query.trim() || !searchIn) return list;
    const needle = query.trim().toLowerCase();
    return list.filter((row) => searchIn(row).toLowerCase().includes(needle));
  }, [query, rows, searchIn, server]);

  const sorted = useMemo(() => {
    const list = filtered ?? [];
    if (server || !sort) return list;
    const column = columns.find((item) => (item.key ?? item.id ?? item.header) === sort.key);
    if (!column?.sortValue) return list;
    const getValue = column.sortValue;
    return [...list].sort((a, b) => {
      const av = getValue(a);
      const bv = getValue(b);
      const result =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sort.dir === "asc" ? result : -result;
    });
  }, [filtered, sort, columns, server]);

  const totalPages = server
    ? Math.max(1, server.totalPages)
    : Math.max(1, Math.ceil((sorted?.length ?? 0) / pageSize));
  const safePage = server ? server.page : Math.min(page, totalPages);
  const paged = server
    ? (sorted ?? [])
    : (sorted ?? []).slice((safePage - 1) * pageSize, safePage * pageSize);
  const total = server ? server.total : sorted.length;
  const perPage = server ? server.perPage : pageSize;
  const from = server ? (server.page - 1) * perPage + 1 : (safePage - 1) * pageSize + 1;
  const to = server ? from + paged.length - 1 : Math.min(safePage * pageSize, sorted.length);
  const activeSort = server ? server.sort : sort;

  const allOnPageSelected =
    paged.length > 0 && paged.every((row) => selected.includes(getRowId(row)));

  function toggleSort(key: string) {
    if (server) {
      server.onSortChange(key);
      return;
    }
    setSort((current) =>
      current?.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" },
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative min-w-0 sm:max-w-xs sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={server ? server.search : query}
            onChange={(event) => {
              if (server) {
                server.onSearchChange(event.target.value);
                return;
              }
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            aria-label="Search records"
            className="h-9 pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filters ?? (
            <Button variant="outline" size="sm" className="h-9">
              <SlidersHorizontal className="size-4" />
              Filters
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-9">
                <Columns3 className="size-4" />
                Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
              {columns.map((column) => {
                const colKey = column.key ?? column.id ?? column.header;
                return (
                  <DropdownMenuCheckboxItem
                    key={colKey}
                    checked={!hidden.includes(colKey)}
                    onCheckedChange={(checked) =>
                      setHidden((current) =>
                        checked ? current.filter((item) => item !== colKey) : [...current, colKey],
                      )
                    }
                  >
                    {column.header}
                  </DropdownMenuCheckboxItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          {toolbarActions}
        </div>
      </div>

      {selectable && selected.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-primary-soft/60 px-4 py-2.5">
          <p className="text-sm font-medium text-primary">{selected.length} selected</p>
          <div className="flex items-center gap-2">
            {bulkActions}
            <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <LoadingState rows={pageSize > 6 ? 6 : pageSize} />
      ) : error ? (
        <ErrorState onRetry={onRetry} />
      ) : paged.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      ) : (
        <div
          className={cn(
            "overflow-x-auto scrollbar-slim transition-opacity",
            server?.refreshing && "opacity-60",
          )}
          aria-busy={server?.refreshing || undefined}
        >
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-surface/60">
                {selectable ? (
                  <th scope="col" className="w-10 px-4 py-3">
                    <Checkbox
                      checked={allOnPageSelected}
                      aria-label="Select all rows on this page"
                      onCheckedChange={(checked) =>
                        setSelected((current) => {
                          const ids = paged.map(getRowId);
                          return checked
                            ? Array.from(new Set([...current, ...ids]))
                            : current.filter((id) => !ids.includes(id));
                        })
                      }
                    />
                  </th>
                ) : null}
                {visibleColumns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground",
                      column.align === "right" && "text-right",
                      column.className,
                    )}
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column.key)}
                        className={cn(
                          "inline-flex items-center gap-1.5 transition-colors hover:text-foreground",
                          column.align === "right" && "flex-row-reverse",
                        )}
                      >
                        {column.header}
                        <ArrowUpDown
                          className={cn(
                            "size-3.5",
                            activeSort?.key === column.key ? "opacity-100" : "opacity-60",
                          )}
                        />
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                ))}
                {rowActions ? <th scope="col" className="w-12 px-4 py-3" /> : null}
              </tr>
            </thead>
            <tbody>
              {paged.map((row) => {
                const id = getRowId(row);
                return (
                  <tr
                    key={id}
                    className="border-b border-border/70 transition-colors last:border-0 hover:bg-surface/70"
                  >
                    {selectable ? (
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={selected.includes(id)}
                          aria-label={`Select ${id}`}
                          onCheckedChange={(checked) =>
                            setSelected((current) =>
                              checked ? [...current, id] : current.filter((item) => item !== id),
                            )
                          }
                        />
                      </td>
                    ) : null}
                    {visibleColumns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          "px-4 py-3 align-middle text-foreground",
                          column.align === "right" && "text-right",
                          column.className,
                        )}
                      >
                        {column.render(row)}
                      </td>
                    ))}
                    {rowActions ? (
                      <td className="px-4 py-3 text-right">{rowActions(row)}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && paged.length > 0 ? (
        <TablePagination
          page={safePage}
          totalPages={totalPages}
          total={total}
          from={from}
          to={to}
          onChange={server ? server.onPageChange : setPage}
        />
      ) : null}
    </div>
  );
}

export function TablePagination({
  page,
  totalPages,
  total,
  from,
  to,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  from: number;
  to: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-muted-foreground">
        Showing <span className="font-medium text-foreground">{from}</span>–
        <span className="font-medium text-foreground">{to}</span> of{" "}
        <span className="font-medium text-foreground">{total}</span> records
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft className="size-4" />
          Previous
        </Button>
        <span className="text-xs text-muted-foreground">
          Page {page} of {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          Next
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
