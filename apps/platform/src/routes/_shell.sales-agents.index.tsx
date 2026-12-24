import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  Award,
  BarChart3,
  Clock,
  Crown,
  DollarSign,
  Info,
  MapPin,
  MoreHorizontal,
  PenLine,
  Percent,
  Save,
  Target,
  TrendingUp,
  User,
  UserMinus,
  UserPlus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import { StatCard } from "@/components/common/StatCard";
import { formatCurrency, initials } from "@/lib/format";
import { errorMessage } from "@/api/client";
import { FieldError, REGIONS, type AgentRow, type SalesAgentStatus } from "@/api/salesAgents";
import {
  useAgentCommissions,
  useSalesAgentMutations,
  useSalesAgentOptions,
  useSalesAgentsList,
  useSalesTeam,
} from "@/hooks/useAdminSalesAgents";

export const Route = createFileRoute("/_shell/sales-agents/")({
  head: () => ({
    meta: [
      { title: "All Sales Agents — TST Partner Platform" },
      {
        name: "description",
        content: "Sales team targets, achievement and commission earned by region.",
      },
      { property: "og:title", content: "All Sales Agents — TST Partner Platform" },
      {
        property: "og:description",
        content: "Monitor sales agent quotas, achievement and commission.",
      },
    ],
  }),
  component: SalesAgentsIndexPage,
});

const ROSTER_QUERY = {
  search: "",
  status: "all" as const,
  region: "all",
  period: "month" as const,
  sort: "attainment" as const,
  dir: "desc" as const,
  page: 1,
  pageSize: 100,
};

