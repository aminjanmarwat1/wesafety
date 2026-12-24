import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import {
  LEDGER_STATUSES,
  LEDGER_TYPES,
  VIEW_TYPES,
  type LedgerDirection,
  type LedgerListQuery,
  type LedgerStatus,
  type LedgerType,
  type LedgerUserRole,
  type LedgerView,
} from "@/api/transactions";
import { TXN_PAGE_SIZES } from "./transactionMeta";

/**
 * The Transactions page's filters and open transaction live in the URL (Admin /admin/transactions
 * and Super Admin /transactions alike) so views can be linked and shared.
 */
export interface TransactionsSearch {
  view?: Exclude<LedgerView, "all"> | undefined;
  q?: string | undefined;
  type?: LedgerType | undefined;
  status?: LedgerStatus | undefined;
  role?: LedgerUserRole | undefined;
  user?: string | undefined;
  flow?: LedgerDirection | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort?: "amount" | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** The transaction open in the drawer. */
  txn?: string | undefined;
}

const VIEWS: Exclude<LedgerView, "all">[] = ["course", "commission", "wallet"];
const ROLES: LedgerUserRole[] = ["student", "affiliate", "sales_agent"];
const DEFAULT_SIZE = TXN_PAGE_SIZES[0];
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export function parseTransactionsSearch(search: RawSearch): TransactionsSearch {
  const page = Number(search["page"]);
  const size = Number(search["size"]);
  const view = VIEWS.find((v) => v === search["view"]);
  const type = LEDGER_TYPES.find((t) => t === search["type"]);
  return {
    view,
    q: str(search["q"]),
    // A type outside the view (e.g. ?view=course&type=payout) is ignored.
    type: type && VIEW_TYPES[view ?? "all"].includes(type) ? type : undefined,
    status: LEDGER_STATUSES.find((s) => s === search["status"]),
    role: ROLES.find((r) => r === search["role"]),
    user: str(search["user"]),
    flow: search["flow"] === "credit" || search["flow"] === "debit" ? search["flow"] : undefined,
    ...parseDateRangeSearch(search),
    sort: search["sort"] === "amount" ? "amount" : undefined,
    dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
    page: Number.isInteger(page) && page > 1 ? page : undefined,
    size:
      (TXN_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
        ? size
        : undefined,
    txn: str(search["txn"]),
  };
}

export function transactionsState(s: TransactionsSearch): LedgerListQuery {
  return {
    search: s.q ?? "",
    view: s.view ?? "all",
    type: s.type ?? "all",
    status: s.status ?? "all",
    role: s.role ?? "all",
    userId: s.user ?? "all",
    direction: s.flow ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    sort: s.sort ?? "date",
    dir: s.dir ?? "desc",
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

export function transactionsSearch(state: LedgerListQuery): TransactionsSearch {
  const date = state.date.preset === "all" ? undefined : state.date.preset;
  return {
    view: state.view === "all" ? undefined : state.view,
    q: state.search.trim() || undefined,
    type: state.type === "all" ? undefined : state.type,
    status: state.status === "all" ? undefined : state.status,
    role: state.role === "all" ? undefined : state.role,
    user: state.userId === "all" ? undefined : state.userId,
    flow: state.direction === "all" ? undefined : state.direction,
    date,
    from: date === "custom" ? state.date.from : undefined,
    to: date === "custom" ? state.date.to : undefined,
    sort: state.sort === "date" ? undefined : state.sort,
    dir: state.dir === "desc" ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

/** Applies a filter change (closing the drawer): anything but a page change goes back to page 1. */
export function patchTransactionsSearch(
  prev: TransactionsSearch,
  patch: Partial<LedgerListQuery>,
): TransactionsSearch {
  const page = "page" in patch ? (patch.page ?? 1) : 1;
  return transactionsSearch({ ...transactionsState(prev), ...patch, page });
}

/** Reset clears filters but keeps the view and page size (it's how the sidebar views work). */
export function resetTransactionsSearch(prev: TransactionsSearch): TransactionsSearch {
  return { size: prev.size, view: prev.view };
}
