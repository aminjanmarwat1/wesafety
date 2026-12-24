import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  Check,
  CheckCircle,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  Eye,
  Gift,
  Mail,
  MoreHorizontal,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  Tag,
  TrendingUp,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column, type ServerTableState } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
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
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { referralsApi, type ApiReferral, type ReferralListParams } from "@/api/referrals";
import { useReferralDetail, useReferralsList } from "@/hooks/useAffiliates";
import { useCan } from "@/hooks/useCan";
import { REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { ToneBadge } from "@/components/admin/affiliates/AffiliateBits";
import { ReferralRewardsView } from "@/components/admin/referrals/ReferralRewardsPage";
import { useReferralActions } from "@/components/admin/referrals/useReferralActions";
import { downloadCsv, formatDay } from "@/components/admin/students/studentMeta";

export const Route = createFileRoute("/_shell/referrals/")({
  head: () => ({
    meta: [
      { title: "Referrals — TST Partner Platform" },
      {
        name: "description",
        content: "Affiliate referrals from first click to paid order, with attributed revenue.",
      },
      { property: "og:title", content: "Referrals — TST Partner Platform" },
      {
        property: "og:description",
        content: "Track referral clicks, sign-ups and conversions attributed to affiliates.",
      },
    ],
  }),
  component: ReferralsIndexPage,
});

const PAGE_SIZE = 10;
type Sort = NonNullable<ReferralListParams["sort"]>;
const SORTS: Record<string, Sort> = {
  referrer: "affiliate",
  referred: "student",
  status: "status",
  stage: "status",
  revenue: "revenue",
  pipeline: "revenue",
  date: "date",
};

/** Search (debounced), sorting and paging for a server-side referrals table. */
function useServerReferrals(base: ReferralListParams) {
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
  const params: ReferralListParams = {
    ...base,
    search: q || undefined,
    sort: sort ? SORTS[sort.key] : "date",
    direction: sort?.dir ?? "desc",
  };
  const list = useReferralsList({ ...params, page, per_page: PAGE_SIZE });
  const server: ServerTableState = {
    search,
    onSearchChange: setSearch,
    sort,
    onSortChange: (key) => {
      setSort((current) =>
        current?.key === key
          ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
          : { key, dir: key === "referrer" || key === "referred" ? "asc" : "desc" },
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

async function exportReferrals(params: ReferralListParams, name: string) {
  try {
    const rows: ApiReferral[] = [];
    for (let page = 1; page <= 50; page++) {
      const chunk = await referralsApi.list({ ...params, page, per_page: 100 });
      rows.push(...chunk.items);
      if (page >= chunk.pagination.totalPages) break;
    }
    downloadCsv(
      `${name}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Referral ID",
        "Affiliate",
        "Affiliate code",
        "Learner",
        "Learner ID",
        "Link",
        "Source",
        "Status",
        "Clicks",
        "Order",
        "Revenue (PKR)",
        "Commission",
        "Date",
      ],
      rows.map((r) => [
        r.id,
        r.affiliate.name,
        r.affiliate.code,
        r.customer?.name ?? visitorLabel,
        r.customer?.id ?? "",
        r.link?.code ?? "",
        r.sourceLabel,
        r.statusLabel,
        r.clicks,
        r.order?.id ?? "",
        r.revenue,
        r.commission,
        formatDay(r.date),
      ]),
    );
    toast.success(`Exported ${rows.length} referrals.`);
  } catch {
    toast.error("Couldn't export referrals.");
  }
}

function ReferralsIndexPage() {
  const [tab, setTab] = useState("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const actions = useReferralActions();

  return (
    <PageContainer>
      <PageHeader
        title="Referrals"
        description="Visitors and learners referred by affiliates — from first click to paid order. Attribution is decided on the server."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="all">All Referrals</TabsTrigger>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="converted">Converted</TabsTrigger>
          <TabsTrigger value="rewards">Referral Rewards</TabsTrigger>
        </TabsList>

        <TabsContent value="all">
          <AllReferralsPanel
            onGoToPending={() => setTab("pending")}
            onView={setDetailId}
            onAction={actions.run}
          />
        </TabsContent>
        <TabsContent value="pending">
          <PendingReferralsPanel
            onGoToAll={() => setTab("all")}
            onView={setDetailId}
            onAction={actions.run}
          />
        </TabsContent>
        <TabsContent value="converted">
          <ConvertedReferralsPanel onGoToPending={() => setTab("pending")} onView={setDetailId} />
        </TabsContent>
        <TabsContent value="rewards">
          <ReferralRewardsPanel />
        </TabsContent>
      </Tabs>

      <ReferralReviewDialog
        id={detailId}
        onClose={() => setDetailId(null)}
        onAction={actions.run}
      />
      {actions.dialogs}
    </PageContainer>
  );
}

type PanelProps = {
  onView: (id: string) => void;
  onAction: (action: "reject" | "restore", row: ApiReferral) => void;
};

function StageBadge({ row }: { row: ApiReferral }) {
  const s = REFERRAL_STAGE[row.status];
  return (
    <span title={row.reason ?? s.description}>
      <ToneBadge tone={s.tone} label={s.label} />
    </span>
  );
}

function RowMenu({ row, onView, onAction }: { row: ApiReferral } & PanelProps) {
  const can = useCan();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${row.id}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => onView(row.id)}>
          <Eye className="mr-2 size-4 text-muted-foreground" />
          Inspect Referral Details
        </DropdownMenuItem>
        {can("referrals.edit") && row.status === "rejected" ? (
          <DropdownMenuItem onClick={() => onAction("restore", row)}>
            <RotateCcw className="mr-2 size-4 text-muted-foreground" />
            Restore Referral
          </DropdownMenuItem>
        ) : null}
        {can("referrals.edit") && row.status !== "rejected" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => onAction("reject", row)}
              className="text-destructive focus:text-destructive"
            >
              <XCircle className="mr-2 size-4" />
              Disqualify Referral
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const affiliateColumn: Column<ApiReferral> = {
  key: "referrer",
  header: "Affiliate (Referrer)",
  sortValue: (row) => row.affiliate.name,
  render: (row) => (
    <div className="min-w-0">
      <p className="truncate font-medium text-foreground">{row.affiliate.name}</p>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="font-mono text-[11px]">{row.id}</span>
        <span>•</span>
        <span className="truncate font-mono text-[11px]">{row.affiliate.code}</span>
      </div>
    </div>
  ),
};

const learnerColumn: Column<ApiReferral> = {
  key: "referred",
  header: "Referred Learner",
  sortValue: (row) => row.customer?.name ?? "",
  render: (row) => (
    <div className="min-w-0 max-w-xs">
      <p
        className={`truncate font-medium ${row.customer ? "text-foreground" : "text-muted-foreground"}`}
      >
        {row.customer?.name ?? visitorLabel}
      </p>
      <p className="truncate text-xs text-muted-foreground">
        {row.customer
          ? (row.customer.email ?? row.customer.id)
          : `${formatNumber(row.clicks)} click${row.clicks === 1 ? "" : "s"}`}
      </p>
    </div>
  ),
};

const linkColumn: Column<ApiReferral> = {
  key: "channel",
  header: "Referral Link",
  render: (row) => (
    <div className="min-w-0">
      <Badge variant="outline" className="font-mono text-[11px] font-normal">
        {row.link?.code ?? row.sourceLabel}
      </Badge>
      {row.link ? (
        <p className="mt-0.5 max-w-[160px] truncate text-[11px] text-muted-foreground">
          {row.link.name}
        </p>
      ) : null}
    </div>
  ),
};

function AllReferralsPanel({
  onGoToPending,
  onView,
  onAction,
}: { onGoToPending: () => void } & PanelProps) {
  const [status, setStatus] = useState<ReferralListParams["status"] | "all">("all");
  const { list, server, params, resetPage, searching } = useServerReferrals({
    status: status === "all" ? undefined : status,
  });
  const stats = list.data?.stats;
  const filtered = searching || status !== "all";

  const columns: Column<ApiReferral>[] = [
    affiliateColumn,
    learnerColumn,
    linkColumn,
    {
      key: "revenue",
      header: "Attributed Revenue",
      align: "right",
      sortValue: (row) => row.revenue,
      render: (row) => (
        <div>
          <CurrencyDisplay
            amount={row.revenue}
            tone={row.status === "converted" ? "positive" : "default"}
          />
          {row.order ? (
            <p className="truncate font-mono text-[10px] text-muted-foreground">{row.order.id}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      render: (row) => <StageBadge row={row} />,
    },
    {
      key: "date",
      header: "Activity Date",
      sortValue: (row) => row.date,
      render: (row) => (
        <span className="text-xs text-muted-foreground">{formatDate(row.date)}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="flex items-center justify-end">
          {row.status === "registered" || row.status === "qualified" ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onView(row.id)}
              className="h-7 text-xs text-primary"
            >
              Review
            </Button>
          ) : null}
          <RowMenu row={row} onView={onView} onAction={onAction} />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void exportReferrals(params, "referrals")}
          className="h-9 gap-1.5"
        >
          <Download className="size-4" />
          Export CSV
        </Button>
        <Button size="sm" onClick={onGoToPending} className="h-9 gap-1.5 shadow-sm">
          <Clock className="size-4" />
          Pending (
          {list.error
            ? "Unavailable"
            : list.loading
              ? "Loading"
              : formatNumber((stats?.registered ?? 0) + (stats?.qualified ?? 0))}
          )
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Referrals"
          value={formatNumber(stats?.total ?? 0)}
          changeLabel={`${formatNumber(stats?.learners ?? 0)} reached a learner`}
          icon={<Share2 className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Pending"
          value={formatNumber((stats?.registered ?? 0) + (stats?.qualified ?? 0))}
          changeLabel="signed up, not yet paid"
          icon={<Clock className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Successful Conversions"
          value={formatNumber(stats?.converted ?? 0)}
          changeLabel={`${(stats?.conversionRate ?? 0).toFixed(1)}% of referred learners`}
          icon={<CheckCircle2 className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Commission"
          value={formatCurrency(list.data?.stats.commission ?? 0, { compact: true })}
          changeLabel="payable commission earned through referrals"
          icon={<Gift className="size-4" />}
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
        searchPlaceholder="Search referrals by ID, learner, affiliate or link code…"
        filters={
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ReferralListParams["status"] | "all");
              resetPage();
            }}
            className="h-9 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="learners">Learners only</option>
            {Object.entries(REFERRAL_STAGE).map(([key, s]) => (
              <option key={key} value={key}>
                {s.label}
              </option>
            ))}
          </select>
        }
        server={server}
        emptyTitle={filtered ? "No referrals match your filters" : "No referrals yet"}
        emptyDescription={
          filtered
            ? "Try a different search or status."
            : "Referrals appear here when someone opens an affiliate's referral link."
        }
      />
    </div>
  );
}

/** Real referral rewards: the commissions affiliates earned through referrals. */
function ReferralRewardsPanel() {
  return (
    <div className="space-y-5 pt-2">
      <ReferralRewardsView portal="sa" />
    </div>
  );
}

function PendingReferralsPanel({
  onGoToAll,
  onView,
  onAction,
}: { onGoToAll: () => void } & PanelProps) {
  const [stageFilter, setStageFilter] = useState<
    "pending" | "qualified" | "registered" | "clicked"
  >("pending");
  const { list, server, params, resetPage, searching } = useServerReferrals({
    status: stageFilter,
  });
  const stats = list.data?.stats;
  const pendingCount = (stats?.registered ?? 0) + (stats?.qualified ?? 0);

  const columns: Column<ApiReferral>[] = [
    affiliateColumn,
    learnerColumn,
    {
      key: "stage",
      header: "Referral Stage",
      sortValue: (row) => row.status,
      render: (row) => (
        <div>
          {row.status === "qualified" ? (
            <Badge className="border-amber-500/30 bg-amber-500/15 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              <Clock className="mr-1 size-3" /> Order Awaiting Payment
            </Badge>
          ) : row.status === "registered" ? (
            <Badge className="border-primary/20 bg-primary/10 text-[11px] font-medium text-primary">
              <Check className="mr-1 size-3" /> Registered • No Order
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              <MousePointerClick className="mr-1 size-3" /> Clicked • Unregistered
            </Badge>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">
            {row.registeredAt
              ? `Registered ${formatDate(row.registeredAt)}`
              : `Clicked ${formatDate(row.date)}`}
            {row.expiresAt ? ` · window ends ${formatDate(row.expiresAt)}` : ""}
          </p>
        </div>
      ),
    },
    linkColumn,
    {
      key: "pipeline",
      header: "Order",
      align: "right",
      render: (row) => (
        <div className="text-right">
          {row.order ? (
            <span className="font-mono text-xs">{row.order.id}</span>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
          <p className="text-[11px] text-muted-foreground">
            {row.order ? row.order.status : "No order yet"}
          </p>
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onView(row.id)}
            className="h-8 gap-1 text-xs"
          >
            <Eye className="size-3 text-muted-foreground" />
            Review
          </Button>
          <RowMenu row={row} onView={onView} onAction={onAction} />
        </div>
      ),
    },
  ];

  const stage = (key: typeof stageFilter, label: string) => (
    <Button
      variant={stageFilter === key ? "default" : "outline"}
      size="sm"
      onClick={() => {
        setStageFilter(key);
        resetPage();
      }}
      className="h-8 text-xs font-medium"
    >
      {label}
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pending Referrals"
        description="Referred learners who signed up but haven't paid yet. Conversions happen automatically when an attributed order is paid."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void exportReferrals(params, "pending-referrals")}
              className="h-9 gap-1.5 text-xs"
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={onGoToAll} className="h-9 gap-1.5 text-xs">
              All Referrals
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Pending Referrals"
          value={`${formatNumber(pendingCount)} In Progress`}
          changeLabel="registered or ordered, not paid"
          icon={<Clock className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Orders Awaiting Payment"
          value={formatNumber(stats?.qualified ?? 0)}
          changeLabel="qualified referrals"
          icon={<DollarSign className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Unregistered Visitors"
          value={formatNumber(stats?.clicked ?? 0)}
          changeLabel="clicked inside the window"
          icon={<MousePointerClick className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Commission"
          value={formatCurrency(list.data?.stats.commission ?? 0, { compact: true })}
          changeLabel="payable commission earned through referrals"
          icon={<Gift className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <div className="rounded-xl border border-border bg-card p-4 shadow-card">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {stage("pending", `All Pending (${formatNumber(pendingCount)})`)}
            {stage("qualified", `Awaiting Payment (${formatNumber(stats?.qualified ?? 0)})`)}
            {stage("registered", `Registered, No Order (${formatNumber(stats?.registered ?? 0)})`)}
            {stage("clicked", "Unregistered Visitors")}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={list.refetch}
            title="Refresh Data"
            className="size-8 text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className={`size-4 ${list.refreshing ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        searchPlaceholder="Search by affiliate, learner, link code or referral ID…"
        server={server}
        emptyTitle={searching ? "No pending referrals match your search" : "No pending referrals"}
        emptyDescription="Referred learners show here between sign-up and payment."
      />
    </div>
  );
}

function ConvertedReferralsPanel({
  onGoToPending,
  onView,
}: {
  onGoToPending: () => void;
  onView: (id: string) => void;
}) {
  const { list, server, params, searching } = useServerReferrals({ status: "converted" });
  const stats = list.data?.stats;

  const columns: Column<ApiReferral>[] = [
    {
      key: "referrer",
      header: "Affiliate",
      sortValue: (row) => row.affiliate.name,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-full bg-emerald-500/10 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-4" />
          </div>
          <div>
            <p className="font-medium text-foreground">{row.affiliate.name}</p>
            <p className="text-xs text-muted-foreground">
              {row.id} • {row.link?.code ?? row.sourceLabel}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "referred",
      header: "Enrolled Learner",
      sortValue: (row) => row.customer?.name ?? "",
      render: (row) => (
        <div>
          <button
            type="button"
            onClick={() => onView(row.id)}
            className="text-left font-medium text-foreground hover:text-primary hover:underline"
          >
            {row.customer?.name ?? visitorLabel}
          </button>
          <p className="text-xs text-muted-foreground">
            {row.order ? `Order ${row.order.id}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "revenue",
      header: "Course Revenue",
      align: "right",
      sortValue: (row) => row.revenue,
      render: (row) => <CurrencyDisplay amount={row.revenue} />,
    },
    {
      key: "reward",
      header: "Commission",
      align: "right",
      render: (row) => <CurrencyDisplay amount={row.commission} />,
    },
    {
      key: "date",
      header: "Conversion Date",
      render: (row) => (
        <span className="text-xs text-muted-foreground">
          {formatDate(row.convertedAt ?? row.date)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Converted Referrals"
        description="Referred learners who paid an attributed order. Cancelled or refunded orders don't count."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void exportReferrals(params, "converted-referrals")}
              className="h-9 gap-1.5"
            >
              <Download className="size-4" />
              Export CSV
            </Button>
            <Button size="sm" onClick={onGoToPending} className="h-9">
              Pending Referrals
            </Button>
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total Converted Enrollments"
          value={formatNumber(stats?.converted ?? 0)}
          changeLabel={`${(stats?.conversionRate ?? 0).toFixed(1)}% of referred learners`}
          icon={<Users className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Total Attributed GMV"
          value={formatCurrency(stats?.revenue ?? 0)}
          changeLabel="net paid on referred orders"
          icon={<CheckCircle className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Commission"
          value={formatCurrency(list.data?.stats.commission ?? 0, { compact: true })}
          changeLabel="payable commission earned through referrals"
          icon={<Gift className="size-4" />}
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
        searchPlaceholder="Search converted referrals by learner, affiliate or code…"
        server={server}
        emptyTitle={
          searching ? "No converted referrals match your search" : "No converted referrals"
        }
        emptyDescription="Referrals appear here as soon as an attributed order is paid."
      />
    </div>
  );
}

/** Referral details from MySQL: attribution, attributed orders and the click → payment timeline. */
function ReferralReviewDialog({
  id,
  onClose,
  onAction,
}: {
  id: string | null;
  onClose: () => void;
  onAction: PanelProps["onAction"];
}) {
  const can = useCan();
  const q = useReferralDetail(id);
  const d = q.data;
  const r = d?.referral;
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between pr-6">
            <div>
              <Badge variant="outline" className="mb-1 font-mono text-xs">
                {id}
              </Badge>
              <DialogTitle className="text-lg font-bold">Referral Details</DialogTitle>
              <DialogDescription>
                {d ? `${d.attribution.model} · ${d.attribution.windowDays}-day window` : "Loading…"}
              </DialogDescription>
            </div>
            {r ? <StageBadge row={r} /> : null}
          </div>
        </DialogHeader>

        {q.error ? (
          <p className="text-sm text-destructive">Couldn't load this referral.</p>
        ) : !d || !r ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-24" />
            <Skeleton className="h-32" />
          </div>
        ) : (
          <div className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Affiliate (Referrer)
                </p>
                <p className="mt-0.5 text-sm font-bold text-foreground">{r.affiliate.name}</p>
                <p className="font-mono text-xs text-muted-foreground">
                  {r.affiliate.id} · {r.affiliate.code}
                </p>
                <p className="mt-2 text-muted-foreground">
                  Commission: {r.commission ? formatCurrency(r.commission) : "none yet"}
                </p>
              </div>
              <div className="border-t border-border pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Referred Learner
                </p>
                <p className="mt-0.5 text-sm font-bold text-foreground">
                  {r.customer?.name ?? visitorLabel}
                </p>
                {r.customer ? (
                  <p className="text-xs text-muted-foreground">
                    {r.customer.email ?? r.customer.id}
                  </p>
                ) : null}
                <p className="mt-2 font-medium text-primary">
                  {r.link ? `${r.link.name} (${r.link.code})` : r.sourceLabel}
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-card p-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Clicks recorded:</span>
                <span className="font-semibold text-foreground">
                  {formatNumber(d.attribution.clicks)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Landing page:</span>
                <span className="max-w-[60%] truncate font-mono text-foreground">
                  {d.attribution.landingPage ?? "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Attributed revenue:</span>
                <span className="font-semibold text-foreground">{formatCurrency(r.revenue)}</span>
              </div>
              {r.expiresAt ? (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Attribution window ends:</span>
                  <span className="text-foreground">{formatDate(r.expiresAt)}</span>
                </div>
              ) : null}
            </div>

            {d.orders.length > 0 ? (
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="mb-1.5 font-semibold text-foreground">Attributed orders</p>
                <ul className="divide-y divide-border">
                  {d.orders.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="min-w-0">
                        <span className="font-mono">{o.id}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {o.courseTitle ?? "—"}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="tabular block font-semibold">
                          {formatCurrency(o.netPaid)}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {o.countsAsConversion ? "Paid — counts" : o.status}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="rounded-lg border border-border/80 bg-muted/20 p-3">
              <p className="mb-1 font-semibold text-foreground">Timeline</p>
              <ol className="space-y-1">
                {d.timeline.map((t, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-20 shrink-0 text-muted-foreground">{formatDate(t.at)}</span>
                    <span className="text-foreground">{t.text}</span>
                  </li>
                ))}
              </ol>
            </div>

            {r.reason ? (
              <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-destructive">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="size-4" /> Rejection reason
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">{r.reason}</p>
              </div>
            ) : null}
          </div>
        )}

        <DialogFooter className="flex flex-col items-center gap-2 border-t border-border pt-2 sm:flex-row sm:justify-between">
          {r && can("referrals.edit") && d?.actions.reject ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAction("reject", r)}
              className="w-full text-xs text-destructive hover:bg-destructive/10 sm:w-auto"
            >
              <XCircle className="mr-1.5 size-3.5" />
              Disqualify
            </Button>
          ) : r && can("referrals.edit") && d?.actions.restore ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAction("restore", r)}
              className="w-full text-xs sm:w-auto"
            >
              <RotateCcw className="mr-1.5 size-3.5" />
              Restore
            </Button>
          ) : (
            <span />
          )}
          <Button size="sm" onClick={onClose} className="text-xs">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