function SalesAgentsIndexPage() {
  const [tab, setTab] = useState("all");
  const [editAgentId, setEditAgentId] = useState<string | undefined>(undefined);
  const list = useSalesAgentsList(ROSTER_QUERY);
  const { setStatus } = useSalesAgentMutations();
  const rows = list.data?.items ?? [];

  const goToAddTab = (agentId?: string) => {
    setEditAgentId(agentId);
    setTab("add");
  };

  const [agentToDeactivate, setAgentToDeactivate] = useState<AgentRow | null>(null);
  const [busy, setBusy] = useState(false);

  const totalTarget = rows.reduce((s, r) => s + r.target, 0);
  const totalAchieved = rows.reduce((s, r) => s + r.revenue, 0);
  const totalCommission = rows.reduce((s, r) => s + r.commission, 0);
  const avgAttainment = totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0;

  const handleDeactivateConfirm = async () => {
    if (!agentToDeactivate) return;
    setBusy(true);
    try {
      await setStatus(agentToDeactivate.id, "inactive");
      toast.success("Sales Agent Deactivated", {
        description: `${agentToDeactivate.name} can no longer sign in. Their history is kept.`,
      });
      setAgentToDeactivate(null);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't deactivate the agent."));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<AgentRow>[] = [
    {
      key: "name",
      header: "Sales Executive",
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {initials(row.name)}
          </span>
          <div className="min-w-0">
            <span className="block truncate font-medium text-foreground">{row.name}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {row.id} • {row.region || "No region"}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "target",
      header: "Monthly Quota",
      align: "right",
      sortValue: (row) => row.target,
      render: (row) =>
        row.target > 0 ? (
          <CurrencyDisplay amount={row.target} compact />
        ) : (
          <span className="text-xs text-muted-foreground">Not set</span>
        ),
    },
    {
      key: "achieved",
      header: "Closed Sales",
      align: "right",
      sortValue: (row) => row.revenue,
      render: (row) => <CurrencyDisplay amount={row.revenue} compact tone="positive" />,
    },
    {
      key: "attainment",
      header: "Quota Attainment",
      sortValue: (row) => row.attainment,
      render: (row) => {
        const pct = Math.round(row.attainment);
        const isExceeded = pct >= 100;
        return (
          <div className="min-w-[130px]">
            <div className="flex items-center justify-between text-xs mb-1">
              <span
                className={`font-semibold ${isExceeded ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}
              >
                {row.target > 0 ? `${pct}%` : "—"}
              </span>
              <span className="text-[11px] text-muted-foreground">{row.sales} deals</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-all ${
                  isExceeded ? "bg-emerald-500" : pct >= 70 ? "bg-primary" : "bg-amber-500"
                }`}
                style={{ width: `${Math.min(100, pct)}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: "commission",
      header: "Commission Earned",
      align: "right",
      sortValue: (row) => row.commission,
      render: (row) => <CurrencyDisplay amount={row.commission} tone="positive" />,
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <div className="flex items-center justify-end gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8">
                <MoreHorizontal className="size-4" />
                <span className="sr-only">Actions</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => goToAddTab(row.id)}>
                <PenLine className="mr-2 size-4 text-muted-foreground" />
                Edit Sales Agent
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTab("performance")}>
                <BarChart3 className="mr-2 size-4 text-muted-foreground" />
                View Performance
              </DropdownMenuItem>
              {row.status !== "inactive" ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setAgentToDeactivate(row)}
                    className="text-destructive focus:text-destructive"
                  >
                    <UserMinus className="mr-2 size-4" />
                    Deactivate Agent
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Sales Agents Roster"
        description="Quota attainment, revenue and commission for the internal admissions & corporate sales team — from real orders."
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" className="h-9 gap-1.5 shadow-sm" onClick={() => goToAddTab()}>
              <UserPlus className="size-4" />
              Add Sales Agent
            </Button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="all">All Agents</TabsTrigger>
          <TabsTrigger value="add">
            {editAgentId ? "Edit Sales Agent" : "Add Sales Agent"}
          </TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="commission">Commission</TabsTrigger>
        </TabsList>

        <TabsContent value="all">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
            <StatCard
              label="Total Monthly Quota"
              loading={list.loading}
              error={list.error}
              value={formatCurrency(totalTarget, { compact: true })}
              changeLabel={
                (list.data?.total ?? 0) > rows.length
                  ? `first ${rows.length} of ${list.data?.total} agents`
                  : "targets set for this month"
              }
              icon={<DollarSign className="size-4" />}
            />
            <StatCard
              label="Closed Revenue"
              loading={list.loading}
              error={list.error}
              value={formatCurrency(totalAchieved, { compact: true })}
              changeLabel="paid sales this month"
              icon={<TrendingUp className="size-4" />}
            />
            <StatCard
              label="Team Quota Attainment"
              loading={list.loading}
              error={list.error}
              value={totalTarget > 0 ? `${avgAttainment}%` : "—"}
              changeLabel="revenue ÷ target"
              icon={<BarChart3 className="size-4" />}
            />
            <StatCard
              label="Commission Earned"
              loading={list.loading}
              error={list.error}
              value={formatCurrency(totalCommission, { compact: true })}
              changeLabel="on this month's sales"
              icon={<Award className="size-4" />}
            />
          </div>

          <DataTable
            columns={columns}
            rows={rows}
            loading={list.loading}
            getRowId={(row) => row.id}
            searchPlaceholder="Search sales agents by name, code, or territory…"
            searchIn={(row) => `${row.name} ${row.region} ${row.id} ${row.email}`}
            emptyTitle="No sales agents yet"
            emptyDescription="Add an agent to start tracking quota attainment."
          />

          <Dialog
            open={!!agentToDeactivate}
            onOpenChange={(open) => !open && !busy && setAgentToDeactivate(null)}
          >
            <DialogContent className="max-w-md">
              {agentToDeactivate && (
                <>
                  <DialogHeader>
                    <DialogTitle className="text-destructive">
                      Deactivate Sales Representative
                    </DialogTitle>
                    <DialogDescription>
                      Deactivate <strong>{agentToDeactivate.name}</strong> ({agentToDeactivate.id})?
                      They are signed out and can't sign in; their leads, orders and commissions are
                      kept. You can reactivate them from their profile.
                    </DialogDescription>
                  </DialogHeader>
                  <DialogFooter className="gap-2 sm:gap-0">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => setAgentToDeactivate(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleDeactivateConfirm()}
                    >
                      Deactivate
                    </Button>
                  </DialogFooter>
                </>
              )}
            </DialogContent>
          </Dialog>
        </TabsContent>

        <TabsContent value="add">
          <AddSalesAgentPanel
            agent={rows.find((r) => r.id === editAgentId) ?? null}
            onDone={() => {
              setEditAgentId(undefined);
              setTab("all");
            }}
          />
        </TabsContent>

        <TabsContent value="performance">
          <SalesPerformancePanel onAddAgent={() => goToAddTab()} />
        </TabsContent>

        <TabsContent value="commission">
          <SalesCommissionPolicyPanel onAddAgent={() => goToAddTab()} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

const selectClass =
  "h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none";

function AddSalesAgentPanel({ agent, onDone }: { agent: AgentRow | null; onDone: () => void }) {
  const isEditing = agent !== null;
  const options = useSalesAgentOptions().data;
  const { create, update, setStatus, setTarget, setRate } = useSalesAgentMutations();
  const regions = options?.regions ?? REGIONS;
  const maxRate = options?.maxRate ?? 10;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [region, setRegion] = useState("");
  const [status, setStatusValue] = useState<SalesAgentStatus>("active");
  const [target, setTargetValue] = useState<number>(100_000);
  const [commissionRate, setCommissionRate] = useState<number>(5);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [simulatedRevenue, setSimulatedRevenue] = useState<number>(100_000);

  // Load the agent being edited (or reset for a new one) without leaving the tab.
  useEffect(() => {
    setName(agent?.name ?? "");
    setEmail(agent?.email ?? "");
    setPhone("");
    setRegion(agent?.region ?? "");
    setStatusValue(agent?.status ?? "active");
    setTargetValue(agent?.monthlyTarget || 100_000);
    setCommissionRate(agent?.commissionRate ?? options?.defaultRate ?? 5);
    setPassword("");
    setErrors({});
  }, [agent, options?.defaultRate]);

  useEffect(() => {
    setSimulatedRevenue(target);
  }, [target]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      if (agent) {
        if (region && region !== agent.region) await update(agent.id, { region });
        if (target !== agent.monthlyTarget) await setTarget(agent.id, target);
        if (commissionRate !== agent.commissionRate) await setRate(agent.id, commissionRate);
        if (status !== agent.status) await setStatus(agent.id, status);
        toast.success("Sales Agent Updated", {
          description: `Changes to ${agent.name} have been saved.`,
        });
      } else {
        const created = await create({
          name,
          email,
          phone,
          region,
          target: String(target),
          rate: String(commissionRate),
          status,
          password,
        });
        toast.success("Sales Representative Onboarded", {
          description: `${created.name} (${created.id}) assigned to ${created.region} with a ${formatCurrency(created.monthlyTarget)} quota.`,
        });
      }
      onDone();
    } catch (err) {
      if (err instanceof FieldError) setErrors({ [err.field]: err.message });
      toast.error(errorMessage(err, "Couldn't save the sales agent."));
    } finally {
      setSaving(false);
    }
  };

  const attainmentPct = target > 0 ? Math.round((simulatedRevenue / target) * 100) : 0;
  const calculatedCommission = Math.round((simulatedRevenue * commissionRate) / 100);
  const fieldError = (k: string) =>
    errors[k] ? <p className="text-[11px] text-destructive">{errors[k]}</p> : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isEditing ? `Edit Sales Agent: ${agent.name}` : "Onboard Sales Representative"}
        description={
          isEditing
            ? `Change the territory, monthly quota, commission rate and status for ${agent.id}. A rate change applies to new sales only.`
            : "Create the agent's portal account, assign a territory, and set their monthly revenue quota and commission rate."
        }
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={onDone}
          >
            <ArrowLeft className="size-4" />
            Back to Sales Agents
          </Button>
        }
      />

      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <User className="size-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">Agent Profile & Contact</h3>
                </div>
                <Badge variant="outline" className="text-xs">
                  Internal Staff
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="agent-name" className="text-xs font-semibold">
                    Full Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="agent-name"
                    required
                    disabled={isEditing}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Kamran Akmal"
                    className="h-9 text-xs"
                  />
                  {fieldError("name")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="agent-email" className="text-xs font-semibold">
                    Official Email <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="agent-email"
                    type="email"
                    required
                    disabled={isEditing}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@tstpartner.com"
                    className="h-9 text-xs"
                  />
                  {fieldError("email")}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {!isEditing ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-phone" className="text-xs font-semibold">
                      Contact Phone / WhatsApp <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="agent-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+92 300 1234567"
                      className="h-9 text-xs"
                    />
                    {fieldError("phone")}
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="agent-region" className="text-xs font-semibold">
                    Territory / Region <span className="text-destructive">*</span>
                  </Label>
                  <select
                    id="agent-region"
                    aria-label="Select Agent Territory"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className={selectClass}
                  >
                    <option value="">Choose a region</option>
                    {regions.map((reg) => (
                      <option key={reg} value={reg}>
                        {reg}
                      </option>
                    ))}
                  </select>
                  {fieldError("region")}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="agent-status" className="text-xs font-semibold">
                    Employment Status
                  </Label>
                  <select
                    id="agent-status"
                    aria-label="Select Employment Status"
                    value={status}
                    onChange={(e) => setStatusValue(e.target.value as SalesAgentStatus)}
                    className={selectClass}
                  >
                    <option value="active">Active (On Quota)</option>
                    <option value="on_leave">On Leave</option>
                    <option value="inactive">Inactive (can't sign in)</option>
                  </select>
                </div>
                {!isEditing ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-password" className="text-xs font-semibold">
                      Temporary Password <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="agent-password"
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-9 text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      They set their own password at first sign-in.
                    </p>
                    {fieldError("password")}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <Target className="size-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Revenue Quota & Commission
                  </h3>
                </div>
                <Badge className="bg-primary/10 text-primary border-primary/20 text-xs">
                  {commissionRate}% Rate
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="target-quota" className="text-xs font-semibold">
                      Monthly Quota Target (PKR) <span className="text-destructive">*</span>
                    </Label>
                    <span className="font-bold text-xs text-primary font-mono">
                      {formatCurrency(target)}
                    </span>
                  </div>
                  <Input
                    id="target-quota"
                    type="number"
                    step="10000"
                    min={options?.minTarget ?? 10000}
                    max={options?.maxTarget ?? 5000000}
                    value={target}
                    onChange={(e) => setTargetValue(Number(e.target.value))}
                    className="h-9 text-xs font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    This month's revenue target (paid sales). It carries forward until changed.
                  </p>
                  {fieldError("target")}
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="base-rate" className="text-xs font-semibold">
                      Commission Rate (%)
                    </Label>
                    <span className="font-bold text-xs text-primary">{commissionRate}%</span>
                  </div>
                  <Input
                    id="base-rate"
                    type="number"
                    min={options?.minRate ?? 1}
                    max={maxRate}
                    step="0.5"
                    value={commissionRate}
                    onChange={(e) => setCommissionRate(Number(e.target.value))}
                    className="h-9 text-xs"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Earned on every paid sale (up to {maxRate}%). Snapshotted per sale.
                  </p>
                  {fieldError("rate")}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={onDone}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="default"
                size="sm"
                className="h-9 gap-1.5 shadow-sm"
                disabled={saving}
              >
                <Save className="size-4" />
                {isEditing ? "Save Changes" : "Onboard Representative"}
              </Button>
            </div>
          </div>

          <div className="space-y-6 lg:col-span-5">
            <div className="rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Sales Representative Card
                </p>
                <Badge variant="outline" className="text-[11px] font-mono">
                  {agent?.id ?? "AGT-NEW"}
                </Badge>
              </div>
              <div className="rounded-xl border border-border/80 bg-gradient-to-br from-card via-muted/20 to-background p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary shadow-inner">
                      {name ? initials(name) : "SA"}
                    </div>
                    <div>
                      <h4 className="font-bold text-foreground text-sm leading-snug">
                        {name || "Agent Full Name"}
                      </h4>
                      <p className="text-xs text-muted-foreground">Sales Agent</p>
                      <p className="text-[11px] text-primary/80 font-medium flex items-center gap-1 mt-0.5">
                        <MapPin className="size-3" /> {region || "No region"}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={status} />
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-border/60 pt-3 text-xs">
                  <div>
                    <span className="text-[11px] text-muted-foreground">Monthly Quota</span>
                    <p className="font-bold text-foreground font-mono text-sm">
                      {formatCurrency(target)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-muted-foreground">Commission</span>
                    <p className="font-bold text-primary text-sm">{commissionRate}%</p>
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 bg-background/80 p-2 text-xs flex items-center justify-between text-muted-foreground">
                  <span className="text-[11px]">Sign-in email:</span>
                  <span className="font-mono text-[11px] text-foreground truncate max-w-[170px]">
                    {email || "name@tstpartner.com"}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="size-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">Commission Calculator</h3>
                </div>
                <Badge variant="outline" className="text-xs">
                  What-if
                </Badge>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted-foreground">Revenue closed:</span>
                  <span className="font-bold text-foreground text-sm font-mono">
                    {formatCurrency(simulatedRevenue)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(target * 2, 100_000)}
                  step={5_000}
                  value={simulatedRevenue}
                  onChange={(e) => setSimulatedRevenue(Number(e.target.value))}
                  className="w-full h-2 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                  aria-label="Revenue closed"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-muted-foreground">Quota attainment:</span>
                  <span className="font-bold text-foreground">{attainmentPct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${attainmentPct >= 100 ? "bg-emerald-500" : attainmentPct >= 70 ? "bg-primary" : "bg-amber-500"}`}
                    style={{ width: `${Math.min(100, attainmentPct)}%` }}
                  />
                </div>
              </div>
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Commission at {commissionRate}%:</span>
                  <span className="font-bold text-primary text-base">
                    {formatCurrency(calculatedCommission)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}

function SalesPerformancePanel({ onAddAgent }: { onAddAgent: () => void }) {
  const team = useSalesTeam("month");
  const leaderboard = useMemo(() => team.data?.leaderboard ?? [], [team.data]);
  const totals = team.data?.totals;

  const columns: Column<AgentRow>[] = [
    {
      key: "rank",
      header: "Rank",
      render: (row) => {
        const index = leaderboard.findIndex((a) => a.id === row.id) + 1;
        return (
          <div className="flex items-center gap-1.5 font-bold">
            {index === 1 ? (
              <Crown className="size-4 text-amber-500" />
            ) : (
              <span className="text-muted-foreground font-mono text-xs">#{index}</span>
            )}
          </div>
        );
      },
    },
    {
      key: "name",
      header: "Executive",
      sortValue: (row) => row.name,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {initials(row.name)}
          </span>
          <div>
            <p className="font-medium text-foreground">{row.name}</p>
            <p className="text-xs text-muted-foreground">
              {row.id} • {row.region || "No region"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "target",
      header: "Target Quota",
      align: "right",
      sortValue: (row) => row.target,
      render: (row) => <CurrencyDisplay amount={row.target} compact />,
    },
    {
      key: "achieved",
      header: "Closed Revenue",
      align: "right",
      sortValue: (row) => row.revenue,
      render: (row) => <CurrencyDisplay amount={row.revenue} compact tone="positive" />,
    },
    {
      key: "attainment",
      header: "Quota Attainment",
      sortValue: (row) => row.attainment,
      render: (row) => {
        const pct = Math.round(row.attainment);
        return (
          <div className="min-w-[120px]">
            <div className="flex justify-between text-xs mb-1">
              <span
                className={`font-semibold ${pct >= 100 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}
              >
                {row.target > 0 ? `${pct}%` : "—"}
              </span>
              <span className="text-muted-foreground text-[11px]">{row.sales} deals</span>
            </div>
            <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-primary"}`}
                style={{ width: `${Math.min(100, pct)}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: "commission",
      header: "Commission",
      align: "right",
      sortValue: (row) => row.commission,
      render: (row) => <CurrencyDisplay amount={row.commission} tone="positive" />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Performance & Attainment Leaderboard"
        description="This month's quota attainment, deals and revenue by agent — from paid orders."
        actions={
          <Button size="sm" className="h-9" onClick={onAddAgent}>
            Add Representative
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard
          label="Total Revenue Target"
          loading={team.loading}
          error={team.error}
          value={formatCurrency(totals?.target ?? 0, { compact: true })}
          icon={<Target className="size-4" />}
        />
        <StatCard
          label="Closed Revenue"
          loading={team.loading}
          error={team.error}
          value={formatCurrency(totals?.revenue ?? 0, { compact: true })}
          changeLabel="paid sales this month"
          icon={<TrendingUp className="size-4" />}
        />
        <StatCard
          label="Overall Attainment"
          loading={team.loading}
          error={team.error}
          value={totals && totals.target > 0 ? `${Math.round(totals.attainment)}%` : "—"}
          changeLabel="team run-rate"
          icon={<BarChart3 className="size-4" />}
        />
        <StatCard
          label="Total Deals Closed"
          loading={team.loading}
          error={team.error}
          value={String(totals?.sales ?? 0)}
          changeLabel={`${totals?.leads ?? 0} new leads`}
          icon={<Award className="size-4" />}
        />
      </div>

      <DataTable
        columns={columns}
        rows={leaderboard}
        loading={team.loading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search performance by agent name, code, or territory…"
        searchIn={(row) => `${row.name} ${row.id} ${row.region}`}
        emptyTitle="No agents on file"
        emptyDescription="Add sales representatives to track quotas."
      />
    </div>
  );
}

function SalesCommissionPolicyPanel({ onAddAgent }: { onAddAgent: () => void }) {
  const options = useSalesAgentOptions().data;
  const overviewQ = useAgentCommissions({
    search: "",
    agentId: "all",
    status: "all",
    page: 1,
    pageSize: 10,
  });
  const overview = overviewQ.data;
  const s = overview?.summary;
  const days = overview?.validationDays ?? 7;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Commission Policy"
        description="How sales agents earn: the rate on each paid sale, the validation period, and how the money reaches them."
        actions={
          <Button size="sm" className="h-9" onClick={onAddAgent}>
            Add Representative
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Earned (all agents)"
          loading={overviewQ.loading}
          error={overviewQ.error}
          value={formatCurrency(s?.earned ?? 0, { compact: true })}
          icon={<Award className="size-4" />}
        />
        <StatCard
          label="Pending validation"
          loading={overviewQ.loading}
          error={overviewQ.error}
          value={formatCurrency(s?.onHold ?? 0, { compact: true })}
          icon={<Clock className="size-4" />}
        />
        <StatCard
          label="Available in wallets"
          loading={overviewQ.loading}
          error={overviewQ.error}
          value={formatCurrency(s?.payable ?? 0, { compact: true })}
          icon={<Wallet className="size-4" />}
        />
        <StatCard
          label="Reversed by refunds"
          loading={overviewQ.loading}
          error={overviewQ.error}
          value={formatCurrency(s?.reversed ?? 0, { compact: true })}
          icon={<TrendingUp className="size-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h3 className="font-bold text-foreground">Commission Rate</h3>
              <p className="text-xs text-muted-foreground">Per agent, snapshotted per sale</p>
            </div>
            <Badge variant="outline" className="text-xs font-bold text-primary">
              <Percent className="mr-1 size-3" />
              {options?.defaultRate ?? 5}% default
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Each paid order item earns the agent's rate on what the customer paid for it (tax
            excluded). Admins can set rates from {options?.minRate ?? 1}% to 10%; a Super Admin can
            go higher. A rate change only applies to sales recorded afterwards.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h3 className="font-bold text-foreground">Validation Period</h3>
              <p className="text-xs text-muted-foreground">After the order is paid in full</p>
            </div>
            <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 text-xs font-bold">
              {days} days
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Commission stays pending for {days} days in case of a refund. Partial refunds reduce it
            pro rata; a full refund or a cancelled order reverses it.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h3 className="font-bold text-foreground">Wallet & Payouts</h3>
              <p className="text-xs text-muted-foreground">Requested by the agent</p>
            </div>
            <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-xs font-bold">
              <Wallet className="mr-1 size-3" />
              Wallet
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Validated commission is credited to the agent's sales wallet. Agents request payouts
            (minimum applies) to their registered account; Finance approves, sends and marks them
            paid in Payouts.
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        Sales commission is separate from affiliate commission: an order can carry both, and each is
        calculated on its own.
      </div>
    </div>
  );
}
