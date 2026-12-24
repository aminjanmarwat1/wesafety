import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  BadgeCheck,
  CalendarClock,
  CalendarDays,
  Clock,
  Coins,
  Download,
  Eye,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  ShieldCheck,
  Undo2,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataCard, StatCard } from "@/components/common/StatCard";
import { DataTable, type Column, type ServerTableState } from "@/components/common/DataTable";
import type {
  ApiCommission,
  ApiCommissionStatus,
  CommissionListParams,
  CommissionSort,
} from "@/api/commissions";
import {
  presetFrom,
  useCommissionDetail,
  useCommissionOptions,
  useCommissionsList,
} from "@/hooks/useCommissions";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "@/components/admin/affiliates/AffiliateBits";
import { CommissionStatusBadge } from "@/components/admin/commissions/CommissionBits";
import { CommissionRulesManager } from "@/components/admin/commissions/CommissionRulesManager";
import { EVENT_ICONS, calculationLines } from "@/components/admin/commissions/CommissionDetailPage";
import {
  MonthlyChart,
  exportCommissions,
} from "@/components/admin/commissions/CommissionsListPage";
import {
  DATE_PRESETS,
  STATUS_META,
  type DatePreset,
} from "@/components/admin/commissions/commissionMeta";
import { useCommissionActions } from "@/components/admin/commissions/useCommissionActions";
import { formatDay } from "@/components/admin/students/studentMeta";

export const Route = createFileRoute("/_shell/commissions/")({
  head: () => ({
    meta: [
      { title: "Commissions Ledger — TST Partner Platform" },
      {
        name: "description",
        content:
          "Affiliate commissions on paid, attributed orders — pending, available, paid and reversed.",
      },
      { property: "og:title", content: "Commissions Ledger — TST Partner Platform" },
      {
        property: "og:description",
        content: "Review, approve and reverse affiliate commission entries.",
      },
    ],
  }),
  component: CommissionsIndexPage,
});

