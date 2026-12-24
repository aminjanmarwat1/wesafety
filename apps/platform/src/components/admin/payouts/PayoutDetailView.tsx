import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Ban,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader,
  Lock,
  SearchCheck,
  ShieldCheck,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataCard } from "@/components/common/StatCard";
import type { PayoutActionKey, PayoutDetail } from "@/api/payouts";
import type { WalletStatus } from "@/api/wallet";
import { cn } from "@/lib/utils";
import { WalletStatusBadge } from "../wallets/WalletBits";
import { money } from "../wallets/walletMeta";
import { MethodIcon, PayoutStatusBadge } from "./PayoutBits";
import { ACTION_LABEL, LEDGER_LABEL, PAYOUT_STATUS_META } from "./payoutMeta";

const dateTime = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{children}</dd>
    </div>
  );
}

const BUTTONS: { action: PayoutActionKey; icon: LucideIcon; variant: "default" | "outline" }[] = [
  { action: "review", icon: SearchCheck, variant: "outline" },
  { action: "approve", icon: BadgeCheck, variant: "default" },
  { action: "process", icon: Loader, variant: "default" },
  { action: "complete", icon: CheckCircle2, variant: "default" },
];
const DESTRUCTIVE: { action: PayoutActionKey; icon: LucideIcon }[] = [
  { action: "reject", icon: XCircle },
  { action: "cancel", icon: Ban },
  { action: "fail", icon: XCircle },
];

/** Header actions: only what this user may do now; a blocked one says why. */
export function PayoutActionBar({
  detail,
  onAction,
}: {
  detail: PayoutDetail;
  onAction: (action: PayoutActionKey) => void;
}) {
  const a = detail.actions;
  if (!a) return null;
  const visible = BUTTONS.filter((b) => a[b.action].visible);
  const destructive = DESTRUCTIVE.filter((b) => a[b.action].visible);
  if (!visible.length && !destructive.length) return null;
  const blocked = visible.map((b) => a[b.action].blocked).find(Boolean) ?? null;
  return (
    <div className="mt-5 border-t border-border pt-4">
      <div className="flex flex-wrap gap-2">
        {visible.map((b) => {
          const Icon = b.icon;
          const reason = a[b.action].blocked;
          return (
            <Button
              key={b.action}
              size="sm"
              variant={b.variant}
              disabled={reason !== null}
              title={reason ?? undefined}
              onClick={() => onAction(b.action)}
            >
              <Icon className="size-4" />
              {ACTION_LABEL[b.action]}
            </Button>
          );
        })}
        {destructive.map((b) => {
          const Icon = b.icon;
          return (
            <Button
              key={b.action}
              size="sm"
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => onAction(b.action)}
            >
              <Icon className="size-4" />
              {ACTION_LABEL[b.action]}
            </Button>
          );
        })}
      </div>
      {blocked ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" />
          {blocked}
        </p>
      ) : null}
    </div>
  );
}

