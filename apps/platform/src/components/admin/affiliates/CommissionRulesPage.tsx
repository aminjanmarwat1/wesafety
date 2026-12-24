import { Link } from "@tanstack/react-router";
import { Calculator, Lock, Percent, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useCommissionOptions, useCommissionRules } from "@/hooks/useCommissions";
import { formatCurrency } from "@/lib/format";
import { RuleTester } from "../commissions/CommissionRulesManager";

/** How affiliate commission is decided — real rates from MySQL (read-only here). */
export function CommissionRulesPage() {
  const rules = useCommissionRules();
  const options = useCommissionOptions();
  const d = rules.data;
  const days = options.data?.validationDays ?? 14;

  return (
    <PageContainer>
      <PageHeader
        title="Commission rules"
        description="How affiliate commission is calculated and validated."
        actions={
          <Button asChild size="sm" className="h-9">
            <Link to="/admin/commissions/rules">
              <Scale className="size-4" />
              Custom rules
            </Link>
          </Button>
        }
      />
      {rules.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load commission rules"
            description="You may not have access to commission rules."
            onRetry={rules.refetch}
          />
        </div>
      ) : rules.loading || !d ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3" aria-busy="true">
          <Skeleton className="h-96 rounded-xl xl:col-span-2" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-info/20 bg-info-soft px-4 py-3 text-sm">
            <Lock className="mt-0.5 size-4 shrink-0 text-info" />
            <p className="text-foreground">
              Course rates are managed by Super Admins in course settings. An affiliate's own rate
              is set on their profile (Admins: up to{" "}
              <span className="font-semibold">{d.limits.maxPercent}%</span>). Promotions, deals and
              fixed fees are{" "}
              <Link
                to="/admin/commissions/rules"
                className="font-medium text-primary outline-none hover:underline focus-visible:underline"
              >
                custom commission rules
              </Link>
              , which take priority over these rates.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="min-w-0 space-y-4 xl:col-span-2">
              <DataCard
                title="How the rate is chosen"
                description="The first rule that applies wins"
              >
                <ol className="space-y-3">
                  {[
                    {
                      title: "Custom rule",
                      text: `The most specific active rule (${d.stats.active} active now): affiliate › course › category › partner type › everyone, then priority.`,
                    },
                    {
                      title: "Affiliate rate",
                      text: `Set on the affiliate's profile. ${d.base.affiliates.length} affiliates have one.`,
                    },
                    { title: "Course rate", text: "Set per course by a Super Admin." },
                    {
                      title: "Programme default",
                      text: `${d.base.defaultRate}% — only if a course had no rate.`,
                    },
                  ].map((step, i) => (
                    <li key={step.title} className="flex gap-3">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                        {i + 1}
                      </span>
                      <span>
                        <span className="block text-sm font-medium">{step.title}</span>
                        <span className="block text-sm text-muted-foreground">{step.text}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </DataCard>

              <DataCard
                title="Course rates"
                description="Read-only · set by Super Admins"
                padded={false}
              >
                <ul className="divide-y divide-border/70">
                  {d.base.courses.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-5 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-sm">{c.title}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{c.code}</span>
                      <span className="tabular w-14 text-right text-sm font-semibold">
                        {c.rate === null ? "—" : `${c.rate}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              </DataCard>
            </div>

            <div className="min-w-0 space-y-4">
              <RuleTester data={d} />

              <DataCard title="Affiliate rates" padded={false}>
                {d.base.affiliates.length === 0 ? (
                  <EmptyState icon={<Percent className="size-5" />} title="No affiliate rates" />
                ) : (
                  <ul className="divide-y divide-border">
                    {d.base.affiliates.map((o) => (
                      <li key={o.id} className="flex items-center gap-3 px-5 py-2.5">
                        <Link
                          to="/admin/affiliates/$id"
                          params={{ id: o.id }}
                          className="min-w-0 flex-1 truncate text-sm outline-none hover:text-primary hover:underline focus-visible:underline"
                        >
                          {o.name}
                        </Link>
                        {o.status !== "active" ? <StatusBadge status={o.status} /> : null}
                        <span className="tabular text-sm font-semibold">{o.rate}%</span>
                      </li>
                    ))}
                  </ul>
                )}
              </DataCard>

              <DataCard title="Programme settings">
                <dl className="space-y-3">
                  {[
                    {
                      label: "Validation period",
                      value: `${days} days`,
                      description:
                        "Commissions stay pending this long after payment in case of a refund, then become available.",
                    },
                    {
                      label: "Refunds",
                      value: "Pro rata",
                      description:
                        "Partial refunds reduce the commission in proportion; a full refund reverses it.",
                    },
                    {
                      label: "Programme default",
                      value: `${d.base.defaultRate}%`,
                      description: "Fallback when nothing else applies.",
                    },
                    {
                      label: "Admin limits",
                      value: d.limits.superAdmin
                        ? "None"
                        : `${d.limits.maxPercent}% · ${formatCurrency(d.limits.maxFixed ?? 0)}`,
                      description: "Higher rates or fixed amounts need a Super Admin.",
                    },
                    {
                      label: "Payouts",
                      value: "Not yet available",
                      description:
                        "Available commissions are credited to the wallet; affiliates request payouts from their balance.",
                    },
                  ].map((s) => (
                    <div key={s.label}>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-sm text-muted-foreground">{s.label}</dt>
                        <dd className="text-right text-sm font-semibold">{s.value}</dd>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{s.description}</p>
                    </div>
                  ))}
                </dl>
              </DataCard>
            </div>
          </div>

          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Calculator className="size-3.5" />
            Commission is calculated on the amount actually charged for each course (after
            discounts, before tax) — never the current course price.
          </p>
        </div>
      )}
    </PageContainer>
  );
}