const PAGE_SIZE = 10;
const SORTS: Record<string, CommissionSort> = {
  partner: "affiliate",
  base: "amount",
  amount: "commission",
  status: "status",
  date: "date",
};

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 max-w-[200px] rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Search (debounced), sorting and paging for a server-side commissions table. */
function useServerCommissions(base: CommissionListParams) {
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
  const params: CommissionListParams = {
    ...base,
    search: q || undefined,
    sort: sort ? SORTS[sort.key] : "date",
    direction: sort?.dir ?? "desc",
  };
  const list = useCommissionsList({ ...params, page, per_page: PAGE_SIZE });
  const server: ServerTableState = {
    search,
    onSearchChange: setSearch,
    sort,
    onSortChange: (key) => {
      setSort((cur) =>
        cur?.key === key
          ? { key, dir: cur.dir === "asc" ? "desc" : "asc" }
          : { key, dir: key === "partner" ? "asc" : "desc" },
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

function CommissionsIndexPage() {
  const [activeTab, setActiveTab] = useState("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const actions = useCommissionActions();
  const summary = useCommissionsList({ per_page: 1 });
  const stats = summary.data?.stats;

  return (
    <PageContainer>
      <PageHeader
        title="Commission Ledger"
        description="Every affiliate commission earned on paid, attributed order items — calculated by the server from real orders and payments."
        actions={
          <Button
            size="sm"
            className="h-9 gap-1.5 shadow-sm"
            onClick={() => setActiveTab("pending")}
          >
            <Clock className="size-4" />
            Pending Validation ({formatNumber(stats?.pending.count ?? 0)})
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex-wrap">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="available">Available</TabsTrigger>
          <TabsTrigger value="paid">Paid</TabsTrigger>
          <TabsTrigger value="reversed">Reversed</TabsTrigger>
          <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
          <TabsTrigger value="rules">Commission Rules</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Commission"
              value={formatCurrency(stats?.total.amount ?? 0, { compact: true })}
              changeLabel={`${formatNumber(stats?.total.count ?? 0)} payable entries`}
              icon={<Coins className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
            <StatCard
              label="Pending Validation"
              value={formatCurrency(stats?.pending.amount ?? 0, { compact: true })}
              changeLabel={`${formatNumber(stats?.pending.count ?? 0)} in the validation period`}
              icon={<Clock className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
            <StatCard
              label="Available for Payout"
              value={formatCurrency(stats?.available.amount ?? 0, { compact: true })}
              changeLabel={`${formatNumber(stats?.available.count ?? 0)} validated`}
              icon={<Wallet className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
            <StatCard
              label="Settled & Paid"
              value={formatCurrency(stats?.paid.amount ?? 0, { compact: true })}
              changeLabel={`${formatNumber(stats?.paid.count ?? 0)} paid out`}
              icon={<ShieldCheck className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Reversed"
              value={formatCurrency(stats?.reversed.amount ?? 0, { compact: true })}
              changeLabel={`${formatNumber(stats?.reversed.count ?? 0)} reversed · refunds included`}
              icon={<Undo2 className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
            <StatCard
              label="This Month"
              value={formatCurrency(stats?.thisMonth ?? 0, { compact: true })}
              changeLabel="payable commission earned"
              icon={<CalendarDays className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
            <StatCard
              label="Previous Month"
              value={formatCurrency(stats?.previousMonth ?? 0, { compact: true })}
              changeLabel="payable commission earned"
              icon={<CalendarClock className="size-4" />}
              loading={summary.loading}
              error={summary.error}
            />
          </div>
          {stats && stats.all > 0 ? (
            <DataCard
              title="Commission by month"
              description="Payable commission earned, last 12 months"
            >
              <MonthlyChart data={stats.months} />
            </DataCard>
          ) : null}
          <CommissionsPanel onView={setDetailId} onAction={actions.run} />
        </TabsContent>

        {(["pending", "available", "paid", "reversed", "cancelled"] as const).map((status) => (
          <TabsContent key={status} value={status}>
            <StatusPanel status={status} onView={setDetailId} onAction={actions.run} />
          </TabsContent>
        ))}

        <TabsContent value="rules">
          <RulesPanel />
        </TabsContent>
      </Tabs>

      <CommissionDialog id={detailId} onClose={() => setDetailId(null)} onAction={actions.run} />
      {actions.dialogs}
    </PageContainer>
  );
}

type Run = ReturnType<typeof useCommissionActions>["run"];

function useColumns(onView: (id: string) => void, onAction: Run): Column<ApiCommission>[] {
  const can = useCan();
  return [
    {
      key: "partner",
      header: "Partner & Channel",
      sortValue: (row) => row.affiliate.name,
      render: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {initials(row.affiliate.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{row.affiliate.name}</p>
            <p className="text-xs text-muted-foreground">
              Affiliate · <span className="font-mono text-[11px]">{row.id}</span>
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "order",
      header: "Source Order & Course",
      render: (row) => (
        <div className="min-w-0 max-w-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-foreground">{row.order.id}</span>
            {row.customer ? (
              <span className="truncate text-[11px] text-muted-foreground">
                • {row.customer.name}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {row.course?.title ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "base",
      header: "Order Value",
      align: "right",
      sortValue: (row) => row.basis,
      render: (row) => <span className="tabular text-xs">{formatCurrency(row.basis)}</span>,
    },
    {
      key: "rate",
      header: "Commission Rate",
      align: "right",
      render: (row) => (
        <div className="text-right">
          <Badge variant="outline" className="font-mono text-[11px]">
            {row.rateSummary}
          </Badge>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{row.ruleSourceLabel}</p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Earned Commission",
      align: "right",
      sortValue: (row) => row.payable,
      render: (row) => {
        const voided = row.status === "cancelled" || row.status === "reversed";
        return (
          <div className="text-right">
            <span
              className={cn(
                "tabular text-sm font-semibold",
                voided
                  ? "text-muted-foreground line-through"
                  : "text-emerald-600 dark:text-emerald-400",
              )}
            >
              {formatCurrency(voided ? row.amount : row.payable)}
            </span>
            {!voided && row.reversedAmount > 0 ? (
              <p className="text-[10px] text-muted-foreground">
                −{formatCurrency(row.reversedAmount)} refunded
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Ledger Status",
      sortValue: (row) => row.status,
      render: (row) => (
        <div>
          <CommissionStatusBadge status={row.status} />
          {row.status === "pending" ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Available {formatDay(row.validationEndsAt)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "date",
      header: "Earned Date",
      sortValue: (row) => row.earnedAt,
      render: (row) => (
        <span className="text-xs text-muted-foreground">{formatDay(row.earnedAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          {row.status === "pending" && can("commissions.edit") ? (
            <Button
              size="icon"
              aria-label="Approve"
              title="Approve early"
              onClick={() => onAction("approve", row)}
              className="size-8 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
            >
              <BadgeCheck className="size-4" />
            </Button>
          ) : null}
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
              <DropdownMenuItem onClick={() => onView(row.id)}>
                <Eye className="mr-2 size-4 text-muted-foreground" />
                Inspect Audit Trail
              </DropdownMenuItem>
              {(row.status === "cancelled" || row.status === "reversed") &&
              (row.voidSource === "manual" || row.voidSource === "referral") &&
              can("commissions.reverse") ? (
                <DropdownMenuItem onClick={() => onAction("restore", row)}>
                  <RotateCcw className="mr-2 size-4 text-muted-foreground" />
                  Restore
                </DropdownMenuItem>
              ) : null}
              {(row.status === "pending" || row.status === "available" || row.status === "paid") &&
              can("commissions.reverse") ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => onAction("reverse", row)}
                    className="text-destructive focus:text-destructive"
                  >
                    <XCircle className="mr-2 size-4" />
                    {row.status === "pending" ? "Cancel Commission" : "Reverse Commission"}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];
}

/** "All" tab: every commission with server-side filters. */
function CommissionsPanel({ onView, onAction }: { onView: (id: string) => void; onAction: Run }) {
  const options = useCommissionOptions();
  const [status, setStatus] = useState<ApiCommissionStatus | "all">("all");
  const [affiliate, setAffiliate] = useState("all");
  const [course, setCourse] = useState("all");
  const [date, setDate] = useState<DatePreset>("all");
  const [exporting, setExporting] = useState(false);
  const { list, server, params, resetPage, searching } = useServerCommissions({
    status: status === "all" ? undefined : status,
    affiliate: affiliate === "all" ? undefined : affiliate,
    course: course === "all" ? undefined : course,
    date_from: presetFrom(date),
  });
  const columns = useColumns(onView, onAction);
  const filtered =
    searching || status !== "all" || affiliate !== "all" || course !== "all" || date !== "all";
  const set =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      resetPage();
    };

  return (
    <DataTable
      columns={columns}
      rows={list.data?.items ?? []}
      getRowId={(row) => row.id}
      loading={list.loading}
      error={list.error}
      onRetry={list.refetch}
      searchPlaceholder="Search commissions by partner, order, learner, course or ID…"
      filters={
        <>
          <FilterSelect
            label="Status"
            value={status}
            onChange={set((v) => setStatus(v as ApiCommissionStatus | "all"))}
            options={[
              { value: "all", label: "All statuses" },
              ...(["pending", "available", "paid", "reversed", "cancelled"] as const).map((s) => ({
                value: s,
                label: STATUS_META[s].label,
              })),
            ]}
          />
          <FilterSelect
            label="Affiliate"
            value={affiliate}
            onChange={set(setAffiliate)}
            options={[
              { value: "all", label: "All affiliates" },
              ...(options.data?.affiliates ?? []).map((a) => ({ value: a.id, label: a.name })),
            ]}
          />
          <FilterSelect
            label="Course"
            value={course}
            onChange={set(setCourse)}
            options={[
              { value: "all", label: "All courses" },
              ...(options.data?.courses ?? []).map((c) => ({ value: c.code, label: c.title })),
            ]}
          />
          <FilterSelect
            label="Date"
            value={date}
            onChange={set((v) => setDate(v as DatePreset))}
            options={DATE_PRESETS.map((d) => ({ value: d.id, label: d.label }))}
          />
        </>
      }
      toolbarActions={
        <Button
          variant="outline"
          size="sm"
          className="h-9 gap-1.5"
          disabled={exporting || !list.data?.pagination.total}
          onClick={async () => {
            setExporting(true);
            try {
              toast.success(`Exported ${await exportCommissions(params)} commissions.`);
            } catch {
              toast.error("Couldn't export commissions.");
            } finally {
              setExporting(false);
            }
          }}
        >
          {exporting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          Export CSV
        </Button>
      }
      server={server}
      emptyTitle={filtered ? "No commissions match your filters" : "No commissions yet"}
      emptyDescription={
        filtered
          ? "Try a different search or filter."
          : "Commission entries are created automatically when an attributed order is paid."
      }
    />
  );
}

const PANEL_TEXT: Record<
  "pending" | "available" | "paid" | "reversed" | "cancelled",
  { title: string; description: string; empty: string }
> = {
  pending: {
    title: "Pending Commissions",
    description:
      "Earned on paid orders and waiting out the validation period. They become available automatically; approve early only when you're sure no refund is coming.",
    empty: "No commissions are in validation.",
  },
  available: {
    title: "Available Commissions",
    description:
      "Validated and credited to the affiliate's wallet. Affiliates are paid from their wallet balance through Payouts.",
    empty: "No commissions are available yet.",
  },
  paid: {
    title: "Paid Commissions",
    description:
      "Commissions marked paid. Payouts pay out wallet balances, not individual commissions, so payouts never mark a commission paid.",
    empty: "No commissions have been paid out.",
  },
  reversed: {
    title: "Reversed Commissions",
    description:
      "Refunded in full or clawed back by staff. The original record and every reversal are kept.",
    empty: "No reversed commissions.",
  },
  cancelled: {
    title: "Cancelled Commissions",
    description:
      "Voided before they became available — cancelled orders, rejected referrals or staff decisions.",
    empty: "No cancelled commissions.",
  },
};

function StatusPanel({
  status,
  onView,
  onAction,
}: {
  status: "pending" | "available" | "paid" | "reversed" | "cancelled";
  onView: (id: string) => void;
  onAction: Run;
}) {
  const { list, server } = useServerCommissions({ status });
  const columns = useColumns(onView, onAction);
  const s = list.data?.stats;
  const bucket = s?.[status];
  const text = PANEL_TEXT[status];
  return (
    <>
      <PageHeader title={text.title} description={text.description} />
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          label={`${STATUS_META[status].label} amount`}
          value={formatCurrency(bucket?.amount ?? 0)}
          icon={<Wallet className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Entries"
          value={formatNumber(bucket?.count ?? 0)}
          changeLabel={STATUS_META[status].hint}
          icon={<Coins className="size-4" />}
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
        searchPlaceholder={`Search ${STATUS_META[status].label.toLowerCase()} commissions…`}
        server={server}
        emptyTitle={text.empty}
        emptyDescription="Entries appear here as orders are paid, validated, refunded or reviewed."
      />
    </>
  );
}

function RulesPanel() {
  const options = useCommissionOptions();
  const days = options.data?.validationDays ?? 14;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Commission Policies & Rules"
        description="How commissions are calculated, validated and reversed — and the rules that set the rates."
      />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Clock className="size-5 text-primary" />
              <h3 className="font-bold text-foreground">Validation Period</h3>
            </div>
            <Badge className="border-primary/20 bg-primary/10 text-xs text-primary">
              {days} Days
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Commissions stay <strong>Pending</strong> for {days} days after the order is paid
            (Asia/Karachi calendar days), then become <strong>Available</strong> automatically.
          </p>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-bold text-foreground">Refund Clawback</h3>
            </div>
            <Badge className="border-emerald-500/30 bg-emerald-500/15 text-xs text-emerald-600 dark:text-emerald-400">
              Automatic
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            A partial refund reduces the commission in proportion; a full refund reverses it.
            Reversals never go below zero and are kept as an audit trail.
          </p>
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Coins className="size-5 text-amber-500" />
              <h3 className="font-bold text-foreground">Payouts</h3>
            </div>
            <Badge className="border-amber-500/30 bg-amber-500/15 text-xs text-amber-600 dark:text-amber-400">
              Not live yet
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Available commissions are credited to the affiliate&apos;s wallet; payouts are made from
            the wallet balance and never mark individual commissions paid.
          </p>
        </div>
      </div>
      <CommissionRulesManager />
    </div>
  );
}

/** Audit trail for one commission (server calculation, rule snapshot, timeline). */
function CommissionDialog({
  id,
  onClose,
  onAction,
}: {
  id: string | null;
  onClose: () => void;
  onAction: Run;
}) {
  const q = useCommissionDetail(id);
  const d = q.data;
  const c = d?.commission;
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between pr-6">
            <div>
              <Badge variant="outline" className="mb-1 font-mono text-xs">
                {id}
              </Badge>
              <DialogTitle className="text-lg font-bold">Commission Audit Trail</DialogTitle>
              <DialogDescription>
                {c ? `${c.affiliate.name} · ${c.order.id} · ${c.course?.title ?? ""}` : "Loading…"}
              </DialogDescription>
            </div>
            {c ? <CommissionStatusBadge status={c.status} /> : null}
          </div>
        </DialogHeader>
        {q.error ? (
          <p className="text-sm text-destructive">Couldn't load this commission.</p>
        ) : !d || !c ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <div className="space-y-4 py-1 text-xs">
            <div className="rounded-xl border border-border bg-muted/40 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Affiliate
                  </p>
                  <p className="mt-0.5 text-base font-bold text-foreground">{c.affiliate.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{c.affiliate.code}</p>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-muted-foreground">Payable</span>
                  <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(c.payable)}
                  </p>
                </div>
              </div>
            </div>
            <dl className="divide-y divide-border rounded-xl border border-border bg-card px-3">
              {calculationLines(d).map((l) => (
                <div key={l.label} className="flex justify-between gap-3 py-2">
                  <dt
                    className={cn(
                      l.muted ? "text-muted-foreground" : "text-foreground",
                      l.emphasis && "font-semibold",
                    )}
                  >
                    {l.label}
                  </dt>
                  <dd
                    className={cn(
                      "tabular text-right",
                      l.emphasis ? "font-semibold" : l.muted ? "text-muted-foreground" : "",
                    )}
                  >
                    {l.value}
                  </dd>
                </div>
              ))}
            </dl>
            <dl className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-3">
              <div>
                <dt className="text-muted-foreground">Learner</dt>
                <dd className="font-medium">
                  {c.customer?.name ?? "—"}{" "}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {c.customer?.id}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Referral</dt>
                <dd className="font-medium">
                  {c.referral?.id ?? "—"}{" "}
                  {c.referral ? (
                    <span className="text-muted-foreground">· {c.referral.status}</span>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Order</dt>
                <dd className="font-medium">
                  {d.order.id} · {d.order.status} / {d.order.paymentStatus.replace(/_/g, " ")}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Validation</dt>
                <dd className="font-medium">
                  {formatDay(d.validation.startsAt)} → {formatDay(d.validation.endsAt)}
                </dd>
              </div>
            </dl>
            <div className="rounded-lg border border-border/80 bg-muted/20 p-3">
              <p className="mb-2 font-semibold text-foreground">Timeline</p>
              <ol className="space-y-2">
                {d.timeline.map((e, i) => (
                  <li key={i} className={cn("flex gap-2", e.upcoming && "opacity-60")}>
                    <span
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full",
                        EVENT_ICONS[e.kind].tone,
                      )}
                    >
                      {EVENT_ICONS[e.kind].icon}
                    </span>
                    <span>
                      <span className="block text-foreground">{e.text}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {formatDay(e.at)} · {e.actor}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            {c.reason ? (
              <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-destructive">
                <p className="font-semibold">{STATUS_META[c.status].label}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{c.reason}</p>
              </div>
            ) : null}
            {c.ruleName || c.ruleId ? (
              <p className="text-[11px] text-muted-foreground">
                <ToneBadge tone="info" label={c.ruleSourceLabel} /> {c.ruleId} {c.ruleName}
              </p>
            ) : null}
          </div>
        )}
        <DialogFooter className="flex flex-col items-center gap-2 border-t border-border pt-2 sm:flex-row sm:justify-between">
          <div className="flex gap-2">
            {c && d?.actions?.reverse ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onAction("reverse", c)}
                className="text-xs text-destructive"
              >
                <XCircle className="mr-1.5 size-3.5" />
                {c.status === "pending" ? "Cancel" : "Reverse"}
              </Button>
            ) : null}
            {c && d?.actions?.restore ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onAction("restore", c)}
                className="text-xs"
              >
                <RotateCcw className="mr-1.5 size-3.5" />
                Restore
              </Button>
            ) : null}
          </div>
          <div className="flex gap-2">
            {c && d?.actions?.approve ? (
              <Button
                size="sm"
                onClick={() => onAction("approve", c)}
                className="bg-emerald-600 text-xs text-white hover:bg-emerald-700"
              >
                <BadgeCheck className="mr-1.5 size-3.5" />
                Approve Early
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={onClose} className="text-xs">
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
