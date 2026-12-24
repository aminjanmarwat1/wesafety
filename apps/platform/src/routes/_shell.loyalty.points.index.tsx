import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Award,
  Coins,
  Gift,
  GraduationCap,
  Hourglass,
  Loader2,
  Pencil,
  PartyPopper,
  RefreshCw,
  ShoppingBag,
  SlidersHorizontal,
  Users,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { StatCard } from "@/components/common/StatCard";
import { ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AdjustPointsDialog } from "@/components/admin/loyalty/AdjustPointsDialog";
import { ActivityTypeBadge, PointsText, TierBadge } from "@/components/admin/loyalty/LoyaltyBits";
import { ACTIVITY_TYPE_META, SOURCE_LABEL } from "@/components/admin/loyalty/loyaltyMeta";
import { errorMessage } from "@/api/client";
import {
  ACTIVITY_SOURCES,
  ACTIVITY_TYPES,
  TIER_NAMES,
  type ActivityQuery,
  type ActivityRow,
  type ActivitySource,
  type ActivityType,
  type EarnKey,
  type MemberRow,
  type RuleView,
  type TierName,
} from "@/api/loyalty";
import {
  useEarnRules,
  useLoyaltyActivity,
  useLoyaltyMembers,
  useLoyaltyMutations,
  useLoyaltyOptions,
  useLoyaltyOverview,
} from "@/hooks/useLoyalty";
import { formatDate, formatNumber, initials } from "@/lib/format";

export const Route = createFileRoute("/_shell/loyalty/points/")({
  head: () => ({
    meta: [
      { title: "Loyalty Points — TST Partner Platform" },
      {
        name: "description",
        content: "Student loyalty members, points activity and earning rules.",
      },
    ],
  }),
  component: LoyaltyPointsPage,
});

type Sort = { key: string; dir: "asc" | "desc" } | null;

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value.trim()), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
const nextSort = (s: Sort, key: string): Sort =>
  s?.key === key
    ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
    : { key, dir: key === "name" ? "asc" : "desc" };

