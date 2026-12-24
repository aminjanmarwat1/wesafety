import { useState, useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  ChevronRight,
  CircleCheck,
  Coins,
  Copy,
  CreditCard,
  Crown,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  Globe,
  HelpCircle,
  Image,
  Info,
  KeyRound,
  Layout,
  Loader2,
  Mail,
  Medal,
  MoreHorizontal,
  Palette,
  PenLine,
  Phone,
  Plus,
  Power,
  RotateCcw,
  Save,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  User,
  UserPlus,
  Users,
  Video,
  Wallet,
  XCircle,
  Ban,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column, type ServerTableState } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import {
  affiliatesApi,
  referralUrl,
  type AffiliateListItem,
  type AffiliateListParams,
  type AffiliatePeriod,
  type AffiliateSort,
  type ApiAffiliateStatus,
  type ApiPartnerType,
  type ApiPayoutMethod,
  type CreateAffiliateInput,
} from "@/api/affiliates";
import {
  apiErrorMessage,
  apiFieldErrors,
  useAffiliateDetail,
  useAffiliateMutations,
  useAffiliatesList,
  useAffiliatesPerformance,
} from "@/hooks/useAffiliates";
import { useCan } from "@/hooks/useCan";
import {
  AFFILIATE_STATUS,
  AFFILIATE_STATUSES,
  REFERRAL_STAGE,
  visitorLabel,
} from "@/lib/referralMeta";
import { ToneBadge } from "@/components/admin/affiliates/AffiliateBits";
import { targetOf } from "@/components/admin/affiliates/AffiliatesTable";
import {
  partnerLink,
  useAffiliateActions,
} from "@/components/admin/affiliates/useAffiliateActions";
import { periodDates } from "@/components/admin/affiliates/AffiliatePerformancePage";
import { downloadCsv, formatDay } from "@/components/admin/students/studentMeta";
import { CommissionRulesManager } from "@/components/admin/commissions/CommissionRulesManager";

export const Route = createFileRoute("/_shell/affiliates/")({
  head: () => ({
    meta: [
      { title: "Affiliates — TST Partner Platform" },
      {
        name: "description",
        content: "Affiliate partners with clicks, referrals, conversions and attributed revenue.",
      },
      { property: "og:title", content: "Affiliates — TST Partner Platform" },
      {
        property: "og:description",
        content: "Monitor affiliate partners, referral traffic and attributed sales.",
      },
    ],
  }),
  component: AffiliatesIndexPage,
});

const PAGE_SIZE = 10;
const SORTS: Record<string, AffiliateSort> = {
  name: "name",
  tier: "joined",
  referrals: "clicks",
  conversions: "conversions",
  revenue: "revenue",
  commission: "commission",
  status: "status",
};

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

