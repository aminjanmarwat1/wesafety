import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  Ban,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Eye,
  FileCheck,
  Filter,
  GraduationCap,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
  User,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { ApiOrder, OrderListParams, OrderSort } from "@/api/orders";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column, type ServerTableState } from "@/components/common/DataTable";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import { CreateOrderDialog } from "@/components/orders/CreateOrderDialog";
import { OrderStatusBadge } from "@/components/admin/orders/OrderStatusBadge";
import { RejectPaymentDialog } from "@/components/admin/orders/OrderDialogs";
import { useOrderActions } from "@/components/admin/orders/useOrderActions";
import {
  METHOD_LABEL,
  ORDER_STATUSES,
  ORDER_STATUS_META,
  PAYMENT_METHODS,
  PAYMENT_ROW_STATUS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABEL,
  canCancel,
  canComplete,
  canRecordPayment,
  canRefund,
  exportOrdersCsv,
  formatDateTime,
} from "@/components/admin/orders/orderMeta";
import type { DatePreset } from "@/components/admin/orders/orderTypes";
import {
  dateParams,
  fetchAllOrders,
  orderErrorMessage,
  useOrder,
  useOrderMutations,
  useOrderOptions,
  useOrdersPage,
} from "@/hooks/useAdminOrders";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/_shell/orders/")({
  head: () => ({
    meta: [
      { title: "Orders — TST Partner Platform" },
      {
        name: "description",
        content: "Course orders with amounts, payments, refunds and attributed partner.",
      },
      { property: "og:title", content: "Orders — TST Partner Platform" },
      {
        property: "og:description",
        content: "Review course orders, verify payments and handle refunds.",
      },
    ],
  }),
  component: OrdersPage,
});

const PAGE_SIZE = 10;
/** Table column → API sort. */
const SORTS: Record<string, OrderSort> = {
  id: "number",
  student: "student",
  amount: "amount",
  paid: "paid",
  date: "date",
};
const DATE_OPTIONS: { value: DatePreset; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
];
const pct = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—";
const attribution = (row: ApiOrder) => row.affiliate?.name ?? row.salesAgent?.name ?? null;

type OrderActions = ReturnType<typeof useOrderActions>;

