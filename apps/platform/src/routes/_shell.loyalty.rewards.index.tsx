import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  Gift,
  Loader2,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Rocket,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataTable, type Column } from "@/components/common/DataTable";
import { StatCard } from "@/components/common/StatCard";
import { ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RewardIcon, RewardStatusBadge, TierBadge } from "@/components/admin/loyalty/LoyaltyBits";
import { CATEGORY_LABEL } from "@/components/admin/loyalty/loyaltyMeta";
import { useRewardActions } from "@/components/admin/loyalty/useRewardActions";
import { ApiError, errorMessage } from "@/api/client";
import {
  REWARD_CATEGORIES,
  TIER_NAMES,
  type RewardCategory,
  type RewardInput,
  type RewardRow,
  type RewardStatus,
  type TierName,
} from "@/api/loyalty";
import {
  useLoyaltyMutations,
  useLoyaltyOptions,
  useLoyaltyRewards,
  useRewardSettings,
} from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";

export const Route = createFileRoute("/_shell/loyalty/rewards/")({
  head: () => ({
    meta: [
      { title: "Rewards Catalogue — TST Partner Platform" },
      { name: "description", content: "The rewards students spend their loyalty points on." },
    ],
  }),
  component: RewardsIndexPage,
});

function RewardsIndexPage() {
  const [tab, setTab] = useState("catalogue");
  const [status, setStatus] = useState<RewardStatus | "all">("all");
  const [editing, setEditing] = useState<RewardRow | "new" | null>(null);
  const list = useLoyaltyRewards({
    search: "",
    status,
    category: "all",
    sort: "points",
    dir: "asc",
  });
  const can = useLoyaltyOptions().data?.can;
  const actions = useRewardActions();
  const st = list.data?.stats;
  const items = list.data?.items ?? [];

  const columns: Column<RewardRow>[] = [
    {
      key: "reward",
      header: "Reward",
      sortValue: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-3">
          <RewardIcon category={r.category} />
          <div className="min-w-0">
            <p className="max-w-[280px] truncate text-sm font-semibold">{r.name}</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-mono">{r.id}</span> · {CATEGORY_LABEL[r.category]} ·{" "}
              {r.fulfilment === "physical" ? "Delivered" : "Digital"}
              {r.minTier !== "Bronze" ? <TierBadge tier={r.minTier} /> : null}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "points",
      header: "Point Cost",
      align: "right",
      sortValue: (r) => r.pointsRequired,
      render: (r) => (
        <span className="tabular font-semibold">
          {formatNumber(r.pointsRequired)} pts
          {r.valuePkr ? (
            <span className="block text-[11px] font-normal text-muted-foreground">
              worth PKR {formatNumber(r.valuePkr)}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: "stock",
      header: "Inventory Stock",
      render: (r) => (
        <span className="text-xs">
          {r.stockLeft === null
            ? "Unlimited"
            : r.stockLeft === 0
              ? "Out of stock"
              : `${r.stockLeft} of ${r.stock} left`}
        </span>
      ),
    },
    {
      key: "redemptions",
      header: "Redemptions",
      align: "right",
      sortValue: (r) => r.redemptions,
      render: (r) => (
        <span className="tabular">
          {formatNumber(r.redemptions)}
          {r.pending ? (
            <span className="block text-[11px] text-muted-foreground">{r.pending} pending</span>
          ) : null}
        </span>
      ),
    },
    { key: "status", header: "Status", render: (r) => <RewardStatusBadge status={r.status} /> },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) =>
        can?.edit || can?.delete ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Actions for ${r.name}`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {can?.edit && r.status !== "archived" ? (
                <DropdownMenuItem onSelect={() => setEditing(r)} className="gap-2 text-xs">
                  <Pencil className="size-3.5" />
                  Edit
                </DropdownMenuItem>
              ) : null}
              {can?.edit && r.status === "draft" ? (
                <DropdownMenuItem
                  onSelect={() => actions.run("publish", r)}
                  className="gap-2 text-xs"
                >
                  <Rocket className="size-3.5" />
                  Publish
                </DropdownMenuItem>
              ) : null}
              {can?.edit && r.status === "archived" ? (
                <DropdownMenuItem
                  onSelect={() => actions.run("restore", r)}
                  className="gap-2 text-xs"
                >
                  <ArchiveRestore className="size-3.5" />
                  Restore
                </DropdownMenuItem>
              ) : can?.edit ? (
                <DropdownMenuItem
                  onSelect={() => actions.run("archive", r)}
                  className="gap-2 text-xs text-rose-600"
                >
                  <Archive className="size-3.5" />
                  Archive
                </DropdownMenuItem>
              ) : null}
              {can?.delete && r.status === "draft" && r.redemptions === 0 && r.pending === 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => actions.run("delete", r)}
                    className="gap-2 text-xs text-rose-600"
                  >
                    <Trash2 className="size-3.5" />
                    Delete draft
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Rewards Catalogue"
        description="Rewards students can redeem with their loyalty points."
        actions={
          can?.create ? (
            <Button size="sm" className="gap-1.5" onClick={() => setEditing("new")}>
              <Plus className="size-3.5" />
              Create Reward
            </Button>
          ) : undefined
        }
      />
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="catalogue">Catalogue</TabsTrigger>
          <TabsTrigger value="rules">Reward Rules</TabsTrigger>
        </TabsList>
        <TabsContent value="catalogue" className="space-y-6">
          <section
            aria-label="Catalogue summary"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <StatCard
              label="Active Rewards"
              value={formatNumber(st?.active ?? 0)}
              change={`${formatNumber(st?.draft ?? 0)} drafts · ${formatNumber(st?.archived ?? 0)} archived`}
              icon={<Gift className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Total Redemptions"
              value={formatNumber(st?.redemptions ?? 0)}
              icon={<Rocket className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Points Redeemed"
              value={formatNumber(st?.pointsRedeemed ?? 0)}
              icon={<Gift className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <StatCard
              label="Stock Depleted"
              value={formatNumber(items.filter((r) => r.stockLeft === 0).length)}
              icon={<Package className="size-4" />}
              loading={list.loading}
            />
          </section>
          <DataTable
            columns={columns}
            rows={items}
            getRowId={(r) => r.id}
            loading={list.loading}
            error={list.error && !list.data}
            onRetry={list.refetch}
            searchPlaceholder="Search rewards…"
            searchIn={(r) => `${r.id} ${r.name} ${r.description}`}
            filters={
              <Select
                value={status}
                onValueChange={(v) => v && setStatus(v as RewardStatus | "all")}
              >
                <SelectTrigger className="h-8 w-36 text-xs" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>
            }
            emptyTitle="No rewards configured"
            emptyDescription="Create a reward for students to spend their points on."
          />
        </TabsContent>
        <TabsContent value="rules">
          <RewardRulesPanel canEdit={can?.edit ?? false} />
        </TabsContent>
      </Tabs>
      <RewardDialog reward={editing} onClose={() => setEditing(null)} />
      {actions.dialogs}
    </PageContainer>
  );
}

type Draft = {
  name: string;
  description: string;
  category: RewardCategory;
  fulfilment: "digital" | "physical";
  points: string;
  value: string;
  stock: string;
  minTier: TierName;
  limit: string;
  status: "active" | "draft";
};
const blank: Draft = {
  name: "",
  description: "",
  category: "discount",
  fulfilment: "digital",
  points: "",
  value: "",
  stock: "",
  minTier: "Bronze",
  limit: "",
  status: "draft",
};
const opt = (s: string) => (s.trim() === "" ? null : Number(s));

function RewardDialog({
  reward,
  onClose,
}: {
  reward: RewardRow | "new" | null;
  onClose: () => void;
}) {
  const m = useLoyaltyMutations();
  const [draft, setDraft] = useState<Draft>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const key = reward === null ? null : reward === "new" ? "new" : reward.id;
  if (key !== openedFor) {
    setOpenedFor(key);
    setErrors({});
    setDraft(
      reward && reward !== "new"
        ? {
            name: reward.name,
            description: reward.description,
            category: reward.category,
            fulfilment: reward.fulfilment,
            points: String(reward.pointsRequired),
            value: reward.valuePkr === null ? "" : String(reward.valuePkr),
            stock: reward.stock === null ? "" : String(reward.stock),
            minTier: reward.minTier,
            limit: reward.limitPerMember === null ? "" : String(reward.limitPerMember),
            status: reward.status === "active" ? "active" : "draft",
          }
        : blank,
    );
  }
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  async function save() {
    const input: RewardInput = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      category: draft.category,
      fulfilment: draft.fulfilment,
      pointsRequired: Number(draft.points),
      valuePkr: opt(draft.value),
      stock: opt(draft.stock),
      minTier: draft.minTier,
      limitPerMember: opt(draft.limit),
      status: draft.status,
    };
    setBusy(true);
    try {
      if (reward && reward !== "new") await m.updateReward(reward.id, input);
      else await m.createReward(input);
      toast.success(`Reward “${input.name}” saved.`);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.errors).length) setErrors(e.errors);
      else toast.error(errorMessage(e, "Couldn't save the reward."));
    } finally {
      setBusy(false);
    }
  }
  const field = (id: keyof Draft, label: string, input: ReactNode, errKey?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`sa-rw-${id}`}>{label}</Label>
      {input}
      {errors[errKey ?? id] ? (
        <p className="text-xs text-destructive" role="alert">
          {errors[errKey ?? id]}
        </p>
      ) : null}
    </div>
  );
  return (
    <Dialog open={reward !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{reward === "new" ? "Create loyalty reward" : "Edit reward"}</DialogTitle>
          <DialogDescription>
            Members see active rewards in their portal; drafts stay hidden.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            {field(
              "name",
              "Reward name",
              <Input
                id="sa-rw-name"
                value={draft.name}
                maxLength={120}
                onChange={(e) => set("name", e.target.value)}
              />,
            )}
          </div>
          <div className="sm:col-span-2">
            {field(
              "description",
              "Description",
              <Textarea
                id="sa-rw-description"
                rows={2}
                maxLength={255}
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
              />,
            )}
          </div>
          {field(
            "category",
            "Category",
            <Select
              value={draft.category}
              onValueChange={(v) => v && set("category", v as RewardCategory)}
            >
              <SelectTrigger id="sa-rw-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REWARD_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>,
          )}
          {field(
            "fulfilment",
            "Fulfilment",
            <Select
              value={draft.fulfilment}
              onValueChange={(v) => v && set("fulfilment", v as "digital" | "physical")}
            >
              <SelectTrigger id="sa-rw-fulfilment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="digital">Digital (code)</SelectItem>
                <SelectItem value="physical">Delivered</SelectItem>
              </SelectContent>
            </Select>,
          )}
          {field(
            "points",
            "Points required",
            <Input
              id="sa-rw-points"
              inputMode="numeric"
              value={draft.points}
              onChange={(e) => set("points", e.target.value)}
            />,
            "pointsRequired",
          )}
          {field(
            "value",
            "Value in PKR (optional)",
            <Input
              id="sa-rw-value"
              inputMode="numeric"
              value={draft.value}
              onChange={(e) => set("value", e.target.value)}
            />,
            "valuePkr",
          )}
          {field(
            "stock",
            "Stock (empty = unlimited)",
            <Input
              id="sa-rw-stock"
              inputMode="numeric"
              value={draft.stock}
              onChange={(e) => set("stock", e.target.value)}
            />,
          )}
          {field(
            "limit",
            "Limit per member (optional)",
            <Input
              id="sa-rw-limit"
              inputMode="numeric"
              value={draft.limit}
              onChange={(e) => set("limit", e.target.value)}
            />,
            "limitPerMember",
          )}
          {field(
            "minTier",
            "Minimum tier",
            <Select value={draft.minTier} onValueChange={(v) => v && set("minTier", v as TierName)}>
              <SelectTrigger id="sa-rw-minTier">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIER_NAMES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>,
          )}
          <div className="flex items-center justify-between rounded-lg border p-3">
            <Label htmlFor="sa-rw-status">Active now</Label>
            <Switch
              id="sa-rw-status"
              checked={draft.status === "active"}
              onCheckedChange={(v) => set("status", v ? "active" : "draft")}
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Save reward
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RewardRulesPanel({ canEdit }: { canEdit: boolean }) {
  const q = useRewardSettings();
  const { saveRewardSettings } = useLoyaltyMutations();
  const s = q.data?.settings;
  const [form, setForm] = useState<{
    minBalance: string;
    autoApproveUpTo: string;
    maxPerMonth: string;
    physical: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const f =
    form ??
    (s
      ? {
          minBalance: String(s.minBalance),
          autoApproveUpTo: String(s.autoApproveUpTo),
          maxPerMonth: String(s.maxPerMonth),
          physical: s.physicalNeedsApproval,
        }
      : null);
  if (q.error && !q.data) return <ErrorState onRetry={q.refetch} />;
  if (!f || !q.data)
    return <div className="h-40 animate-pulse rounded-lg bg-muted" aria-busy="true" />;
  async function save() {
    if (!f) return;
    setBusy(true);
    try {
      await saveRewardSettings({
        minBalance: Number(f.minBalance),
        autoApproveUpTo: Number(f.autoApproveUpTo),
        maxPerMonth: Number(f.maxPerMonth),
        physicalNeedsApproval: f.physical,
      });
      setForm(null);
      toast.success("Reward rules saved.");
    } catch (e) {
      toast.error(
        e instanceof ApiError && e.firstField
          ? e.firstField[1]
          : errorMessage(e, "Couldn't save the rules."),
      );
    } finally {
      setBusy(false);
    }
  }
  const num = (
    k: "minBalance" | "autoApproveUpTo" | "maxPerMonth",
    label: string,
    hint: string,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`sa-set-${k}`}>{label}</Label>
      <Input
        id={`sa-set-${k}`}
        inputMode="numeric"
        disabled={!canEdit}
        value={f[k]}
        onChange={(e) => setForm({ ...f, [k]: e.target.value })}
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
  return (
    <div className="space-y-6">
      <section aria-label="Programme" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {q.data.locked.map((l) => (
          <StatCard key={l.label} label={l.label} value={l.value} change={l.description} />
        ))}
      </section>
      <div className="rounded-lg border bg-card p-5">
        <h2 className="text-sm font-semibold">Redemption policies</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {num("minBalance", "Minimum balance to redeem", "0–1,000 points")}
          {num("maxPerMonth", "Redemptions per member per month", "1–10")}
          {num(
            "autoApproveUpTo",
            "Auto-approve digital rewards up to",
            "0–2,000 points; 0 = review all",
          )}
        </div>
        <div className="mt-4 flex items-center justify-between rounded-lg border p-3">
          <div>
            <Label htmlFor="sa-set-physical">Review delivered rewards</Label>
            <p className="text-xs text-muted-foreground">Rewards we ship go to Pending first.</p>
          </div>
          <Switch
            id="sa-set-physical"
            disabled={!canEdit}
            checked={f.physical}
            onCheckedChange={(v) => setForm({ ...f, physical: v })}
          />
        </div>
        {canEdit ? (
          <Button
            className="mt-4 gap-1.5"
            size="sm"
            onClick={() => void save()}
            disabled={busy || form === null}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Save rules
          </Button>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {q.data.tiers.map((t) => (
          <div key={t.name} className="rounded-lg border bg-card p-4">
            <TierBadge tier={t.name} />
            <p className="tabular mt-2 font-semibold">
              {t.at ? `${formatNumber(t.at)}+ pts` : "From 0 pts"}
            </p>
            <p className="text-xs text-muted-foreground">{formatNumber(t.members)} members</p>
          </div>
        ))}
      </div>
    </div>
  );
}
