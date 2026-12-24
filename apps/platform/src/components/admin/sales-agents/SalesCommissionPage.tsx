import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  CircleDollarSign,
  Clock,
  Info,
  Search,
  Send,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { useAgentCommissions } from "@/hooks/useAdminSalesAgents";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import {
  ADMIN_MAX_AGENT_RATE,
  DEFAULT_AGENT_RATE,
  type CommissionOverviewQuery,
} from "@/api/salesAgents";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { COMMISSION_STATUS } from "../affiliates/affiliateMeta";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { formatDay } from "../students/studentMeta";
import { AgentStatusBadge } from "./AgentBits";
import { AGENT_PAGE_SIZES } from "./agentMeta";
import { useAgentActions } from "./useAgentActions";

export function SalesCommissionPage() {
  const [query, setQuery] = useState<CommissionOverviewQuery>({
    search: "",
    agentId: "all",
    status: "all",
    page: 1,
    pageSize: AGENT_PAGE_SIZES[0],
  });
  const [searchDraft, setSearchDraft] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setQuery((q) => (q.search === searchDraft ? q : { ...q, search: searchDraft, page: 1 })),
      300,
    );
    return () => clearTimeout(timer);
  }, [searchDraft]);
  const result = useAgentCommissions(query);
  const actions = useAgentActions();
  const data = result.data;
  const s = data?.summary;

  return (
    <PageContainer>
      <PageHeader
        title="Sales commission"
        description="What each sales agent has earned and when it's paid."
      />

      {result.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load commission"
            description="Check your connection and try again."
            onRetry={result.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Earned this month"
              value={formatCurrency(s?.thisMonth ?? 0, { compact: true })}
              hint="On sales paid this month"
              icon={<CircleDollarSign className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
            <AdminKpiCard
              label="On hold"
              value={formatCurrency(s?.onHold ?? 0, { compact: true })}
              hint={`${data?.validationDays ?? 7}-day refund window and check`}
              icon={<Clock className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
            <AdminKpiCard
              label="In agent wallets"
              value={formatCurrency(s?.payable ?? 0, { compact: true })}
              hint="Available to request as a payout"
              icon={<CalendarClock className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
            <AdminKpiCard
              label="Paid to date"
              value={formatCurrency(s?.paid ?? 0, { compact: true })}
              hint={`${formatCurrency(s?.reversed ?? 0, { compact: true })} reversed by refunds`}
              icon={<Send className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <DataCard title="By agent" padded={false} className="min-w-0 xl:col-span-2">
              {!data || data.agents.length === 0 ? (
                result.loading ? (
                  <LoadingState rows={5} />
                ) : (
                  <EmptyState title="No sales agents yet" />
                )
              ) : (
                <div className="relative overflow-x-auto scrollbar-slim">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead>
                      <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                        <th scope="col" className="px-5 py-3 text-left font-semibold">
                          Agent
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-semibold">
                          Rate
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-semibold">
                          Sales
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-semibold">
                          Earned
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-semibold">
                          Pending
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-semibold">
                          Paid
                        </th>
                        <th scope="col" className="px-5 py-3">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.agents.map((a) => (
                        <tr key={a.id} className="border-b border-border/70 last:border-0">
                          <td className="px-5 py-3">
                            <Link
                              to="/admin/sales-agents/$id"
                              params={{ id: a.id }}
                              search={{ tab: "commission" }}
                              className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                            >
                              {a.name}
                            </Link>
                            {a.status !== "active" ? (
                              <div className="mt-0.5">
                                <AgentStatusBadge status={a.status} />
                              </div>
                            ) : null}
                          </td>
                          <td className="tabular px-3 py-3 text-right">{a.rate}%</td>
                          <td className="tabular px-3 py-3 text-right text-muted-foreground">
                            {formatNumber(a.sales)}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3 text-right font-medium">
                            {formatCurrency(a.earned, { compact: true })}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                            {formatCurrency(a.onHold + a.payable, { compact: true })}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                            {formatCurrency(a.paid, { compact: true })}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              aria-label={`Change ${a.name}'s commission rate`}
                              onClick={() =>
                                actions.run("rate", {
                                  id: a.id,
                                  name: a.name,
                                  status: a.status,
                                  commissionRate: a.rate,
                                  monthlyTarget: 0,
                                })
                              }
                            >
                              Change rate
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </DataCard>

            <DataCard title="How agent commission works">
              <ul className="space-y-3 text-sm">
                <li className="flex gap-2.5">
                  <Wallet className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    Agents earn their rate — {DEFAULT_AGENT_RATE}% by default — on the amount paid
                    for every order they close.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <Clock className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    Pending for {data?.validationDays ?? 7} days after the order is paid in full, in
                    case of a refund. Refunds reduce or reverse it.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <Send className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    Then credited to the agent's wallet; agents request payouts, which Finance
                    approves and pays.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="text-muted-foreground">
                    Admins can set rates up to {ADMIN_MAX_AGENT_RATE}%. Higher rates need a Super
                    Admin. A rate change only applies to new sales.
                  </span>
                </li>
              </ul>
            </DataCard>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search order, customer, course or agent…"
                aria-label="Search commission"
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
            <div className="grid grid-cols-2 gap-2 lg:flex">
              <Select
                value={query.agentId}
                onValueChange={(agentId) => setQuery((q) => ({ ...q, agentId, page: 1 }))}
              >
                <SelectTrigger className="h-9 text-xs lg:w-[170px]" aria-label="Agent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All agents</SelectItem>
                  {(data?.agents ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={query.status}
                onValueChange={(status) =>
                  setQuery((q) => ({
                    ...q,
                    status: status as CommissionOverviewQuery["status"],
                    page: 1,
                  }))
                }
              >
                <SelectTrigger className="h-9 text-xs lg:w-[160px]" aria-label="Commission status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="pending">On hold</SelectItem>
                  <SelectItem value="approved">In next payroll</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="reversed">Reversed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div
            className={cn(
              "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
              result.refreshing && "opacity-60",
            )}
          >
            {result.loading ? (
              <LoadingState rows={8} />
            ) : !data || data.items.length === 0 ? (
              <EmptyState
                icon={<Wallet className="size-5" />}
                title="No commission matches"
                description="Try a different search or filter."
              />
            ) : (
              <div className="relative overflow-x-auto scrollbar-slim">
                <table className="w-full min-w-[860px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                      <th scope="col" className="px-5 py-3 text-left font-semibold">
                        Order
                      </th>
                      <th scope="col" className="px-3 py-3 text-left font-semibold">
                        Agent
                      </th>
                      <th scope="col" className="px-3 py-3 text-left font-semibold">
                        Customer
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Order amount
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Commission
                      </th>
                      <th scope="col" className="px-3 py-3 text-left font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-5 py-3 text-left font-semibold">
                        Payroll
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((c) => (
                      <tr key={c.orderId} className="border-b border-border/70 last:border-0">
                        <td className="px-5 py-3">
                          <Link
                            to="/admin/orders/$id"
                            params={{ id: c.orderId }}
                            className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                          >
                            {c.orderId}
                          </Link>
                          <p className="whitespace-nowrap text-xs text-muted-foreground">
                            {formatDay(c.earnedAt)}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <Link
                            to="/admin/sales-agents/$id"
                            params={{ id: c.agentId }}
                            className="whitespace-nowrap outline-none hover:text-primary hover:underline focus-visible:underline"
                          >
                            {c.agentName}
                          </Link>
                        </td>
                        <td className="px-3 py-3">
                          <p className="max-w-[180px] truncate">{c.customerName}</p>
                          <p className="max-w-[180px] truncate text-xs text-muted-foreground">
                            {c.courseTitle}
                          </p>
                        </td>
                        <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                          {formatCurrency(c.orderAmount)}
                        </td>
                        <td
                          className={cn(
                            "tabular whitespace-nowrap px-3 py-3 text-right font-semibold",
                            c.status === "reversed" && "text-muted-foreground line-through",
                          )}
                        >
                          {formatCurrency(c.amount)}
                          <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                            {c.rate}%
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <ToneBadge
                            {...(c.status === "approved"
                              ? { tone: "info" as const, label: "In next payroll" }
                              : COMMISSION_STATUS[c.status]!)}
                          />
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">
                          {c.status === "reversed" ? "—" : formatDay(c.payrollAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {data && data.total > 0 ? (
            <AdminPagination
              label="Commission pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={query.pageSize}
              pageSizes={AGENT_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => setQuery((q) => ({ ...q, page }))}
              onPageSizeChange={(pageSize) => setQuery((q) => ({ ...q, pageSize, page: 1 }))}
            />
          ) : null}
        </div>
      )}
      {actions.dialogs}
    </PageContainer>
  );
}
