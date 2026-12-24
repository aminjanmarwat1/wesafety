import { useEffect, useRef, useState } from "react";
import {
  CircleDollarSign,
  Clock,
  Download,
  Plus,
  Receipt,
  ReceiptText,
  RotateCcw,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { fetchAllOrders, toListParams, useOrderOptions, useOrdersList } from "@/hooks/useAdminOrders";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MockScenario } from "@/services/adminDashboardApi";
import { CreateOrderDialog } from "@/components/orders/CreateOrderDialog";
import { useNavigate } from "@tanstack/react-router";
import { AdminPagination } from "../common/AdminPagination";
import { DateRangeFilter } from "../common/DateRangeFilter";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { OrdersTable } from "./OrdersTable";
import {
  METHOD_LABEL,
  ORDER_PAGE_SIZES,
  ORDER_STATUSES,
  ORDER_STATUS_META,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABEL,
  exportOrdersCsv,
} from "./orderMeta";
import type { OrderListQuery } from "./orderTypes";
import { useOrderActions } from "./useOrderActions";

export type OrdersPageState = OrderListQuery;

const SEARCH_DEBOUNCE_MS = 300;
const DATE_LABELS = {
  all: "All time",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom range",
} as const;

function FilterSelect({
  label,
  value,
  onChange,
  options,
  width = "xl:w-[160px]",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  width?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v)}>
      <SelectTrigger className={cn("h-9 text-xs", width)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function OrdersListPage({
  state,
  scenario,
  onChange,
  onReset,
  createRequested = false,
  onCreateOpened,
}: {
  state: OrdersPageState;
  scenario: MockScenario;
  onChange: (patch: Partial<OrdersPageState>) => void;
  onReset: () => void;
  /** ?create=1 (from Quick Actions) opens the Create order dialog. */
  createRequested?: boolean;
  onCreateOpened?: () => void;
}) {
  const list = useOrdersList(state, scenario);
  const options = useOrderOptions();
  const can = useCan();
  const navigate = useNavigate();
  const actions = useOrderActions();
  const [exporting, setExporting] = useState(false);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!createRequested) return;
    setCreating(true);
    onCreateOpened?.();
  }, [createRequested, onCreateOpened]);

  // Debounced search that never overwrites newer keystrokes.
  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushedSearch = useRef(state.search);
  useEffect(() => {
    if (state.search !== pushedSearch.current) {
      pushedSearch.current = state.search;
      setSearchDraft(state.search);
    }
  }, [state.search]);
  useEffect(() => {
    if (searchDraft === pushedSearch.current) return;
    const timer = setTimeout(() => {
      pushedSearch.current = searchDraft;
      onChange({ search: searchDraft });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchDraft, onChange]);

  const data = list.data;
  const stats = data?.stats;
  const filtered =
    state.search !== "" ||
    state.status !== "all" ||
    state.paymentStatus !== "all" ||
    state.courseId !== "all" ||
    state.method !== "all" ||
    state.affiliate !== "all" ||
    state.salesAgent !== "all" ||
    state.date.preset !== "all";
  const period = state.date.preset === "all" ? "All time" : DATE_LABELS[state.date.preset];
  const title =
    state.status === "pending"
      ? "Pending orders"
      : state.status === "confirmed"
        ? "Paid orders"
        : state.status === "completed"
        ? "Completed orders"
        : state.status === "refunded"
          ? "Refunded orders"
          : state.status === "cancelled"
            ? "Cancelled orders"
            : "Orders";

  async function exportFiltered() {
    setExporting(true);
    try {
      const rows = await fetchAllOrders(toListParams(state));
      exportOrdersCsv(rows, `orders-${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success(
        `Exported ${formatNumber(rows.length)} ${rows.length === 1 ? "order" : "orders"}.`,
      );
    } catch {
      toast.error("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  function toggleSort(key: OrderListQuery["sort"]) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "id" ? "asc" : "desc" },
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title={title}
        description="Track course purchases, payments, refunds and attribution."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void exportFiltered()}
              disabled={exporting || !data || data.total === 0}
            >
              <Download className="size-4" />
              {exporting ? "Exporting…" : `Export ${data ? formatNumber(data.total) : ""}`.trim()}
            </Button>
            {can("orders.create") ? (
              <Button size="sm" className="h-9" onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                Create order
              </Button>
            ) : null}
          </>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load orders"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <AdminKpiCard
              label="Total Orders"
              value={formatNumber(stats?.total ?? 0)}
              hint={period}
              icon={<Receipt className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Paid Orders"
              value={formatNumber(stats?.paid ?? 0)}
              hint="Paid in full"
              icon={<ReceiptText className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Pending Orders"
              value={formatNumber(stats?.pending ?? 0)}
              hint={stats?.awaitingVerification ? `${formatNumber(stats.awaitingVerification)} awaiting verification` : "Awaiting payment"}
              icon={<Clock className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Refunded Orders"
              value={formatNumber((stats?.refunded ?? 0) + (stats?.partiallyRefunded ?? 0))}
              hint={`${formatNumber(stats?.partiallyRefunded ?? 0)} partially refunded`}
              icon={<Undo2 className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Total Revenue"
              value={formatCurrency(stats?.revenue ?? 0, { compact: true })}
              hint="Net of refunds"
              icon={<CircleDollarSign className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-card p-3 shadow-card">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search order ID, student, email, course or transaction…"
                  aria-label="Search orders"
                  className="h-9 bg-surface pl-9 pr-9"
                />
                {searchDraft ? (
                  <button
                    type="button"
                    onClick={() => setSearchDraft("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </div>
              <DateRangeFilter
                value={state.date}
                onChange={(date) => onChange({ date })}
                className="xl:w-[170px]"
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:flex xl:items-center">
              <FilterSelect
                label="Status"
                value={state.status}
                onChange={(status) => onChange({ status: status as OrdersPageState["status"] })}
                options={[
                  { value: "all", label: "All statuses" },
                  ...ORDER_STATUSES.map((s) => ({ value: s, label: ORDER_STATUS_META[s].label })),
                ]}
                width="xl:w-[150px]"
              />
              <FilterSelect
                label="Payment status"
                value={state.paymentStatus}
                onChange={(paymentStatus) =>
                  onChange({ paymentStatus: paymentStatus as OrdersPageState["paymentStatus"] })
                }
                options={[
                  { value: "all", label: "All payments" },
                  { value: "awaiting_verification", label: "Awaiting verification" },
                  ...PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_STATUS_LABEL[s] })),
                ]}
                width="xl:w-[170px]"
              />
              <FilterSelect
                label="Course"
                value={state.courseId}
                onChange={(courseId) => onChange({ courseId })}
                options={[
                  { value: "all", label: "All courses" },
                  ...(options.data?.courses ?? []).map((c) => ({ value: String(c.id), label: c.title })),
                ]}
                width="xl:w-[210px]"
              />
              <FilterSelect
                label="Payment method"
                value={state.method}
                onChange={(method) => onChange({ method: method as OrdersPageState["method"] })}
                options={[
                  { value: "all", label: "All methods" },
                  ...PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABEL[m] })),
                ]}
                width="xl:w-[150px]"
              />
              <FilterSelect
                label="Affiliate"
                value={state.affiliate}
                onChange={(affiliate) => onChange({ affiliate })}
                options={[
                  { value: "all", label: "All affiliates" },
                  { value: "none", label: "No affiliate" },
                  ...(options.data?.affiliates ?? []).map((a) => ({ value: String(a.id), label: a.name })),
                ]}
                width="xl:w-[170px]"
              />
              <FilterSelect
                label="Sales agent"
                value={state.salesAgent}
                onChange={(salesAgent) => onChange({ salesAgent })}
                options={[
                  { value: "all", label: "All sales agents" },
                  { value: "none", label: "No sales agent" },
                  ...(options.data?.salesAgents ?? []).map((a) => ({ value: String(a.id), label: a.name })),
                ]}
                width="xl:w-[170px]"
              />
              {filtered || searchDraft ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 text-muted-foreground"
                  onClick={onReset}
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              ) : null}
            </div>
          </div>

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Receipt className="size-5" />}
                  title={filtered ? "No orders match your filters" : "No orders yet"}
                  description={
                    filtered
                      ? "Try a different search, date or filter."
                      : "Orders appear here when students buy a course."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : can("orders.create") ? (
                      <Button size="sm" onClick={() => setCreating(true)}>
                        Create order
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <OrdersTable
                rows={data.items}
                sort={state.sort}
                dir={state.dir}
                onSort={toggleSort}
                onAction={actions.run}
              />
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Orders pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              pageSizes={ORDER_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      {actions.dialogs}
      <CreateOrderDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(detail) =>
          void navigate({ to: "/admin/orders/$id", params: { id: detail.order.id } })
        }
      />
    </PageContainer>
  );
}
