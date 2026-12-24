import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Gift,
  Loader2,
  Package,
  Rocket,
  Save,
  SearchX,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { ApiError } from "@/api/client";
import { useLoyaltyMutations, useLoyaltyOptions, useLoyaltyReward } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  REWARD_CATEGORIES,
  TIER_NAMES,
  type RewardCategory,
  type RedemptionRow,
  type RewardInput,
  type RewardRow,
  type TierName,
} from "@/api/loyalty";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { ChoiceChips, FormField, FormSection } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { formatDay } from "../students/studentMeta";
import {
  MemberLink,
  RedemptionStatusBadge,
  RewardIcon,
  RewardStatusBadge,
  TierBadge,
} from "./LoyaltyBits";
import { CATEGORY_LABEL } from "./loyaltyMeta";
import { useRewardActions } from "./useRewardActions";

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
type Errors = Partial<
  Record<
    "name" | "description" | "pointsRequired" | "valuePkr" | "stock" | "limitPerMember",
    string | undefined
  >
>;

const FIELD_ORDER: (keyof Errors)[] = [
  "name",
  "description",
  "pointsRequired",
  "valuePkr",
  "stock",
  "limitPerMember",
];
const FIELD_ID: Record<keyof Errors, string> = {
  name: "rw-name",
  description: "rw-description",
  pointsRequired: "rw-points",
  valuePkr: "rw-value",
  stock: "rw-stock",
  limitPerMember: "rw-limit",
};

