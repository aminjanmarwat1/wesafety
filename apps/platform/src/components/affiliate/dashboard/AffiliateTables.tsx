import { useState, type ReactNode } from "react";
import { Check, Copy, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AffiliateTransaction } from "@/lib/affiliatePortal";
import { referralUrl } from "@/api/affiliates";
import type { ApiAffiliateLink } from "@/api/affiliate-links";
import type { ApiReferral } from "@/api/referrals";
import { REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { TXN_STATUS, TXN_TYPE, copyLink, whenLabel } from "./affiliateMeta";
import { TXN_ICON } from "./txnIcons";

export function TableCard({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card outline-none"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-semibold">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-5" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

const th =
  "px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-4 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-7 shrink-0"
      aria-label={label}
      onClick={() => {
        copyLink(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

export function TopLinksTable({
  rows,
  loading,
}: {
  rows: ApiAffiliateLink[] | undefined;
  loading: boolean;
}) {
  if (loading || !rows) return <RowsSkeleton />;
  if (rows.length === 0)
    return (
      <p className="px-5 py-8 text-center text-sm text-muted-foreground">No referral links yet.</p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-surface/60">
          <tr>
            <th className={th}>Referral link</th>
            <th className={thNum}>Clicks</th>
            <th className={thNum}>Sign-ups</th>
            <th className={thNum}>Conversions</th>
            <th className={thNum}>Orders</th>
            <th className={thNum}>Revenue</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => {
            const fresh = Date.now() - new Date(r.createdAt).getTime() < 86_400_000;
            const url = referralUrl(r.path);
            return (
              <tr key={r.id} className="transition-colors hover:bg-surface/50">
                <td className={td}>
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                      <Link2 className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-medium">
                        <span className="truncate">{r.name}</span>
                        {fresh ? (
                          <span className="rounded-full bg-info-soft px-1.5 py-px text-[10px] font-semibold text-info">
                            New
                          </span>
                        ) : null}
                        {r.status === "disabled" ? <ToneBadge tone="neutral" label="Off" /> : null}
                      </p>
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <span className="truncate font-mono">
                          {url.replace(/^https?:\/\//, "")}
                        </span>
                        <CopyButton text={url} label={`Copy ${r.name} link`} />
                      </p>
                    </div>
                  </div>
                </td>
                <td className={tdNum}>{formatNumber(r.stats.clicks)}</td>
                <td className={tdNum}>{formatNumber(r.stats.referrals)}</td>
                <td className={tdNum}>
                  {formatNumber(r.stats.conversions)}
                  {r.stats.referrals ? (
                    <span className="block text-[11px] text-muted-foreground">
                      {((r.stats.conversions / r.stats.referrals) * 100).toFixed(1)}% of sign-ups
                    </span>
                  ) : null}
                </td>
                <td className={tdNum}>{formatNumber(r.stats.orders)}</td>
                <td className={tdNum}>{formatCurrency(r.stats.revenue)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-border px-5 py-2.5 text-[11px] text-muted-foreground">
        Commission per referral is listed under Commissions.
      </p>
    </div>
  );
}

export function ReferralsTable({
  rows,
  loading,
}: {
  rows: ApiReferral[] | undefined;
  loading: boolean;
}) {
  if (loading || !rows) return <RowsSkeleton rows={6} />;
  if (rows.length === 0)
    return (
      <p className="px-5 py-8 text-center text-sm text-muted-foreground">
        No referrals yet — share your link to get started.
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-surface/60">
          <tr>
            <th className={th}>Customer</th>
            <th className={th}>Referral link</th>
            <th className={th}>Status</th>
            <th className={th}>Order</th>
            <th className={thNum}>Revenue</th>
            <th className={thNum}>Date</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => {
            const s = REFERRAL_STAGE[r.status];
            const name = r.customer?.name ?? visitorLabel;
            return (
              <tr key={r.id} className="transition-colors hover:bg-surface/50">
                <td className={td}>
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                      {r.customer ? initials(name) : "?"}
                    </span>
                    <span className={cn("font-medium", !r.customer && "text-muted-foreground")}>
                      {name}
                    </span>
                  </div>
                </td>
                <td className={cn(td, "max-w-[220px] truncate text-muted-foreground")}>
                  {r.link?.name ?? r.sourceLabel}
                </td>
                <td className={td}>
                  <span title={r.reason ?? s.description}>
                    <ToneBadge tone={s.tone} label={s.label} />
                  </span>
                </td>
                <td className={cn(td, "font-mono text-xs")}>{r.order?.id ?? "—"}</td>
                <td className={tdNum}>{r.revenue ? formatCurrency(r.revenue) : "—"}</td>
                <td className={cn(tdNum, "whitespace-nowrap text-xs text-muted-foreground")}>
                  {whenLabel(r.date)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function TransactionsTable({
  rows,
  loading,
}: {
  rows: AffiliateTransaction[] | undefined;
  loading: boolean;
}) {
  if (loading || !rows) return <RowsSkeleton rows={6} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-surface/60">
          <tr>
            <th className={th}>Type</th>
            <th className={th}>Description</th>
            <th className={thNum}>Amount</th>
            <th className={th}>Status</th>
            <th className={thNum}>Date</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((t) => {
            const Icon = TXN_ICON[t.type];
            const s = TXN_STATUS[t.status];
            const credit = t.amount > 0;
            return (
              <tr key={t.id} className="transition-colors hover:bg-surface/50">
                <td className={td}>
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span
                      className={cn(
                        "grid size-7 place-items-center rounded-lg",
                        credit ? "bg-success-soft text-success" : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    {TXN_TYPE[t.type]}
                  </span>
                </td>
                <td className={cn(td, "max-w-[320px] truncate text-muted-foreground")}>
                  {t.description}
                </td>
                <td
                  className={cn(
                    tdNum,
                    "whitespace-nowrap font-semibold",
                    credit ? "text-success" : "text-foreground",
                  )}
                >
                  {credit ? "+" : "−"}
                  {formatCurrency(Math.abs(t.amount))}
                </td>
                <td className={td}>
                  <ToneBadge tone={s.tone} label={s.label} />
                </td>
                <td className={cn(tdNum, "whitespace-nowrap text-xs text-muted-foreground")}>
                  {whenLabel(t.date)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