export function PayoutTimeline({ timeline }: { timeline: PayoutDetail["timeline"] }) {
  return (
    <ol className="space-y-0" aria-label="Payout timeline">
      {timeline.map((s, i) => {
        const bad = s.key === "rejected" || s.key === "cancelled" || s.key === "failed";
        return (
          <li key={`${s.key}-${i}`} className="relative flex gap-3 pb-4 last:pb-0">
            {i < timeline.length - 1 ? (
              <span
                aria-hidden="true"
                className="absolute left-[11px] top-6 h-full w-px bg-border"
              />
            ) : null}
            <span
              className={cn(
                "relative z-10 mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
                s.upcoming
                  ? "border border-dashed border-border bg-card text-muted-foreground"
                  : bad
                    ? "bg-destructive/10 text-destructive"
                    : s.key === "paid"
                      ? "bg-success-soft text-success"
                      : "bg-primary-soft text-primary",
              )}
            >
              {s.upcoming ? (
                <Clock className="size-3.5" />
              ) : bad ? (
                <X className="size-3.5" />
              ) : (
                <Check className="size-3.5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-medium", s.upcoming && "text-muted-foreground")}>
                {s.upcoming ? `Next: ${s.label}` : s.label}
              </p>
              {!s.upcoming ? (
                <p className="text-xs text-muted-foreground">
                  {dateTime(s.at)}
                  {s.by ? ` · ${s.by}` : ""}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function PayoutLedgerTable({ ledger }: { ledger: PayoutDetail["ledger"] }) {
  if (!ledger.length)
    return <p className="px-5 py-4 text-sm text-muted-foreground">No ledger entries yet.</p>;
  return (
    <div className="overflow-x-auto scrollbar-slim">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border bg-surface/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="min-w-[200px] px-5 py-2.5 font-semibold">
              Entry
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Amount
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Available
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">
              Reserved
            </th>
            <th scope="col" className="px-3 py-2.5 pr-5 text-right font-semibold">
              Paid to date
            </th>
          </tr>
        </thead>
        <tbody>
          {ledger.map((x) => (
            <tr key={x.id} className="border-b border-border/70 last:border-0">
              <td className="px-5 py-2.5">
                <p className="font-medium">{LEDGER_LABEL[x.type]}</p>
                <p className="text-xs text-muted-foreground">
                  {dateTime(x.at)}
                  {x.by ? ` · ${x.by}` : ""}
                  {x.reference ? ` · Ref ${x.reference}` : ""}
                </p>
                {x.reason ? <p className="text-xs text-muted-foreground">{x.reason}</p> : null}
              </td>
              <td
                className={cn(
                  "tabular whitespace-nowrap px-3 py-2.5 text-right font-semibold",
                  x.type === "reversal" ? "text-success" : "",
                )}
              >
                {money(x.amount)}
              </td>
              <td className="tabular whitespace-nowrap px-3 py-2.5 text-right text-xs">
                {money(x.availableBefore)} → {money(x.availableAfter)}
              </td>
              <td className="tabular whitespace-nowrap px-3 py-2.5 text-right text-xs">
                {money(x.reservedBefore)} → {money(x.reservedAfter)}
              </td>
              <td className="tabular whitespace-nowrap px-3 py-2.5 pr-5 text-right text-xs">
                {money(x.paidBefore)} → {money(x.paidAfter)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Everything about one payout below the page header — shared by Admin (page) and Super Admin (sheet). */
export function PayoutDetailBody({
  detail,
  portal,
}: {
  detail: PayoutDetail;
  portal: "admin" | "sa";
}) {
  const p = detail.payout;
  const closed = p.status === "rejected" || p.status === "cancelled" || p.status === "failed";
  return (
    <div className="space-y-4">
      {closed && p.reason ? (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>
            <span className="font-semibold">{PAYOUT_STATUS_META[p.status].label}.</span> {p.reason}{" "}
            The amount went back to the available balance.
          </p>
        </div>
      ) : null}
      {detail.reconciliation && !detail.reconciliation.ok ? (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-semibold">This wallet doesn't reconcile.</p>
            <ul className="mt-1 list-disc pl-4 text-xs">
              {detail.reconciliation.issues.slice(0, 5).map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {/* The Super Admin sheet is narrow: stack the side cards under the main ones. */}
      <div className={cn("grid grid-cols-1 gap-4", portal === "admin" && "xl:grid-cols-3")}>
        <div className={cn("min-w-0 space-y-4", portal === "admin" && "xl:col-span-2")}>
          <DataCard
            title="Payment method"
            description={
              detail.payment.processingTime
                ? `Processing time: ${detail.payment.processingTime}`
                : undefined
            }
          >
            <div className="flex items-start gap-3">
              <MethodIcon method={detail.payment.method} className="size-10" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{detail.payment.methodLabel}</p>
                <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-border bg-surface/50 p-3 sm:grid-cols-2">
                  {detail.payment.bank ? (
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">Bank</dt>
                      <dd className="truncate text-sm font-medium">{detail.payment.bank}</dd>
                    </div>
                  ) : null}
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">Account title</dt>
                    <dd className="truncate text-sm font-medium">
                      {detail.payment.accountTitle ?? "—"}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">
                      {detail.payment.method === "bank_transfer"
                        ? "Account / IBAN"
                        : "Wallet number"}
                    </dt>
                    <dd className="truncate font-mono text-sm font-medium">
                      {detail.payment.account ?? "—"}
                    </dd>
                  </div>
                </dl>
                {detail.payment.masked ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck className="size-3.5" />
                    Account number masked — only staff who send payouts see it in full.
                  </p>
                ) : null}
              </div>
            </div>
          </DataCard>

          <DataCard
            title="Payout ledger"
            description="Every money movement of this payout (append-only)"
            padded={false}
          >
            <PayoutLedgerTable ledger={detail.ledger} />
          </DataCard>

          <DataCard title="Timeline">
            <PayoutTimeline timeline={detail.timeline} />
          </DataCard>
        </div>

        <div
          className={cn(
            "min-w-0",
            portal === "admin" ? "space-y-4" : "grid items-start gap-4 md:grid-cols-3",
          )}
        >
          <DataCard title={p.ownerType === "sales_agent" ? "Sales agent" : "Affiliate"}>
            <p className="truncate font-medium">{p.affiliate.name}</p>
            <p className="text-xs text-muted-foreground">
              {p.affiliate.code} · {p.affiliate.id}
            </p>
            <dl className="mt-3">
              {p.affiliate.email ? <Row label="Email">{p.affiliate.email}</Row> : null}
              <Row label="Status">
                <span className="capitalize">{p.affiliate.status}</span>
              </Row>
            </dl>
            {portal === "admin" && p.ownerType === "sales_agent" ? (
              <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                <Link to="/admin/sales-agents/$id" params={{ id: p.affiliate.id }}>
                  <ExternalLink className="size-4" />
                  Sales agent profile
                </Link>
              </Button>
            ) : portal === "admin" ? (
              <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                <Link to="/admin/affiliates/$id" params={{ id: p.affiliate.id }}>
                  <ExternalLink className="size-4" />
                  Affiliate profile
                </Link>
              </Button>
            ) : null}
          </DataCard>

          <DataCard
            title="Wallet"
            actions={<WalletStatusBadge status={detail.wallet.status as WalletStatus} />}
          >
            {portal === "admin" ? (
              <Link
                to="/admin/wallets/$id"
                params={{ id: detail.wallet.id }}
                className="font-mono text-xs outline-none hover:text-primary hover:underline focus-visible:underline"
              >
                {detail.wallet.id}
              </Link>
            ) : (
              <span className="font-mono text-xs">{detail.wallet.id}</span>
            )}
            {detail.atRequest ? (
              <dl className="mt-2 border-b border-border pb-2">
                <Row label="Available before request">
                  {money(detail.atRequest.availableBefore)}
                </Row>
                <Row label="Requested">{money(p.amount)}</Row>
                <Row label="Remaining after request">{money(detail.atRequest.availableAfter)}</Row>
              </dl>
            ) : null}
            <dl className="mt-2">
              <Row label="Available now">{money(detail.wallet.available)}</Row>
              <Row label="In open payouts">{money(detail.wallet.reserved)}</Row>
              <Row label="Pending commissions">{money(detail.wallet.pending)}</Row>
              <Row label="Lifetime paid">{money(detail.wallet.lifetimePaid)}</Row>
            </dl>
          </DataCard>

          <DataCard title="Request">
            <dl>
              <Row label="Requested">{dateTime(p.requestedAt)}</Row>
              <Row label="Source">
                {p.source === "staff"
                  ? `Created by ${p.createdBy ?? "staff"}`
                  : "Affiliate request"}
              </Row>
              {p.approvedAt ? <Row label="Approved">{dateTime(p.approvedAt)}</Row> : null}
              {p.processedAt ? <Row label="Sent for payment">{dateTime(p.processedAt)}</Row> : null}
              {p.processingReference ? (
                <Row label="Batch">
                  <span className="font-mono text-xs">{p.processingReference}</span>
                </Row>
              ) : null}
              {p.paidAt ? <Row label="Paid">{dateTime(p.paidAt)}</Row> : null}
              {p.reference ? (
                <Row label="Reference">
                  <span className="font-mono text-xs">{p.reference}</span>
                </Row>
              ) : null}
              {p.rejectedAt ? <Row label="Rejected">{dateTime(p.rejectedAt)}</Row> : null}
              {p.cancelledAt ? <Row label="Cancelled">{dateTime(p.cancelledAt)}</Row> : null}
              {p.failedAt ? <Row label="Failed">{dateTime(p.failedAt)}</Row> : null}
              <Row label="Last updated">{dateTime(p.updatedAt)}</Row>
            </dl>
            {p.notes ? (
              <p className="mt-3 rounded-lg bg-surface px-3 py-2 text-sm text-muted-foreground">
                “{p.notes}”
              </p>
            ) : null}
            {p.staffNote ? (
              <p className="mt-2 rounded-lg bg-info-soft px-3 py-2 text-xs text-info">
                Staff note: {p.staffNote}
              </p>
            ) : null}
          </DataCard>
        </div>
      </div>
    </div>
  );
}

export function PayoutHeadline({ detail }: { detail: PayoutDetail }) {
  const p = detail.payout;
  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-xl font-semibold tracking-tight sm:text-2xl">{p.id}</h1>
          <PayoutStatusBadge status={p.status} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {p.source === "staff" ? "Created by staff" : `Requested by ${p.affiliate.name}`} ·{" "}
          {PAYOUT_STATUS_META[p.status].hint}
        </p>
      </div>
      <div className="shrink-0 lg:text-right">
        <p className="text-xs uppercase tracking-wider text-muted-foreground">Amount</p>
        <p className="tabular text-3xl font-semibold tracking-tight">{money(p.amount)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          to {p.affiliate.name} · {p.methodLabel}
        </p>
      </div>
    </div>
  );
}