const emptyDraft: Draft = {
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

const toDraft = (r: RewardRow): Draft => ({
  name: r.name,
  description: r.description,
  category: r.category,
  fulfilment: r.fulfilment,
  points: String(r.pointsRequired),
  value: r.valuePkr === null ? "" : String(r.valuePkr),
  stock: r.stock === null ? "" : String(r.stock),
  minTier: r.minTier,
  limit: r.limitPerMember === null ? "" : String(r.limitPerMember),
  status: r.status === "active" ? "active" : "draft",
});

const optionalInt = (s: string) => (s.trim() === "" ? null : Number(s.replace(/,/g, "")));

function RewardForm({ reward }: { reward: (RewardRow & { recent: RedemptionRow[] }) | null }) {
  const navigate = useNavigate();
  const m = useLoyaltyMutations();
  const actions = useRewardActions({ afterDelete: "list" });
  const options = useLoyaltyOptions().data;
  const can = options?.can;
  const rewardLimit = options?.limits.rewardPoints ?? null;
  const [draft, setDraft] = useState<Draft>(() => (reward ? toDraft(reward) : emptyDraft));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const readOnly = reward?.status === "archived" || !(reward ? can?.edit : can?.create);
  const set = <K extends keyof Draft>(k: K, v: Draft[K], err?: keyof Errors) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (err) setErrors((e) => (e[err] ? { ...e, [err]: undefined } : e));
  };

  function localErrors(): Errors {
    const e: Errors = {};
    const points = Number(draft.points.replace(/,/g, ""));
    if (draft.name.trim().length < 3) e.name = "Give the reward a name (at least 3 characters).";
    if (draft.description.trim().length < 10)
      e.description = "Describe the reward in a sentence (at least 10 characters).";
    if (!draft.points.trim() || !Number.isInteger(points) || points < 50)
      e.pointsRequired = "Enter a whole number of points (at least 50).";
    else if (rewardLimit !== null && points > rewardLimit)
      e.pointsRequired = `Rewards over ${formatNumber(rewardLimit)} points need a Super Admin.`;
    const value = optionalInt(draft.value);
    if (value !== null && (!Number.isInteger(value) || value < 1 || value > 100_000))
      e.valuePkr = "Enter a value between PKR 1 and PKR 100,000, or leave it empty.";
    const stock = optionalInt(draft.stock);
    if (stock !== null && (!Number.isInteger(stock) || stock < 1))
      e.stock = "Enter a whole number, or leave it empty for unlimited.";
    const limit = optionalInt(draft.limit);
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 10))
      e.limitPerMember = "Enter 1–10, or leave it empty for no limit.";
    return e;
  }

  async function save() {
    const found = localErrors();
    setErrors(found);
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) return focusById(FIELD_ID[first]);
    const input: RewardInput = {
      name: draft.name,
      description: draft.description,
      category: draft.category,
      fulfilment: draft.fulfilment,
      pointsRequired: Number(draft.points.replace(/,/g, "")),
      valuePkr: optionalInt(draft.value),
      stock: optionalInt(draft.stock),
      minTier: draft.minTier,
      limitPerMember: optionalInt(draft.limit),
      status: draft.status,
    };
    setBusy(true);
    try {
      if (reward) {
        await m.updateReward(reward.id, {
          ...input,
          status: reward.status === "active" ? "active" : input.status,
        });
        toast.success(`“${input.name.trim()}” saved.`);
      } else {
        const created = await m.createReward(input);
        toast.success(
          created.status === "active"
            ? `“${created.name}” is live in the catalogue.`
            : `“${created.name}” saved as a draft.`,
        );
        void navigate({ to: "/admin/loyalty/rewards/$id", params: { id: created.id } });
      }
    } catch (error) {
      const first = error instanceof ApiError ? error.firstField : null;
      if (first) {
        const f = first[0] as keyof Errors;
        setErrors({ [f]: first[1] });
        focusById(FIELD_ID[f] ?? "rw-name");
      } else toast.error(error instanceof Error ? error.message : "Couldn't save the reward.");
    } finally {
      setBusy(false);
    }
  }

  const points = Number(draft.points.replace(/,/g, "")) || 0;
  const recent = reward?.recent ?? [];

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
      <div className="min-w-0 space-y-5 xl:col-span-2">
        {reward?.status === "archived" ? (
          <p className="rounded-xl border border-border bg-surface/60 p-4 text-sm">
            This reward is archived and hidden from members. Restore it to make changes.
          </p>
        ) : readOnly ? (
          <p className="rounded-xl border border-border bg-surface/60 p-4 text-sm">
            You can view this reward. Changing the catalogue needs the Loyalty edit permission.
          </p>
        ) : null}
        <fieldset disabled={readOnly || busy} className="space-y-5">
          <FormSection
            id="rw-basics"
            icon={<Gift className="size-4" />}
            title="Reward"
            description="What members see in the catalogue."
          >
            <FormField
              id="rw-name"
              label="Name"
              required
              error={errors.name}
              className="sm:col-span-2"
            >
              <Input
                {...inputA11y("rw-name", errors.name)}
                value={draft.name}
                maxLength={60}
                onChange={(e) => set("name", e.target.value, "name")}
                placeholder="e.g. PKR 2,000 course voucher"
              />
            </FormField>
            <FormField
              id="rw-description"
              label="Description"
              required
              error={errors.description}
              className="sm:col-span-2"
            >
              <Textarea
                id="rw-description"
                rows={3}
                maxLength={200}
                value={draft.description}
                aria-invalid={Boolean(errors.description)}
                className={cn(errors.description && "border-destructive")}
                onChange={(e) => set("description", e.target.value, "description")}
              />
            </FormField>
            <FormField id="rw-category" label="Category" required error={undefined}>
              <Select
                value={draft.category}
                onValueChange={(v) => set("category", v as RewardCategory)}
              >
                <SelectTrigger id="rw-category" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REWARD_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <ChoiceChips<"digital" | "physical">
              id="rw-fulfilment"
              label="How it's delivered"
              value={draft.fulfilment}
              onChange={(v) => set("fulfilment", v)}
              options={[
                {
                  value: "digital",
                  label: "Digital",
                  description: "Code or access, issued instantly",
                },
                { value: "physical", label: "Delivered", description: "Shipped to the member" },
              ]}
            />
          </FormSection>

          <FormSection
            id="rw-pricing"
            icon={<Package className="size-4" />}
            title="Points and availability"
            description="What it costs and who can redeem it."
          >
            <FormField
              id="rw-points"
              label="Points required"
              required
              error={errors.pointsRequired}
              hint={
                rewardLimit !== null
                  ? `50–${formatNumber(rewardLimit)} points`
                  : "At least 50 points"
              }
            >
              <Input
                {...inputA11y("rw-points", errors.pointsRequired)}
                inputMode="numeric"
                value={draft.points}
                onChange={(e) => set("points", e.target.value, "pointsRequired")}
                placeholder="500"
              />
            </FormField>
            <FormField
              id="rw-value"
              label="Value in PKR (optional)"
              error={errors.valuePkr}
              hint="For discounts and vouchers"
            >
              <Input
                {...inputA11y("rw-value", errors.valuePkr)}
                inputMode="numeric"
                value={draft.value}
                onChange={(e) => set("value", e.target.value, "valuePkr")}
                placeholder="2000"
              />
            </FormField>
            <FormField
              id="rw-stock"
              label="Stock (optional)"
              error={errors.stock}
              hint={
                reward
                  ? `${reward.redemptions} redeemed so far · empty = unlimited`
                  : "Empty = unlimited"
              }
            >
              <Input
                {...inputA11y("rw-stock", errors.stock)}
                inputMode="numeric"
                value={draft.stock}
                onChange={(e) => set("stock", e.target.value, "stock")}
              />
            </FormField>
            <FormField
              id="rw-limit"
              label="Limit per member (optional)"
              error={errors.limitPerMember}
              hint="Empty = no limit"
            >
              <Input
                {...inputA11y("rw-limit", errors.limitPerMember)}
                inputMode="numeric"
                value={draft.limit}
                onChange={(e) => set("limit", e.target.value, "limitPerMember")}
              />
            </FormField>
            <div className="sm:col-span-2">
              <ChoiceChips<TierName>
                id="rw-tier"
                label="Minimum tier"
                value={draft.minTier}
                onChange={(v) => set("minTier", v)}
                options={TIER_NAMES.map((t) => ({ value: t, label: t }))}
              />
            </div>
            {!reward || reward.status === "draft" ? (
              <div className="sm:col-span-2">
                <ChoiceChips<"active" | "draft">
                  id="rw-status"
                  label="Status"
                  value={draft.status}
                  onChange={(v) => set("status", v)}
                  options={[
                    { value: "draft", label: "Draft", description: "Hidden until you publish it" },
                    { value: "active", label: "Active", description: "Members can redeem it now" },
                  ]}
                />
              </div>
            ) : null}
          </FormSection>
        </fieldset>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button asChild variant="outline">
            <Link to="/admin/loyalty/rewards">Cancel</Link>
          </Button>
          {!readOnly ? (
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {reward
                ? "Save changes"
                : draft.status === "active"
                  ? "Create and publish"
                  : "Save draft"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="min-w-0 space-y-4">
        <DataCard title="Preview" description="How members see it">
          <div className="rounded-xl border border-border bg-surface/40 p-4">
            <div className="flex items-start gap-3">
              <RewardIcon category={draft.category} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{draft.name.trim() || "Reward name"}</p>
                <p className="text-xs text-muted-foreground">
                  {CATEGORY_LABEL[draft.category]} ·{" "}
                  {draft.fulfilment === "physical" ? "Delivered" : "Digital"}
                </p>
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {draft.description.trim() || "A short description of the reward."}
            </p>
            <div className="mt-4 flex items-center justify-between">
              <span className="tabular text-lg font-semibold text-primary">
                {formatNumber(points)} pts
              </span>
              {draft.minTier !== "Bronze" ? <TierBadge tier={draft.minTier} /> : null}
            </div>
          </div>
        </DataCard>

        {reward ? (
          <>
            <DataCard title="Status" actions={<RewardStatusBadge status={reward.status} />}>
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Redemptions</dt>
                  <dd className="tabular font-medium">{reward.redemptions}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Pending</dt>
                  <dd className="tabular font-medium">{reward.pending}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Points redeemed</dt>
                  <dd className="tabular font-medium">{formatNumber(reward.pointsRedeemed)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Stock left</dt>
                  <dd className="tabular font-medium">
                    {reward.stockLeft === null ? "Unlimited" : reward.stockLeft}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Created</dt>
                  <dd className="font-medium">
                    {formatDay(reward.createdAt)} · {reward.createdBy}
                  </dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {!can?.edit ? null : reward.status === "draft" ? (
                  <Button size="sm" onClick={() => actions.run("publish", reward)}>
                    <Rocket className="size-4" />
                    Publish
                  </Button>
                ) : null}
                {!can?.edit ? null : reward.status === "archived" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => actions.run("restore", reward)}
                  >
                    <ArchiveRestore className="size-4" />
                    Restore
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={() => actions.run("archive", reward)}
                  >
                    <Archive className="size-4" />
                    Archive
                  </Button>
                )}
                {can?.delete && reward.status === "draft" && reward.redemptions === 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => actions.run("delete", reward)}
                  >
                    <Trash2 className="size-4" />
                    Delete
                  </Button>
                ) : null}
              </div>
            </DataCard>
            <DataCard
              title="Recent redemptions"
              padded={false}
              actions={
                <Button asChild variant="ghost" size="sm" className="h-8">
                  <Link to="/admin/loyalty/redemptions" search={{ reward: reward.id }}>
                    View all
                  </Link>
                </Button>
              }
            >
              {recent.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted-foreground">Not redeemed yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {recent.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                      <span className="min-w-0">
                        <MemberLink
                          id={x.user.id}
                          name={x.user.name}
                          className="block text-sm font-medium"
                        />
                        <Link
                          to="/admin/loyalty/redemptions"
                          search={{ rdm: x.id }}
                          className="font-mono text-xs text-muted-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
                        >
                          {x.id} · {formatDay(x.requestedAt)}
                        </Link>
                      </span>
                      <RedemptionStatusBadge status={x.status} />
                    </li>
                  ))}
                </ul>
              )}
            </DataCard>
          </>
        ) : (
          <p className="flex items-start gap-2 px-1 text-xs text-muted-foreground">
            <Settings2 className="mt-0.5 size-3.5 shrink-0" />
            Approval and redemption limits are set in Reward rules.
          </p>
        )}
      </div>
      {actions.dialogs}
    </div>
  );
}

