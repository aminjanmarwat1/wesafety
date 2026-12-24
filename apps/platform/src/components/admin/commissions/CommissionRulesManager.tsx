import { useEffect, useState } from "react";
import {
  CalendarClock,
  FlaskConical,
  Info,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Scale,
  Search,
  Trash2,
  X,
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import type { ApiCommissionRule, RuleList, RuleState } from "@/api/commission-rules";
import { apiErrorMessage } from "@/hooks/useAffiliates";
import { useCommissionMutations, useCommissionRules, useRulePreview } from "@/hooks/useCommissions";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MiniStat, ToneBadge } from "../affiliates/AffiliateBits";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatDay } from "../students/studentMeta";
import { RuleDialog } from "./RuleDialog";
import { RULE_STATE_META } from "./commissionMeta";

/** Which rule a sale made today would use — straight from the server's resolver. */
export function RuleTester({ data }: { data: RuleList | undefined }) {
  const affiliates = data?.options.affiliates.filter((a) => a.status === "active") ?? [];
  const courses = data?.options.courses ?? [];
  const [affiliate, setAffiliate] = useState("");
  const [course, setCourse] = useState<number | null>(null);
  const aff =
    affiliate && affiliates.some((a) => a.id === affiliate) ? affiliate : (affiliates[0]?.id ?? "");
  const crs = course ?? courses[0]?.id ?? null;
  const test = useRulePreview(aff && crs ? { affiliate: aff, course: crs } : null);
  return (
    <DataCard title="Rule tester" description="Which rule a sale made today would use">
      <div className="space-y-3">
        <Select value={aff} onValueChange={(v) => v && setAffiliate(v)}>
          <SelectTrigger className="h-10" aria-label="Tester affiliate">
            <SelectValue placeholder="Affiliate" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {affiliates.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={crs === null ? "" : String(crs)}
          onValueChange={(v) => v && setCourse(Number(v))}
        >
          <SelectTrigger className="h-10" aria-label="Tester course">
            <SelectValue placeholder="Course" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {courses.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {test.data ? (
          <div
            className={cn("space-y-2 transition-opacity", test.refreshing && "opacity-60")}
            aria-live="polite"
            data-testid="rule-tester-result"
          >
            {test.data.winner ? (
              <div className="rounded-lg border border-primary/30 bg-primary-soft/50 p-3">
                <p className="text-xs text-muted-foreground">
                  Winning rule · {test.data.winner.sourceLabel}
                </p>
                <p className="font-medium">{test.data.winner.name}</p>
                <p className="mt-1 text-sm">
                  {test.data.winner.summary} of {formatCurrency(test.data.base)} ={" "}
                  <span className="font-semibold text-primary">
                    {formatCurrency(test.data.winner.amount)}
                  </span>
                </p>
              </div>
            ) : (
              <p
                className="rounded-lg border border-destructive/30 bg-destructive-soft p-3 text-sm text-destructive"
                role="alert"
              >
                {test.data.conflict?.message} No commission would be created until this is fixed.
              </p>
            )}
            {test.data.candidates.length > 1 ? (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {test.data.candidates.slice(test.data.winner ? 1 : 0).map((c) => (
                  <li key={`${c.source}-${c.id ?? c.name}`} className="flex justify-between gap-2">
                    <span className="truncate">
                      {c.name} <span className="opacity-70">· {c.sourceLabel}</span>
                    </span>
                    <span className="tabular shrink-0">{formatCurrency(c.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : test.error ? (
          <p className="text-sm text-muted-foreground">Couldn't work out a preview.</p>
        ) : (
          <LoadingState rows={2} />
        )}
      </div>
    </DataCard>
  );
}

/** Custom rules (real API) plus the read-only base rates — used by Admin and Super Admin pages. */
export function CommissionRulesManager() {
  const [state, setState] = useState<RuleState | "all">("all");
  const [search, setSearch] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchDraft.trim()), 300);
    return () => clearTimeout(t);
  }, [searchDraft]);
  const rules = useCommissionRules({ search, state });
  const { setRuleActive, deleteRule } = useCommissionMutations();
  const [dialog, setDialog] = useState<{ editing: ApiCommissionRule | null } | null>(null);
  const [deleting, setDeleting] = useState<ApiCommissionRule | null>(null);
  const data = rules.data;
  const can = data?.can ?? { create: false, edit: false, delete: false };

  async function toggle(rule: ApiCommissionRule) {
    const active = rule.status !== "active";
    try {
      await setRuleActive(rule.id, active);
      toast.success(`${rule.id} is now ${active ? "active" : "inactive"}.`);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't update the rule."));
    }
  }

  if (rules.forbidden) {
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <EmptyState
          icon={<Scale className="size-5" />}
          title="No access to commission rules"
          description="Ask a Super Admin for the commission_rules.view permission."
        />
      </div>
    );
  }
  if (rules.error) {
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load rules"
          description="Check your connection and try again."
          onRetry={rules.refetch}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-4 lg:grid-cols-4">
          <MiniStat
            label="Custom rules"
            value={formatNumber(data?.stats.custom ?? 0)}
            icon={<Scale className="size-4" />}
          />
          <MiniStat
            label="Active"
            value={formatNumber(data?.stats.active ?? 0)}
            icon={<Power className="size-4" />}
          />
          <MiniStat
            label="Scheduled"
            value={formatNumber(data?.stats.scheduled ?? 0)}
            icon={<CalendarClock className="size-4" />}
          />
          <MiniStat
            label="Course base rates"
            value={formatNumber(data?.base.courses.length ?? 0)}
            icon={<Layers className="size-4" />}
          />
        </div>
        {can.create ? (
          <Button
            size="sm"
            className="h-9"
            onClick={() => setDialog({ editing: null })}
            disabled={!data}
          >
            <Plus className="size-4" />
            Create rule
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <div className="flex items-start gap-3 rounded-xl border border-info/20 bg-info-soft px-4 py-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-info" />
            <p className="text-foreground">
              <span className="font-medium">How a rule is picked:</span> the most specific active
              custom rule wins (affiliate › course › category › partner type › everyone), then the
              higher priority — two equal matches are a configuration error and no commission is
              created until it's fixed. Without a custom rule: the affiliate's own rate, then the
              course rate, then the programme default ({data?.base.defaultRate ?? 10}%).
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search rule, affiliate, course or category…"
                aria-label="Search rules"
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
            <Select value={state} onValueChange={(v) => v && setState(v as RuleState | "all")}>
              <SelectTrigger className="h-9 text-xs lg:w-[150px]" aria-label="Rule status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="scheduled">Scheduled</SelectItem>
                <SelectItem value="expired">Ended</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div
            className={cn(
              "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
              rules.refreshing && "opacity-60",
            )}
          >
            {rules.loading ? (
              <LoadingState rows={6} />
            ) : !data || data.items.length === 0 ? (
              <EmptyState
                icon={<Scale className="size-5" />}
                title={search || state !== "all" ? "No rules match" : "No custom rules yet"}
                description="Base rates below still apply."
              />
            ) : (
              <div className="relative overflow-x-auto scrollbar-slim">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                      <th scope="col" className="px-5 py-3 text-left font-semibold">
                        Rule
                      </th>
                      <th scope="col" className="px-3 py-3 text-left font-semibold">
                        Applies to
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Commission
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Priority
                      </th>
                      <th scope="col" className="px-3 py-3 text-left font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Used
                      </th>
                      <th scope="col" className="w-12 px-3 py-3">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr
                        key={r.id}
                        className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                      >
                        <td className="px-5 py-3">
                          <div className="max-w-[220px]">
                            <p className="truncate font-medium" title={r.name}>
                              {r.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              <span className="font-mono">{r.id}</span>
                              {r.notes ? ` · ${r.notes}` : ""}
                            </p>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <p className="max-w-[220px] truncate" title={r.scope}>
                            {r.scope}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <p className="tabular whitespace-nowrap font-semibold">{r.summary}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {r.rateType === "percent" ? "percentage" : "fixed amount"}
                          </p>
                        </td>
                        <td className="tabular px-3 py-3 text-right">{r.priority}</td>
                        <td className="px-3 py-3">
                          <ToneBadge {...RULE_STATE_META[r.state]} />
                          <p className="mt-0.5 whitespace-nowrap text-[11px] text-muted-foreground">
                            {r.validFrom ? `from ${formatDay(r.validFrom)}` : ""}
                            {r.validTo ? ` to ${formatDay(r.validTo)}` : ""}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <p className="tabular">{formatNumber(r.usage.count)}</p>
                          <p className="tabular whitespace-nowrap text-[11px] text-muted-foreground">
                            {formatCurrency(r.usage.amount, { compact: true })}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right">
                          {can.edit || can.delete ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8"
                                  aria-label={`Actions for ${r.id}`}
                                >
                                  <MoreHorizontal className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                {can.edit ? (
                                  <>
                                    <DropdownMenuItem onSelect={() => setDialog({ editing: r })}>
                                      <Pencil className="size-4" />
                                      Edit
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onSelect={() => void toggle(r)}>
                                      {r.status === "active" ? (
                                        <PowerOff className="size-4" />
                                      ) : (
                                        <Power className="size-4" />
                                      )}
                                      {r.status === "active" ? "Make inactive" : "Activate"}
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                                {can.delete ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onSelect={() => setDeleting(r)}
                                      className="text-destructive focus:text-destructive"
                                    >
                                      <Trash2 className="size-4" />
                                      Delete
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <DataCard
            title="Base rates"
            description="Used when no custom rule matches — edited where they live"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Affiliate rates (affiliate profile)
                </p>
                {data?.base.affiliates.length ? (
                  <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                    {data.base.affiliates.map((a) => (
                      <li key={a.id} className="flex justify-between gap-2 px-3 py-1.5">
                        <span className="truncate">{a.name}</span>
                        <span className="tabular font-medium">{a.rate}%</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No affiliate has its own rate.</p>
                )}
              </div>
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Course rates (course settings, Super Admin)
                </p>
                <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm scrollbar-slim">
                  {(data?.base.courses ?? []).map((c) => (
                    <li key={c.id} className="flex justify-between gap-2 px-3 py-1.5">
                      <span className="truncate">{c.title}</span>
                      <span className="tabular font-medium">
                        {c.rate === null ? "—" : `${c.rate}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </DataCard>
        </div>

        <div className="min-w-0 space-y-4">
          <RuleTester data={data} />
          <DataCard title="Limits">
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex gap-2">
                <FlaskConical className="mt-0.5 size-4 shrink-0 text-primary" />
                {data?.limits.superAdmin
                  ? "Super Admins can set any rate."
                  : `You can set percentages up to ${data?.limits.maxPercent ?? 15}% and fixed amounts up to ${formatCurrency(data?.limits.maxFixed ?? 50000)}.`}
              </li>
              <li className="flex gap-2">
                <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" />
                Rules start today or later — commissions already earned keep their rule and rate.
              </li>
              <li className="flex gap-2">
                <Layers className="mt-0.5 size-4 shrink-0 text-primary" />A rule that has set
                commissions can only be made inactive, not deleted.
              </li>
            </ul>
          </DataCard>
        </div>
      </div>

      <RuleDialog
        open={dialog !== null}
        editing={dialog?.editing ?? null}
        data={data}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={`Delete ${deleting?.id}?`}
        description={`“${deleting?.name}” will be removed. Rules that already set commissions can't be deleted — make them inactive instead.`}
        confirmLabel="Delete rule"
        onConfirm={async () => {
          const rule = deleting!;
          try {
            await deleteRule(rule.id);
          } catch (error) {
            toast.error(apiErrorMessage(error, "Couldn't delete the rule."));
            throw error;
          }
          toast.success(`${rule.id} deleted.`);
        }}
      />
    </div>
  );
}
