import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  GraduationCap,
  Loader2,
  Pencil,
  ShoppingCart,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, ErrorState } from "@/components/common/states";
import { LmsProgressUnavailable } from "@/components/common/LmsProgressUnavailable";
import { PageContainer } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import { useSalesCustomer, useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CustomerDetail, Enrollment } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { FOLLOW_UP_STATUS, PRIORITY, when } from "../dashboard/salesMeta";
import { ActivityTimeline } from "../leads/ActivityTimeline";
import { telHref } from "../leads/leadsMeta";
import { CustomerActionSheet } from "./CustomerActions";
import {
  CUSTOMER_ACTION_PERMISSION,
  CUSTOMER_STATUS,
  CUSTOMER_TABS,
  CUSTOMER_TYPE,
  ENROLLMENT_STATUS,
  PAYMENT,
  longDate,
  type CustomerAction,
  type CustomerTab,
} from "./customerMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

function Card({
  title,
  action,
  children,
  className,
  flush,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** No body padding (tables). */
  flush?: boolean;
}) {
  const id = `card-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={cn("min-w-0 rounded-xl border border-border bg-card", className)}
    >
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-4">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {action}
      </div>
      <div className={flush ? "" : "px-5 pb-5"}>{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

/** Start dates are proposals until a genuine schedule source (the LMS) confirms them. */
function enrollmentText(e: Enrollment) {
  if (!e.startsAt) return "Paid · no start date proposed yet";
  const start = longDate(e.startsAt);
  const end = e.endsAt ? longDate(e.endsAt) : start;
  return start === end ? `Proposed start ${start}` : `Proposed ${start} – ${end}`;
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function Overview({
  d,
  onAction,
  allow,
}: {
  d: CustomerDetail;
  onAction: (a: CustomerAction) => void;
  allow: (a: CustomerAction) => boolean;
}) {
  const c = d.customer;
  const current = d.enrollments.filter((e) => e.status !== "completed");
  const outstanding = c.totalValue - d.paidTotal;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card
          title="Customer information"
          action={
            allow("edit") ? (
              <Button variant="ghost" size="sm" className="h-8" onClick={() => onAction("edit")}>
                <Pencil className="size-3.5" />
                Edit
              </Button>
            ) : undefined
          }
        >
          <dl className="divide-y divide-border/70">
            <Row label="Full name">{c.name}</Row>
            <Row label="Customer ID">
              <span className="font-mono text-xs">{c.id}</span>
            </Row>
            <Row label="Email">
              {c.email ? (
                <a href={`mailto:${c.email}`} className="break-all text-primary hover:underline">
                  {c.email}
                </a>
              ) : (
                <span className="font-normal text-muted-foreground">Not provided</span>
              )}
            </Row>
            <Row label="Phone">
              <a href={telHref(c.phone)} className="tabular text-primary hover:underline">
                {c.phone}
              </a>
            </Row>
            <Row label="Lead source">{c.source}</Row>
            <Row label="Customer since">{longDate(c.since)}</Row>
            <Row label="Notes">
              <span className="block max-w-[360px] whitespace-pre-line text-left font-normal sm:text-right">
                {d.lead.notes || <span className="text-muted-foreground">—</span>}
              </span>
            </Row>
          </dl>
        </Card>

        <Card
          title="Current courses"
          action={
            allow("enroll") ? (
              <Button variant="ghost" size="sm" className="h-8" onClick={() => onAction("enroll")}>
                <GraduationCap className="size-3.5" />
                Enroll
              </Button>
            ) : undefined
          }
        >
          {current.length ? (
            <ul className="divide-y divide-border/70">
              {current.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{e.course}</p>
                    <p className="text-xs text-muted-foreground">{enrollmentText(e)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {e.status === "in_progress" ? <LmsProgressUnavailable /> : null}
                    <ToneBadge
                      tone={ENROLLMENT_STATUS[e.status].tone}
                      label={ENROLLMENT_STATUS[e.status].label}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No current courses. {c.courses.length ? "Offer them their next course." : ""}
            </p>
          )}
        </Card>
      </div>

      <section
        aria-label="Summary"
        className="space-y-5 self-start rounded-xl border border-border bg-card p-5"
      >
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Total value
          </p>
          <p className="tabular mt-1 text-[28px] font-semibold leading-none tracking-[-0.02em]">
            {formatCurrency(c.totalValue)}
          </p>
          {outstanding > 0 ? (
            <p className="mt-1.5 text-xs text-warning">
              {formatCurrency(outstanding)} still due on instalments
            </p>
          ) : null}
        </div>
        <dl className="divide-y divide-border/70 border-t border-border pt-2">
          <Row label="Total purchases">
            {c.orders} order{c.orders === 1 ? "" : "s"}
          </Row>
          <Row label="Current courses">{current.length}</Row>
          <Row label="Courses taken">{c.courses.length}</Row>
          <Row label="Last contact">{when(d.lastContactAt)}</Row>
          <Row label="Next follow-up">
            {d.nextFollowUpAt || !allow("followup") ? (
              when(d.nextFollowUpAt)
            ) : (
              <button
                type="button"
                onClick={() => onAction("followup")}
                className="rounded-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                Book one
              </button>
            )}
          </Row>
          <Row label="Type">{CUSTOMER_TYPE[c.type]} customer</Row>
        </dl>
      </section>
    </div>
  );
}

function Courses({
  d,
  onAction,
  allow,
}: {
  d: CustomerDetail;
  onAction: (a: CustomerAction) => void;
  allow: (a: CustomerAction) => boolean;
}) {
  return (
    <Card
      title="Courses"
      flush
      action={
        allow("enroll") ? (
          <Button size="sm" variant="outline" className="h-8" onClick={() => onAction("enroll")}>
            <GraduationCap className="size-3.5" />
            Enroll
          </Button>
        ) : undefined
      }
    >
      {d.enrollments.length ? (
        <div className="relative overflow-x-auto border-t border-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className={th}>Course</th>
                <th className={th}>Enrollment</th>
                <th className={th}>Progress</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {d.enrollments.map((e) => (
                <tr key={e.id}>
                  <td className={cn(td, "font-medium")}>{e.course}</td>
                  <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                    {enrollmentText(e)}
                    {e.orderId ? (
                      <span className="block font-mono text-[11px]">{e.orderId}</span>
                    ) : null}
                  </td>
                  <td className={td}>
                    {e.status === "awaiting" && allow("enroll") ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => onAction("enroll")}
                      >
                        Propose start date
                      </Button>
                    ) : (
                      <LmsProgressUnavailable />
                    )}
                  </td>
                  <td className={td}>
                    <ToneBadge
                      tone={ENROLLMENT_STATUS[e.status].tone}
                      label={ENROLLMENT_STATUS[e.status].label}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          className="py-8"
          title="No courses yet"
          description="Enroll them in a batch to get started."
        />
      )}
    </Card>
  );
}

function Orders({
  d,
  onAction,
  allow,
}: {
  d: CustomerDetail;
  onAction: (a: CustomerAction) => void;
  allow: (a: CustomerAction) => boolean;
}) {
  return (
    <Card
      title="Orders"
      flush
      action={
        allow("order") ? (
          <Button size="sm" variant="outline" className="h-8" onClick={() => onAction("order")}>
            <ShoppingCart className="size-3.5" />
            Create Order
          </Button>
        ) : undefined
      }
    >
      {d.orders.length ? (
        <div className="relative overflow-x-auto border-t border-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className={th}>Order ID</th>
                <th className={th}>Course</th>
                <th className={cn(th, "text-right")}>Amount</th>
                <th className={th}>Payment</th>
                <th className={cn(th, "text-right")}>Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {d.orders.map((o) => (
                <tr key={o.id}>
                  <td className={cn(td, "whitespace-nowrap font-mono text-xs")}>{o.id}</td>
                  <td className={td}>{o.course}</td>
                  <td className={cn(td, "tabular whitespace-nowrap text-right font-medium")}>
                    {formatCurrency(o.amount)}
                  </td>
                  <td className={td}>
                    <span className="flex flex-wrap items-center gap-2">
                      <ToneBadge tone={PAYMENT[o.payment].tone} label={PAYMENT[o.payment].label} />
                      {o.payment === "partial" ? (
                        <span className="tabular whitespace-nowrap text-xs text-muted-foreground">
                          {formatCurrency(o.paid)} of {formatCurrency(o.amount)}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td
                    className={cn(td, "whitespace-nowrap text-right text-xs text-muted-foreground")}
                  >
                    {longDate(o.date)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          className="py-8"
          title="No orders yet"
          description="Create an order when they buy a course."
        />
      )}
    </Card>
  );
}

function FollowUps({
  d,
  onAction,
  allow,
}: {
  d: CustomerDetail;
  onAction: (a: CustomerAction) => void;
  allow: (a: CustomerAction) => boolean;
}) {
  const { completeFollowUp } = useSalesMutations();
  const [busy, setBusy] = useState<string | null>(null);
  async function done(id: string) {
    setBusy(id);
    try {
      await completeFollowUp(id);
      toast.success("Follow-up done.", { description: d.customer.name });
    } catch {
      toast.error("Couldn't update the follow-up. Try again.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <Card
      title="Follow-ups"
      action={
        allow("followup") ? (
          <Button size="sm" variant="outline" className="h-8" onClick={() => onAction("followup")}>
            <CalendarPlus className="size-3.5" />
            Add Follow-up
          </Button>
        ) : undefined
      }
    >
      {d.followUps.length ? (
        <ul className="divide-y divide-border/70">
          {d.followUps.map((f) => {
            const s = FOLLOW_UP_STATUS[f.status];
            const open = f.status === "due" || f.status === "overdue";
            return (
              <li key={f.id} className="flex items-center gap-3 py-3">
                <span
                  className={cn("size-2 shrink-0 rounded-full", PRIORITY[f.priority].dot)}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "truncate text-sm",
                      f.status === "cancelled" && "text-muted-foreground line-through",
                    )}
                  >
                    {f.note}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {when(f.at)} · {PRIORITY[f.priority].label} priority · {f.course}
                  </p>
                </div>
                <ToneBadge tone={s.tone} label={s.label} />
                {open ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0 text-muted-foreground hover:text-success"
                    aria-label={`Mark "${f.note}" as done`}
                    disabled={busy === f.id}
                    onClick={() => void done(f.id)}
                  >
                    {busy === f.id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Check className="size-4" />
                    )}
                  </Button>
                ) : (
                  <span className="size-8 shrink-0" aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          className="py-8"
          title="No follow-ups yet"
          description="Book a check-in call."
        />
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const ACTIONS: { action: CustomerAction; label: string; icon: typeof Pencil }[] = [
  { action: "edit", label: "Edit", icon: Pencil },
  { action: "enroll", label: "Enroll", icon: GraduationCap },
  { action: "followup", label: "Add Follow-up", icon: CalendarPlus },
  { action: "order", label: "Create Order", icon: ShoppingCart },
];

export function CustomerProfilePage({
  id,
  tab,
  onTab,
}: {
  id: string;
  tab: CustomerTab;
  onTab: (tab: CustomerTab) => void;
}) {
  const q = useSalesCustomer(id);
  const d = q.data;
  const [action, setAction] = useState<CustomerAction | null>(null);
  const can = useCan();
  const allow = (a: CustomerAction) => can(CUSTOMER_ACTION_PERMISSION[a]);

  const back = (
    <Link
      to="/sales-agent/customers"
      className="mb-5 inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      <ArrowLeft className="size-3.5" />
      Customers
    </Link>
  );

  if (q.error)
    return (
      <PageContainer>
        {back}
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState title="We couldn't load this customer" onRetry={q.refetch} />
        </div>
      </PageContainer>
    );
  if (q.loading)
    return (
      <PageContainer>
        {back}
        <div className="space-y-6" aria-busy="true">
          <Skeleton className="h-14 w-72" />
          <Skeleton className="h-9 w-full max-w-lg" />
          <Skeleton className="h-80" />
        </div>
      </PageContainer>
    );
  if (!d)
    return (
      <PageContainer>
        {back}
        <div className="rounded-xl border border-border bg-card py-10">
          <EmptyState
            title="Customer not found"
            description={`There's no customer with the ID ${id}.`}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/sales-agent/customers">Back to customers</Link>
              </Button>
            }
          />
        </div>
      </PageContainer>
    );

  const c = d.customer;
  const s = CUSTOMER_STATUS[c.status];
  return (
    <PageContainer>
      {back}
      <header className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
            {initials(c.name)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-[-0.02em]">{c.name}</h1>
              <ToneBadge tone={s.tone} label={s.label} />
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {CUSTOMER_TYPE[c.type]}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <span className="font-mono text-xs">{c.id}</span> · Customer since {longDate(c.since)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Customer actions">
          {ACTIONS.filter((a) => allow(a.action)).map((a) => (
            <Button
              key={a.action}
              variant={a.action === "order" ? "default" : "outline"}
              className="h-9"
              onClick={() => setAction(a.action)}
            >
              <a.icon className="size-4" />
              {a.label}
            </Button>
          ))}
        </div>
      </header>

      <Tabs value={tab} onValueChange={(v) => onTab(v as CustomerTab)}>
        <TabsList>
          {CUSTOMER_TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
              {t.value === "orders" ? ` (${d.orders.length})` : ""}
              {t.value === "courses" ? ` (${d.enrollments.length})` : ""}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview">
          <Overview d={d} onAction={setAction} allow={allow} />
        </TabsContent>
        <TabsContent value="courses">
          <Courses d={d} onAction={setAction} allow={allow} />
        </TabsContent>
        <TabsContent value="orders">
          <Orders d={d} onAction={setAction} allow={allow} />
        </TabsContent>
        <TabsContent value="activity">
          <Card title="Activity">
            <p className="-mt-1 mb-4 text-xs text-muted-foreground">
              Every call, sale and enrolment with {c.name.split(" ")[0]}, newest first.
            </p>
            <ActivityTimeline items={d.activity} />
          </Card>
        </TabsContent>
        <TabsContent value="follow-ups">
          <FollowUps d={d} onAction={setAction} allow={allow} />
        </TabsContent>
      </Tabs>

      <CustomerActionSheet
        target={action ? { customerId: c.id, name: c.name, action } : null}
        onClose={() => setAction(null)}
      />
    </PageContainer>
  );
}