export function RewardFormPage({ id }: { id: string | null }) {
  const q = useLoyaltyReward(id);
  useBreadcrumbLabel(id ?? "new", id ? q.data?.name : "Create reward");
  const title = id ? (q.data ? q.data.name : "Reward") : "Create reward";
  return (
    <PageContainer>
      <PageHeader
        title={title}
        description={
          id ? "Edit the reward and see how it's being redeemed." : "Add a reward to the catalogue."
        }
        actions={
          <Button asChild variant="outline" size="sm" className="h-9">
            <Link to="/admin/loyalty/rewards">
              <ArrowLeft className="size-4" />
              All rewards
            </Link>
          </Button>
        }
      />
      {!id ? (
        <RewardForm reward={null} />
      ) : q.loading ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3" aria-busy="true">
          <Skeleton className="h-[520px] rounded-xl xl:col-span-2" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState onRetry={q.refetch} />
        </div>
      ) : !q.data ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <EmptyState
            icon={<SearchX className="size-5" />}
            title="Reward not found"
            description={`There's no reward with ID ${id}.`}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/loyalty/rewards">Back to rewards</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <RewardForm key={`${q.data.id}-${q.data.updatedAt}-${q.data.status}`} reward={q.data} />
      )}
    </PageContainer>
  );
}