const Chips = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) => (
  <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-md border bg-muted/40 p-1 text-xs scrollbar-slim [&>*]:shrink-0">
    <span className="px-2 font-medium text-muted-foreground">{label}:</span>
    {options.map((o) => (
      <button
        key={o.id}
        type="button"
        onClick={() => onChange(o.id)}
        className={`rounded px-2.5 py-1 font-medium transition-colors ${
          value === o.id
            ? "bg-background text-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        {o.label}
      </button>
    ))}
  </div>
);

function LoyaltyPointsPage() {
  const [tab, setTab] = useState("overview");
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const overview = useLoyaltyOverview();
  const can = useLoyaltyOptions().data?.can;
  const k = overview.data?.kpis;

  return (
    <PageContainer>
      <PageHeader
        title="Loyalty Points Overview"
        description="Every student earns points for course purchases, completions and joining, and spends them on rewards."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                overview.refetch();
              }}
            >
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            {can?.adjust ? (
              <Button size="sm" className="gap-1.5" onClick={() => setAdjusting("")}>
                <SlidersHorizontal className="size-3.5" />
                Adjust Points
              </Button>
            ) : null}
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="activity">Points Activity</TabsTrigger>
          <TabsTrigger value="rules">Earning Rules</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          {overview.error && !overview.data ? (
            <ErrorState title="We couldn't load the loyalty programme" onRetry={overview.refetch} />
          ) : (
            <>
              <section
                aria-label="Loyalty summary"
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
              >
                <StatCard
                  label="Loyalty Members"
                  value={formatNumber(k?.members ?? 0)}
                  change={`${formatNumber(k?.activeMembers ?? 0)} active in 90 days`}
                  icon={<Users className="size-4" />}
                  loading={overview.loading}
                  error={overview.error}
                />
                <StatCard
                  label="Total Points Issued"
                  value={formatNumber(k?.issued ?? 0)}
                  change={`+${formatNumber(k?.issuedLast30 ?? 0)} in 30 days`}
                  tone="positive"
                  icon={<Coins className="size-4" />}
                  loading={overview.loading}
                  error={overview.error}
                />
                <StatCard
                  label="Points Redeemed"
                  value={formatNumber(k?.redeemed ?? 0)}
                  change={`${formatNumber(k?.pending.count ?? 0)} redemptions pending`}
                  icon={<Gift className="size-4" />}
                  loading={overview.loading}
                  error={overview.error}
                />
                <StatCard
                  label="Points Expired"
                  value={formatNumber(k?.expired ?? 0)}
                  change="After 24 months without activity"
                  tone={k?.expired ? "warning" : "neutral"}
                  icon={<Hourglass className="size-4" />}
                  loading={overview.loading}
                  error={overview.error}
                />
                <StatCard
                  label="Active Accounts"
                  value={formatNumber(k?.activeAccounts ?? 0)}
                  change={`${formatNumber(k?.outstanding ?? 0)} points outstanding`}
                  icon={<UserCheck className="size-4" />}
                  loading={overview.loading}
                  error={overview.error}
                />
              </section>
              <section
                aria-label="Tier distribution"
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                {(
                  overview.data?.tiers ?? TIER_NAMES.map((name) => ({ name, at: 0, members: 0 }))
                ).map((t) => (
                  <div
                    key={t.name}
                    className="flex items-center justify-between rounded-lg border bg-card px-4 py-3"
                  >
                    <div>
                      <TierBadge tier={t.name} />
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t.at ? `${formatNumber(t.at)}+ lifetime pts` : "From 0 pts"}
                      </p>
                    </div>
                    <p className="tabular text-2xl font-semibold">{formatNumber(t.members)}</p>
                  </div>
                ))}
              </section>
              <MembersPanel onAdjust={can?.adjust ? (id) => setAdjusting(id) : undefined} />
            </>
          )}
        </TabsContent>

        <TabsContent value="activity">
          <ActivityPanel />
        </TabsContent>

        <TabsContent value="rules">
          <RulesPanel canEdit={can?.edit ?? false} />
        </TabsContent>
      </Tabs>
      <AdjustPointsDialog
        open={adjusting !== null}
        initialMemberId={adjusting || undefined}
        onClose={() => setAdjusting(null)}
      />
    </PageContainer>
  );
}

function MembersPanel({ onAdjust }: { onAdjust: ((id: string) => void) | undefined }) {
  const [searchQuery, setSearchQuery] = useState("");
  const [tier, setTier] = useState<TierName | "all">("all");
  const [sort, setSort] = useState<Sort>({ key: "balance", dir: "desc" });
  const [page, setPage] = useState(1);
  const search = useDebounced(searchQuery);
  useEffect(() => setPage(1), [search, tier, sort]);
  const list = useLoyaltyMembers({
    search: search || undefined,
    tier: tier === "all" ? undefined : tier,
    sort: sort?.key,
    direction: sort?.dir,
    page,
    per_page: 10,
  });
  const columns: Column<MemberRow>[] = [
    {
      key: "name",
      header: "Member",
      sortValue: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
            {initials(r.name)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{r.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {r.id} · {r.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "balance",
      header: "Current Points",
      align: "right",
      sortValue: (r) => r.balance,
      render: (r) => <span className="tabular font-semibold">{formatNumber(r.balance)}</span>,
    },
    {
      key: "lifetime",
      header: "Lifetime Earned",
      align: "right",
      sortValue: (r) => r.lifetime,
      render: (r) => <span className="tabular">{formatNumber(r.lifetime)}</span>,
    },
    {
      key: "redeemed",
      header: "Lifetime Redeemed",
      align: "right",
      sortValue: (r) => r.redeemed,
      render: (r) => (
        <span className="tabular">
          {formatNumber(r.redeemed)}
          {r.reserved ? (
            <span className="block text-[11px] text-muted-foreground">
              {formatNumber(r.reserved)} reserved
            </span>
          ) : null}
        </span>
      ),
    },
    { key: "tier", header: "Tier", render: (r) => <TierBadge tier={r.tier} /> },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Badge
          variant="outline"
          className={
            r.status === "active"
              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
              : "border-amber-300 bg-amber-50 text-amber-700"
          }
        >
          {r.status === "active" ? "Active" : "Suspended"}
        </Badge>
      ),
    },
    {
      key: "activity",
      header: "Last Activity",
      sortValue: (r) => r.lastActivityAt ?? "",
      render: (r) => (
        <span className="text-xs text-muted-foreground">
          {r.lastActivityAt ? formatDate(r.lastActivityAt) : "—"}
        </span>
      ),
    },
    ...(onAdjust
      ? [
          {
            key: "actions",
            header: "Actions",
            align: "right" as const,
            render: (r: MemberRow) => (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => onAdjust(r.id)}
              >
                Adjust
              </Button>
            ),
          },
        ]
      : []),
  ];
  return (
    <DataTable
      columns={columns}
      rows={list.data?.items ?? []}
      getRowId={(r) => r.id}
      loading={list.loading}
      error={list.error && !list.data}
      onRetry={list.refetch}
      searchPlaceholder="Search member name, student ID or email…"
      filters={
        <Chips
          label="Tier"
          value={tier}
          onChange={setTier}
          options={[
            { id: "all" as const, label: "All" },
            ...TIER_NAMES.map((t) => ({ id: t, label: t })),
          ]}
        />
      }
      emptyTitle={
        search || tier !== "all" ? "No members match your filters" : "No loyalty members yet"
      }
      emptyDescription="Students join automatically when they create an account."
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
  );
}

function ActivityPanel() {
  const [searchQuery, setSearchQuery] = useState("");
  const [type, setType] = useState<ActivityType | "all">("all");
  const [source, setSource] = useState<ActivitySource | "all">("all");
  const [sort, setSort] = useState<Sort>(null);
  const [page, setPage] = useState(1);
  const search = useDebounced(searchQuery);
  useEffect(() => setPage(1), [search, type, source, sort]);
  const query: ActivityQuery = {
    search,
    type,
    source,
    tier: "all",
    date: { preset: "all" },
    sort: sort?.key === "points" ? "points" : "date",
    dir: sort?.dir ?? "desc",
    page,
    pageSize: 10,
  };
  const list = useLoyaltyActivity(query);
  const s = list.data?.summary;
  const columns: Column<ActivityRow>[] = [
    {
      key: "member",
      header: "Member Student",
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{r.user.name}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <TierBadge tier={r.user.tier} /> {r.user.id}
          </p>
        </div>
      ),
    },
    {
      key: "activity",
      header: "Event Activity & Details",
      render: (r) => (
        <div className="min-w-0 max-w-[340px]">
          <p className="truncate text-xs font-medium" title={r.activity}>
            {r.activity}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {SOURCE_LABEL[r.source]}
            {r.ref.id ? ` · ${r.ref.label}` : ""} · {r.actor}
          </p>
        </div>
      ),
    },
    {
      key: "points",
      header: "Points Change",
      align: "right",
      sortValue: (r) => Math.abs(r.points),
      render: (r) => <PointsText points={r.points} />,
    },
    {
      key: "balance",
      header: "Member Balance",
      align: "right",
      render: (r) => <span className="tabular text-xs">{formatNumber(r.balanceAfter)} pts</span>,
    },
    { key: "type", header: "Type", render: (r) => <ActivityTypeBadge type={r.type} /> },
    {
      key: "date",
      header: "Date",
      sortValue: (r) => r.at,
      render: (r) => <span className="text-xs">{formatDate(r.at)}</span>,
    },
  ];
  return (
    <div className="space-y-6">
      <section aria-label="Activity summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Points Inflow"
          value={formatNumber(s?.earned ?? 0)}
          tone="positive"
          icon={<Coins className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Total Points Outflow"
          value={formatNumber(s?.redeemed ?? 0)}
          icon={<Gift className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Net Points"
          value={formatNumber(s?.net ?? 0)}
          icon={<Award className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Activity Transactions"
          value={formatNumber(list.data?.total ?? 0)}
          icon={<RefreshCw className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </section>
      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(r) => r.id}
        loading={list.loading}
        error={list.error && !list.data}
        onRetry={list.refetch}
        searchPlaceholder="Search member, activity or reference…"
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <Chips
              label="Type"
              value={type}
              onChange={setType}
              options={[
                { id: "all" as const, label: "All" },
                ...ACTIVITY_TYPES.map((t) => ({ id: t, label: ACTIVITY_TYPE_META[t].label })),
              ]}
            />
            <Select
              value={source}
              onValueChange={(v) => v && setSource(v as ActivitySource | "all")}
            >
              <SelectTrigger className="h-8 w-44 text-xs" aria-label="Source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sources</SelectItem>
                {ACTIVITY_SOURCES.map((x) => (
                  <SelectItem key={x} value={x}>
                    {SOURCE_LABEL[x]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
        emptyTitle={
          search || type !== "all" || source !== "all"
            ? "No points activity match your filters"
            : "No points activity yet"
        }
        emptyDescription="Points appear here as students buy and complete courses, join and redeem rewards."
        server={{
          search: searchQuery,
          onSearchChange: setSearchQuery,
          sort,
          onSortChange: (key) => setSort((x) => nextSort(x, key)),
          page,
          perPage: 10,
          totalPages: list.data?.pageCount ?? 1,
          total: list.data?.total ?? 0,
          onPageChange: setPage,
          refreshing: list.refreshing,
        }}
      />
    </div>
  );
}

const RULE_ICON: Record<EarnKey, typeof ShoppingBag> = {
  purchase: ShoppingBag,
  completion: GraduationCap,
  welcome: PartyPopper,
};
const ruleValue = (r: Pick<RuleView, "unit">, v: number) =>
  r.unit === "per_100" ? `${v} pts per PKR 100` : `${formatNumber(v)} pts`;

function RulesPanel({ canEdit }: { canEdit: boolean }) {
  const q = useEarnRules();
  const { updateRule } = useLoyaltyMutations();
  const [editing, setEditing] = useState<RuleView | null>(null);
  const [value, setValue] = useState("");
  const [active, setActive] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const open = (r: RuleView) => {
    setEditing(r);
    setValue(String(r.current.value));
    setActive(r.current.active);
    setNote("");
  };
  async function save() {
    if (!editing) return;
    setBusy(true);
    try {
      await updateRule(editing.key, { value: Number(value), active, note });
      toast.success(`${editing.name} updated — applies from now on.`);
      setEditing(null);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't update the rule."));
    } finally {
      setBusy(false);
    }
  }
  const rules = q.data ?? [];
  const purchase = rules.find((r) => r.key === "purchase");
  return (
    <div className="space-y-6">
      <section aria-label="Rules summary" className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Active Earning Policies"
          value={`${rules.filter((r) => r.current.active).length} / ${rules.length}`}
          icon={<Award className="size-4" />}
          loading={q.loading}
          error={q.error}
        />
        <StatCard
          label="Standard Purchase Rate"
          value={purchase?.current.active ? ruleValue(purchase, purchase.current.value) : "Paused"}
          icon={<ShoppingBag className="size-4" />}
          loading={q.loading}
          error={q.error}
        />
        <StatCard
          label="Points Earned (30 days)"
          value={formatNumber(rules.reduce((sum, r) => sum + r.last30.points, 0))}
          icon={<Coins className="size-4" />}
          loading={q.loading}
          error={q.error}
        />
      </section>
      {q.error && !q.data ? <ErrorState onRetry={q.refetch} /> : null}
      <div className="grid gap-4 lg:grid-cols-3">
        {rules.map((r) => {
          const Icon = RULE_ICON[r.key];
          return (
            <div key={r.key} className="flex flex-col rounded-lg border bg-card p-5">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-muted-foreground">{r.description}</p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    r.current.active ? "border-emerald-300 bg-emerald-50 text-emerald-700" : ""
                  }
                >
                  {r.current.active ? "Active" : "Paused"}
                </Badge>
              </div>
              <p className="tabular mt-4 text-2xl font-semibold">
                {r.current.active ? ruleValue(r, r.current.value) : "Paused"}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatNumber(r.last30.points)} pts · {r.last30.events}{" "}
                {r.last30.events === 1 ? "time" : "times"} in 30 days · since{" "}
                {r.current.from ? formatDate(r.current.from) : "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {r.versions.length} version{r.versions.length === 1 ? "" : "s"} · {r.current.note}
              </p>
              {canEdit ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-4 self-start gap-1.5"
                  onClick={() => open(r)}
                >
                  <Pencil className="size-3.5" />
                  Edit rule
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Rule changes apply from the moment they're saved; points already earned never change.
        Referral rewards are affiliate commissions, not points.
      </p>
      <Dialog open={editing !== null} onOpenChange={(o) => !o && !busy && setEditing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit “{editing?.name}”</DialogTitle>
            <DialogDescription>Changes apply to activity from now on.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border p-3">
              <Label htmlFor="sa-rule-active">Rule is on</Label>
              <Switch id="sa-rule-active" checked={active} onCheckedChange={setActive} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sa-rule-value">
                {editing?.unit === "per_100" ? "Points per PKR 100 paid" : "Points awarded"}
              </Label>
              <Input
                id="sa-rule-value"
                inputMode="decimal"
                value={value}
                disabled={!active}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sa-rule-note">Reason for the change</Label>
              <Textarea
                id="sa-rule-note"
                rows={2}
                maxLength={255}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Save rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
