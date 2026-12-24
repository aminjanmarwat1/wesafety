import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  Ban,
  BadgeCheck,
  Banknote,
  Building2,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Download,
  Eye,
  Loader,
  Loader2,
  MoreHorizontal,
  PhoneCall,
  RefreshCw,
  SearchCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PayoutStatusBadge } from "@/components/admin/payouts/PayoutBits";
import {
  PayoutActionBar,
  PayoutDetailBody,
  PayoutHeadline,
} from "@/components/admin/payouts/PayoutDetailView";
import {
  ACTION_LABEL,
  METHOD_OPTIONS,
  PAYOUT_STATUS_META,
  rowActions,
} from "@/components/admin/payouts/payoutMeta";
import { usePayoutActions } from "@/components/admin/payouts/usePayoutActions";
import { downloadCsv } from "@/components/admin/students/studentMeta";
import {
  allPayouts,
  payoutApi,
  type ApiPayout,
  type PayoutActionKey,
  type PayoutListParams,
  type PayoutMethod,
  type PayoutSort,
  type PayoutStatus,
} from "@/api/payouts";
import { usePayoutDetail, usePayoutOptions, usePayouts, usePayoutStats } from "@/hooks/usePayouts";
import { formatCurrency, formatDate, formatNumber, initials } from "@/lib/format";

export const Route = createFileRoute("/_shell/payouts/")({
  head: () => ({
    meta: [
      { title: "All Payouts — TST Partner Platform" },
      {
        name: "description",
        content:
          "Review and process affiliate payout requests across bank transfer, JazzCash and Easypaisa.",
      },
      { property: "og:title", content: "All Payouts — TST Partner Platform" },
      { property: "og:description", content: "Review and process affiliate payout requests." },
    ],
  }),
  component: AllPayoutsPage,
});

type Tab = "all" | "pending" | "approved" | "paid" | "closed";
const TAB_STATUSES: Record<Tab, PayoutStatus[] | null> = {
  all: null,
  pending: ["pending", "under_review"],
  approved: ["approved", "processing"],
  paid: ["paid"],
  closed: ["rejected", "cancelled", "failed"],
};
type Sort = { key: string; dir: "asc" | "desc" } | null;
const SORT_KEYS: Record<string, PayoutSort> = {
  affiliate: "affiliate",
  amount: "amount",
  status: "status",
  requested: "requested",
  updated: "updated",
};
const DESTRUCTIVE: PayoutActionKey[] = ["reject", "cancel", "fail"];

function useDebouncedValue(value: string, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim()), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function nextSort(current: Sort, key: string): Sort {
  return current?.key === key
    ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
    : { key, dir: key === "affiliate" ? "asc" : "desc" };
}

function MethodLine({ row }: { row: ApiPayout }) {
  return (
    <div className="min-w-0 max-w-[220px]">
      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        {row.method === "bank_transfer" ? (
          <Building2 className="size-3.5 shrink-0 text-blue-600" />
        ) : row.method === "jazzcash" ? (
          <PhoneCall className="size-3.5 shrink-0 text-red-600" />
        ) : (
          <PhoneCall className="size-3.5 shrink-0 text-emerald-600" />
        )}
        <span className="truncate">{row.methodLabel}</span>
      </div>
      <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
        {row.account ?? "—"}
      </p>
    </div>
  );
}

