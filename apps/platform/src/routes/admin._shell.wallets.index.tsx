import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { WalletBalanceFilter, WalletSort, WalletStatus } from "@/api/wallet";
import { WalletsPage, type WalletsView } from "@/components/admin/wallets/WalletsPage";
import {
  BALANCE_FILTERS,
  TXN_FILTERS,
  WALLET_PAGE_SIZES,
  type DatePreset,
  type TxnFilter,
  type TxnListState,
  type WalletListState,
} from "@/components/admin/wallets/walletMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface WalletsSearch {
  view?: Exclude<WalletsView, "overview"> | undefined;
  q?: string | undefined;
  status?: WalletStatus | undefined;
  balance?: WalletBalanceFilter | undefined;
  type?: Exclude<TxnFilter, "all"> | undefined;
  date?: Exclude<DatePreset, "all"> | undefined;
  sort?: string | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
}

const WALLET_STATUSES: WalletStatus[] = ["active", "on_hold", "closed"];
const BALANCE_SORTS: WalletSort[] = [
  "available",
  "pending",
  "earned",
  "reversed",
  "last",
  "updated",
  "name",
];
const DEFAULT_SIZE = WALLET_PAGE_SIZES[0];

export const Route = createFileRoute("/admin/_shell/wallets/")({
  head: () => ({
    meta: [
      { title: "Wallets — TST Partner Admin" },
      { name: "description", content: "Affiliate wallet balances and the wallet ledger." },
    ],
  }),
  // The view and its filters live in the URL so the sidebar can link to each view.
  validateSearch: (search: RawSearch): WalletsSearch => {
    const view =
      search["view"] === "balances" || search["view"] === "transactions"
        ? search["view"]
        : undefined;
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.slice(0, 80) : undefined);
    return {
      view,
      q: str(search["q"]),
      status: WALLET_STATUSES.find((s) => s === search["status"]),
      balance: BALANCE_FILTERS.map((b) => b.id).find(
        (b): b is WalletBalanceFilter => b !== "all" && b === search["balance"],
      ),
      type: TXN_FILTERS.map((t) => t.id).find(
        (t): t is Exclude<TxnFilter, "all"> => t !== "all" && t === search["type"],
      ),
      date:
        search["date"] === "30d" || search["date"] === "90d" || search["date"] === "12m"
          ? search["date"]
          : undefined,
      sort: str(search["sort"]),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (WALLET_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
    };
  },
  component: WalletsRoute,
});

function balancesState(s: WalletsSearch): WalletListState {
  const sort = BALANCE_SORTS.find((x) => x === s.sort) ?? "available";
  return {
    search: s.q ?? "",
    status: s.status ?? "all",
    balance: s.balance ?? "all",
    sort,
    dir: s.dir ?? (sort === "name" ? "asc" : "desc"),
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

function txnState(s: WalletsSearch): TxnListState {
  return {
    search: s.q ?? "",
    type: s.type ?? "all",
    date: s.date ?? "all",
    sort: s.sort === "amount" ? "amount" : "date",
    dir: s.dir ?? "desc",
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

function WalletsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const view: WalletsView = search.view ?? "overview";

  const onView = useCallback(
    (next: WalletsView) =>
      navigate({ search: () => ({ view: next === "overview" ? undefined : next }), replace: true }),
    [navigate],
  );

  const onBalances = useCallback(
    (patch: Partial<WalletListState>) =>
      navigate({
        search: (prev) => {
          const s = {
            ...balancesState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          return {
            view: "balances" as const,
            q: s.search.trim() || undefined,
            status: s.status === "all" ? undefined : s.status,
            balance: s.balance === "all" ? undefined : s.balance,
            sort: s.sort === "available" ? undefined : s.sort,
            dir: s.dir === (s.sort === "name" ? "asc" : "desc") ? undefined : s.dir,
            page: s.page > 1 ? s.page : undefined,
            size: s.pageSize === DEFAULT_SIZE ? undefined : s.pageSize,
          };
        },
        replace: true,
      }),
    [navigate],
  );

  const onTransactions = useCallback(
    (patch: Partial<TxnListState>) =>
      navigate({
        search: (prev) => {
          const s = { ...txnState(prev), ...patch, page: "page" in patch ? (patch.page ?? 1) : 1 };
          return {
            view: "transactions" as const,
            q: s.search.trim() || undefined,
            type: s.type === "all" ? undefined : s.type,
            date: s.date === "all" ? undefined : s.date,
            sort: s.sort === "date" ? undefined : s.sort,
            dir: s.dir === "desc" ? undefined : s.dir,
            page: s.page > 1 ? s.page : undefined,
            size: s.pageSize === DEFAULT_SIZE ? undefined : s.pageSize,
          };
        },
        replace: true,
      }),
    [navigate],
  );

  const onReset = useCallback(
    () => navigate({ search: (prev) => ({ view: prev.view, size: prev.size }), replace: true }),
    [navigate],
  );

  return (
    <WalletsPage
      view={view}
      balances={balancesState(search)}
      transactions={txnState(search)}
      onView={onView}
      onBalances={onBalances}
      onTransactions={onTransactions}
      onReset={onReset}
    />
  );
}
