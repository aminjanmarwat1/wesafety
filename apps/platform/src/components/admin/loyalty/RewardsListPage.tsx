import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  Gift,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Rocket,
  Scale,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useLoyaltyOptions, useLoyaltyRewards } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { REWARD_CATEGORIES, type RewardsQuery } from "@/api/loyalty";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { RewardIcon, RewardStatusBadge, TierBadge } from "./LoyaltyBits";
import { CATEGORY_LABEL } from "./loyaltyMeta";
import { useRewardActions } from "./useRewardActions";

export type RewardsPageState = RewardsQuery;

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "draft", label: "Drafts" },
  { id: "archived", label: "Archived" },
] as const;

export function RewardsListPage({
  state,
  onChange,
  onReset,
}: {
  state: RewardsPageState;
  onChange: (patch: Partial<RewardsPageState>) => void;
  onReset: () => void;
}) {
  const list = useLoyaltyRewards(state);
  const can = useLoyaltyOptions().data?.can;
  const actions = useRewardActions();
  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushed = useRef(state.search);
  useEffect(() => {
    if (state.search !== pushed.current) {
      pushed.current = state.search;
      setSearchDraft(state.search);
    }
  }, [state.search]);
  useEffect(() => {
    if (searchDraft === pushed.current) return;
    const t = setTimeout(() => {
      pushed.current = searchDraft;
      onChange({ search: searchDraft });
    }, 300);
    return () => clearTimeout(t);
  }, [searchDraft, onChange]);

  const data = list.data;
  const s = data?.stats;
  const filtered = state.search !== "" || state.category !== "all";

  function sortBy(key: RewardsQuery["sort"]) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "name" ? "asc" : "desc" },
    );
  }
  const header = (label: string, key: RewardsQuery["sort"], right = false) => {
    const active = state.sort === key;
    const Icon = !active ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={active ? (state.dir === "asc" ? "ascending" : "descending") : undefined}
        className={cn(
          "whitespace-nowrap px-3 py-3 font-semibold",
          right ? "text-right" : "text-left",
          key === "name" && "pl-5",
        )}
      >
        <button
          type="button"
          onClick={() => sortBy(key)}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
            right && "flex-row-reverse",
            active && "text-foreground",
          )}
        >
          {label}
          <Icon className={cn("size-3.5", !active && "opacity-50")} />
        </button>
      </th>
    );
  };

  return (
    <PageContainer>
      <PageHeader
        title="Rewards"
        description="The catalogue members spend their points on."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/admin/loyalty/rewards/rules">
                <Scale className="size-4" />
                Reward rules
              </Link>
            </Button>
            {can?.create ? (
              <Button asChild size="sm" className="h-9">
                <Link to="/admin/loyalty/rewards/new">
                  <Plus className="size-4" />
                  Create reward
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />
      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load rewards"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Active Rewards"
              value={formatNumber(s?.active ?? 0)}
              hint={`${formatNumber(s?.draft ?? 0)} drafts · ${formatNumber(s?.archived ?? 0)} archived`}
              icon={<Gift className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Redemptions"
              value={formatNumber(s?.redemptions ?? 0)}
              hint="Approved and completed, all time"
              icon={<Rocket className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Points Redeemed"
              value={formatNumber(s?.pointsRedeemed ?? 0)}
              hint="Spent on catalogue rewards"
              icon={<Scale className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Most Popular"
              value={
                data?.items.length
                  ? ([...data.items].sort((a, b) => b.redemptions - a.redemptions)[0]?.name ?? "—")
                  : "—"
              }
              hint="By redemptions"
              icon={<Eye className="size-4" />}
              loading={list.loading}
            />
          </div>

          <div
            role="tablist"
            aria-label="Reward status"
            className="relative flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
          >
            {STATUS_TABS.map((t) => {
              const active = state.status === t.id;
              const count = t.id === "all" ? undefined : s?.[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChange({ status: t.id })}
                  className={cn(
                    "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  {count !== undefined ? (
                    <span
                      className={cn(
                        "tabular rounded-full px-1.5 text-[11px]",
                        active ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search rewards…"
                aria-label="Search rewards"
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
            <Select
              value={state.category}
              onValueChange={(v) => onChange({ category: v as RewardsQuery["category"] })}
            >
              <SelectTrigger className="h-9 text-xs sm:w-48" aria-label="Category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {REWARD_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={6} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Gift className="size-5" />}
                  title={filtered || state.status !== "all" ? "No rewards match" : "No rewards yet"}
                  description={
                    filtered
                      ? "Try a different search or category."
                      : "Create a reward for members to spend their points on."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : can?.create ? (
                      <Button asChild size="sm">
                        <Link to="/admin/loyalty/rewards/new">Create reward</Link>
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
                <div className="relative overflow-x-auto scrollbar-slim">
                  <table className="w-full min-w-[820px] text-sm">
                    <thead>
                      <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                        {header("Reward", "name")}
                        {header("Points Required", "points", true)}
                        {header("Redemptions", "redemptions", true)}
                        <th scope="col" className="px-3 py-3 text-left font-semibold">
                          Status
                        </th>
                        <th scope="col" className="w-12 px-3 py-3 pr-5">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((r) => (
                        <tr
                          key={r.id}
                          className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                        >
                          <td className="py-3 pl-5 pr-3">
                            <div className="flex items-center gap-3">
                              <RewardIcon category={r.category} />
                              <div className="min-w-0">
                                <Link
                                  to="/admin/loyalty/rewards/$id"
                                  params={{ id: r.id }}
                                  className="block max-w-[320px] truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                                >
                                  {r.name}
                                </Link>
                                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                  <span className="font-mono">{r.id}</span>·{" "}
                                  {CATEGORY_LABEL[r.category]} ·{" "}
                                  {r.fulfilment === "physical" ? "Delivered" : "Digital"}
                                  {r.minTier !== "Bronze" ? (
                                    <TierBadge tier={r.minTier} className="ml-1" />
                                  ) : null}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3 text-right font-semibold">
                            {formatNumber(r.pointsRequired)} pts
                            {r.valuePkr ? (
                              <p className="text-xs font-normal text-muted-foreground">
                                worth PKR {formatNumber(r.valuePkr)}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <Link
                              to="/admin/loyalty/redemptions"
                              search={{ reward: r.id }}
                              className="tabular font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                            >
                              {formatNumber(r.redemptions)}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {r.pending
                                ? `${r.pending} pending`
                                : `${formatNumber(r.pointsRedeemed)} pts`}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <RewardStatusBadge status={r.status} />
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {r.stockLeft === null
                                ? "Unlimited"
                                : r.stockLeft === 0
                                  ? "Out of stock"
                                  : `${r.stockLeft} left`}
                            </p>
                          </td>
                          <td className="px-3 py-3 pr-5 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8"
                                  aria-label={`Actions for ${r.name}`}
                                >
                                  <MoreHorizontal className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuItem asChild>
                                  <Link to="/admin/loyalty/rewards/$id" params={{ id: r.id }}>
                                    <Pencil className="size-4" />
                                    {r.status === "archived" || !can?.edit ? "View" : "Edit"}
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                                  <Link to="/admin/loyalty/redemptions" search={{ reward: r.id }}>
                                    <Eye className="size-4" />
                                    View redemptions
                                  </Link>
                                </DropdownMenuItem>
                                {can?.edit ? <DropdownMenuSeparator /> : null}
                                {can?.edit && r.status === "draft" ? (
                                  <DropdownMenuItem onSelect={() => actions.run("publish", r)}>
                                    <Rocket className="size-4" />
                                    Publish
                                  </DropdownMenuItem>
                                ) : null}
                                {!can?.edit ? null : r.status === "archived" ? (
                                  <DropdownMenuItem onSelect={() => actions.run("restore", r)}>
                                    <ArchiveRestore className="size-4" />
                                    Restore
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    onSelect={() => actions.run("archive", r)}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Archive className="size-4" />
                                    Archive
                                  </DropdownMenuItem>
                                )}
                                {can?.delete && r.status === "draft" && r.redemptions === 0 ? (
                                  <DropdownMenuItem
                                    onSelect={() => actions.run("delete", r)}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Trash2 className="size-4" />
                                    Delete draft
                                  </DropdownMenuItem>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {actions.dialogs}
    </PageContainer>
  );
}
