import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCircle2,
  Clock,
  Gift,
  MoreHorizontal,
  PackageCheck,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { StatCard } from "@/components/common/StatCard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RedemptionStatusBadge, TierBadge } from "@/components/admin/loyalty/LoyaltyBits";
import { useRedemptionActions } from "@/components/admin/loyalty/useRedemptionActions";
import type { RedemptionRow, RedemptionStatus } from "@/api/loyalty";
import { useLoyaltyOptions, useRedemptions } from "@/hooks/useLoyalty";
import { formatDate, formatNumber } from "@/lib/format";

export const Route = createFileRoute("/_shell/loyalty/redemptions/")({
  head: () => ({
    meta: [
      { title: "Reward Redemptions — TST Partner Platform" },
      { name: "description", content: "Review and fulfil student reward redemptions." },
    ],
  }),
  component: RedemptionsIndexPage,
});

type Tab = "all" | RedemptionStatus;
type Sort = { key: string; dir: "asc" | "desc" } | null;

function RedemptionsIndexPage() {
  const [tab, setTab] = useState<Tab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);
  useEffect(() => setPage(1), [search, tab, sort]);
  const list = useRedemptions({
    search,
    status: tab,
    rewardId: "all",
    fulfilment: "all",
    date: { preset: "all" },
    sort: sort?.key === "points" ? "points" : "date",
    dir: sort?.dir ?? "desc",
    page,
    pageSize: 10,
  });
  const canAct = useLoyaltyOptions().data?.can.redemptions ?? false;
  const actions = useRedemptionActions();
  const st = list.data?.stats;
  const counts = list.data?.counts;

  const columns: Column<RedemptionRow>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{r.user.name}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <TierBadge tier={r.user.tier} /> {r.user.id} · <span className="font-mono">{r.id}</span>
          </p>
        </div>
      ),
    },
    {
      key: "reward",
      header: "Reward Claimed",
      render: (r) => (
        <div className="min-w-0 max-w-[260px]">
          <p className="truncate text-xs font-medium">{r.reward.name}</p>
          <p className="text-[11px] text-muted-foreground">
            {r.reward.fulfilment === "physical" ? "Delivered" : "Digital"}
            {r.code ? ` · ${r.code}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "points",
      header: "Points Spent",
      align: "right",
      sortValue: (r) => r.points,
      render: (r) => <span className="tabular font-semibold">{formatNumber(r.points)}</span>,
    },
    {
      key: "status",
      header: "Fulfilment",
      render: (r) => <RedemptionStatusBadge status={r.status} />,
    },
    {
      key: "date",
      header: "Date",
      sortValue: (r) => r.requestedAt,
      render: (r) => <span className="text-xs">{formatDate(r.requestedAt)}</span>,
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) =>
        canAct && (r.status === "pending" || r.status === "approved") ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Actions for ${r.id}`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {r.status === "pending" ? (
                <DropdownMenuItem
                  onSelect={() => actions.run("approve", r)}
                  className="gap-2 text-xs text-emerald-600"
                >
                  <CheckCircle2 className="size-3.5" />
                  Approve
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onSelect={() => actions.run("complete", r)}
                  className="gap-2 text-xs text-emerald-600"
                >
                  <PackageCheck className="size-3.5" />
                  Mark delivered
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => actions.run("reject", r)}
                className="gap-2 text-xs text-rose-600"
              >
                <XCircle className="size-3.5" />
                Reject
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="text-[11px] text-muted-foreground">—</span>
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Reward Redemptions"
        description="Students spend points on catalogue rewards. Digital rewards up to the auto-approve limit are issued instantly; the rest wait here."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              list.refetch();
            }}
          >
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
        }
      />
      <div className="space-y-6">
        <section
          aria-label="Redemption summary"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <StatCard
            label="Total Claims"
            value={formatNumber(Object.values(counts ?? {}).reduce((a, b) => a + b, 0))}
            icon={<Gift className="size-4" />}
            loading={list.loading}
            error={list.error}
          />
          <StatCard
            label="Pending Fulfilment"
            value={formatNumber(st?.pending.count ?? 0)}
            change={`${formatNumber(st?.pending.points ?? 0)} points in holding`}
            tone={st?.pending.count ? "warning" : "neutral"}
            icon={<Clock className="size-4" />}
            loading={list.loading}
            error={list.error}
          />
          <StatCard
            label="Approved (Delivering)"
            value={formatNumber(st?.approved ?? 0)}
            icon={<PackageCheck className="size-4" />}
            loading={list.loading}
            error={list.error}
          />
          <StatCard
            label="Fulfilled (30 days)"
            value={formatNumber(st?.completed30.count ?? 0)}
            change={`${formatNumber(st?.completed30.points ?? 0)} points redeemed`}
            tone="positive"
            icon={<CheckCircle2 className="size-4" />}
            loading={list.loading}
            error={list.error}
          />
        </section>
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="pending">
              Pending ({list.error ? "Unavailable" : (counts?.pending ?? 0)})
            </TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
            <TabsTrigger value="completed">Completed</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
            <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
          </TabsList>
        </Tabs>
        <DataTable
          columns={columns}
          rows={list.data?.items ?? []}
          getRowId={(r) => r.id}
          loading={list.loading}
          error={list.error && !list.data}
          onRetry={list.refetch}
          searchPlaceholder="Search redemption ID, student, reward or code…"
          emptyTitle={search || tab !== "all" ? "No redemptions match" : "No redemptions yet"}
          emptyDescription="Redemptions appear when students spend their points on rewards."
          server={{
            search: searchQuery,
            onSearchChange: setSearchQuery,
            sort,
            onSortChange: (key) =>
              setSort((s) =>
                s?.key === key
                  ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
                  : { key, dir: "desc" },
              ),
            page,
            perPage: 10,
            totalPages: list.data?.pageCount ?? 1,
            total: list.data?.total ?? 0,
            onPageChange: setPage,
            refreshing: list.refreshing,
          }}
        />
      </div>
      {actions.dialogs}
    </PageContainer>
  );
}
