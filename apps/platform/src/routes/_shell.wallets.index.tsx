import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Wallet as WalletIcon,
  ArrowUpRight,
  ArrowDownLeft,
  TrendingUp,
  TrendingDown,
  Clock,
  Coins,
  ShieldCheck,
  ShieldAlert,
  ArrowRight,
  Search,
  RefreshCw,
  SlidersHorizontal,
  ExternalLink,
  PlusCircle,
  MinusCircle,
  MoreHorizontal,
  Download,
  CheckCircle2,
  Lock,
  Unlock,
  Eye,
  Calendar,
  Undo2,
  Loader2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import { ErrorState } from "@/components/common/states";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  allWalletTransactions,
  walletApi,
  type ApiWallet,
  type ApiWalletTxn,
  type WalletBalanceFilter,
  type WalletListParams,
  type WalletStatus,
  type WalletTxnDirection,
  type WalletTxnParams,
  type WalletTxnType,
} from "@/api/wallet";
import { apiErrorMessage } from "@/hooks/useAffiliates";
import { useCan } from "@/hooks/useCan";
import {
  useWalletMutations,
  useWalletStats,
  useWalletTransactions,
  useWallets,
} from "@/hooks/useWallet";
import { formatCurrency, formatDate, initials } from "@/lib/format";
import { downloadCsv } from "@/components/admin/students/studentMeta";
import { money, signed } from "@/components/admin/wallets/walletMeta";

export const Route = createFileRoute("/_shell/wallets/")({
  head: () => ({
    meta: [
      { title: "Wallets Overview — TST Partner Platform" },
      {
        name: "description",
        content: "Affiliate wallet balances with available, pending and lifetime earnings.",
      },
      { property: "og:title", content: "Wallets Overview — TST Partner Platform" },
      {
        property: "og:description",
        content: "Available, pending and lifetime balances for every affiliate wallet.",
      },
    ],
  }),
  component: WalletsPage,
});

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

type Sort = { key: string; dir: "asc" | "desc" } | null;
const SORT_KEYS: Record<string, NonNullable<WalletListParams["sort"]>> = {
  owner: "name",
  available: "available",
  pending: "pending",
  lifetime: "earned",
  reversed: "reversed",
  last: "last",
  updated: "updated",
};

/** Debounced copy of a search box value. */
function useDebouncedValue(value: string, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim()), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function nextSort(current: Sort, key: string): Sort {
  return current?.key === key
    ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
    : { key, dir: key === "owner" ? "asc" : "desc" };
}

function StatusBadge({ wallet }: { wallet: ApiWallet }) {
  if (wallet.status === "active")
    return (
      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 border-0 text-xs font-medium">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Active
        </span>
      </Badge>
    );
  return (
    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300 border-0 text-xs font-medium">
      <span className="flex items-center gap-1.5">
        <ShieldAlert className="size-3" />
        {wallet.status === "on_hold" ? "On hold" : "Closed"}
      </span>
    </Badge>
  );
}