function AllPayoutsPage() {
  const [tab, setTab] = useState<Tab>("all");
  const [method, setMethod] = useState<PayoutMethod | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const search = useDebouncedValue(searchQuery);
  useEffect(() => setPage(1), [search, tab, method, sort]);

  const params: PayoutListParams = {
    search: search || undefined,
    status: TAB_STATUSES[tab]?.join(","),
    method: method === "all" ? undefined : method,
    sort: sort ? SORT_KEYS[sort.key] : undefined,
    direction: sort?.dir,
    page,
    per_page: 10,
  };
  const list = usePayouts(params);
  const statsQ = usePayoutStats();
  const options = usePayoutOptions();
  const actions = usePayoutActions();
  const can = options.data?.can;
  const stats = statsQ.data;
  const by = stats?.byStatus;
  const awaiting = (by?.pending.count ?? 0) + (by?.under_review.count ?? 0);

  const refresh = () => {
    list.refetch();
    statsQ.refetch();
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = await allPayouts((p) => payoutApi.list({ ...params, page: p, per_page: 100 }));
      downloadCsv(
        `payouts-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Payout ID",
          "Affiliate",
          "Partner code",
          "Email",
          "Method",
          "Account",
          "Amount",
          "Currency",
          "Status",
          "Requested",
          "Paid",
          "Reference",
        ],
        rows.map((r) => [
          r.id,
          r.affiliate.name,
          r.affiliate.code,
          r.affiliate.email ?? "",
          r.methodLabel,
          r.account ?? "",
          r.amount,
          r.currency,
          PAYOUT_STATUS_META[r.status].label,
          r.requestedAt ? formatDate(r.requestedAt) : "",
          r.paidAt ? formatDate(r.paidAt) : "",
          r.reference ?? "",
        ]),
      );
      toast.success(`Exported ${rows.length} payouts.`);
    } catch {
      toast.error("Couldn't export payouts.");
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<ApiPayout>[] = [
    {
      key: "affiliate",
      header: "Affiliate",
      sortValue: (row) => row.affiliate.name,
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
            {initials(row.affiliate.name)}
          </div>
          <div className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">
              {row.affiliate.name}
            </span>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {row.affiliate.code}
              {row.affiliate.email ? ` · ${row.affiliate.email}` : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "reference",
      header: "Reference",
      render: (row) => (
        <div>
          <button
            type="button"
            onClick={() => setSelected(row.id)}
            className="rounded-sm font-mono text-xs font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {row.id}
          </button>
          {row.reference ? (
            <p className="mt-0.5 max-w-[140px] truncate font-mono text-[11px] text-muted-foreground">
              {row.reference}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      sortValue: (row) => row.amount,
      render: (row) => (
        <div className="text-right">
          <CurrencyDisplay
            amount={row.amount}
            decimals={Math.round(row.amount * 100) % 100 !== 0}
            className="text-base font-bold"
          />
          <p className="mt-0.5 text-[11px] text-muted-foreground">{row.currency}</p>
        </div>
      ),
    },
    { key: "method", header: "Method", render: (row) => <MethodLine row={row} /> },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      render: (row) => (
        <div>
          <PayoutStatusBadge status={row.status} />
          {row.reason && ["rejected", "cancelled", "failed"].includes(row.status) ? (
            <p className="mt-1 max-w-[140px] truncate text-[10px] text-rose-600" title={row.reason}>
              {row.reason}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "requested",
      header: "Requested",
      sortValue: (row) => row.requestedAt ?? "",
      render: (row) => (
        <span className="text-xs font-medium text-foreground">
          {row.requestedAt ? formatDate(row.requestedAt) : "—"}
        </span>
      ),
    },
    {
      key: "updated",
      header: "Updated",
      sortValue: (row) => row.updatedAt ?? "",
      render: (row) => (
        <span className="text-xs text-muted-foreground">
          {row.updatedAt ? formatDate(row.updatedAt) : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => {
        const acts = rowActions(row, can);
        const quick = acts.find((a) => a === "approve" || a === "complete");
        const primary = acts.filter((a) => !DESTRUCTIVE.includes(a));
        const destructive = acts.filter((a) => DESTRUCTIVE.includes(a));
        return (
          <div className="flex items-center justify-end gap-1.5">
            {quick ? (
              <Button
                size="sm"
                className="h-8 gap-1 bg-emerald-600 px-2.5 text-xs text-white hover:bg-emerald-700"
                onClick={() => actions.run(quick, row)}
              >
                <CheckCircle2 className="size-3.5" />
                {quick === "approve" ? "Approve" : "Mark Paid"}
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
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onSelect={() => setSelected(row.id)} className="gap-2 text-xs">
                  <Eye className="size-3.5" />
                  View details
                </DropdownMenuItem>
                {primary.map((a) => (
                  <DropdownMenuItem
                    key={a}
                    onSelect={() => actions.run(a, row)}
                    className="gap-2 text-xs"
                  >
                    {a === "review" ? (
                      <SearchCheck className="size-3.5" />
                    ) : a === "process" ? (
                      <Loader className="size-3.5" />
                    ) : (
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                    )}
                    {ACTION_LABEL[a]}
                  </DropdownMenuItem>
                ))}
                {destructive.length ? <DropdownMenuSeparator /> : null}
                {destructive.map((a) => (
                  <DropdownMenuItem
                    key={a}
                    onSelect={() => actions.run(a, row)}
                    className="gap-2 text-xs text-rose-600"
                  >
                    {a === "cancel" ? (
                      <Ban className="size-3.5" />
                    ) : (
                      <XCircle className="size-3.5" />
                    )}
                    {ACTION_LABEL[a]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
    },
  ];

  const kpi = (
    label: string,
    status: PayoutStatus,
    icon: ReactNode,
    tone?: "warning" | "positive" | "negative",
  ) => (
    <StatCard
      label={label}
      value={formatNumber(by?.[status].count ?? 0)}
      change={formatCurrency(by?.[status].amount ?? 0, { compact: true })}
      tone={tone ?? "neutral"}
      icon={icon}
      loading={statsQ.loading}
      error={statsQ.error}
    />
  );

  return (
    <PageContainer>
      <PageHeader
        title="Payouts Hub"
        description="Review affiliate payout requests, send them for payment and keep every wallet reconciled."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={refresh} className="gap-1.5">
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void exportCsv()}
              disabled={exporting || !list.data?.pagination.total}
              className="gap-1.5"
            >
              {exporting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Download className="size-3.5" />
              )}
              Export CSV
            </Button>
            <Button size="sm" className="gap-1.5 bg-primary" onClick={() => setTab("pending")}>
              <Clock className="size-3.5" />
              Review Pending ({awaiting})
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        }
      />

      {statsQ.error && !stats ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState title="We couldn't load payouts" onRetry={statsQ.refetch} />
        </div>
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Payout summary"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
          >
            <StatCard
              label="Total Requested"
              value={formatCurrency(stats?.totalRequested.amount ?? 0, { compact: true })}
              change={`${formatNumber(stats?.totalRequested.count ?? 0)} payout requests`}
              icon={<CircleDollarSign className="size-4" />}
              loading={statsQ.loading}
              error={statsQ.error}
            />
            {kpi(
              "Pending",
              "pending",
              <Clock className="size-4" />,
              by?.pending.count ? "warning" : undefined,
            )}
            {kpi("Under Review", "under_review", <SearchCheck className="size-4" />)}
            {kpi("Approved", "approved", <BadgeCheck className="size-4" />)}
            {kpi("Processing", "processing", <Loader className="size-4" />)}
            {kpi("Paid", "paid", <CheckCircle2 className="size-4" />, "positive")}
            {kpi(
              "Failed",
              "failed",
              <XCircle className="size-4" />,
              by?.failed.count ? "negative" : undefined,
            )}
            {kpi("Cancelled", "cancelled", <Ban className="size-4" />)}
            <StatCard
              label="Total Paid Amount"
              value={formatCurrency(stats?.totalPaid ?? 0, { compact: true })}
              change={`${formatCurrency(stats?.paidThisMonth.amount ?? 0, { compact: true })} this month`}
              tone="positive"
              icon={<Banknote className="size-4" />}
              loading={statsQ.loading}
              error={statsQ.error}
            />
          </section>

          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="space-y-4">
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="pending">Pending</TabsTrigger>
              <TabsTrigger value="approved">Approved</TabsTrigger>
              <TabsTrigger value="paid">Paid</TabsTrigger>
              <TabsTrigger value="closed">Closed</TabsTrigger>
            </TabsList>
          </Tabs>

          <DataTable
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(row) => row.id}
            loading={list.loading}
            error={list.error && !list.data}
            onRetry={list.refetch}
            searchPlaceholder="Search payout ID, affiliate, partner code or reference…"
            filters={
              <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-md border bg-muted/40 p-1 text-xs scrollbar-slim [&>*]:shrink-0">
                <span className="px-2 font-medium text-muted-foreground">Method:</span>
                {METHOD_OPTIONS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      method === m.id
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {m.id === "all" ? "All" : m.label}
                  </button>
                ))}
              </div>
            }
            emptyTitle={
              search || method !== "all"
                ? "No payouts match your filters"
                : "No payout requests yet"
            }
            emptyDescription={
              search || method !== "all"
                ? "Try a different search or method."
                : "Requests appear here when affiliates ask to be paid from their available balance."
            }
            server={{
              search: searchQuery,
              onSearchChange: setSearchQuery,
              sort,
              onSortChange: (key) => setSort((s) => nextSort(s, key)),
              page,
              perPage: 10,
              totalPages: list.data?.pagination.totalPages ?? 1,
              total: list.data?.pagination.total ?? 0,
              onPageChange: setPage,
              refreshing: list.refreshing,
            }}
          />
          {list.data && list.data.pagination.total > 0 ? (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Total in these results:{" "}
              <span className="tabular font-medium text-foreground">
                {formatCurrency(list.data.filteredAmount)}
              </span>
            </p>
          ) : null}
        </div>
      )}

      <PayoutSheet id={selected} onClose={() => setSelected(null)} onAction={actions.run} />
      {actions.dialogs}
    </PageContainer>
  );
}

function PayoutSheet({
  id,
  onClose,
  onAction,
}: {
  id: string | null;
  onClose: () => void;
  onAction: (action: PayoutActionKey, row: ApiPayout) => void;
}) {
  const q = usePayoutDetail(id);
  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-4xl">
        {q.notFound ? (
          <>
            <SheetTitle className="sr-only">Payout not found</SheetTitle>
            <EmptyState title="Payout not found" description={`There's no payout with ID ${id}.`} />
          </>
        ) : q.error ? (
          <>
            <SheetTitle className="sr-only">Payout</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </>
        ) : q.loading || !q.data ? (
          <div className="space-y-4" aria-busy="true">
            <SheetTitle className="sr-only">Loading payout</SheetTitle>
            <Skeleton className="h-24" />
            <Skeleton className="h-64" />
          </div>
        ) : (
          <div className="space-y-4">
            <SheetTitle className="sr-only">{q.data.payout.id}</SheetTitle>
            <SheetDescription className="sr-only">
              Payout details for {q.data.payout.affiliate.name}
            </SheetDescription>
            <section className="rounded-xl border border-border bg-card p-5">
              <PayoutHeadline detail={q.data} />
              <PayoutActionBar detail={q.data} onAction={(a) => onAction(a, q.data!.payout)} />
            </section>
            <PayoutDetailBody detail={q.data} portal="sa" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
