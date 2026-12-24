import { Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Coins,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import type { ApiWalletTxn, WalletStatus, WalletTxnDirection, WalletTxnType } from "@/api/wallet";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDay } from "../students/studentMeta";
import { ROLE_LABEL, TXN_TYPE_LABEL, WALLET_STATUS_META, money, signed } from "./walletMeta";

export function WalletStatusBadge({ status }: { status: WalletStatus }) {
  return <ToneBadge {...WALLET_STATUS_META[status]} />;
}

/** Affiliate / sales agent label (used by the Payouts screens). */
export function RoleBadge({ role }: { role: "affiliate" | "sales_agent" }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
        role === "affiliate"
          ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
          : "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  );
}

const TYPE_ICON: Record<WalletTxnType, typeof Coins> = {
  commission_available: Coins,
  commission_reversal: Undo2,
  commission_reinstatement: RotateCcw,
  manual_adjustment: SlidersHorizontal,
  payout: Banknote,
  payout_reversal: Banknote,
};

export function TxnIcon({
  type,
  direction,
}: {
  type: WalletTxnType;
  direction: WalletTxnDirection;
}) {
  const Icon = TYPE_ICON[type];
  return (
    <span
      className={cn(
        "relative grid size-8 shrink-0 place-items-center rounded-full",
        direction === "credit" ? "bg-success-soft text-success" : "bg-muted text-foreground",
      )}
      aria-hidden="true"
    >
      <Icon className="size-4" />
      <span
        className={cn(
          "absolute -bottom-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full border border-card",
          direction === "credit"
            ? "bg-success text-success-foreground"
            : "bg-foreground text-background",
        )}
      >
        {direction === "credit" ? (
          <ArrowDownLeft className="size-2.5" />
        ) : (
          <ArrowUpRight className="size-2.5" />
        )}
      </span>
    </span>
  );
}

/** The affiliate's name, linking to their wallet. */
export function WalletLink({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <Link
      to="/admin/wallets/$id"
      params={{ id }}
      className={cn(
        "truncate outline-none hover:text-primary hover:underline focus-visible:underline",
        className,
      )}
      aria-label={`${name} wallet`}
    >
      {name}
    </Link>
  );
}

/** Ledger table: shared by the transactions view and a wallet's history (staff). */
export function TransactionsTable({
  rows,
  showOwner,
  showBalance,
}: {
  rows: ApiWalletTxn[];
  showOwner?: boolean;
  showBalance?: boolean;
}) {
  return (
    <div className="relative overflow-x-auto scrollbar-slim">
      <table className={cn("w-full text-sm", showOwner ? "min-w-[1000px]" : "min-w-[880px]")}>
        <thead>
          <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="whitespace-nowrap py-3 pl-5 pr-3 text-left font-semibold">
              Date
            </th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">
              Transaction
            </th>
            {showOwner ? (
              <th scope="col" className="px-3 py-3 text-left font-semibold">
                Wallet
              </th>
            ) : null}
            <th scope="col" className="px-3 py-3 text-left font-semibold">
              Type
            </th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">
              Reference
            </th>
            <th scope="col" className="px-3 py-3 text-right font-semibold">
              Amount
            </th>
            {showBalance ? (
              <th scope="col" className="py-3 pl-3 pr-5 text-right font-semibold">
                Balance after
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className="border-b border-border/70 last:border-0 hover:bg-surface/70">
              <td className="whitespace-nowrap py-3 pl-5 pr-3 text-muted-foreground">
                <span className="tabular block">{formatDay(t.createdAt ?? "")}</span>
                <span className="tabular block text-[11px]">
                  {t.createdAt
                    ? new Date(t.createdAt).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Asia/Karachi",
                      })
                    : ""}
                </span>
              </td>
              <td className="px-3 py-3">
                <div className="flex max-w-[360px] items-center gap-3">
                  <TxnIcon type={t.type} direction={t.direction} />
                  <div className="min-w-0">
                    <p className="truncate font-medium" title={t.description}>
                      {t.description}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {t.id}
                      {t.createdBy ? ` · by ${t.createdBy}` : " · system"}
                    </p>
                    {t.notes ? (
                      <p
                        className="truncate text-[11px] italic text-muted-foreground"
                        title={t.notes}
                      >
                        Note: {t.notes}
                      </p>
                    ) : null}
                  </div>
                </div>
              </td>
              {showOwner && t.wallet ? (
                <td className="px-3 py-3">
                  <div className="max-w-[170px]">
                    <WalletLink
                      id={t.wallet.id}
                      name={t.wallet.affiliate.name}
                      className="block font-medium"
                    />
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {t.wallet.id} · {t.wallet.affiliate.code}
                    </span>
                  </div>
                </td>
              ) : null}
              <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                {TXN_TYPE_LABEL[t.type]}
                <span className="block text-[11px]">
                  {t.direction === "credit" ? "Credit" : "Debit"}
                </span>
              </td>
              <td className="px-3 py-3">
                {t.commission ? (
                  <Link
                    to="/admin/commissions/$id"
                    params={{ id: t.commission.id }}
                    className="whitespace-nowrap font-mono text-xs outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {t.commission.id}
                  </Link>
                ) : (
                  <span
                    className="block max-w-[150px] truncate text-xs text-muted-foreground"
                    title={t.reason ?? ""}
                  >
                    {t.reason ?? "—"}
                  </span>
                )}
                {t.commission?.order ? (
                  <span className="block font-mono text-[11px] text-muted-foreground">
                    {t.commission.order}
                  </span>
                ) : null}
              </td>
              <td
                className={cn(
                  "tabular whitespace-nowrap px-3 py-3 text-right font-semibold",
                  t.direction === "credit" ? "text-success" : "text-foreground",
                )}
              >
                {signed(t.direction, t.amount)}
              </td>
              {showBalance ? (
                <td className="tabular whitespace-nowrap py-3 pl-3 pr-5 text-right text-muted-foreground">
                  {money(t.balanceAfter)}
                  {t.owedAfter > 0 ? (
                    <span className="block text-[11px] text-warning-foreground">
                      owes {money(t.owedAfter)}
                    </span>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