function PillFilter<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { label: string; value: T }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="flex items-center gap-1 rounded-md border bg-muted/40 p-1 text-xs"
      role="group"
      aria-label={label}
    >
      <span className="px-2 font-medium text-muted-foreground">{label}:</span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded px-2.5 py-1 font-medium transition-colors ${
            value === o.value
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const STATUS_OPTIONS: { label: string; value: WalletStatus | "all" }[] = [
  { label: "All", value: "all" },
  { label: "Active", value: "active" },
  { label: "On hold", value: "on_hold" },
  { label: "Closed", value: "closed" },
];

function lastTxnCell(row: ApiWallet) {
  return row.lastTransaction ? (
    <div className="min-w-0 max-w-[200px]">
      <p
        className={`text-xs font-medium ${row.lastTransaction.direction === "credit" ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}
      >
        {signed(row.lastTransaction.direction, row.lastTransaction.amount)}
      </p>
      <p
        className="truncate text-[11px] text-muted-foreground"
        title={row.lastTransaction.description}
      >
        {row.lastTransaction.at ? formatDate(row.lastTransaction.at) : ""} ·{" "}
        {row.lastTransaction.typeLabel}
      </p>
    </div>
  ) : (
    <span className="text-xs text-muted-foreground">No activity yet</span>
  );
}

function WalletsPage() {
  const [tab, setTab] = useState("overview");
  const [statusFilter, setStatusFilter] = useState<WalletStatus | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "available", dir: "desc" });
  const [page, setPage] = useState(1);
  const [ledgerWallet, setLedgerWallet] = useState<string | null>(null);
  const search = useDebouncedValue(searchQuery);
  useEffect(() => setPage(1), [search, statusFilter, sort]);

  const stats = useWalletStats();
  const list = useWallets({
    search: search || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    sort: sort ? SORT_KEYS[sort.key] : undefined,
    direction: sort?.dir,
    page,
    per_page: 10,
  });
  const totals = stats.data?.totals;
  const rows = list.data?.items ?? [];

  const refreshList = () => {
    stats.refetch();
    list.refetch();
  };

  const columns: Column<ApiWallet>[] = [
    {
      key: "owner",
      header: "Affiliate / Wallet",
      sortValue: (row) => row.affiliate.name,
      render: (row) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-foreground">{row.affiliate.name}</span>
            <Badge
              variant="outline"
              className="border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300"
            >
              {row.affiliate.code}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {row.affiliate.email} · <span className="font-mono">{row.id}</span>
          </p>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (row) => <StatusBadge wallet={row} /> },
    {
      key: "available",
      header: "Available",
      align: "right",
      sortValue: (row) => row.available,
      render: (row) => (
        <div className="text-right">
          <CurrencyDisplay
            amount={row.available}
            decimals={row.available % 1 !== 0}
            tone="positive"
            className="font-semibold text-base"
          />
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {row.amountOwed > 0 ? `Owes ${money(row.amountOwed)}` : "Validated commissions"}
          </p>
        </div>
      ),
    },
    {
      key: "pending",
      header: "Pending",
      align: "right",
      sortValue: (row) => row.pending,
      render: (row) => (
        <div className="text-right">
          <CurrencyDisplay
            amount={row.pending}
            decimals={row.pending % 1 !== 0}
            className="font-medium text-amber-600 dark:text-amber-400"
          />
          <p className="text-[11px] text-muted-foreground mt-0.5">In validation</p>
        </div>
      ),
    },
    {
      key: "lifetime",
      header: "Lifetime Earned",
      align: "right",
      sortValue: (row) => row.lifetimeEarned,
      render: (row) => (
        <CurrencyDisplay
          amount={row.lifetimeEarned}
          decimals={row.lifetimeEarned % 1 !== 0}
          className="font-medium"
        />
      ),
    },
    {
      key: "reversed",
      header: "Lifetime Reversed",
      align: "right",
      sortValue: (row) => row.lifetimeReversed,
      render: (row) => (
        <CurrencyDisplay
          amount={row.lifetimeReversed}
          decimals={row.lifetimeReversed % 1 !== 0}
          tone="muted"
        />
      ),
    },
    {
      key: "last",
      header: "Last Transaction",
      sortValue: (row) => row.lastTransaction?.at ?? "",
      render: lastTxnCell,
    },
    {
      key: "updated",
      header: "Updated",
      sortValue: (row) => row.updatedAt ?? "",
      render: (row) => (
        <span className="text-xs text-muted-foreground">
          {row.updatedAt ? formatDate(row.updatedAt) : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Quick Actions",
      align: "right",
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              setLedgerWallet(row.id);
              setTab("transactions");
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline px-2 py-1 rounded hover:bg-muted"
          >
            View Ledger <ArrowRight className="size-3" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Wallets Overview"
        description="Every affiliate's wallet — balances built from real commission events, with a full audit ledger."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={refreshList} className="gap-1.5">
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTab("transactions")}
              className="gap-1.5"
            >
              <Coins className="size-3.5 text-muted-foreground" />
              Wallet Ledger
            </Button>
            <Button size="sm" onClick={() => setTab("balances")} className="gap-1.5">
              <WalletIcon className="size-3.5" />
              Inspect Balances
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="balances">Wallet Balances</TabsTrigger>
          <TabsTrigger value="transactions">Wallet Transactions</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              label="Available Balance"
              value={formatCurrency(totals?.available ?? 0)}
              change={`${plural(totals?.withAvailable ?? 0, "wallet")} with a balance`}
              tone="positive"
              icon={<WalletIcon className="size-4" />}
              loading={stats.loading}
              error={stats.error}
            />
            <StatCard
              label="Pending Balance"
              value={formatCurrency(totals?.pending ?? 0)}
              change={`${plural(totals?.withPending ?? 0, "wallet")} with commissions in validation`}
              tone="warning"
              icon={<Clock className="size-4" />}
              loading={stats.loading}
              error={stats.error}
            />
            <StatCard
              label="Lifetime Earned"
              value={formatCurrency(totals?.earned ?? 0, { compact: true })}
              change="Commissions credited to wallets"
              icon={<TrendingUp className="size-4" />}
              loading={stats.loading}
              error={stats.error}
            />
            <StatCard
              label="Lifetime Reversed"
              value={formatCurrency(totals?.reversed ?? 0, { compact: true })}
              change="Refunds and voided commissions"
              icon={<Undo2 className="size-4" />}
              loading={stats.loading}
              error={stats.error}
            />
            <StatCard
              label="Active Wallets"
              value={`${totals?.active ?? 0} / ${totals?.wallets ?? 0}`}
              change={`${totals?.onHold ?? 0} on hold`}
              tone={totals && totals.active === totals.wallets ? "positive" : "warning"}
              icon={<ShieldCheck className="size-4" />}
              loading={stats.loading}
              error={stats.error}
            />
          </div>

          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border bg-card p-3 shadow-xs">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Search by affiliate, email, partner code or wallet ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9"
                aria-label="Search wallets"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PillFilter
                label="Status"
                value={statusFilter}
                options={STATUS_OPTIONS}
                onChange={setStatusFilter}
              />
              {(statusFilter !== "all" || searchQuery) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setStatusFilter("all");
                    setSearchQuery("");
                  }}
                  className="text-xs h-8"
                >
                  Reset
                </Button>
              )}
            </div>
          </div>

          <DataTable
            columns={columns}
            rows={rows}
            getRowId={(row) => row.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.refetch}
            searchPlaceholder="Search wallets…"
            emptyTitle={
              search || statusFilter !== "all" ? "No wallets match your filters" : "No wallets yet"
            }
            emptyDescription={
              search || statusFilter !== "all"
                ? "Try clearing your search query or changing the filter options above."
                : "Every affiliate gets a wallet when their account is created."
            }
            server={{
              search: searchQuery,
              onSearchChange: setSearchQuery,
              sort,
              onSortChange: (key) => setSort((s) => nextSort(s, key)),
              page,
              perPage: 10,
              totalPages: list.data?.pagination.totalPages ?? 1,
              total: list.data?.pagination.total ?? 0,
              onPageChange: setPage,
              refreshing: list.refreshing,
            }}
          />
        </TabsContent>

        <TabsContent value="balances">
          <WalletBalancesPanel
            onOpenLedger={(id) => {
              setLedgerWallet(id);
              setTab("transactions");
            }}
          />
        </TabsContent>

        <TabsContent value="transactions">
          <WalletTransactionsPanel
            onSwitchTab={setTab}
            wallet={ledgerWallet}
            onClearWallet={() => setLedgerWallet(null)}
          />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function WalletBalancesPanel({ onOpenLedger }: { onOpenLedger: (walletId: string) => void }) {
  const can = useCan();
  const { adjust, hold, release } = useWalletMutations();
  const [statusFilter, setStatusFilter] = useState<WalletStatus | "all">("all");
  const [balanceTierFilter, setBalanceTierFilter] = useState<WalletBalanceFilter | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<Sort>({ key: "available", dir: "desc" });
  const [page, setPage] = useState(1);
  const search = useDebouncedValue(searchQuery);
  useEffect(() => setPage(1), [search, statusFilter, balanceTierFilter, sort]);

  const params: WalletListParams = {
    search: search || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    balance: balanceTierFilter === "all" ? undefined : balanceTierFilter,
    sort: sort ? SORT_KEYS[sort.key] : undefined,
    direction: sort?.dir,
    page,
    per_page: 10,
  };
  const list = useWallets(params);
  const wallets = list.data?.items ?? [];
  const totals = list.data?.totals;
  const canAdjust = (list.data?.can.adjust ?? false) && can("wallets.adjust");
  const canManage = (list.data?.can.manage ?? false) && can("wallets.edit");
  const reasons = list.data?.adjustment?.reasons ?? { credit: [], debit: [] };
  const maxAdjustment = list.data?.adjustment?.max ?? 0;

  // Adjustment dialog
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [selectedWalletForAdjust, setSelectedWalletForAdjust] = useState<ApiWallet | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<WalletTxnDirection>("credit");
  const [adjustAmount, setAdjustAmount] = useState<string>("");
  const [adjustReason, setAdjustReason] = useState<string>("");
  const [adjustNotes, setAdjustNotes] = useState<string>("");
  const [adjustKey, setAdjustKey] = useState("");
  const [adjustBusy, setAdjustBusy] = useState(false);

  // Hold dialog
  const [freezeModalOpen, setFreezeModalOpen] = useState(false);
  const [selectedWalletForFreeze, setSelectedWalletForFreeze] = useState<ApiWallet | null>(null);
  const [freezeReason, setFreezeReason] = useState<string>("");
  const [freezeBusy, setFreezeBusy] = useState(false);

  const [detailWallet, setDetailWallet] = useState<ApiWallet | null>(null);
  const detailLedger = useWalletTransactions(
    detailWallet?.id ?? null,
    { per_page: 8 },
    detailWallet !== null,
  );

  const refreshList = () => {
    list.refetch();
  };

  const handleOpenAdjust = (wallet?: ApiWallet) => {
    const target = wallet ?? wallets[0];
    setSelectedWalletForAdjust(target ?? null);
    setAdjustDirection("credit");
    setAdjustAmount("");
    setAdjustReason("");
    setAdjustNotes("");
    setAdjustKey(crypto.randomUUID());
    setAdjustModalOpen(true);
  };

  const raw = adjustAmount.replace(/,/g, "").trim();
  const amountValid = /^\d{1,10}(\.\d{1,2})?$/.test(raw) && Number(raw) > 0;

  const handleConfirmAdjust = async () => {
    const w = selectedWalletForAdjust;
    if (!w) return;
    if (!amountValid) return void toast.error("Enter a valid positive amount (up to 2 decimals).");
    if (Number(raw) > maxAdjustment)
      return void toast.error(`A single adjustment can't be more than ${money(maxAdjustment)}.`);
    if (adjustDirection === "debit" && Number(raw) > w.available)
      return void toast.error(
        `Cannot debit ${money(Number(raw))}. Available balance is only ${money(w.available)}.`,
      );
    if (!adjustReason) return void toast.error("Choose a reason.");
    if (adjustNotes.trim().length < 5)
      return void toast.error("Add an internal note (at least 5 characters).");
    setAdjustBusy(true);
    try {
      const result = await adjust(w.id, {
        direction: adjustDirection,
        amount: raw,
        reason: adjustReason,
        notes: adjustNotes.trim(),
        idempotencyKey: adjustKey,
      });
      setAdjustModalOpen(false);
      toast.success(
        result.duplicate
          ? `This adjustment was already recorded (${result.transaction.id}).`
          : `Successfully ${adjustDirection === "credit" ? "credited" : "debited"} ${money(result.transaction.amount)} ${adjustDirection === "credit" ? "to" : "from"} ${w.affiliate.name}'s wallet.`,
      );
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't save the adjustment."));
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleOpenFreeze = (wallet: ApiWallet) => {
    setSelectedWalletForFreeze(wallet);
    setFreezeReason(wallet.status === "active" ? "" : "Review completed");
    setFreezeModalOpen(true);
  };

  const handleConfirmFreeze = async () => {
    const w = selectedWalletForFreeze;
    if (!w) return;
    const isFreezing = w.status === "active";
    if (isFreezing && !freezeReason.trim()) return void toast.error("Give a reason for the hold.");
    setFreezeBusy(true);
    try {
      await (isFreezing ? hold(w.id, freezeReason.trim()) : release(w.id, freezeReason.trim()));
      setFreezeModalOpen(false);
      toast.success(
        isFreezing
          ? `Wallet ${w.id} (${w.affiliate.name}) is now on hold.`
          : `Wallet ${w.id} (${w.affiliate.name}) has been released.`,
      );
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't change the wallet status."));
    } finally {
      setFreezeBusy(false);
    }
  };

  const handleExportCSV = async () => {
    try {
      const all: ApiWallet[] = [];
      for (let p = 1; ; p++) {
        const r = await walletApi.list({ ...params, page: p, per_page: 100 });
        all.push(...r.items);
        if (p >= r.pagination.totalPages || p >= 50) break;
      }
      downloadCsv(
        `wallet-balances-${new Date().toISOString().split("T")[0]}.csv`,
        [
          "Wallet ID",
          "Affiliate",
          "Partner code",
          "Email",
          "Available (PKR)",
          "Pending (PKR)",
          "Lifetime earned (PKR)",
          "Lifetime reversed (PKR)",
          "Owed (PKR)",
          "Status",
          "Last activity",
        ],
        all.map((w) => [
          w.id,
          w.affiliate.name,
          w.affiliate.code,
          w.affiliate.email ?? "",
          w.available,
          w.pending,
          w.lifetimeEarned,
          w.lifetimeReversed,
          w.amountOwed,
          w.statusLabel,
          w.lastTransaction?.at ? formatDate(w.lastTransaction.at) : "",
        ]),
      );
      toast.success("Wallet balances exported successfully");
    } catch {
      toast.error("Couldn't export wallet balances.");
    }
  };

  const columns: Column<ApiWallet>[] = [
    {
      key: "owner",
      header: "Affiliate Account",
      sortValue: (row) => row.affiliate.name,
      render: (row) => (
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary text-xs">
            {initials(row.affiliate.name)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDetailWallet(row)}
                className="truncate font-semibold text-foreground hover:text-primary hover:underline text-left text-sm"
              >
                {row.affiliate.name}
              </button>
              <Badge
                variant="outline"
                className="border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300 text-[11px] px-1.5 py-0"
              >
                {row.affiliate.code}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {row.affiliate.email} · <span className="font-mono text-[11px]">{row.id}</span>
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Account State",
      render: (row) => (
        <div>
          <StatusBadge wallet={row} />
          {row.status !== "active" && row.statusReason ? (
            <p
              className="text-[10px] text-amber-700 dark:text-amber-400 mt-1 max-w-[140px] truncate"
              title={row.statusReason}
            >
              {row.statusReason}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "available",
      header: "Available Balance",
      align: "right",
      sortValue: (row) => row.available,
      render: (row) => (
        <div className="text-right">
          <CurrencyDisplay
            amount={row.available}
            decimals={row.available % 1 !== 0}
            tone={row.available > 0 ? "positive" : "muted"}
            className="text-base font-bold"
          />
          {row.amountOwed > 0 ? (
            <span className="text-[11px] font-medium text-amber-600 mt-0.5 block">
              Owes {money(row.amountOwed)}
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground mt-0.5 block">
              {row.status === "on_hold" ? "On hold — payouts blocked" : "Validated commissions"}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "pending",
      header: "Pending Balance",
      align: "right",
      sortValue: (row) => row.pending,
      render: (row) => (
        <div className="text-right">
          <CurrencyDisplay
            amount={row.pending}
            decimals={row.pending % 1 !== 0}
            className={`font-semibold ${row.pending > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}
          />
          <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center justify-end gap-1">
            <Clock className="size-3" />
            In validation
          </p>
        </div>
      ),
    },
    {
      key: "lifetime",
      header: "Lifetime Earned / Reversed",
      align: "right",
      sortValue: (row) => row.lifetimeEarned,
      render: (row) => {
        const ratio =
          row.lifetimeEarned > 0
            ? Math.min(100, Math.round((row.available / row.lifetimeEarned) * 100))
            : 0;
        return (
          <div className="text-right min-w-[130px]">
            <CurrencyDisplay
              amount={row.lifetimeEarned}
              decimals={row.lifetimeEarned % 1 !== 0}
              className="font-medium text-foreground text-sm"
            />
            <p className="text-[11px] text-muted-foreground">
              − {money(row.lifetimeReversed)} reversed
            </p>
            <div className="mt-1 flex items-center justify-end gap-1.5">
              <Progress value={ratio} className="h-1.5 w-14 bg-muted" />
              <span className="text-[10px] text-muted-foreground">{ratio}% held</span>
            </div>
          </div>
        );
      },
    },
    {
      key: "last",
      header: "Last Transaction",
      sortValue: (row) => row.lastTransaction?.at ?? "",
      render: lastTxnCell,
    },
    {
      key: "actions",
      header: "Manage",
      align: "right",
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          {canAdjust ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs gap-1 hover:border-primary"
              onClick={() => handleOpenAdjust(row)}
              disabled={row.status === "closed"}
            >
              <SlidersHorizontal className="size-3 text-muted-foreground" />
              Adjust
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Actions for ${row.affiliate.name}`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="text-xs">Wallet Actions</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setDetailWallet(row)} className="gap-2 text-xs">
                <Eye className="size-3.5 text-muted-foreground" />
                Inspect Wallet Details
              </DropdownMenuItem>
              {canAdjust ? (
                <DropdownMenuItem
                  onClick={() => handleOpenAdjust(row)}
                  className="gap-2 text-xs"
                  disabled={row.status === "closed"}
                >
                  <PlusCircle className="size-3.5 text-emerald-600" />
                  Credit / Debit Funds
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={() => onOpenLedger(row.id)} className="gap-2 text-xs">
                <Coins className="size-3.5 text-muted-foreground" />
                View Transaction Ledger
              </DropdownMenuItem>
              {canManage && row.status !== "closed" ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => handleOpenFreeze(row)}
                    className={`gap-2 text-xs ${row.status === "active" ? "text-amber-600 focus:text-amber-700" : "text-emerald-600 focus:text-emerald-700"}`}
                  >
                    {row.status === "active" ? (
                      <>
                        <Lock className="size-3.5" />
                        Put on Hold
                      </>
                    ) : (
                      <>
                        <Unlock className="size-3.5" />
                        Release Hold
                      </>
                    )}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  const sw = selectedWalletForAdjust;
  const preview =
    sw && amountValid
      ? adjustDirection === "credit"
        ? sw.available + Number(raw) - Math.min(Number(raw), sw.amountOwed)
        : sw.available - Number(raw)
      : null;

  return (
    <>
      <PageHeader
        title="Wallet Balances"
        description="Real-time balance positions per affiliate: available, pending validation, lifetime earned and reversed."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={refreshList} className="gap-1.5">
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleExportCSV()}
              className="gap-1.5"
              disabled={!list.data?.pagination.total}
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
            {canAdjust ? (
              <Button
                size="sm"
                onClick={() => handleOpenAdjust()}
                className="gap-1.5 bg-primary text-primary-foreground shadow-xs hover:bg-primary/90"
                disabled={wallets.length === 0}
              >
                <PlusCircle className="size-3.5" />
                Adjust Balance
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Balance Reserves"
          value={formatCurrency((totals?.available ?? 0) + (totals?.pending ?? 0))}
          change={`${plural(totals?.wallets ?? 0, "affiliate wallet")}`}
          icon={<WalletIcon className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Available"
          value={formatCurrency(totals?.available ?? 0)}
          change={`${plural(totals?.withAvailable ?? 0, "wallet")} with a balance`}
          tone="positive"
          icon={<CheckCircle2 className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Pending Validation"
          value={formatCurrency(totals?.pending ?? 0)}
          change="Commissions in their validation period"
          tone="warning"
          icon={<Clock className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Wallets On Hold"
          value={`${totals?.onHold ?? 0}`}
          change={
            totals && totals.owed > 0
              ? `${money(totals.owed)} owed after reversals`
              : "Holds block payouts, not credits"
          }
          tone={totals && (totals.onHold > 0 || totals.owed > 0) ? "warning" : "positive"}
          icon={<ShieldAlert className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between rounded-lg border bg-card p-3 shadow-xs">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search by affiliate, email, code or wallet ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9"
            aria-label="Search wallet balances"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PillFilter<WalletBalanceFilter | "all">
            label="Balance"
            value={balanceTierFilter}
            onChange={setBalanceTierFilter}
            options={[
              { label: "All", value: "all" },
              { label: ">100k", value: "high" },
              { label: "25k-100k", value: "medium" },
              { label: "<25k", value: "low" },
              { label: "Zero", value: "zero" },
              { label: "Owes", value: "owed" },
            ]}
          />
          <PillFilter
            label="Status"
            value={statusFilter}
            options={STATUS_OPTIONS.slice(0, 3)}
            onChange={setStatusFilter}
          />
          {(balanceTierFilter !== "all" || statusFilter !== "all" || searchQuery) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBalanceTierFilter("all");
                setStatusFilter("all");
                setSearchQuery("");
              }}
              className="text-xs h-8"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={wallets}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        searchPlaceholder="Search wallets…"
        emptyTitle="No wallets matched your filter criteria"
        emptyDescription="Try clearing filters or searching with a different affiliate name or ID."
        server={{
          search: searchQuery,
          onSearchChange: setSearchQuery,
          sort,
          onSortChange: (key) => setSort((s) => nextSort(s, key)),
          page,
          perPage: 10,
          totalPages: list.data?.pagination.totalPages ?? 1,
          total: list.data?.pagination.total ?? 0,
          onPageChange: setPage,
          refreshing: list.refreshing,
        }}
      />

      {/* Balance adjustment (Super Admin) */}
      <Dialog open={adjustModalOpen} onOpenChange={(o) => !adjustBusy && setAdjustModalOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="size-5 text-primary" />
              Adjust Affiliate Wallet Balance
            </DialogTitle>
            <DialogDescription>
              A permanent ledger entry with your name. The backend validates the amount and computes
              the new balance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select Affiliate Wallet</Label>
              <Select
                value={sw?.id ?? ""}
                onValueChange={(val) => {
                  const found = wallets.find((w) => w.id === val);
                  if (found) setSelectedWalletForAdjust(found);
                }}
              >
                <SelectTrigger className="h-9" aria-label="Affiliate wallet">
                  <SelectValue placeholder="Choose a wallet..." />
                </SelectTrigger>
                <SelectContent>
                  {wallets.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      <span className="font-medium">{w.affiliate.name}</span> ({w.id}) ·{" "}
                      {money(w.available)} avail
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {sw && (
              <div className="rounded-lg border bg-muted/30 p-3 text-xs flex items-center justify-between">
                <div>
                  <p className="text-muted-foreground">Current Available</p>
                  <p className="font-bold text-foreground text-sm">{money(sw.available)}</p>
                </div>
                <div className="text-right">
                  <p className="text-muted-foreground">{sw.amountOwed > 0 ? "Owed" : "Pending"}</p>
                  <p className="font-medium text-amber-600 text-sm">
                    {money(sw.amountOwed > 0 ? sw.amountOwed : sw.pending)}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Adjustment Type</Label>
              <div className="grid grid-cols-2 gap-2">
                {(["credit", "debit"] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    aria-pressed={adjustDirection === dir}
                    onClick={() => {
                      setAdjustDirection(dir);
                      setAdjustReason("");
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all ${
                      adjustDirection === dir
                        ? dir === "credit"
                          ? "border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300 font-bold"
                          : "border-red-500 bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-300 font-bold"
                        : "border-muted text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    {dir === "credit" ? (
                      <PlusCircle className="size-4 text-emerald-600" />
                    ) : (
                      <MinusCircle className="size-4 text-red-600" />
                    )}
                    {dir === "credit" ? "Credit (Add Funds)" : "Debit (Deduct Funds)"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="adjust-amount" className="text-xs font-semibold">
                Amount (PKR)
              </Label>
              <Input
                id="adjust-amount"
                inputMode="decimal"
                placeholder="e.g. 5000"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="h-9"
              />
            </div>

            {preview !== null && (
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-2.5 text-xs text-foreground flex items-center justify-between">
                <span>Estimated Available Balance:</span>
                <span className={`font-bold text-sm ${preview < 0 ? "text-destructive" : ""}`}>
                  {money(preview)}
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Reason</Label>
              <Select value={adjustReason} onValueChange={(v) => v && setAdjustReason(v)}>
                <SelectTrigger className="h-9" aria-label="Adjustment reason">
                  <SelectValue placeholder="Select a reason" />
                </SelectTrigger>
                <SelectContent>
                  {reasons[adjustDirection].map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="adjust-notes" className="text-xs font-semibold">
                Internal Audit Note (required)
              </Label>
              <Textarea
                id="adjust-notes"
                placeholder="Reference ticket ID, approver, or accounting justification..."
                value={adjustNotes}
                maxLength={500}
                onChange={(e) => setAdjustNotes(e.target.value)}
                className="min-h-[60px] text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Staff only — the affiliate sees the reason, not this note.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAdjustModalOpen(false)}
              disabled={adjustBusy}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void handleConfirmAdjust()}
              className="gap-1.5"
              disabled={adjustBusy || !sw}
            >
              {adjustBusy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              Confirm Adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hold / release */}
      <Dialog open={freezeModalOpen} onOpenChange={(o) => !freezeBusy && setFreezeModalOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {selectedWalletForFreeze?.status === "active" ? (
                <>
                  <ShieldAlert className="size-5 text-amber-600" />
                  Put Wallet On Hold
                </>
              ) : (
                <>
                  <Unlock className="size-5 text-emerald-600" />
                  Release Wallet Hold
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {selectedWalletForFreeze?.status === "active"
                ? `Commissions keep being credited to ${selectedWalletForFreeze?.affiliate.name}'s wallet; payouts will be blocked while it's on hold.`
                : `Releasing restores normal payout eligibility for ${selectedWalletForFreeze?.affiliate.name}.`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {selectedWalletForFreeze && (
              <div className="rounded-lg border bg-muted/30 p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Account Holder:</span>
                  <span className="font-semibold text-foreground">
                    {selectedWalletForFreeze.affiliate.name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Current Available:</span>
                  <span className="font-semibold text-foreground">
                    {money(selectedWalletForFreeze.available)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pending:</span>
                  <span className="font-semibold text-amber-600">
                    {money(selectedWalletForFreeze.pending)}
                  </span>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="freeze-reason" className="text-xs font-semibold">
                Reason for State Change
              </Label>
              <Input
                id="freeze-reason"
                value={freezeReason}
                maxLength={255}
                onChange={(e) => setFreezeReason(e.target.value)}
                placeholder="e.g. Investigating suspicious activity"
                className="h-9"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setFreezeModalOpen(false)}
              disabled={freezeBusy}
            >
              Cancel
            </Button>
            <Button
              variant={selectedWalletForFreeze?.status === "active" ? "destructive" : "default"}
              size="sm"
              onClick={() => void handleConfirmFreeze()}
              disabled={freezeBusy}
            >
              {freezeBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {selectedWalletForFreeze?.status === "active" ? "Confirm Hold" : "Release Hold"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Wallet details + recent ledger */}
      <Sheet open={!!detailWallet} onOpenChange={(open) => !open && setDetailWallet(null)}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          {detailWallet && (
            <div className="space-y-6">
              <SheetHeader>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="border-blue-300 bg-blue-50 text-blue-700">
                    {detailWallet.affiliate.code}
                  </Badge>
                  <span className="text-xs text-muted-foreground font-mono">{detailWallet.id}</span>
                </div>
                <SheetTitle className="text-xl font-bold">{detailWallet.affiliate.name}</SheetTitle>
                <SheetDescription>{detailWallet.affiliate.email}</SheetDescription>
              </SheetHeader>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border bg-card p-3 shadow-xs">
                  <p className="text-xs text-muted-foreground">Available</p>
                  <CurrencyDisplay
                    amount={detailWallet.available}
                    decimals={detailWallet.available % 1 !== 0}
                    tone="positive"
                    className="text-lg font-bold mt-1"
                  />
                </div>
                <div className="rounded-lg border bg-card p-3 shadow-xs">
                  <p className="text-xs text-muted-foreground">Pending</p>
                  <CurrencyDisplay
                    amount={detailWallet.pending}
                    decimals={detailWallet.pending % 1 !== 0}
                    className="text-lg font-bold text-amber-600 mt-1"
                  />
                </div>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Lifetime Earned</span>
                  <span className="font-bold">{money(detailWallet.lifetimeEarned)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Lifetime Reversed</span>
                  <span className="font-medium">{money(detailWallet.lifetimeReversed)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">In Open Payouts</span>
                  <span className="font-medium">{money(detailWallet.reserved)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Lifetime Paid</span>
                  <span className="font-medium">{money(detailWallet.lifetimePaid)}</span>
                </div>
                <Progress
                  value={
                    detailWallet.lifetimeEarned > 0
                      ? Math.min(
                          100,
                          Math.round((detailWallet.available / detailWallet.lifetimeEarned) * 100),
                        )
                      : 0
                  }
                  className="h-2"
                />
              </div>

              <div className="rounded-lg border bg-card p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Wallet Profile
                </h4>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Status:</span>
                    <span
                      className={`font-semibold ${detailWallet.status === "active" ? "text-emerald-600" : "text-amber-600"}`}
                    >
                      {detailWallet.statusLabel.toUpperCase()}
                    </span>
                  </div>
                  {detailWallet.statusReason ? (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Hold reason:</span>
                      <span className="text-right">{detailWallet.statusReason}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Amount owed:</span>
                    <span className="font-medium">{money(detailWallet.amountOwed)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Opened:</span>
                    <span>{detailWallet.createdAt ? formatDate(detailWallet.createdAt) : "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Last Ledger Activity:</span>
                    <span>
                      {detailWallet.lastTransaction?.at
                        ? formatDate(detailWallet.lastTransaction.at)
                        : "—"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border bg-card p-4 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent Ledger
                </h4>
                {detailLedger.loading ? (
                  <p className="text-xs text-muted-foreground">Loading…</p>
                ) : detailLedger.error ? (
                  <ErrorState title="We couldn't load the ledger" onRetry={detailLedger.refetch} />
                ) : (detailLedger.data?.items.length ?? 0) === 0 ? (
                  <p className="text-xs text-muted-foreground">No transactions yet.</p>
                ) : (
                  <ul className="divide-y divide-border text-xs">
                    {detailLedger.data!.items.map((t) => (
                      <li key={t.id} className="flex items-start justify-between gap-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate font-medium" title={t.description}>
                            {t.description}
                          </span>
                          <span className="block font-mono text-[11px] text-muted-foreground">
                            {t.id} · {t.createdAt ? formatDate(t.createdAt) : ""}
                          </span>
                        </span>
                        <span
                          className={`whitespace-nowrap font-semibold ${t.direction === "credit" ? "text-emerald-600" : "text-foreground"}`}
                        >
                          {signed(t.direction, t.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2 pt-2">
                {canAdjust && detailWallet.status !== "closed" ? (
                  <Button
                    className="w-full gap-1.5"
                    onClick={() => {
                      const w = detailWallet;
                      setDetailWallet(null);
                      handleOpenAdjust(w);
                    }}
                  >
                    <SlidersHorizontal className="size-4" />
                    Make Balance Adjustment
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  className="w-full gap-1.5"
                  onClick={() => {
                    const id = detailWallet.id;
                    setDetailWallet(null);
                    onOpenLedger(id);
                  }}
                >
                  <Coins className="size-4" />
                  Open Transaction Ledger
                  <ExternalLink className="size-3.5 ml-auto" />
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

const TYPE_BADGE: Record<WalletTxnType, { label: string; color: string }> = {
  commission_available: {
    label: "Commission Credit",
    color: "bg-blue-50 text-blue-700 border-blue-200",
  },
  commission_reversal: {
    label: "Commission Reversal",
    color: "bg-rose-50 text-rose-700 border-rose-200",
  },
  commission_reinstatement: {
    label: "Reinstatement",
    color: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  manual_adjustment: {
    label: "Manual Adjustment",
    color: "bg-purple-50 text-purple-700 border-purple-200",
  },
  payout: { label: "Payout", color: "bg-orange-50 text-orange-700 border-orange-200" },
  payout_reversal: {
    label: "Payout Reversal",
    color: "bg-orange-50 text-orange-700 border-orange-200",
  },
};

function WalletTransactionsPanel({
  onSwitchTab,
  wallet,
  onClearWallet,
}: {
  onSwitchTab: (tab: string) => void;
  wallet: string | null;
  onClearWallet: () => void;
}) {
  const [directionFilter, setDirectionFilter] = useState<WalletTxnDirection | "all">("all");
  const [typeFilter, setTypeFilter] = useState<WalletTxnType | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [page, setPage] = useState(1);
  const search = useDebouncedValue(searchQuery);
  useEffect(() => setPage(1), [search, directionFilter, typeFilter, sort, wallet]);

  const params: WalletTxnParams = useMemo(
    () => ({
      search: search || undefined,
      wallet: wallet ?? undefined,
      type: typeFilter === "all" ? undefined : typeFilter,
      flow: directionFilter === "all" ? undefined : directionFilter,
      sort: sort?.key === "amount" ? "amount" : "date",
      direction: sort?.dir ?? "desc",
      page,
      per_page: 10,
    }),
    [search, wallet, typeFilter, directionFilter, sort, page],
  );
  const list = useWalletTransactions(null, params);
  const stats = useWalletStats();
  const ledger = stats.data?.ledger;

  const refreshList = () => {
    list.refetch();
    stats.refetch();
  };

  const handleExportCSV = async () => {
    try {
      const rows = await allWalletTransactions((p) =>
        walletApi.transactions({ ...params, page: p, per_page: 100 }),
      );
      downloadCsv(
        `wallet-transactions-${new Date().toISOString().split("T")[0]}.csv`,
        [
          "Tx ID",
          "Date",
          "Affiliate",
          "Wallet ID",
          "Type",
          "Direction",
          "Amount (PKR)",
          "Balance After (PKR)",
          "Commission",
          "Reason",
          "Description",
          "Status",
          "By",
        ],
        rows.map((t) => [
          t.id,
          t.createdAt ?? "",
          t.wallet?.affiliate.name ?? "",
          t.wallet?.id ?? "",
          t.type,
          t.direction,
          t.amount,
          t.balanceAfter,
          t.commission?.id ?? "",
          t.reason ?? "",
          t.description,
          t.status,
          t.createdBy ?? "System",
        ]),
      );
      toast.success("Transaction ledger exported successfully");
    } catch {
      toast.error("Couldn't export the ledger.");
    }
  };

  const columns: Column<ApiWalletTxn>[] = [
    {
      key: "date",
      header: "Tx ID & Date",
      sortValue: (row) => row.createdAt ?? "",
      render: (row) => (
        <div className="min-w-0">
          <span className="font-mono text-xs font-semibold text-foreground">{row.id}</span>
          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
            <Calendar className="size-3" />
            {row.createdAt ? formatDate(row.createdAt) : ""}
          </p>
        </div>
      ),
    },
    {
      key: "owner",
      header: "Affiliate / Wallet",
      render: (row) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-foreground text-sm">
              {row.wallet?.affiliate.name}
            </span>
            <Badge
              variant="outline"
              className="border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300 text-[10px] px-1 py-0"
            >
              {row.wallet?.affiliate.code}
            </Badge>
          </div>
          <span className="text-[11px] text-muted-foreground font-mono">{row.wallet?.id}</span>
        </div>
      ),
    },
    {
      key: "type",
      header: "Transaction Type",
      render: (row) => (
        <span
          className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${TYPE_BADGE[row.type].color}`}
        >
          {TYPE_BADGE[row.type].label}
        </span>
      ),
    },
    {
      key: "description",
      header: "Description & Reference",
      render: (row) => (
        <div className="min-w-0 max-w-[280px]">
          <p className="text-xs text-foreground truncate font-medium" title={row.description}>
            {row.description}
          </p>
          <span className="text-[11px] text-muted-foreground font-mono">
            Ref:{" "}
            {row.commission
              ? `${row.commission.id}${row.commission.order ? ` · ${row.commission.order}` : ""}`
              : (row.reason ?? "—")}
            {row.createdBy ? ` · by ${row.createdBy}` : ""}
          </span>
          {row.notes ? (
            <p className="truncate text-[11px] italic text-muted-foreground" title={row.notes}>
              Note: {row.notes}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      sortValue: (row) => row.amount,
      render: (row) => (
        <div className="text-right">
          <div className="flex items-center justify-end gap-1">
            {row.direction === "credit" ? (
              <ArrowDownLeft className="size-3.5 text-emerald-600" />
            ) : (
              <ArrowUpRight className="size-3.5 text-rose-600" />
            )}
            <span
              className={`font-semibold text-sm ${
                row.direction === "credit"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {signed(row.direction, row.amount)}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground mt-0.5 capitalize">{row.direction}</p>
        </div>
      ),
    },
    {
      key: "balanceAfter",
      header: "Balance After",
      align: "right",
      render: (row) => (
        <div className="text-right font-medium text-xs">
          <CurrencyDisplay amount={row.balanceAfter} decimals={row.balanceAfter % 1 !== 0} />
          {row.owedAfter > 0 ? (
            <p className="text-[10px] text-amber-600">owes {money(row.owedAfter)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      align: "right",
      render: (row) => (
        <Badge
          variant="outline"
          className="border-emerald-300 bg-emerald-50 text-emerald-700 text-xs gap-1"
        >
          <CheckCircle2 className="size-3 text-emerald-600" />
          <span className="capitalize">{row.status}</span>
        </Badge>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Wallet Transactions"
        description="Append-only audit ledger of every commission credit, reversal, reinstatement and Super Admin adjustment."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={refreshList} className="gap-1.5">
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleExportCSV()}
              className="gap-1.5"
              disabled={!list.data?.pagination.total}
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
            <Button size="sm" onClick={() => onSwitchTab("balances")} className="gap-1.5">
              <WalletIcon className="size-3.5" />
              Wallet Balances
            </Button>
          </div>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Ledger Flow"
          value={formatCurrency((ledger?.credits ?? 0) + (ledger?.debits ?? 0))}
          change={`${plural(ledger?.transactions ?? 0, "ledger entry", "ledger entries")}`}
          icon={<Coins className="size-4" />}
          loading={stats.loading}
          error={stats.error}
        />
        <StatCard
          label="Total Credits Inflow"
          value={formatCurrency(ledger?.credits ?? 0)}
          change="Commissions, reinstatements & credits"
          tone="positive"
          icon={<TrendingUp className="size-4" />}
          loading={stats.loading}
          error={stats.error}
        />
        <StatCard
          label="Total Debits Outflow"
          value={formatCurrency(ledger?.debits ?? 0)}
          change="Reversals & debit adjustments"
          tone="neutral"
          icon={<TrendingDown className="size-4" />}
          loading={stats.loading}
          error={stats.error}
        />
        <StatCard
          label="Manual Adjustments"
          value={`${ledger?.adjustments ?? 0} Entries`}
          change="Super Admin balance corrections"
          icon={<SlidersHorizontal className="size-4" />}
          loading={stats.loading}
          error={stats.error}
        />
      </div>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between rounded-lg border bg-card p-3 shadow-xs">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search by WTX/COM ID, affiliate, order or description..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9"
            aria-label="Search wallet transactions"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {wallet ? (
            <span className="inline-flex items-center gap-1 rounded-md border bg-primary/5 px-2 py-1 text-xs font-medium">
              Wallet {wallet}
              <button
                type="button"
                onClick={onClearWallet}
                aria-label="Show all wallets"
                className="rounded-sm text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </span>
          ) : null}
          <PillFilter<WalletTxnDirection | "all">
            label="Direction"
            value={directionFilter}
            onChange={setDirectionFilter}
            options={[
              { label: "All", value: "all" },
              { label: "Credit", value: "credit" },
              { label: "Debit", value: "debit" },
            ]}
          />
          <PillFilter<WalletTxnType | "all">
            label="Type"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { label: "All", value: "all" },
              { label: "Commissions", value: "commission_available" },
              { label: "Reversals", value: "commission_reversal" },
              { label: "Reinstated", value: "commission_reinstatement" },
              { label: "Adjustments", value: "manual_adjustment" },
            ]}
          />
          {(directionFilter !== "all" || typeFilter !== "all" || searchQuery || wallet) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDirectionFilter("all");
                setTypeFilter("all");
                setSearchQuery("");
                onClearWallet();
              }}
              className="text-xs h-8"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(row) => row.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        searchPlaceholder="Search the ledger…"
        emptyTitle="No transactions match your search"
        emptyDescription="Try clearing your filters or changing your query keywords."
        server={{
          search: searchQuery,
          onSearchChange: setSearchQuery,
          sort,
          onSortChange: (key) =>
            setSort((s) => (key === "amount" || key === "date" ? nextSort(s, key) : s)),
          page,
          perPage: 10,
          totalPages: list.data?.pagination.totalPages ?? 1,
          total: list.data?.pagination.total ?? 0,
          onPageChange: setPage,
          refreshing: list.refreshing,
        }}
      />
    </>
  );
}
