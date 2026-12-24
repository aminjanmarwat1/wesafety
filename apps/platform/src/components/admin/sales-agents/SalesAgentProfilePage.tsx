import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Calendar,
  Mail,
  MapPin,
  MoreHorizontal,
  Percent,
  Phone,
  Plane,
  Plus,
  Power,
  PowerOff,
  Target,
  UserX,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useSalesAgent, useSalesAgentMutations } from "@/hooks/useAdminSalesAgents";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { formatDay } from "../students/studentMeta";
import { AddLeadDialog, PayoutAccountDialog } from "./AgentDialogs";
import { AgentAvatar, AgentStatusBadge } from "./AgentBits";
import {
  ActivityTab,
  CommissionTab,
  CustomersTab,
  LeadsTab,
  OrdersTab,
  OverviewTab,
  PerformanceTab,
  SalesTab,
} from "./AgentProfileTabs";
import { PROFILE_TABS, TAB_LABELS, formatPct, type AgentTab } from "./agentMeta";
import { useAgentActions, type AgentAction } from "./useAgentActions";

function AgentNotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<UserX className="size-5" />}
        title="Sales agent not found"
        description={`There's no sales agent with ID ${id}.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/sales-agents">Back to all sales agents</Link>
          </Button>
        }
      />
    </div>
  );
}

export function SalesAgentProfilePage({
  id,
  tab,
  onTabChange,
}: {
  id: string;
  tab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
}) {
  const query = useSalesAgent(id);
  useBreadcrumbLabel(id, query.data?.agent.name);
  const actions = useAgentActions();
  const { addLead, update } = useSalesAgentMutations();
  const [addingLead, setAddingLead] = useState(false);
  const [editingPayout, setEditingPayout] = useState(false);

  if (query.loading) {
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-10 w-full max-w-2xl rounded-lg" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </PageContainer>
    );
  }
  if (query.error) {
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={query.refetch} />
        </div>
      </PageContainer>
    );
  }
  if (!query.data) {
    return (
      <PageContainer>
        <AgentNotFound id={id} />
      </PageContainer>
    );
  }

  const data = query.data;
  const { agent, month, lifetime } = data;
  const act = (action: AgentAction) => actions.run(action, agent);
  const counts: Partial<Record<AgentTab, number>> = {
    leads: data.leads.length,
    customers: data.customers.length,
    orders: data.orders.length,
  };

  return (
    <PageContainer>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <AgentAvatar id={agent.id} name={agent.name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  {agent.name}
                </h1>
                <AgentStatusBadge status={agent.status} />
              </div>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                {agent.id} · Sales agent
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Mail className="size-3.5 shrink-0" />
                  <span className="truncate">{agent.email}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="size-3.5" />
                  {agent.phone}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-3.5" />
                  {agent.region}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="size-3.5" />
                  Joined {formatDay(agent.joinedAt)}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/sales-agents">
                <ArrowLeft className="size-4" />
                All sales agents
              </Link>
            </Button>
            {agent.status !== "inactive" ? (
              <Button size="sm" variant="outline" onClick={() => setAddingLead(true)}>
                <Plus className="size-4" />
                Add lead
              </Button>
            ) : null}
            <Button size="sm" onClick={() => act("target")}>
              <Target className="size-4" />
              Set target
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-9" aria-label="More actions">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => act("rate")}>
                  <Percent className="size-4" />
                  Change commission rate
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setEditingPayout(true)}>
                  <Wallet className="size-4" />
                  Payout account
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {agent.status !== "active" ? (
                  <DropdownMenuItem onSelect={() => act("active")}>
                    <Power className="size-4" />
                    Mark active
                  </DropdownMenuItem>
                ) : null}
                {agent.status === "active" ? (
                  <DropdownMenuItem onSelect={() => act("on_leave")}>
                    <Plane className="size-4" />
                    Mark on leave
                  </DropdownMenuItem>
                ) : null}
                {agent.status !== "inactive" ? (
                  <DropdownMenuItem
                    onSelect={() => act("inactive")}
                    className="text-destructive focus:text-destructive"
                  >
                    <PowerOff className="size-4" />
                    Deactivate
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              label: "Target this month",
              value: formatPct(month.attainment),
              sub: `of ${formatCurrency(agent.monthlyTarget, { compact: true })}`,
            },
            { label: "Leads · all time", value: formatNumber(lifetime.leads) },
            { label: "Sales · all time", value: formatNumber(lifetime.sales) },
            {
              label: "Revenue · all time",
              value: formatCurrency(lifetime.revenue, { compact: true }),
            },
            {
              label: "Commission · all time",
              value: formatCurrency(lifetime.commission, { compact: true }),
            },
            { label: "Commission rate", value: `${agent.commissionRate}%` },
          ].map((stat) => (
            <div key={stat.label}>
              <p
                className={cn(
                  "tabular text-lg font-semibold",
                  stat.label === "Target this month" && month.attainment >= 100
                    ? "text-success"
                    : "text-foreground",
                )}
              >
                {stat.value}
                {stat.sub ? (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {stat.sub}
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      <div
        role="tablist"
        aria-label="Sales agent sections"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
      >
        {PROFILE_TABS.map((key) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`tab-${key}`}
              aria-selected={active}
              aria-controls={`panel-${key}`}
              onClick={() => onTabChange(key)}
              onKeyDown={(event) => {
                const index = PROFILE_TABS.indexOf(key);
                const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                if (!delta) return;
                const next =
                  PROFILE_TABS[(index + delta + PROFILE_TABS.length) % PROFILE_TABS.length]!;
                onTabChange(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
              tabIndex={active ? 0 : -1}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {TAB_LABELS[key]}
              {counts[key] !== undefined ? (
                <span className="ml-1.5 text-xs text-muted-foreground">{counts[key]}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" ? (
          <OverviewTab profile={data} onAction={act} onTab={onTabChange} />
        ) : null}
        {tab === "leads" ? <LeadsTab profile={data} onAddLead={() => setAddingLead(true)} /> : null}
        {tab === "customers" ? <CustomersTab profile={data} /> : null}
        {tab === "orders" ? <OrdersTab profile={data} /> : null}
        {tab === "sales" ? <SalesTab profile={data} /> : null}
        {tab === "commission" ? <CommissionTab profile={data} /> : null}
        {tab === "performance" ? <PerformanceTab profile={data} /> : null}
        {tab === "activity" ? <ActivityTab profile={data} /> : null}
      </div>

      <AddLeadDialog
        agent={addingLead ? { id: agent.id, name: agent.name } : null}
        onClose={() => setAddingLead(false)}
        onConfirm={async (input) => {
          const lead = await addLead(agent.id, input);
          toast.success(`${lead.name} added to ${agent.name}'s pipeline.`);
          onTabChange("leads");
        }}
      />
      <PayoutAccountDialog
        agent={editingPayout ? { id: agent.id, name: agent.name } : null}
        current={data.payout.account ? ` `.trim() : null}
        onClose={() => setEditingPayout(false)}
        onConfirm={async (payout) => {
          await update(agent.id, { payout });
          toast.success(`Payout account saved for .`);
        }}
      />
      {actions.dialogs}
    </PageContainer>
  );
}