/** Search (debounced), sorting and paging for the server-side affiliates table. */
function useServerAffiliates(base: AffiliateListParams) {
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
  const params: AffiliateListParams = {
    ...base,
    search: q || undefined,
    sort: sort ? SORTS[sort.key] : "joined",
    direction: sort?.dir ?? "desc",
  };
  const list = useAffiliatesList({ ...params, page, per_page: PAGE_SIZE });
  const server: ServerTableState = {
    search,
    onSearchChange: setSearch,
    sort,
    onSortChange: (key) => {
      setSort((current) =>
        current?.key === key
          ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
          : { key, dir: key === "name" ? "asc" : "desc" },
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

function AffiliatesIndexPage() {
  const can = useCan();
  const [activeTab, setActiveTab] = useState("all");
  const [editAffiliateId, setEditAffiliateId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [period, setPeriod] = useState<AffiliatePeriod>("all");
  const [joined, setJoined] = useState<AffiliatePeriod>("all");
  const actions = useAffiliateActions();
  const { list, server, params, resetPage, searching } = useServerAffiliates({
    status: status === "all" ? undefined : (status as ApiAffiliateStatus),
    type: type === "all" ? undefined : (type as ApiPartnerType),
    period,
    date_from: joined === "all" ? undefined : periodDates(joined).date_from,
  });
  const stats = list.data?.stats;
  const totals = stats?.totals;
  const filtered = searching || status !== "all" || type !== "all" || joined !== "all";
  const set = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    resetPage();
  };

  const handleAddAffiliate = () => {
    setEditAffiliateId(null);
    setActiveTab("add");
  };
  const handleEditAffiliate = (id: string) => {
    setEditAffiliateId(id);
    setActiveTab("add");
  };
  const handleAddDone = () => {
    setEditAffiliateId(null);
    setActiveTab("all");
  };

  async function exportCsv() {
    try {
      const rows: AffiliateListItem[] = [];
      for (let page = 1; page <= 50; page++) {
        const chunk = await affiliatesApi.list({ ...params, page, per_page: 100 });
        rows.push(...chunk.items);
        if (page >= chunk.pagination.totalPages) break;
      }
      downloadCsv(
        `affiliates-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Affiliate ID",
          "Name",
          "Email",
          "Code",
          "Type",
          "Tier",
          "Status",
          "Clicks",
          "Leads",
          "Sign-ups",
          "Conversions",
          "Orders",
          "Revenue (PKR)",
          "Commission (PKR)",
          "Joined",
        ],
        rows.map((r) => [
          r.id,
          r.name,
          r.email,
          r.code,
          r.partnerTypeLabel,
          r.tier ?? "",
          AFFILIATE_STATUS[r.status].label,
          r.metrics.clicks,
          r.metrics.leads,
          r.metrics.signups,
          r.metrics.conversions,
          r.metrics.orders,
          r.metrics.revenue,
          r.metrics.commission,
          formatDay(r.joinedAt),
        ]),
      );
      toast.success(`Exported ${rows.length} affiliates.`);
    } catch {
      toast.error("Couldn't export affiliates.");
    }
  }

  const columns: Column<AffiliateListItem>[] = [
    {
      key: "name",
      header: "Affiliate Partner",
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {initials(row.name)}
          </span>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => setDetailId(row.id)}
              className="block truncate text-left font-medium text-foreground hover:text-primary hover:underline"
            >
              {row.name}
            </button>
            <span className="block truncate text-xs text-muted-foreground">
              {row.id} • {row.email}
              {row.contactPerson && ` • ${row.contactPerson}`}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "tier",
      header: "Tier & Code",
      sortValue: (row) => row.joinedAt,
      render: (row) => (
        <div>
          {row.tier ? (
            <StatusBadge status={row.tier} />
          ) : (
            <span className="text-xs text-muted-foreground">{row.partnerTypeLabel}</span>
          )}
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">ref: {row.code}</p>
        </div>
      ),
    },
    {
      key: "referrals",
      header: "Clicks / Refs",
      align: "right",
      sortValue: (row) => row.metrics.clicks,
      render: (row) => (
        <span className="tabular font-mono text-xs">
          {formatNumber(row.metrics.clicks)} / {formatNumber(row.metrics.leads)}
        </span>
      ),
    },
    {
      key: "conversions",
      header: "Conversions",
      align: "right",
      sortValue: (row) => row.metrics.conversions,
      render: (row) => (
        <span className="tabular text-xs">
          <span className="font-semibold text-foreground">
            {formatNumber(row.metrics.conversions)}
          </span>
          <span className="ml-1 text-[11px] text-muted-foreground">
            ({row.metrics.conversionRate.toFixed(0)}%)
          </span>
        </span>
      ),
    },
    {
      key: "revenue",
      header: "Revenue Generated",
      align: "right",
      sortValue: (row) => row.metrics.revenue,
      render: (row) => <CurrencyDisplay amount={row.metrics.revenue} />,
    },
    {
      key: "commission",
      header: "Commission",
      align: "right",
      sortValue: (row) => row.metrics.commission,
      render: (row) => <CurrencyDisplay amount={row.metrics.commission} />,
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      render: (row) => (
        <span title={row.statusReason ?? undefined}>
          <ToneBadge
            tone={AFFILIATE_STATUS[row.status].tone}
            label={AFFILIATE_STATUS[row.status].label}
          />
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (row) => {
        const t = targetOf(row);
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => actions.run("copyLink", t)}
              title="Copy Affiliate Link"
              className="size-8"
              disabled={row.status !== "active"}
            >
              <Copy className="size-3.5 text-muted-foreground" />
            </Button>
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
                <DropdownMenuItem onClick={() => setDetailId(row.id)}>
                  <Eye className="mr-2 size-4 text-muted-foreground" />
                  View Details
                </DropdownMenuItem>
                {row.status === "active" ? (
                  <DropdownMenuItem onClick={() => actions.run("copyLink", t)}>
                    <Copy className="mr-2 size-4 text-muted-foreground" />
                    Copy Referral Link
                  </DropdownMenuItem>
                ) : null}
                {can("affiliates.edit") ? (
                  <DropdownMenuItem onClick={() => handleEditAffiliate(row.id)}>
                    <PenLine className="mr-2 size-4 text-muted-foreground" />
                    Edit Affiliate
                  </DropdownMenuItem>
                ) : null}
                {can("affiliates.approve") &&
                (row.status === "pending" || row.status === "rejected") ? (
                  <DropdownMenuItem onClick={() => actions.run("approve", t)}>
                    <CircleCheck className="mr-2 size-4 text-muted-foreground" />
                    Approve
                  </DropdownMenuItem>
                ) : null}
                {can("affiliates.approve") && row.status === "pending" ? (
                  <DropdownMenuItem
                    onClick={() => actions.run("reject", t)}
                    className="text-destructive focus:text-destructive"
                  >
                    <XCircle className="mr-2 size-4" />
                    Reject
                  </DropdownMenuItem>
                ) : null}
                {can("affiliates.suspend") &&
                (row.status === "suspended" || row.status === "inactive") ? (
                  <DropdownMenuItem onClick={() => actions.run("reactivate", t)}>
                    <RotateCcw className="mr-2 size-4 text-muted-foreground" />
                    Activate
                  </DropdownMenuItem>
                ) : null}
                {can("affiliates.suspend") && row.status === "active" ? (
                  <DropdownMenuItem
                    onClick={() => actions.run("suspend", t)}
                    className="text-destructive focus:text-destructive"
                  >
                    <Ban className="mr-2 size-4" />
                    Suspend
                  </DropdownMenuItem>
                ) : null}
                {can("affiliates.delete") &&
                row.status !== "inactive" &&
                row.status !== "rejected" ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => actions.run("deactivate", t)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Power className="mr-2 size-4" />
                      Remove Partner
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
    <PageContainer>
      <PageHeader
        title="Affiliate Partners"
        description="Monitor partner performance, referral tracking and attributed sales."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5"
              onClick={() => void exportCsv()}
            >
              <Download className="size-4" />
              Export
            </Button>
            {can("affiliates.create") ? (
              <Button size="sm" className="h-9 gap-1.5 shadow-sm" onClick={handleAddAffiliate}>
                <UserPlus className="size-4" />
                Add Affiliate
              </Button>
            ) : null}
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="all">All Affiliates</TabsTrigger>
          <TabsTrigger value="add">
            {editAffiliateId ? "Edit Affiliate" : "Add Affiliate"}
          </TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="rules">Commission Rules</TabsTrigger>
          <TabsTrigger value="marketing">Marketing Materials</TabsTrigger>
        </TabsList>

        <TabsContent value="all">
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Attributed Revenue"
              value={formatCurrency(totals?.revenue ?? 0, { compact: true })}
              changeLabel="net paid on referred orders"
              icon={<TrendingUp className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Commission"
              value={formatCurrency(totals?.commission.earned ?? 0, { compact: true })}
              changeLabel={`${formatCurrency(totals?.commission.pending ?? 0, { compact: true })} pending · ${formatCurrency(totals?.commission.available ?? 0, { compact: true })} available`}
              icon={<Users className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Total Course Conversions"
              value={formatNumber(totals?.conversions ?? 0)}
              changeLabel={`${formatNumber(totals?.clicks ?? 0)} clicks · ${formatNumber(totals?.signups ?? 0)} sign-ups`}
              icon={<Plus className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Affiliates"
              value={formatNumber(stats?.total ?? 0)}
              changeLabel={`${formatNumber(stats?.active ?? 0)} active · ${formatNumber(stats?.pending ?? 0)} pending · ${formatNumber(stats?.suspended ?? 0)} suspended`}
              icon={<UserPlus className="size-4" />}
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
            searchPlaceholder="Search affiliates by name, email or referral code…"
            filters={
              <>
                <FilterSelect
                  label="Status"
                  value={status}
                  onChange={set(setStatus)}
                  options={[
                    { value: "all", label: "All statuses" },
                    ...AFFILIATE_STATUSES.map((s) => ({
                      value: s,
                      label: AFFILIATE_STATUS[s].label,
                    })),
                  ]}
                />
                <FilterSelect
                  label="Partner type"
                  value={type}
                  onChange={set(setType)}
                  options={[
                    { value: "all", label: "All types" },
                    { value: "individual", label: "Individual" },
                    { value: "influencer", label: "Influencer" },
                    { value: "agency", label: "Agency" },
                    { value: "corporate", label: "Corporate" },
                  ]}
                />
                <FilterSelect
                  label="Joined"
                  value={joined}
                  onChange={set((v) => setJoined(v as AffiliatePeriod))}
                  options={[
                    { value: "all", label: "Joined any time" },
                    { value: "30d", label: "Joined last 30 days" },
                    { value: "90d", label: "Joined last 90 days" },
                    { value: "12m", label: "Joined last 12 months" },
                  ]}
                />
                <FilterSelect
                  label="Metrics period"
                  value={period}
                  onChange={(v) => setPeriod(v as AffiliatePeriod)}
                  options={[
                    { value: "all", label: "Metrics: all time" },
                    { value: "30d", label: "Metrics: last 30 days" },
                    { value: "90d", label: "Metrics: last 90 days" },
                    { value: "12m", label: "Metrics: last 12 months" },
                  ]}
                />
              </>
            }
            server={server}
            emptyTitle={filtered ? "No affiliates match your filters" : "No affiliates yet"}
            emptyDescription={
              filtered
                ? "Try a different search or filter."
                : "Invite your first partner to start tracking referrals."
            }
          />
        </TabsContent>

        <TabsContent value="add">
          <AddAffiliatePanel
            key={editAffiliateId ?? "new"}
            editId={editAffiliateId}
            onDone={handleAddDone}
          />
        </TabsContent>

        <TabsContent value="performance">
          <AffiliatePerformancePanel onAddAffiliate={handleAddAffiliate} />
        </TabsContent>

        <TabsContent value="rules">
          <CommissionRulesManager />
        </TabsContent>

        <TabsContent value="marketing">
          <MarketingMaterialsPanel onAddAffiliate={handleAddAffiliate} />
        </TabsContent>
      </Tabs>

      <AffiliateDetailDialog
        id={detailId}
        onClose={() => setDetailId(null)}
        onEdit={(id) => {
          setDetailId(null);
          handleEditAffiliate(id);
        }}
      />
      {actions.dialogs}
    </PageContainer>
  );
}

/** Details from MySQL: contact, links, referrals and attributed orders. */
function AffiliateDetailDialog({
  id,
  onClose,
  onEdit,
}: {
  id: string | null;
  onClose: () => void;
  onEdit: (id: string) => void;
}) {
  const q = useAffiliateDetail(id);
  const d = q.data;
  const [section, setSection] = useState<"links" | "referrals" | "orders">("links");
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {d?.affiliate.name ?? "Affiliate"}
            {d ? (
              <ToneBadge
                tone={AFFILIATE_STATUS[d.affiliate.status].tone}
                label={AFFILIATE_STATUS[d.affiliate.status].label}
              />
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {d
              ? `${d.affiliate.id} · code ${d.affiliate.code} · joined ${formatDay(d.affiliate.joinedAt)}`
              : "Loading…"}
          </DialogDescription>
        </DialogHeader>
        {q.loading || !d ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-20" />
            <Skeleton className="h-48" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                ["Clicks", formatNumber(d.metrics.lifetime.clicks)],
                ["Leads", formatNumber(d.metrics.lifetime.leads)],
                ["Sign-ups", formatNumber(d.metrics.lifetime.signups)],
                ["Conversions", formatNumber(d.metrics.lifetime.conversions)],
                ["Revenue", formatCurrency(d.metrics.lifetime.revenue, { compact: true })],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-border p-3">
                  <p className="text-[11px] text-muted-foreground">{label}</p>
                  <p className="tabular text-base font-semibold">{value}</p>
                </div>
              ))}
            </div>
            <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd className="font-medium">{d.affiliate.email}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Phone</dt>
                <dd className="font-medium">{d.affiliate.phone ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Type / tier</dt>
                <dd className="font-medium">
                  {d.affiliate.partnerTypeLabel}
                  {d.affiliate.tier ? ` · ${d.affiliate.tier}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Commission</dt>
                <dd className="font-medium">
                  {d.affiliate.commissionRate !== null
                    ? `${d.affiliate.commissionRate}% own rate`
                    : "Course rates"}{" "}
                  · {formatCurrency(d.metrics.lifetime.commission.earned)} earned
                </dd>
              </div>
              {d.affiliate.statusReason ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Status reason</dt>
                  <dd className="font-medium">{d.affiliate.statusReason}</dd>
                </div>
              ) : null}
            </dl>
            <div role="tablist" className="flex gap-1 border-b border-border">
              {(["links", "referrals", "orders"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={section === s}
                  onClick={() => setSection(s)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${section === s ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                >
                  {s === "links"
                    ? `Referral links (${d.links.length})`
                    : s === "referrals"
                      ? `Referrals (${d.referrals.length})`
                      : `Attributed orders (${d.orders.length})`}
                </button>
              ))}
            </div>
            {section === "links" ? (
              <ul className="divide-y divide-border text-sm">
                {d.links.length === 0 ? (
                  <li className="py-3 text-muted-foreground">No links yet.</li>
                ) : null}
                {d.links.map((l) => (
                  <li
                    key={l.code}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{l.name}</span>
                      <span className="block font-mono text-[11px] text-muted-foreground">
                        {referralUrl(l.path)}
                      </span>
                    </span>
                    <span className="tabular text-xs text-muted-foreground">
                      {formatNumber(l.stats.clicks)} clicks · {formatNumber(l.stats.referrals)}{" "}
                      sign-ups · {formatNumber(l.stats.conversions)} conv. ·{" "}
                      {l.status === "active" ? "Active" : "Off"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : section === "referrals" ? (
              <ul className="divide-y divide-border text-sm">
                {d.referrals.length === 0 ? (
                  <li className="py-3 text-muted-foreground">No referrals yet.</li>
                ) : null}
                {d.referrals.slice(0, 30).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{r.id}</span> ·{" "}
                      <span className={r.customer ? "font-medium" : "text-muted-foreground"}>
                        {r.customer?.name ?? visitorLabel}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {r.link?.code ?? r.sourceLabel} · {formatDay(r.date)}
                        {r.order ? ` · ${r.order.id}` : ""}
                      </span>
                    </span>
                    <ToneBadge
                      tone={REFERRAL_STAGE[r.status].tone}
                      label={REFERRAL_STAGE[r.status].label}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {d.orders.length === 0 ? (
                  <li className="py-3 text-muted-foreground">No attributed orders yet.</li>
                ) : null}
                {d.orders.slice(0, 30).map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{o.id}</span> ·{" "}
                      <span className="font-medium">{o.student.name}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {o.courseTitle ?? "—"} · {formatDay(o.placedAt)}
                        {o.referralId ? ` · ${o.referralId}` : ""}
                      </span>
                    </span>
                    <span className="text-right text-xs">
                      <span className="tabular block font-semibold">
                        {formatCurrency(o.netPaid)}
                      </span>
                      <span className="block text-muted-foreground">
                        {o.countsAsConversion
                          ? "Paid — counts"
                          : o.status === "pending"
                            ? "Awaiting payment"
                            : `${o.status} — doesn't count`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <DialogFooter>
          {d?.can.edit ? (
            <Button variant="outline" onClick={() => onEdit(d.affiliate.id)}>
              <PenLine className="size-4" />
              Edit
            </Button>
          ) : null}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type AffiliateType = ApiPartnerType;
const TIERS = ["Platinum", "Gold", "Silver", "Bronze"] as const;

function AddAffiliatePanel({ editId, onDone }: { editId?: string | null; onDone: () => void }) {
  const can = useCan();
  const existing = useAffiliateDetail(editId ?? null);
  const { create, update } = useAffiliateMutations();
  const isEditing = Boolean(editId);
  const a = existing.data?.affiliate;

  const [partnerType, setPartnerType] = useState<AffiliateType>("agency");
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [website, setWebsite] = useState("");
  const [tier, setTier] = useState("");
  const [rateMode, setRateMode] = useState<"course" | "custom">("course");
  const [commissionRate, setCommissionRate] = useState("10");
  const [referralCode, setReferralCode] = useState("");
  const [payoutMethod, setPayoutMethod] = useState<ApiPayoutMethod | "">("");
  const [bankName, setBankName] = useState("");
  const [accountTitle, setAccountTitle] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [status, setStatus] = useState<"active" | "pending">("active");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Fill the form once the affiliate being edited has loaded.
  if (a && loadedFor !== a.id) {
    setLoadedFor(a.id);
    setPartnerType(a.partnerType);
    setName(a.name);
    setContactPerson(a.contactPerson ?? "");
    setEmail(a.email);
    setPhone(a.phone ?? "");
    setCity(a.city ?? "");
    setWebsite(a.website ?? "");
    setTier(a.tier ?? "");
    setRateMode(a.commissionRate === null ? "course" : "custom");
    setCommissionRate(a.commissionRate === null ? "10" : String(a.commissionRate));
    setReferralCode(a.code);
    setPayoutMethod(a.payout?.method ?? "");
    setBankName(a.payout?.bank ?? "");
    setAccountTitle(a.payout?.accountTitle ?? "");
    setAccountNumber("");
    setNotes(a.notes ?? "");
  }

  useEffect(() => {
    if (!isEditing && name && !referralCode) {
      const base = (name.trim().split(/\s+/)[0] ?? "")
        .replace(/[^a-zA-Z]/g, "")
        .toUpperCase()
        .slice(0, 8);
      if (base.length >= 3) setReferralCode(`${base}${Math.floor(10 + Math.random() * 90)}`);
    }
  }, [name, isEditing, referralCode]);

  const fullReferralUrl = partnerLink(referralCode || "PARTNER");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (name.trim().length < 3) next["name"] = "Partner name is required.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) next["email"] = "A valid email address is required.";
    if (phone.replace(/\D/g, "").length < 10) next["phone"] = "Enter a valid phone number.";
    setErrors(next);
    if (Object.keys(next).length) {
      toast.error(Object.values(next)[0]!);
      return;
    }
    const body = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      city: city.trim(),
      website: website.trim(),
      contactPerson: contactPerson.trim(),
      partnerType,
      tier: tier.trim(),
      notes: notes.trim(),
      commissionRate: rateMode === "custom" ? Number(commissionRate) : null,
      payout: payoutMethod
        ? {
            method: payoutMethod,
            bank: bankName.trim(),
            accountTitle: accountTitle.trim(),
            account: accountNumber.trim(),
          }
        : { method: "" as const },
    };
    setSaving(true);
    try {
      if (isEditing && a) {
        await update(a.id, body);
        toast.success("Affiliate Partner Updated", {
          description: `Changes to ${body.name} have been saved.`,
        });
      } else {
        const input: CreateAffiliateInput = {
          ...body,
          status,
          ...(referralCode ? { referralCode } : {}),
          ...(temporaryPassword ? { temporaryPassword } : {}),
        };
        const created = await create(input);
        toast.success("Affiliate Partner Registered", {
          description: `${created.affiliate.name} (${created.affiliate.id}) · code ${created.affiliate.code}`,
        });
      }
      onDone();
    } catch (error) {
      const fields = apiFieldErrors(error);
      setErrors(fields);
      toast.error(apiErrorMessage(error, "Couldn't save the affiliate."));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: string) =>
    errors[key] ? <p className="text-[11px] font-medium text-destructive">{errors[key]}</p> : null;

  if (isEditing && existing.loading) {
    return <Skeleton className="h-96 rounded-xl" />;
  }

  return (
    <>
      <PageHeader
        title={isEditing ? `Edit Affiliate: ${a?.name ?? ""}` : "Register New Affiliate"}
        description={
          isEditing
            ? `Profile, tier, commission configuration and payout account for ${a?.id ?? ""}.`
            : "Onboard an affiliate partner with a login, referral code and payout details."
        }
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={onDone}
          >
            <ArrowLeft className="size-4" />
            Back to Affiliates
          </Button>
        }
      />

      <form onSubmit={(e) => void handleSubmit(e)} noValidate>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <Building2 className="size-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Partner &amp; Contact Profile
                  </h3>
                </div>
                <Badge variant="secondary" className="text-xs font-normal capitalize">
                  {partnerType}
                </Badge>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs text-muted-foreground">
                  Partner Classification
                </Label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { id: "agency", label: "Agency / Firm" },
                    { id: "influencer", label: "Content Creator" },
                    { id: "individual", label: "Individual" },
                    { id: "corporate", label: "Corporate" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPartnerType(t.id as AffiliateType)}
                      className={`rounded-lg border p-2 text-center text-xs font-medium transition-all ${
                        partnerType === t.id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:border-border/80"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="partner-name" className="text-xs font-semibold">
                    Company / Organization / Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="partner-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. EduReach Media Network"
                    className="h-9 text-xs"
                  />
                  {field("name")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="contact-person" className="text-xs font-semibold">
                    Primary Contact Person
                  </Label>
                  <Input
                    id="contact-person"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="e.g. Bilal Farooq"
                    className="h-9 text-xs"
                  />
                  {field("contactPerson")}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-semibold">
                    Email Address <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. partner@domain.com"
                    className="h-9 text-xs"
                  />
                  {field("email")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs font-semibold">
                    Phone / WhatsApp <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 300 1234567"
                    className="h-9 text-xs"
                  />
                  {field("phone")}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="city" className="text-xs font-semibold">
                    Operating City / Hub
                  </Label>
                  <Input
                    id="city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Karachi, Lahore, Islamabad"
                    className="h-9 text-xs"
                  />
                  {field("city")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="website" className="text-xs font-semibold">
                    Website / YouTube / Channel URL
                  </Label>
                  <Input
                    id="website"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://..."
                    className="h-9 text-xs"
                  />
                  {field("website")}
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <Crown className="size-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Tier &amp; Commission Configuration
                  </h3>
                </div>
                <Badge className="border-primary/20 bg-primary/10 text-xs text-primary">
                  {tier || "No tier"} ·{" "}
                  {rateMode === "custom" ? `${commissionRate}%` : "Course rates"}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {TIERS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTier(tier === t ? "" : t)}
                    className={`rounded-xl border p-3 text-left transition-all ${tier === t ? "border-primary bg-card shadow-sm ring-2 ring-primary/20" : "border-border bg-card/60 hover:border-border/80"}`}
                  >
                    <span className="text-xs font-semibold text-foreground">{t}</span>
                    <p className="mt-1 text-[11px] leading-tight text-muted-foreground">
                      Partner tier label
                    </p>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Commission rate</Label>
                  <div className="flex gap-2">
                    {(["course", "custom"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRateMode(m)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${rateMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}
                      >
                        {m === "course" ? "Course rates" : "Custom"}
                      </button>
                    ))}
                    {rateMode === "custom" ? (
                      <Input
                        id="commission-rate"
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={commissionRate}
                        onChange={(e) => setCommissionRate(e.target.value)}
                        className="h-8 w-24 text-xs"
                        aria-label="Commission rate (%)"
                      />
                    ) : null}
                  </div>
                  {field("commissionRate")}
                  <p className="text-[11px] text-muted-foreground">
                    A base rate — custom commission rules can override it; earned commissions keep
                    their rate.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="referral-code" className="text-xs font-semibold">
                    Partner Referral Code
                  </Label>
                  <Input
                    id="referral-code"
                    value={referralCode}
                    disabled={isEditing}
                    onChange={(e) =>
                      setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                    }
                    placeholder="AUTO"
                    maxLength={16}
                    className="h-9 font-mono text-xs uppercase"
                  />
                  {field("referralCode")}
                  <p className="text-[11px] text-muted-foreground">
                    {isEditing
                      ? "The code can't change — it's in links people use."
                      : "4–16 letters and numbers; generated if empty."}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="flex items-center gap-2 border-b border-border pb-3">
                <Wallet className="size-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">Payout Account</h3>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="payout-method" className="text-xs font-semibold">
                    Payment Method
                  </Label>
                  <select
                    id="payout-method"
                    aria-label="Payment Method"
                    value={payoutMethod}
                    onChange={(e) => setPayoutMethod(e.target.value as ApiPayoutMethod | "")}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Not set up</option>
                    <option value="bank_transfer">Bank Transfer (IBFT)</option>
                    <option value="jazzcash">JazzCash</option>
                    <option value="easypaisa">Easypaisa</option>
                  </select>
                  {field("payout.method")}
                </div>
                {payoutMethod === "bank_transfer" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="bank-name" className="text-xs font-semibold">
                      Bank
                    </Label>
                    <Input
                      id="bank-name"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="Meezan Bank"
                      className="h-9 text-xs"
                    />
                    {field("payout.bank")}
                  </div>
                ) : null}
                {payoutMethod ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="account-title" className="text-xs font-semibold">
                        Account Title
                      </Label>
                      <Input
                        id="account-title"
                        value={accountTitle}
                        onChange={(e) => setAccountTitle(e.target.value)}
                        className="h-9 text-xs"
                      />
                      {field("payout.accountTitle")}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="account-number" className="text-xs font-semibold">
                        {payoutMethod === "bank_transfer"
                          ? "IBAN / Account Number"
                          : "Wallet Number"}
                      </Label>
                      <Input
                        id="account-number"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        placeholder={
                          a?.payout?.method === payoutMethod && a.payout.account
                            ? `Saved ${a.payout.account} — leave blank to keep`
                            : payoutMethod === "bank_transfer"
                              ? "PK36SCBL0000001123456702"
                              : "03001234567"
                        }
                        className="h-9 font-mono text-xs"
                      />
                      {field("payout.account")}
                    </div>
                  </>
                ) : null}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Account numbers are stored privately and only shown masked.
              </p>
            </div>
          </div>

          <div className="space-y-6 lg:col-span-5">
            <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="flex items-center gap-2 border-b border-border pb-3">
                <Globe className="size-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">Referral Link</h3>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-border bg-surface/60 p-2">
                <code className="min-w-0 flex-1 truncate text-xs">{fullReferralUrl}</code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(fullReferralUrl);
                    toast.success("Referral Link Copied", { description: fullReferralUrl });
                  }}
                >
                  <Copy className="size-3.5" />
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Works once the affiliate is active. Learners who sign up through it are attributed
                for 30 days.
              </p>
            </div>

            <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="flex items-center gap-2 border-b border-border pb-3">
                <ShieldCheck className="size-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">Administration</h3>
              </div>
              {!isEditing ? (
                <>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Starting status</Label>
                    <div className="flex gap-2">
                      {(["active", "pending"] as const)
                        .filter((s) => s === "pending" || can("affiliates.approve"))
                        .map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setStatus(s)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${status === s ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}
                          >
                            {s === "active" ? "Active" : "Pending approval"}
                          </button>
                        ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="temp-password" className="text-xs font-semibold">
                      Temporary password
                    </Label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="temp-password"
                        type="password"
                        autoComplete="new-password"
                        value={temporaryPassword}
                        onChange={(e) => setTemporaryPassword(e.target.value)}
                        className="h-9 pl-8 text-xs"
                      />
                    </div>
                    {field("temporaryPassword")}
                    <p className="text-[11px] text-muted-foreground">
                      Optional — they must change it at first sign-in.
                    </p>
                  </div>
                </>
              ) : a ? (
                <p className="text-xs text-muted-foreground">
                  Status:{" "}
                  <span className="font-medium text-foreground">
                    {AFFILIATE_STATUS[a.status].label}
                  </span>{" "}
                  — change it with the row actions (approve, suspend, activate, remove).
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="partner-notes" className="text-xs font-semibold">
                  Internal Notes
                </Label>
                <Textarea
                  id="partner-notes"
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Visible to staff only."
                  className="text-xs"
                />
                {field("notes")}
              </div>
              <div className="flex gap-2 pt-1">
                <Button type="submit" className="flex-1 gap-1.5" disabled={saving}>
                  {saving ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Save className="size-4" />
                  )}
                  {isEditing ? "Save Changes" : "Register Affiliate"}
                </Button>
                <Button type="button" variant="outline" onClick={onDone} disabled={saving}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}

function AffiliatePerformancePanel({ onAddAffiliate }: { onAddAffiliate: () => void }) {
  const [period, setPeriod] = useState<AffiliatePeriod>("90d");
  const perf = useAffiliatesPerformance(periodDates(period));
  const ranked = useAffiliatesList({ period, sort: "revenue", direction: "desc", per_page: 100 });
  const t = perf.data?.totals;
  const rows = ranked.data?.items ?? [];

  const columns: Column<AffiliateListItem>[] = [
    {
      key: "rank",
      header: "Rank",
      render: (row) => {
        const index = rows.findIndex((r) => r.id === row.id) + 1;
        return index === 1 && row.metrics.revenue > 0 ? (
          <Crown className="size-4 text-amber-500" />
        ) : (
          <span className="font-mono text-xs text-muted-foreground">#{index}</span>
        );
      },
    },
    {
      key: "name",
      header: "Partner",
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {initials(row.name)}
          </span>
          <div>
            <p className="font-medium text-foreground">{row.name}</p>
            <p className="text-xs text-muted-foreground">
              {row.city || "No city"} • {row.tier ?? row.partnerTypeLabel}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "clicks",
      header: "Clicks",
      align: "right",
      sortValue: (row) => row.metrics.clicks,
      render: (row) => (
        <span className="tabular font-mono text-xs">{formatNumber(row.metrics.clicks)}</span>
      ),
    },
    {
      key: "conversions",
      header: "Conversions & Rate",
      align: "right",
      sortValue: (row) => row.metrics.conversions,
      render: (row) => (
        <div className="text-right">
          <span className="text-xs font-semibold text-foreground">
            {formatNumber(row.metrics.conversions)}
          </span>
          <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
            {row.metrics.conversionRate.toFixed(0)}% of sign-ups
          </div>
        </div>
      ),
    },
    {
      key: "revenue",
      header: "Attributed Revenue",
      align: "right",
      sortValue: (row) => row.metrics.revenue,
      render: (row) => <CurrencyDisplay amount={row.metrics.revenue} />,
    },
    {
      key: "commission",
      header: "Commission",
      align: "right",
      sortValue: (row) => row.metrics.commission,
      render: (row) => <CurrencyDisplay amount={row.metrics.commission} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Affiliate Performance Analytics"
        description="Funnel conversion, top-performing affiliates and attributed revenue — from MySQL."
        actions={
          <div className="flex items-center gap-2">
            <FilterSelect
              label="Period"
              value={period}
              onChange={(v) => setPeriod(v as AffiliatePeriod)}
              options={[
                { value: "30d", label: "Last 30 days" },
                { value: "90d", label: "Last 90 days" },
                { value: "12m", label: "Last 12 months" },
                { value: "all", label: "All time" },
              ]}
            />
            <Button size="sm" className="h-9 gap-1.5" onClick={onAddAffiliate}>
              Add Partner
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Attributed GMV"
          value={formatCurrency(t?.revenue ?? 0, { compact: true })}
          changeLabel={`${formatNumber(t?.paidOrders ?? 0)} paid orders`}
          icon={<DollarSign className="size-4" />}
          loading={perf.loading}
          error={perf.error}
        />
        <StatCard
          label="Conversion Rate"
          value={`${(t?.conversionRate ?? 0).toFixed(1)}%`}
          changeLabel="of referred learners paid"
          icon={<TrendingUp className="size-4" />}
          loading={perf.loading}
          error={perf.error}
        />
        <StatCard
          label="Conversions"
          value={formatNumber(t?.conversions ?? 0)}
          changeLabel={`${formatNumber(t?.signups ?? 0)} referred sign-ups`}
          icon={<Users className="size-4" />}
          loading={perf.loading}
          error={perf.error}
        />
        <StatCard
          label="Total Click Traffic"
          value={formatNumber(t?.clicks ?? 0)}
          changeLabel={`${formatNumber(t?.uniqueVisitors ?? 0)} unique visitors`}
          icon={<BarChart3 className="size-4" />}
          loading={perf.loading}
          error={perf.error}
        />
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        loading={ranked.loading}
        error={ranked.error}
        onRetry={ranked.refetch}
        searchPlaceholder="Search performance by affiliate name or city…"
        searchIn={(row) => `${row.name} ${row.email} ${row.tier ?? ""} ${row.city ?? ""}`}
        emptyTitle="No performance data"
        emptyDescription="Performance updates as affiliates generate referral traffic."
      />
    </>
  );
}

/** The real library lives on its own page (uploads, publishing, archive, protected downloads). */
function MarketingMaterialsPanel({ onAddAffiliate }: { onAddAffiliate: () => void }) {
  return (
    <>
      <PageHeader
        title="Marketing Materials & Creative Kit"
        description="Promotional graphics, brochures and copy for affiliate partners."
        actions={
          <Button size="sm" className="h-9 gap-1.5" onClick={onAddAffiliate}>
            Add Partner
          </Button>
        }
      />
      <section className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center shadow-card">
        <span className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <Download className="size-5" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-base font-semibold">Marketing materials library</h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          Upload files, publish them to affiliates and archive them when they should no longer be
          downloaded. Affiliates see only published files in their portal.
        </p>
        <Button asChild size="sm" className="mt-4 h-9">
          <Link to="/materials">Open marketing materials</Link>
        </Button>
      </section>
    </>
  );
}
