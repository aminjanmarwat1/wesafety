import { useMemo, useState } from "react";
import {
  BarChart3,
  Copy,
  Link2,
  MoreHorizontal,
  MousePointerClick,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  SearchX,
  Users,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { referralUrl } from "@/api/affiliates";
import type { ApiAffiliateLink, ApiLinkStatus } from "@/api/affiliate-links";
import {
  apiErrorMessage,
  rangeDates,
  rangeLabel,
  useAffiliateMutations,
  useLinks,
  useMyAffiliate,
} from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AffiliateRange } from "@/lib/affiliatePortal";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { AffiliateRangeFilter } from "../dashboard/AffiliateRangeFilter";
import { LINK_STATUS, copyLink } from "../dashboard/affiliateMeta";
import { LinkAnalyticsDrawer } from "./LinkAnalyticsDrawer";
import { ReferralLinkDrawer } from "./ReferralLinkDrawer";

const th =
  "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-3 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

type StatusFilter = "all" | ApiLinkStatus;

function RowActions({
  row,
  onAnalytics,
  onEdit,
  onToggle,
}: {
  row: ApiAffiliateLink;
  onAnalytics: () => void;
  onEdit: () => void;
  onToggle: () => void;
}) {
  return (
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
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onSelect={() => copyLink(referralUrl(row.path))}>
          <Copy className="size-4" />
          Copy Link
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onAnalytics}>
          <BarChart3 className="size-4" />
          View Analytics
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil className="size-4" />
          Edit
        </DropdownMenuItem>
        {row.isDefault ? null : (
          <DropdownMenuItem onSelect={onToggle}>
            {row.status === "active" ? (
              <PowerOff className="size-4" />
            ) : (
              <Power className="size-4" />
            )}
            {row.status === "active" ? "Turn off" : "Turn on"}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ReferralLinksPage({
  range,
  analyticsId,
  onRangeChange,
  onAnalytics,
}: {
  range: AffiliateRange;
  analyticsId: string | null;
  onRangeChange: (range: AffiliateRange) => void;
  onAnalytics: (id: string | null) => void;
}) {
  const q = useLinks(rangeDates(range));
  const me = useMyAffiliate();
  const { setLinkActive } = useAffiliateMutations();
  const d = q.data;
  const label = rangeLabel(range);
  const canCreate = me.data?.affiliate.status === "active";
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [drawer, setDrawer] = useState<{ open: boolean; editing: ApiAffiliateLink | null }>({
    open: false,
    editing: null,
  });
  const [confirm, setConfirm] = useState<ApiAffiliateLink | null>(null);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (d?.items ?? []).filter(
      (r) =>
        (status === "all" || r.status === status) &&
        (!term ||
          [r.name, r.code, r.course?.title ?? "", r.path].some((v) =>
            v.toLowerCase().includes(term),
          )),
    );
  }, [d, search, status]);

  async function enable(row: ApiAffiliateLink) {
    try {
      await setLinkActive(row.code, true);
      toast.success(`“${row.name}” is active again.`);
    } catch (e) {
      toast.error(apiErrorMessage(e, "Couldn't turn the link on."));
    }
  }

  const k = d?.kpis;
  const filtered = search.trim() !== "" || status !== "all";

  return (
    <PageContainer>
      <PageHeader
        title="Referral Links"
        description="Create and manage your links for promoting courses."
        actions={
          <>
            <AffiliateRangeFilter value={range} onChange={onRangeChange} />
            {canCreate ? (
              <Button className="h-9" onClick={() => setDrawer({ open: true, editing: null })}>
                <Plus className="size-4" />
                Create Referral Link
              </Button>
            ) : null}
          </>
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your links"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <section
            aria-label="Link summary"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Links"
              value={formatNumber(k?.total ?? 0)}
              hint={`${k?.createdThisMonth ?? 0} created this month`}
              icon={<Link2 className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Active Links"
              value={formatNumber(k?.active ?? 0)}
              hint={k?.disabled ? `${k.disabled} turned off` : "All links are live"}
              icon={<Zap className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Total Clicks"
              value={formatNumber(k?.clicks ?? 0)}
              hint={label}
              icon={<MousePointerClick className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Total Conversions"
              value={formatNumber(k?.conversions ?? 0)}
              hint={k?.referrals ? `${formatNumber(k.referrals)} sign-ups · ${label}` : label}
              icon={<Users className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <section
            aria-labelledby="links-title"
            className="rounded-xl border border-border bg-card shadow-card"
          >
            <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 id="links-title" className="text-sm font-semibold">
                  Your links
                </h2>
                <p className="text-xs text-muted-foreground">
                  Clicks, sign-ups, conversions and revenue for {label.toLowerCase()}.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search links"
                    placeholder="Search name, code, course…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <div
                  role="radiogroup"
                  aria-label="Status"
                  className="inline-flex rounded-lg border border-border bg-surface p-0.5"
                >
                  {(["all", "active", "disabled"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={status === s}
                      onClick={() => setStatus(s)}
                      className={cn(
                        "h-8 rounded-md px-3 text-xs font-medium capitalize outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                        status === s
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {s === "disabled" ? "Off" : s}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {q.loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="py-8">
                {filtered ? (
                  <EmptyState
                    icon={<SearchX className="size-5 text-muted-foreground" />}
                    title="No links match"
                    description="Try a different search or status."
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearch("");
                          setStatus("all");
                        }}
                      >
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<Link2 className="size-5 text-muted-foreground" />}
                    title="No referral links yet"
                    description={
                      canCreate
                        ? "Create your first link to start referring learners."
                        : "Links become available once your account is active."
                    }
                    action={
                      canCreate ? (
                        <Button size="sm" onClick={() => setDrawer({ open: true, editing: null })}>
                          <Plus className="size-4" />
                          Create Referral Link
                        </Button>
                      ) : undefined
                    }
                  />
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1060px] text-sm">
                  <thead className="bg-surface/60">
                    <tr>
                      <th className={th}>Link Name</th>
                      <th className={th}>Course</th>
                      <th className={th}>Referral Code</th>
                      <th className={th}>URL</th>
                      <th className={thNum}>Clicks</th>
                      <th className={thNum}>Sign-ups</th>
                      <th className={thNum}>Conversions</th>
                      <th className={thNum}>Revenue</th>
                      <th className={th}>Status</th>
                      <th className={th}>Created</th>
                      <th className={cn(th, "relative px-2 text-right")}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((r) => {
                      const s = LINK_STATUS[r.status];
                      const url = referralUrl(r.path);
                      const fresh = Date.now() - new Date(r.createdAt).getTime() < 86_400_000;
                      return (
                        <tr
                          key={r.id}
                          data-testid={`link-${r.code}`}
                          className={cn(
                            "transition-colors hover:bg-surface/50",
                            r.status === "disabled" && "text-muted-foreground",
                          )}
                        >
                          <td className={cn(td, "min-w-[160px]")}>
                            <button
                              type="button"
                              onClick={() => onAnalytics(r.code)}
                              className="rounded-sm text-left font-medium text-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {r.name}
                            </button>
                            {fresh ? (
                              <span className="ml-2 rounded-full bg-info-soft px-1.5 py-px text-[10px] font-semibold text-info">
                                New
                              </span>
                            ) : null}
                            {r.isDefault ? (
                              <span className="block text-[11px] text-muted-foreground">
                                Default · used for your partner code
                              </span>
                            ) : null}
                          </td>
                          <td className={cn(td, "min-w-[120px] max-w-[150px]")}>
                            <span className="line-clamp-2 text-muted-foreground">
                              {r.course?.title ?? "No specific course"}
                            </span>
                          </td>
                          <td className={cn(td, "whitespace-nowrap font-mono text-xs font-medium")}>
                            {r.code}
                          </td>
                          <td className={cn(td, "max-w-[170px]")}>
                            <div className="flex items-center gap-1">
                              <span
                                className="truncate font-mono text-xs text-muted-foreground"
                                title={url}
                              >
                                {url.replace(/^https?:\/\//, "")}
                              </span>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-7 shrink-0"
                                aria-label={`Copy ${r.name} link`}
                                onClick={() => copyLink(url)}
                              >
                                <Copy className="size-3.5" />
                              </Button>
                            </div>
                          </td>
                          <td className={tdNum}>{formatNumber(r.stats.clicks)}</td>
                          <td className={tdNum}>{formatNumber(r.stats.referrals)}</td>
                          <td className={tdNum}>{formatNumber(r.stats.conversions)}</td>
                          <td className={tdNum}>{formatCurrency(r.stats.revenue)}</td>
                          <td className={td}>
                            <ToneBadge
                              tone={s.tone}
                              label={r.status === "disabled" ? "Off" : s.label}
                            />
                          </td>
                          <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                            {new Date(r.createdAt).toLocaleDateString("en-GB", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className={cn(td, "px-2 text-right")}>
                            <RowActions
                              row={r}
                              onAnalytics={() => onAnalytics(r.code)}
                              onEdit={() => setDrawer({ open: true, editing: r })}
                              onToggle={() =>
                                r.status === "active" ? setConfirm(r) : void enable(r)
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!q.loading && rows.length ? (
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                Showing {rows.length} of {d?.items.length ?? 0} links ·{" "}
                {formatCurrency(d?.kpis.commission ?? 0)} commission in this period.
              </p>
            ) : null}
          </section>
        </div>
      )}

      <ReferralLinkDrawer
        open={drawer.open}
        editing={drawer.editing}
        onOpenChange={(open) => setDrawer((s) => ({ ...s, open }))}
      />
      <LinkAnalyticsDrawer linkCode={analyticsId} range={range} onClose={() => onAnalytics(null)} />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Turn off this link?"
        description={`“${confirm?.name ?? ""}” will stop crediting new visits to you until you turn it on again. Its history and earlier referrals stay.`}
        confirmLabel="Turn off link"
        destructive
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await setLinkActive(confirm.code, false);
          } catch (e) {
            toast.error(apiErrorMessage(e, "Couldn't turn the link off."));
            throw e;
          }
          toast.success(`“${confirm.name}” turned off.`);
        }}
      />
    </PageContainer>
  );
}