/** Search (debounced), sorting and paging for one server-side orders table. */
function useServerOrders(base: OrderListParams) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, q]);
  const params: OrderListParams = {
    ...base,
    search: q || undefined,
    sort: sort ? SORTS[sort.key] : undefined,
    direction: sort?.dir,
  };
  const list = useOrdersPage({ ...params, page, per_page: PAGE_SIZE });
  const server: ServerTableState = {
    search,
    onSearchChange: setSearch,
    sort,
    onSortChange: (key) => {
      setSort((current) =>
        current?.key === key
          ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
          : { key, dir: key === "student" || key === "id" ? "asc" : "desc" },
      );
      setPage(1);
    },
    page: list.data?.pagination.page ?? page,
    perPage: list.data?.pagination.perPage ?? PAGE_SIZE,
    totalPages: list.data?.pagination.totalPages ?? 1,
    total: list.data?.pagination.total ?? 0,
    onPageChange: setPage,
    refreshing: list.refreshing,
  };
  return { list, server, params, resetPage: () => setPage(1), searching: q !== "" };
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Downloads every order matching the table's filters (not just the visible page). */
function ExportButton({
  params,
  name,
  label,
}: {
  params: OrderListParams;
  name: string;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const rows = await fetchAllOrders(params);
      if (rows.length === 0) {
        toast.info("There are no orders to export.");
        return;
      }
      exportOrdersCsv(rows, `${name}-${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success(`Exported ${formatNumber(rows.length)} ${rows.length === 1 ? "order" : "orders"}.`);
    } catch {
      toast.error("Export failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-9 gap-1.5 shadow-2xs"
      disabled={busy}
      onClick={() => void run()}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
      {busy ? "Exporting…" : label}
    </Button>
  );
}

/** Verifies an order's oldest pending payment. Never enrolls the student. */
function useApprovePayment() {
  const { confirmPayment } = useOrderMutations();
  const [processingId, setProcessingId] = useState<string | null>(null);
  async function approve(order: Pick<ApiOrder, "id" | "pendingPayment">) {
    if (!order.pendingPayment) return false;
    setProcessingId(order.id);
    try {
      const detail = await confirmPayment(order.pendingPayment.id);
      toast.success("Payment verified", {
        description:
          detail.order.amountDue > 0
            ? `${order.id}: ${formatCurrency(detail.order.amountDue)} is still due.`
            : `${order.id} is paid in full. Enroll the student from the order when ready.`,
      });
      return true;
    } catch (error) {
      toast.error(orderErrorMessage(error, "Couldn't verify the payment."));
      return false;
    } finally {
      setProcessingId(null);
    }
  }
  return { approve, processingId };
}

function OrdersPage() {
  const can = useCan();
  const [tab, setTab] = useState("all");
  const [creating, setCreating] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const actions = useOrderActions();
  const options = useOrderOptions();
  const [status, setStatus] = useState("all");
  const [payment, setPayment] = useState("all");
  const [method, setMethod] = useState("all");
  const [source, setSource] = useState("all");
  const [course, setCourse] = useState("all");
  const [date, setDate] = useState<DatePreset>("all");
  const { list, server, params, resetPage, searching } = useServerOrders({
    status: status === "all" ? undefined : (status as OrderListParams["status"]),
    payment_status: payment === "all" ? undefined : (payment as OrderListParams["payment_status"]),
    payment_method: method === "all" ? undefined : (method as OrderListParams["payment_method"]),
    source: source === "all" ? undefined : (source as OrderListParams["source"]),
    course_id: course === "all" ? undefined : course,
    ...dateParams({ preset: date }),
  });
  const filtered =
    searching ||
    [status, payment, method, source, course, date].some((value) => value !== "all");
  const set = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    resetPage();
  };

  const columns: Column<ApiOrder>[] = [
    {
      key: "student",
      header: "Student",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => setReviewId(row.id)}
            className="block truncate text-left font-medium hover:text-primary hover:underline"
          >
            {row.studentName}
          </button>
          <p className="text-xs text-muted-foreground">{row.id}</p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course",
      render: (row) => (
        <span className="text-muted-foreground">
          {row.courseTitle ?? "—"}
          {row.itemCount > 1 ? ` +${row.itemCount - 1} more` : ""}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      sortValue: (row) => row.total,
      render: (row) => <CurrencyDisplay amount={row.total} decimals />,
    },
    {
      key: "affiliate",
      header: "Attributed to",
      render: (row) =>
        attribution(row) ? (
          <span>{attribution(row)}</span>
        ) : (
          <span className="text-muted-foreground">{row.sourceLabel}</span>
        ),
    },
    {
      key: "paid",
      header: "Payment",
      align: "right",
      sortValue: (row) => row.amountPaid,
      render: (row) => (
        <div>
          <CurrencyDisplay amount={row.amountPaid - row.amountRefunded} decimals />
          <span className="block text-[11px] text-muted-foreground">
            {row.pendingPayment ? "Awaiting verification" : PAYMENT_STATUS_LABEL[row.paymentStatus]}
          </span>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (row) => <OrderStatusBadge order={row} /> },
    {
      key: "date",
      header: "Date",
      sortValue: (row) => row.placedAt,
      render: (row) => <span className="text-muted-foreground">{formatDate(row.placedAt)}</span>,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Orders"
        description="Every course purchase with its payments, refunds and the partner attached to it."
        actions={
          <div className="flex items-center gap-2">
            <ExportButton params={params} name="orders" label="Export CSV" />
            {can("orders.create") ? (
              <Button size="sm" className="h-9" onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                New Order
              </Button>
            ) : null}
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="completed">Completed</TabsTrigger>
          <TabsTrigger value="refunded">Refunded</TabsTrigger>
          <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
        </TabsList>

        <TabsContent value="all">
          <div className="flex flex-wrap items-center gap-1.5 pt-1 pb-3">
            <span className="text-xs text-muted-foreground mr-1 flex items-center gap-1 font-medium">
              <Filter className="size-3" />
              Course &amp; date:
            </span>
            <FilterSelect
              label="Course"
              value={course}
              onChange={set(setCourse)}
              options={[
                { value: "all", label: "All courses" },
                ...(options.data?.courses ?? []).map((c) => ({ value: String(c.id), label: c.title })),
              ]}
            />
            <FilterSelect
              label="Date"
              value={date}
              onChange={set((v) => setDate(v as DatePreset))}
              options={DATE_OPTIONS}
            />
          </div>
          <DataTable
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(row) => row.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.refetch}
            searchPlaceholder="Search by order ID, student, email, course or transaction…"
            filters={
              <>
                <FilterSelect
                  label="Status"
                  value={status}
                  onChange={set(setStatus)}
                  options={[
                    { value: "all", label: "All statuses" },
                    ...ORDER_STATUSES.map((s) => ({ value: s, label: ORDER_STATUS_META[s].label })),
                  ]}
                />
                <FilterSelect
                  label="Payment status"
                  value={payment}
                  onChange={set(setPayment)}
                  options={[
                    { value: "all", label: "All payments" },
                    { value: "awaiting_verification", label: "Awaiting verification" },
                    ...PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_STATUS_LABEL[s] })),
                  ]}
                />
                <FilterSelect
                  label="Payment method"
                  value={method}
                  onChange={set(setMethod)}
                  options={[
                    { value: "all", label: "All methods" },
                    ...PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABEL[m] })),
                  ]}
                />
                <FilterSelect
                  label="Source"
                  value={source}
                  onChange={set(setSource)}
                  options={[
                    { value: "all", label: "All sources" },
                    ...(options.data?.sources ?? []).map((s) => ({ value: s.id, label: s.label })),
                  ]}
                />
              </>
            }
            server={server}
            emptyTitle={filtered ? "No orders match your filters" : "No orders found"}
            emptyDescription={
              filtered
                ? "Try a different search or clear a filter."
                : "Orders appear here when students buy a course."
            }
            rowActions={(row) => (
              <OrderRowMenu
                order={row}
                onView={() => setReviewId(row.id)}
                onAction={actions.run}
              />
            )}
          />
        </TabsContent>

        <TabsContent value="pending">
          <PendingOrdersPanel onReview={setReviewId} actions={actions} />
        </TabsContent>

        <TabsContent value="completed">
          <CompletedOrdersPanel onReview={setReviewId} actions={actions} />
        </TabsContent>

        <TabsContent value="refunded">
          <RefundedOrdersPanel onReview={setReviewId} />
        </TabsContent>

        <TabsContent value="cancelled">
          <CancelledOrdersPanel onReview={setReviewId} />
        </TabsContent>
      </Tabs>

      <OrderReviewDialog id={reviewId} onClose={() => setReviewId(null)} actions={actions} />
      {actions.dialogs}
      <CreateOrderDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(detail) => setReviewId(detail.order.id)}
      />
    </PageContainer>
  );
}

function OrderRowMenu({
  order,
  onView,
  onAction,
}: {
  order: ApiOrder;
  onView: () => void;
  onAction: OrderActions["run"];
}) {
  const can = useCan();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${order.id}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onView}>View order</DropdownMenuItem>
        {can("payments.create") && canRecordPayment(order) ? (
          <DropdownMenuItem onClick={() => onAction("payment", order)}>Record payment</DropdownMenuItem>
        ) : null}
        {can("orders.edit") && canComplete(order) ? (
          <DropdownMenuItem onClick={() => onAction("complete", order)}>Mark completed</DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => onAction("export", order)}>Export CSV</DropdownMenuItem>
        {(can("orders.refund") && canRefund(order)) || (can("orders.cancel") && canCancel(order)) ? (
          <DropdownMenuSeparator />
        ) : null}
        {can("orders.refund") && canRefund(order) ? (
          <DropdownMenuItem onClick={() => onAction("refund", order)}>Issue refund</DropdownMenuItem>
        ) : null}
        {can("orders.cancel") && canCancel(order) ? (
          <DropdownMenuItem
            onClick={() => onAction("cancel", order)}
            className="text-destructive focus:text-destructive"
          >
            Cancel order
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PendingOrdersPanel({
  onReview,
  actions,
}: {
  onReview: (id: string) => void;
  actions: OrderActions;
}) {
  const can = useCan();
  const [gateway, setGateway] = useState("all");
  const [state, setState] = useState("all");
  const [orderToReject, setOrderToReject] = useState<ApiOrder | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const { approve, processingId } = useApprovePayment();
  const { confirmPayment } = useOrderMutations();
  const { list, server, params, resetPage } = useServerOrders({
    status: "pending",
    payment_method: gateway === "all" ? undefined : (gateway as OrderListParams["payment_method"]),
    payment_status: state === "all" ? undefined : (state as OrderListParams["payment_status"]),
  });
  const stats = list.data?.stats;
  const rows = list.data?.items ?? [];
  const verifiable = rows.filter((o) => o.pendingPayment);
  const canVerify = can("payments.create");

  async function verifyAll() {
    setBulkBusy(true);
    let done = 0;
    const failed: string[] = [];
    for (const order of verifiable) {
      try {
        await confirmPayment(order.pendingPayment!.id);
        done++;
      } catch {
        failed.push(order.id);
      }
    }
    setBulkBusy(false);
    setBulkOpen(false);
    if (done) toast.success(`Verified ${done} ${done === 1 ? "payment" : "payments"}.`);
    if (failed.length) toast.error(`Couldn't verify ${failed.join(", ")}. Open the order to check.`);
  }

  const columns: Column<ApiOrder>[] = [
    {
      key: "id",
      header: "Order & Reference",
      sortValue: (row) => row.id,
      render: (row) => (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onReview(row.id)}
            className="font-mono text-xs font-semibold text-primary hover:underline block text-left"
          >
            {row.id}
          </button>
          <span className="block whitespace-nowrap text-[11px] text-muted-foreground mt-0.5">
            {formatDate(row.placedAt)}
          </span>
          {row.transactionRef && (
            <span className="inline-block whitespace-nowrap font-mono text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground mt-0.5">
              {row.transactionRef}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "student",
      header: "Student Learner",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="min-w-0 max-w-[170px]">
          <p className="truncate font-medium text-foreground">{row.studentName}</p>
          <p className="text-xs text-muted-foreground truncate">{row.studentEmail}</p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course Ordered",
      render: (row) => (
        <div className="min-w-0 max-w-[190px]">
          <p className="truncate text-sm font-medium text-foreground" title={row.courseTitle ?? undefined}>
            {row.courseTitle ?? "—"}
            {row.itemCount > 1 ? ` +${row.itemCount - 1} more` : ""}
          </p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <Badge variant="outline" className="text-[10px] font-normal py-0 h-4">
              {row.paymentMethodLabel ?? "Method not set"}
            </Badge>
          </div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount Due",
      align: "right",
      sortValue: (row) => row.total,
      render: (row) => (
        <div>
          <CurrencyDisplay amount={row.amountDue} decimals={false} />
          <span
            className={`text-[10px] font-medium block ${row.pendingPayment ? "text-warning" : "text-muted-foreground"}`}
          >
            {row.pendingPayment
              ? "Awaiting Verification"
              : row.paymentStatus === "partially_paid"
                ? "Part-paid"
                : "No payment yet"}
          </span>
        </div>
      ),
    },
    {
      key: "affiliate",
      header: "Attributed Partner",
      render: (row) =>
        attribution(row) ? (
          <div>
            <span className="text-xs font-medium text-foreground">{attribution(row)}</span>
            <span className="block text-[11px] text-muted-foreground">{row.sourceLabel}</span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground italic">Direct Purchase</span>
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) =>
        row.pendingPayment ? (
          <Badge className="whitespace-nowrap bg-warning-soft text-warning border-warning/30 text-xs gap-1 font-medium shadow-2xs">
            <span className="size-1.5 rounded-full bg-warning animate-pulse" />
            Pending Verification
          </Badge>
        ) : (
          <OrderStatusBadge order={row} />
        ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => {
        const isProcessing = processingId === row.id;
        return (
          <div className="flex items-center justify-end gap-1.5">
            {canVerify && row.pendingPayment ? (
              <Button
                type="button"
                size="sm"
                onClick={() => void approve(row)}
                disabled={isProcessing}
                className="h-8 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1 shadow-2xs"
              >
                <Check className="size-3.5" />
                {isProcessing ? "Verifying…" : "Approve"}
              </Button>
            ) : canVerify && canRecordPayment(row) ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => actions.run("payment", row)}
                className="h-8 px-2.5 text-xs gap-1"
              >
                <CreditCard className="size-3.5" />
                Record
              </Button>
            ) : null}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onReview(row.id)}
              className="h-8 px-2 text-xs"
              title="Inspect order and payments"
              aria-label={`Inspect ${row.id}`}
            >
              <Eye className="size-3.5 text-muted-foreground" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-foreground"
                >
                  <MoreHorizontal className="size-4" />
                  <span className="sr-only">More options</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => onReview(row.id)} className="cursor-pointer gap-2">
                  <Eye className="size-4 text-muted-foreground" />
                  <span>Inspect Order</span>
                </DropdownMenuItem>
                {canVerify && row.pendingPayment ? (
                  <>
                    <DropdownMenuItem
                      onClick={() => void approve(row)}
                      className="cursor-pointer gap-2 text-emerald-600 font-medium"
                    >
                      <Check className="size-4" />
                      <span>Approve Payment</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => setOrderToReject(row)}
                      className="cursor-pointer gap-2 text-destructive focus:text-destructive focus:bg-destructive-soft"
                    >
                      <XCircle className="size-4" />
                      <span>Reject Payment</span>
                    </DropdownMenuItem>
                  </>
                ) : null}
                {can("orders.cancel") && canCancel(row) ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => actions.run("cancel", row)}
                      className="cursor-pointer gap-2 text-destructive focus:text-destructive focus:bg-destructive-soft"
                    >
                      <Ban className="size-4" />
                      <span>Cancel Order</span>
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Pending Orders"
        description="Orders awaiting payment, bank transfer verification or mobile wallet confirmation."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={list.refetch}
              className="h-9 gap-1.5 shadow-2xs"
            >
              <RefreshCw className="size-3.5 text-muted-foreground" />
              Refresh
            </Button>
            {canVerify && verifiable.length > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => setBulkOpen(true)}
                className="h-9 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
              >
                <CheckCircle2 className="size-4" />
                Approve All ({verifiable.length})
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
        <StatCard
          label="Pending Orders"
          value={formatNumber(stats?.pending ?? 0)}
          changeLabel="Not yet paid in full"
          icon={<ShoppingCart className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Balance Due"
          value={formatCurrency(stats?.pendingAmount ?? 0)}
          changeLabel="Still to collect on pending orders"
          icon={<Banknote className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Awaiting Verification"
          value={formatNumber(stats?.awaitingVerification ?? 0)}
          changeLabel="Orders with a payment to check"
          icon={<Clock className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Part-paid"
          value={formatNumber(stats?.partiallyPaid ?? 0)}
          changeLabel="Pending orders with a balance left"
          icon={<CreditCard className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 pb-3">
        <span className="text-xs text-muted-foreground mr-1 flex items-center gap-1 font-medium">
          <Filter className="size-3" />
          Filter Gateway:
        </span>
        {["all", ...PAYMENT_METHODS].map((gw) => (
          <Button
            key={gw}
            type="button"
            variant={gateway === gw ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setGateway(gw);
              resetPage();
            }}
            className="h-7 px-3 text-xs"
          >
            {gw === "all" ? "All" : METHOD_LABEL[gw as keyof typeof METHOD_LABEL]}
          </Button>
        ))}
        <span className="ml-auto">
          <FilterSelect
            label="Payment state"
            value={state}
            onChange={(v) => {
              setState(v);
              resetPage();
            }}
            options={[
              { value: "all", label: "Any payment state" },
              { value: "awaiting_verification", label: "Awaiting verification" },
              { value: "unpaid", label: "Unpaid" },
              { value: "partially_paid", label: "Partially paid" },
            ]}
          />
        </span>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        filters={<ExportButton params={params} name="pending-orders" label="Export" />}
        server={server}
        searchPlaceholder="Search by student, course, order ID or transaction ref…"
        emptyTitle="No pending orders"
        emptyDescription="Every order has been paid, cancelled or refunded."
      />

      <RejectPaymentDialog
        payment={orderToReject?.pendingPayment ?? null}
        orderId={orderToReject?.id ?? ""}
        onClose={() => setOrderToReject(null)}
      />

      <Dialog open={bulkOpen} onOpenChange={(open) => !open && !bulkBusy && setBulkOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              Approve {verifiable.length} {verifiable.length === 1 ? "payment" : "payments"}?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Verifies the payment awaiting verification on each order shown on this page (
              {formatCurrency(verifiable.reduce((sum, o) => sum + (o.pendingPayment?.amount ?? 0), 0))} in
              total). Students are not enrolled automatically.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
            {verifiable.map((o) => (
              <li key={o.id} className="flex justify-between gap-2">
                <span className="font-mono">{o.id}</span>
                <span className="truncate text-muted-foreground">{o.studentName}</span>
                <span className="tabular">{formatCurrency(o.pendingPayment?.amount ?? 0)}</span>
              </li>
            ))}
          </ul>
          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button variant="outline" size="sm" onClick={() => setBulkOpen(false)} disabled={bulkBusy}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void verifyAll()}
              disabled={bulkBusy}
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {bulkBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              Approve all
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CompletedOrdersPanel({
  onReview,
  actions,
}: {
  onReview: (id: string) => void;
  actions: OrderActions;
}) {
  const { list, server, params } = useServerOrders({ payment_status: "paid" });
  const stats = list.data?.stats;
  const paidInFull = (stats?.paid ?? 0) - (stats?.partiallyRefunded ?? 0);
  const fulfilmentBase = (stats?.confirmed ?? 0) + (stats?.completed ?? 0);

  const columns: Column<ApiOrder>[] = [
    {
      key: "id",
      header: "Order ID",
      sortValue: (row) => row.id,
      render: (row) => (
        <button
          type="button"
          onClick={() => onReview(row.id)}
          className="font-mono text-xs font-semibold text-foreground hover:text-primary hover:underline"
        >
          {row.id}
        </button>
      ),
    },
    {
      key: "student",
      header: "Student",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.studentName}</p>
          <p className="text-xs text-muted-foreground">{row.studentEmail}</p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course",
      render: (row) => (
        <span className="text-muted-foreground text-xs">
          {row.courseTitle ?? "—"}
          {row.itemCount > 1 ? ` +${row.itemCount - 1} more` : ""}
        </span>
      ),
    },
    {
      key: "paid",
      header: "Amount Paid",
      align: "right",
      sortValue: (row) => row.amountPaid,
      render: (row) => <CurrencyDisplay amount={row.amountPaid} decimals={false} />,
    },
    {
      key: "affiliate",
      header: "Attributed Partner",
      render: (row) => (
        <div>
          <span className="text-xs font-medium text-foreground">{attribution(row) ?? "Direct"}</span>
          <span className="block text-[11px] text-muted-foreground">{row.paymentMethodLabel ?? ""}</span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <OrderStatusBadge order={row} />,
    },
    {
      key: "date",
      header: "Settled Date",
      sortValue: (row) => row.paidAt ?? row.placedAt,
      render: (row) => (
        <span className="text-xs text-muted-foreground">{formatDate(row.paidAt ?? row.placedAt)}</span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Completed Orders"
        description="Orders paid in full. Mark them completed once the student has been onboarded."
        actions={<ExportButton params={params} name="completed-orders" label="Export CSV" />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
        <StatCard
          label="Completed Orders"
          value={formatNumber(paidInFull)}
          changeLabel="Paid in full, no refunds"
          icon={<CheckCircle2 className="size-4 text-success" />}
          loading={list.loading}
        />
        <StatCard
          label="Settled Revenue"
          value={formatCurrency(stats?.settledAmount ?? 0)}
          changeLabel="Paid orders, net of refunds"
          icon={<TrendingUp className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Marked Completed"
          value={formatNumber(stats?.completed ?? 0)}
          changeLabel={`${formatNumber(stats?.confirmed ?? 0)} paid, not yet completed`}
          icon={<Users className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Fulfillment Rate"
          value={pct(stats?.completed ?? 0, fulfilmentBase)}
          changeLabel="Paid orders marked completed"
          icon={<ShoppingCart className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        filters={<span />}
        server={server}
        searchPlaceholder="Search completed orders by student, ID, or course…"
        emptyTitle="No completed orders found"
        emptyDescription="Orders show here once they are paid in full."
        rowActions={(row) => <OrderRowMenu order={row} onView={() => onReview(row.id)} onAction={actions.run} />}
      />
    </>
  );
}

function RefundedOrdersPanel({ onReview }: { onReview: (id: string) => void }) {
  const { list, server, params } = useServerOrders({ payment_status: "refunded_any" });
  const stats = list.data?.stats;
  const refundedCount = (stats?.refunded ?? 0) + (stats?.partiallyRefunded ?? 0);
  const everPaid = (stats?.confirmed ?? 0) + (stats?.completed ?? 0) + (stats?.refunded ?? 0);

  const columns: Column<ApiOrder>[] = [
    {
      key: "id",
      header: "Order ID",
      sortValue: (row) => row.id,
      render: (row) => (
        <button
          type="button"
          onClick={() => onReview(row.id)}
          className="font-mono text-xs font-semibold text-foreground hover:text-primary hover:underline"
        >
          {row.id}
        </button>
      ),
    },
    {
      key: "student",
      header: "Student",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.studentName}</p>
          <p className="text-xs text-muted-foreground">{row.studentEmail}</p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course",
      render: (row) => <span className="text-muted-foreground text-xs">{row.courseTitle ?? "—"}</span>,
    },
    {
      key: "amount",
      header: "Amount Refunded",
      align: "right",
      sortValue: (row) => row.total,
      render: (row) => (
        <div>
          <span className="text-destructive font-semibold">
            -<CurrencyDisplay amount={row.amountRefunded} decimals={false} />
          </span>
          <span className="block text-[11px] text-muted-foreground">
            of {formatCurrency(row.amountPaid)} paid
          </span>
        </div>
      ),
    },
    {
      key: "notes",
      header: "Refund Reason",
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.refundReason ?? "—"}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <OrderStatusBadge order={row} />,
    },
    {
      key: "date",
      header: "Date",
      sortValue: (row) => row.refundedAt ?? row.placedAt,
      render: (row) => (
        <span className="text-xs text-muted-foreground">
          {formatDate(row.refundedAt ?? row.placedAt)}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Refunded Orders"
        description="Orders refunded in full or in part. Original payments are kept alongside each refund."
        actions={<ExportButton params={params} name="refunded-orders" label="Export Refund Log" />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
        <StatCard
          label="Total Refunded"
          value={formatNumber(refundedCount)}
          changeLabel={`${formatNumber(stats?.refunded ?? 0)} in full · ${formatNumber(stats?.partiallyRefunded ?? 0)} in part`}
          icon={<RotateCcw className="size-4 text-destructive" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Refunded Volume"
          value={formatCurrency(stats?.refundedAmount ?? 0)}
          changeLabel="Total returned to students"
          icon={<ArrowDownLeft className="size-4 text-destructive" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Refund Rate"
          value={pct(refundedCount, everPaid)}
          changeLabel="Of orders that were paid"
          icon={<ShieldAlert className="size-4" />}
          loading={list.loading}
        />
        <StatCard
          label="Net Revenue"
          value={formatCurrency(stats?.revenue ?? 0)}
          changeLabel="All payments, net of refunds"
          icon={<Users className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        filters={<span />}
        server={server}
        searchPlaceholder="Search refunded orders by student, ID, or course…"
        emptyTitle="No refunded orders"
        emptyDescription="Refunds show here once they are issued."
      />
    </>
  );
}

function CancelledOrdersPanel({ onReview }: { onReview: (id: string) => void }) {
  const { list, server, params } = useServerOrders({ status: "cancelled" });
  const stats = list.data?.stats;

  const columns: Column<ApiOrder>[] = [
    {
      key: "id",
      header: "Order ID",
      sortValue: (row) => row.id,
      render: (row) => (
        <button
          type="button"
          onClick={() => onReview(row.id)}
          className="font-mono text-xs font-semibold text-foreground hover:text-primary hover:underline"
        >
          {row.id}
        </button>
      ),
    },
    {
      key: "student",
      header: "Student",
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div>
          <p className="font-medium text-foreground">{row.studentName}</p>
          <p className="text-xs text-muted-foreground">{row.studentEmail}</p>
        </div>
      ),
    },
    {
      key: "course",
      header: "Course",
      render: (row) => <span className="text-muted-foreground text-xs">{row.courseTitle ?? "—"}</span>,
    },
    {
      key: "amount",
      header: "Order Amount",
      align: "right",
      sortValue: (row) => row.total,
      render: (row) => <CurrencyDisplay amount={row.total} decimals={false} />,
    },
    {
      key: "notes",
      header: "Cancellation Reason",
      render: (row) => (
        <span className="text-xs text-muted-foreground">{row.cancelReason ?? "—"}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <OrderStatusBadge order={row} />,
    },
    {
      key: "date",
      header: "Date",
      sortValue: (row) => row.cancelledAt ?? row.placedAt,
      render: (row) => (
        <span className="text-xs text-muted-foreground">
          {formatDate(row.cancelledAt ?? row.placedAt)}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Cancelled Orders"
        description="Orders cancelled before any money was kept — unpaid, duplicate or rejected deposits."
        actions={<ExportButton params={params} name="cancelled-orders" label="Export Log" />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 pb-2">
        <StatCard
          label="Cancelled Orders"
          value={formatNumber(stats?.cancelled ?? 0)}
          changeLabel="Non-fulfilled orders"
          icon={<XCircle className="size-4 text-destructive" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Uncaptured Volume"
          value={formatCurrency(stats?.cancelledAmount ?? 0)}
          changeLabel="Order value never collected"
          icon={<AlertCircle className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Cancellation Rate"
          value={pct(stats?.cancelled ?? 0, stats?.total ?? 0)}
          changeLabel="Of all orders"
          icon={<ShoppingCart className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Rejected Payments"
          value={formatNumber(stats?.failedPayments ?? 0)}
          changeLabel="Failed or rejected verifications"
          icon={<Users className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        filters={<span />}
        server={server}
        searchPlaceholder="Search cancelled orders by student, ID, or course…"
        emptyTitle="No cancelled orders"
        emptyDescription="Cancelled orders show here."
      />
    </>
  );
}

/** Order inspection: amounts, student, courses, payments and every action the lifecycle allows. */
function OrderReviewDialog({
  id,
  onClose,
  actions,
}: {
  id: string | null;
  onClose: () => void;
  actions: OrderActions;
}) {
  const can = useCan();
  const order = useOrder(id);
  const detail = order.data;
  const { approve, processingId } = useApprovePayment();
  const { enrollItem } = useOrderMutations();
  const [rejecting, setRejecting] = useState<{ id: string; amount: number } | null>(null);
  const [enrolling, setEnrolling] = useState<number | null>(null);
  const o = detail?.order;
  const paid = o?.status === "confirmed" || o?.status === "completed";
  const canEnroll = can("enrollments.create") && can("orders.edit");

  // Lifecycle actions open their own dialog; close this one first.
  const run = (action: Parameters<OrderActions["run"]>[0]) => {
    if (!o) return;
    onClose();
    actions.run(action, o);
  };

  async function enroll(itemId: number, title: string) {
    if (!o) return;
    setEnrolling(itemId);
    try {
      await enrollItem(o.id, itemId);
      toast.success(`${o.studentName} enrolled in ${title}.`);
    } catch (error) {
      toast.error(orderErrorMessage(error, "Couldn't create the enrollment."));
    } finally {
      setEnrolling(null);
    }
  }

  return (
    <>
      <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pr-6">
              <DialogTitle className="text-base flex items-center gap-2">
                <FileCheck className="size-4.5 text-primary" />
                Order {id}
              </DialogTitle>
              {o ? <OrderStatusBadge order={o} /> : null}
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              {o
                ? `Placed ${formatDateTime(o.placedAt)} · ${o.sourceLabel}`
                : "Review the order, its payments and the courses on it."}
            </DialogDescription>
          </DialogHeader>

          {order.loading ? (
            <div className="space-y-3 py-3" aria-busy="true">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
          ) : order.error ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              We couldn't load this order.{" "}
              <button type="button" className="text-primary underline" onClick={order.refetch}>
                Try again
              </button>
            </p>
          ) : !detail || !o ? (
            <p className="py-6 text-center text-sm text-muted-foreground">This order no longer exists.</p>
          ) : (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 grid grid-cols-3 gap-3">
                <div>
                  <span className="text-[11px] text-muted-foreground block">Order Total</span>
                  <span className="text-xl font-bold text-foreground">{formatCurrency(o.total)}</span>
                  {o.discount > 0 ? (
                    <span className="block text-[11px] text-success">
                      −{formatCurrency(o.discount)} discount{o.couponCode ? ` (${o.couponCode})` : ""}
                    </span>
                  ) : null}
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">Paid</span>
                  <span className="text-sm font-semibold text-foreground">{formatCurrency(o.amountPaid)}</span>
                  {o.amountRefunded > 0 ? (
                    <span className="block text-[11px] text-destructive">
                      −{formatCurrency(o.amountRefunded)} refunded
                    </span>
                  ) : null}
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-muted-foreground block">Balance Due</span>
                  <span
                    className={`text-sm font-semibold ${o.amountDue > 0 && o.status !== "cancelled" ? "text-warning-foreground" : "text-foreground"}`}
                  >
                    {formatCurrency(o.status === "cancelled" ? 0 : o.amountDue)}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    {PAYMENT_STATUS_LABEL[o.paymentStatus]}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-card p-3 space-y-1">
                  <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
                    <User className="size-3 text-primary" />
                    Student Details
                  </span>
                  <p className="font-semibold text-foreground">{detail.customer.name}</p>
                  <p className="text-muted-foreground truncate">{detail.customer.email}</p>
                  <p className="text-muted-foreground font-mono">{detail.customer.phone || "—"}</p>
                  <p className="text-[11px] text-muted-foreground">{detail.customer.id}</p>
                </div>

                <div className="rounded-lg border border-border bg-card p-3 space-y-1">
                  <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
                    <CreditCard className="size-3 text-primary" />
                    Payment Channel
                  </span>
                  <p className="font-semibold text-foreground">{o.paymentMethodLabel ?? "Not set"}</p>
                  <p className="font-mono text-[11px] text-primary">{o.transactionRef ?? "No payment yet"}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {o.paidAt ? `Paid ${formatDate(o.paidAt)}` : "Not paid"}
                  </p>
                  {o.affiliate ? (
                    <p className="text-[11px] text-muted-foreground">
                      Affiliate: <strong className="text-foreground">{o.affiliate.name}</strong> ({o.affiliate.code})
                    </p>
                  ) : null}
                  {o.salesAgent ? (
                    <p className="text-[11px] text-muted-foreground">
                      Sales agent: <strong className="text-foreground">{o.salesAgent.name}</strong>
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-card text-xs">
                <p className="border-b border-border px-3 py-2 text-[11px] font-medium text-muted-foreground">
                  Courses ({detail.items.length})
                </p>
                <ul className="divide-y divide-border">
                  {detail.items.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground text-sm">{item.courseTitle}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatCurrency(item.unitPrice)} × {item.quantity}
                          {item.discount > 0 ? ` − ${formatCurrency(item.discount)}` : ""} ={" "}
                          {formatCurrency(item.total)}
                        </p>
                      </div>
                      {item.enrollment ? (
                        <span className="shrink-0 text-right">
                          <span className="block font-mono text-[11px]">{item.enrollment.id}</span>
                          <span className="block text-[11px] capitalize text-muted-foreground">
                            {item.enrollment.status}
                          </span>
                        </span>
                      ) : paid && canEnroll ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0 text-xs"
                          disabled={enrolling !== null}
                          onClick={() => void enroll(item.id, item.courseTitle)}
                        >
                          {enrolling === item.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <GraduationCap className="size-3" />
                          )}
                          Enroll
                        </Button>
                      ) : (
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {paid ? "Not enrolled" : "Enroll after payment"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              {detail.paymentsVisible ? (
                <div className="rounded-lg border border-border bg-card text-xs">
                  <p className="border-b border-border px-3 py-2 text-[11px] font-medium text-muted-foreground">
                    Payments & refunds ({detail.payments.length})
                  </p>
                  {detail.payments.length === 0 ? (
                    <p className="px-3 py-3 text-muted-foreground">No payments recorded yet.</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {detail.payments.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <p className="font-medium text-foreground">
                              {p.type === "refund" ? "Refund" : p.methodLabel} ·{" "}
                              <span className="font-mono">{p.id}</span>
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {formatDateTime(p.paidAt ?? p.createdAt)}
                              {p.reason ? ` · ${p.reason}` : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className={`tabular font-semibold ${p.type === "refund" ? "text-destructive" : ""}`}>
                              {p.type === "refund" ? "−" : ""}
                              {formatCurrency(p.amount)}
                            </span>
                            {p.type === "payment" ? (
                              <span
                                className={`rounded-full px-1.5 py-px text-[10px] font-semibold ${PAYMENT_ROW_STATUS[p.status].className}`}
                              >
                                {PAYMENT_ROW_STATUS[p.status].label}
                              </span>
                            ) : null}
                            {p.type === "payment" && p.status === "pending" && can("payments.create") ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs text-destructive hover:text-destructive"
                                onClick={() => setRejecting({ id: p.id, amount: p.amount })}
                              >
                                Reject
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              {o.notes || o.cancelReason ? (
                <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs space-y-1">
                  <span className="text-[11px] font-semibold text-warning flex items-center gap-1">
                    <AlertTriangle className="size-3" />
                    {o.cancelReason ? "Cancellation reason" : "Order notes"}
                  </span>
                  <p className="text-foreground text-[11px] leading-relaxed">
                    {o.cancelReason ?? o.notes}
                  </p>
                </div>
              ) : null}

              <p className="text-[11px] text-muted-foreground">
                Commissions for this order are calculated in the Commissions module.
              </p>
            </div>
          )}

          {o ? (
            <DialogFooter className="flex-wrap gap-2 sm:gap-2 border-t border-border pt-3">
              {can("orders.cancel") && canCancel(o) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => run("cancel")}
                  className="text-xs text-destructive hover:bg-destructive-soft hover:text-destructive border-destructive/30"
                >
                  Cancel Order
                </Button>
              ) : null}
              {can("orders.refund") && canRefund(o) ? (
                <Button type="button" variant="outline" size="sm" className="text-xs" onClick={() => run("refund")}>
                  <RotateCcw className="size-3.5" />
                  Refund
                </Button>
              ) : null}
              {can("orders.edit") && canComplete(o) ? (
                <Button type="button" variant="outline" size="sm" className="text-xs" onClick={() => run("complete")}>
                  <CheckCircle2 className="size-3.5" />
                  Mark Completed
                </Button>
              ) : null}
              {can("payments.create") && o.pendingPayment ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRejecting(o.pendingPayment)}
                    className="text-xs text-destructive hover:bg-destructive-soft hover:text-destructive border-destructive/30"
                  >
                    Reject Payment
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={processingId === o.id}
                    onClick={() => void approve(o)}
                    className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                  >
                    {processingId === o.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Check className="size-3.5" />
                    )}
                    Approve Payment
                  </Button>
                </>
              ) : can("payments.create") && canRecordPayment(o) ? (
                <Button type="button" size="sm" className="text-xs gap-1.5" onClick={() => run("payment")}>
                  <CreditCard className="size-3.5" />
                  Record Payment
                </Button>
              ) : null}
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>

      <RejectPaymentDialog payment={rejecting} orderId={o?.id ?? ""} onClose={() => setRejecting(null)} />
    </>
  );
}
