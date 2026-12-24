import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LEDGER_STATUSES, LEDGER_TYPES } from "@/components/sales-agent/transactions/ledgerMeta";
import { TransactionsPage } from "@/components/sales-agent/transactions/TransactionsPage";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import type { LedgerQuery, WalletTxnStatus, WalletTxnType } from "@/api/sales";

interface TransactionsSearch {
  q?: string | undefined;
  type?: WalletTxnType | undefined;
  status?: WalletTxnStatus | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Transaction open in the details drawer. */
  t?: string | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/transactions")({
  head: () => ({
    meta: [
      { title: "Transactions — TST Sales Agent Portal" },
      { name: "description", content: "Every credit and debit to your wallet, in one ledger." },
    ],
  }),
  // Filters and the open transaction live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): TransactionsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const t = search["t"];
    return {
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      type: LEDGER_TYPES.find((x) => x === search["type"]),
      status: LEDGER_STATUSES.find((x) => x === search["status"]),
      ...parseDateRangeSearch(search),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      // A wallet entry (WTX-…) or a commission still in its pending period (COM-…).
      t: typeof t === "string" && /^(WTX|COM)-\d+$/.test(t) ? t : undefined,
    };
  },
  component: TransactionsRoute,
});

function toState(s: TransactionsSearch): LedgerQuery {
  return {
    q: s.q ?? "",
    type: s.type ?? "all",
    status: s.status ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function TransactionsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<LedgerQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          const custom = next.date.preset === "custom";
          return {
            t: prev.t,
            q: next.q.trim() || undefined,
            type: next.type === "all" ? undefined : next.type,
            status: next.status === "all" ? undefined : next.status,
            date: next.date.preset === "all" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
            page: next.page > 1 ? next.page : undefined,
            size: next.pageSize === 50 || next.pageSize === 100 ? next.pageSize : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, t: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <TransactionsPage
      state={toState(search)}
      selectedId={search.t ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
