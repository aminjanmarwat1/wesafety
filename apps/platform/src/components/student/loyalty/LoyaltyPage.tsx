import { useState } from "react";
import {
  BadgePercent,
  BookOpen,
  ClipboardCheck,
  Gift,
  GraduationCap,
  Lock,
  Shirt,
  Star,
  Video,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { errorMessage } from "@/api/client";
import {
  ACTIVITY_TYPES,
  type ActivityType,
  type MyLoyalty,
  type MyReward,
  type RewardCategory,
} from "@/api/loyalty";
import { useLoyaltyMutations, useMyLoyalty, useMyPointsHistory } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { ProgressBar } from "../ProgressBar";
import { dateTime } from "../studentMeta";
import type { LoyaltyView } from "./loyaltyMeta";
import { RedeemRewardDialog } from "./RedeemRewardDialog";

const TYPE: Record<
  ActivityType,
  { label: string; tone: "success" | "info" | "neutral" | "warning" | "danger" }
> = {
  earned: { label: "Earned", tone: "success" },
  redeemed: { label: "Redeemed", tone: "info" },
  returned: { label: "Returned", tone: "info" },
  reversed: { label: "Reversed", tone: "neutral" },
  expired: { label: "Expired", tone: "warning" },
  adjusted: { label: "Adjusted", tone: "neutral" },
};

const ICON: Record<RewardCategory, typeof Gift> = {
  discount: BadgePercent,
  exam: ClipboardCheck,
  materials: BookOpen,
  course: GraduationCap,
  session: Video,
  merchandise: Shirt,
};

const REDEMPTION_TONE = {
  pending: "warning",
  approved: "info",
  completed: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

const PAGE = 10;
const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

function BalanceCard({ l }: { l: MyLoyalty }) {
  return (
    <section
      aria-labelledby="balance-title"
      className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#2563eb] via-[#1d4ed8] to-[#1e3a8a] p-6 text-white sm:p-7 lg:col-span-3"
    >
      <div
        className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full border-[28px] border-white/10"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.08] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:16px_16px]"
        aria-hidden="true"
      />
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <h2 id="balance-title" className="text-sm font-medium text-white/80">
            Available Points
          </h2>
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium backdrop-blur-sm"
            data-testid="loyalty-tier"
          >
            <Star className="size-3.5 fill-current" />
            {l.tier} member
          </span>
        </div>
        <p
          className="tabular mt-2 text-5xl font-semibold tracking-[-0.03em] sm:text-6xl"
          data-testid="loyalty-available"
        >
          {formatNumber(l.available)}
        </p>
        <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-white/15 pt-4 sm:max-w-lg">
          <div>
            <dt className="text-xs text-white/70">Lifetime Points</dt>
            <dd className="tabular mt-0.5 text-xl font-semibold" data-testid="loyalty-lifetime">
              {formatNumber(l.lifetime)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-white/70">Redeemed</dt>
            <dd className="tabular mt-0.5 text-xl font-semibold" data-testid="loyalty-redeemed">
              {formatNumber(l.redeemed)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-white/70">Reserved</dt>
            <dd className="tabular mt-0.5 text-xl font-semibold">{formatNumber(l.reserved)}</dd>
          </div>
        </dl>
        <p className="mt-4 text-[11px] text-white/65">
          {l.tier === l.nextTier
            ? "You've reached the top tier."
            : `${formatNumber(l.toNextTier)} more lifetime points to ${l.nextTier}.`}{" "}
          Points expire after {l.expiryMonths} months without any activity
          {l.expired ? ` · ${formatNumber(l.expired)} points have expired so far` : ""}.
        </p>
      </div>
    </section>
  );
}

function NextRewardCard({ l }: { l: MyLoyalty }) {
  const next = l.next;
  return (
    <section
      aria-labelledby="next-title"
      className="flex flex-col rounded-xl border border-border bg-card p-6 lg:col-span-2"
    >
      <h2 id="next-title" className="text-[15px] font-semibold">
        Next Reward
      </h2>
      {next ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">{next.reward.title}</p>
          <p className="tabular mt-4 text-3xl font-semibold tracking-[-0.02em]">
            {formatNumber(next.reward.points)}
            <span className="ml-1.5 text-sm font-medium text-muted-foreground">points</span>
          </p>
          <ProgressBar
            value={Math.round((l.available / next.reward.points) * 100)}
            label={`Progress to ${next.reward.title}`}
            className="mt-4 h-2.5"
          />
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Current</dt>
              <dd className="tabular mt-0.5 font-semibold">{formatNumber(l.available)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Remaining</dt>
              <dd className="tabular mt-0.5 font-semibold text-primary">
                {formatNumber(next.remaining)} points
              </dd>
            </div>
          </dl>
          <p className="mt-auto pt-4 text-xs text-muted-foreground">
            Buy and complete courses to earn points faster.
          </p>
        </>
      ) : (
        <div className="mt-4 flex flex-1 flex-col items-start justify-center">
          <span className="grid size-10 place-items-center rounded-full bg-success-soft text-success">
            <Gift className="size-5" />
          </span>
          <p className="mt-3 font-semibold">
            {l.rewards.length ? "Every reward is within reach" : "No rewards yet"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {l.rewards.length
              ? "You have enough points for every reward you can redeem."
              : "TST will add rewards to the catalogue soon."}
          </p>
        </div>
      )}
    </section>
  );
}

function RewardCard({ r, onRedeem }: { r: MyReward; onRedeem: () => void }) {
  const Icon = ICON[r.category] ?? Gift;
  const locked = r.status === "locked";
  return (
    <article
      aria-labelledby={`reward-${r.id}`}
      className={cn(
        "flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 transition-shadow duration-150 hover:shadow-card",
        locked && "bg-surface/50",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "grid size-10 place-items-center rounded-lg",
            locked ? "bg-muted text-muted-foreground" : "bg-primary-soft text-primary",
          )}
        >
          <Icon className="size-5" />
        </span>
        {locked ? (
          <ToneBadge tone="neutral" label="Locked" />
        ) : (
          <ToneBadge tone="success" label="Available" />
        )}
      </div>
      <h3 id={`reward-${r.id}`} className="mt-4 text-[15px] font-semibold">
        {r.title}
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{r.description}</p>
      <p className="tabular mt-4 text-xl font-semibold tracking-[-0.01em]">
        {formatNumber(r.points)}
        <span className="ml-1 text-xs font-medium text-muted-foreground">points</span>
      </p>
      <div className="mt-auto pt-4">
        <Button
          className="w-full"
          variant={locked ? "outline" : "default"}
          disabled={locked}
          onClick={onRedeem}
        >
          {locked ? <Lock className="size-4" /> : null}
          {!locked ? "Redeem" : (r.lockedReason ?? `${formatNumber(r.needed)} more points`)}
        </Button>
      </div>
    </article>
  );
}

function History({
  type,
  onType,
}: {
  type: ActivityType | "all";
  onType: (t: ActivityType | "all") => void;
}) {
  const [perPage, setPerPage] = useState(PAGE);
  const q = useMyPointsHistory({
    type: type === "all" ? undefined : type,
    page: 1,
    per_page: perPage,
  });
  const rows = q.data?.items ?? [];
  return (
    <section aria-labelledby="activity-title" className="rounded-xl border border-border bg-card">
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="activity-title" className="text-sm font-semibold">
            Point Activity
          </h2>
          <p className="text-xs text-muted-foreground">Newest first</p>
        </div>
        <PageViewTabs
          label="Point type"
          value={type}
          onChange={(t) => {
            setPerPage(PAGE);
            onType(t);
          }}
          className="max-w-full overflow-x-auto scrollbar-slim"
          tabs={[
            { value: "all", label: "All" },
            ...ACTIVITY_TYPES.map((t) => ({ value: t, label: TYPE[t].label })),
          ]}
        />
      </div>
      {q.error && !q.data ? (
        <ErrorState onRetry={q.refetch} />
      ) : q.loading ? (
        <div className="space-y-2 p-5" aria-busy="true">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : rows.length === 0 ? (
        <div className="py-8">
          <EmptyState
            title="No point activity"
            description={
              type === "all"
                ? "Points appear here when you buy or complete a course."
                : "Nothing of this type yet."
            }
          />
        </div>
      ) : (
        <>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-border bg-surface/60">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Activity</th>
                  <th className={cn(th, "text-right")}>Points</th>
                  <th className={cn(th, "text-right")}>Balance</th>
                  <th className={th}>Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                      {dateTime(e.at)}
                    </td>
                    <td className={td}>
                      <p className="font-medium">{e.activity}</p>
                      {e.ref.id ? (
                        <p className="text-xs text-muted-foreground">{e.ref.label}</p>
                      ) : null}
                    </td>
                    <td
                      className={cn(
                        td,
                        "tabular whitespace-nowrap text-right font-semibold",
                        e.points > 0 ? "text-success" : "text-muted-foreground",
                      )}
                    >
                      {e.points > 0 ? "+" : "−"}
                      {formatNumber(Math.abs(e.points))}
                    </td>
                    <td
                      className={cn(
                        td,
                        "tabular whitespace-nowrap text-right text-xs text-muted-foreground",
                      )}
                    >
                      {formatNumber(e.balanceAfter)}
                    </td>
                    <td className={td}>
                      <ToneBadge tone={TYPE[e.type].tone} label={TYPE[e.type].label} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            <span>
              Showing {rows.length} of {q.data?.total ?? 0}
            </span>
            {(q.data?.total ?? 0) > rows.length ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8"
                onClick={() => setPerPage((n) => Math.min(100, n + PAGE))}
              >
                Show more
              </Button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

export function LoyaltyPage({
  type,
  onType,
  view,
  onView,
}: {
  type: ActivityType | "all";
  onType: (t: ActivityType | "all") => void;
  view: LoyaltyView;
  onView: (v: LoyaltyView) => void;
}) {
  const q = useMyLoyalty();
  const l = q.data;
  const recent = useMyPointsHistory({ page: 1, per_page: 5 });
  const { cancelOwn } = useLoyaltyMutations();
  const [redeeming, setRedeeming] = useState<MyReward | null>(null);

  return (
    <PageContainer>
      <PageHeader
        title="Loyalty & Rewards"
        description="Earn points as you learn and redeem them for rewards."
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your points"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !l ? (
        <div className="space-y-6" aria-busy="true">
          <div className="grid gap-6 lg:grid-cols-5">
            <Skeleton className="h-64 rounded-xl lg:col-span-3" />
            <Skeleton className="h-64 rounded-xl lg:col-span-2" />
          </div>
          <Skeleton className="h-56 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-6">
          <PageViewTabs
            label="Loyalty view"
            value={view}
            onChange={onView}
            className="max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "overview", label: "Overview" },
              {
                value: "rewards",
                label: "Rewards",
                count: l.rewards.filter((r) => r.status === "available").length,
              },
              { value: "activity", label: "Points Activity", count: recent.data?.total ?? 0 },
            ]}
          />

          {view === "overview" ? (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-5">
                <BalanceCard l={l} />
                <NextRewardCard l={l} />
              </div>
              <div className="grid gap-6 lg:grid-cols-5">
                <section
                  aria-labelledby="earn-title"
                  className="rounded-xl border border-border bg-card p-5 lg:col-span-2"
                >
                  <h2 id="earn-title" className="text-[15px] font-semibold">
                    Ways to earn
                  </h2>
                  {l.ways.length ? (
                    <ul className="mt-3 divide-y divide-border/70 text-sm">
                      {l.ways.map((w) => (
                        <li
                          key={w.label}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <span className="text-muted-foreground">{w.label}</span>
                          <span className="tabular text-right font-semibold text-success">
                            +{w.points}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm text-muted-foreground">
                      Earning is paused right now.
                    </p>
                  )}
                </section>
                <section
                  aria-labelledby="recent-title"
                  className="rounded-xl border border-border bg-card p-5 lg:col-span-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h2 id="recent-title" className="text-[15px] font-semibold">
                      Recent activity
                    </h2>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 text-primary"
                      onClick={() => onView("activity")}
                    >
                      View all
                    </Button>
                  </div>
                  {(recent.data?.items ?? []).length === 0 ? (
                    <p className="py-6 text-sm text-muted-foreground">
                      No points yet — buy or complete a course to start earning.
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-border/70">
                      {(recent.data?.items ?? []).map((e) => (
                        <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{e.activity}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {TYPE[e.type].label} · {dateTime(e.at)}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "tabular shrink-0 text-sm font-semibold",
                              e.points > 0 ? "text-success" : "text-muted-foreground",
                            )}
                          >
                            {e.points > 0 ? "+" : "−"}
                            {formatNumber(Math.abs(e.points))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          ) : null}

          {view === "rewards" ? (
            <div className="space-y-6">
              <section aria-labelledby="rewards-title">
                <div className="mb-3">
                  <h2 id="rewards-title" className="text-[15px] font-semibold">
                    Rewards
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Redeem your points for these rewards (up to {l.settings.maxPerMonth} a month).
                  </p>
                </div>
                {l.rewards.length === 0 ? (
                  <div className="rounded-xl border border-border bg-card py-8">
                    <EmptyState
                      title="No rewards yet"
                      description="TST will add rewards to the catalogue soon."
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {l.rewards.map((r) => (
                      <RewardCard key={r.id} r={r} onRedeem={() => setRedeeming(r)} />
                    ))}
                  </div>
                )}
              </section>
              {l.redemptions.length ? (
                <section
                  aria-labelledby="mine-title"
                  className="rounded-xl border border-border bg-card"
                >
                  <div className="border-b border-border px-5 py-4">
                    <h2 id="mine-title" className="text-sm font-semibold">
                      My redemptions
                    </h2>
                  </div>
                  <ul className="divide-y divide-border/70">
                    {l.redemptions.map((x) => (
                      <li
                        key={x.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                      >
                        <span className="min-w-0">
                          <span className="block font-medium">{x.reward.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {x.id} · {formatNumber(x.points)} points · {dateTime(x.requestedAt)}
                            {x.code ? (
                              <>
                                {" "}
                                · <span className="font-mono text-foreground">{x.code}</span>
                              </>
                            ) : null}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <ToneBadge
                            tone={REDEMPTION_TONE[x.status]}
                            label={x.status.charAt(0).toUpperCase() + x.status.slice(1)}
                          />
                          {x.canCancel ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8"
                              onClick={() =>
                                void cancelOwn(x.id)
                                  .then(() =>
                                    toast.success("Request cancelled — your points are back."),
                                  )
                                  .catch((e: unknown) =>
                                    toast.error(errorMessage(e, "Couldn't cancel the request.")),
                                  )
                              }
                            >
                              Cancel
                            </Button>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          ) : null}

          {view === "activity" ? <History type={type} onType={onType} /> : null}

          <RedeemRewardDialog
            key={redeeming?.id ?? "none"}
            reward={redeeming}
            available={l.available}
            onClose={() => setRedeeming(null)}
          />
        </div>
      )}
    </PageContainer>
  );
}
