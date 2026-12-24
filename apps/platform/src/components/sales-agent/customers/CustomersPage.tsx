import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CalendarPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Repeat,
  Search,
  SearchX,
  ShoppingCart,
  Sparkles,
  UserRoundCheck,
  Users,
  GraduationCap,
  Eye,
  X,
} from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import { useSalesCustomers } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type CustomersQuery, type SalesCustomer } from "@/api/sales";
import { useCourseOptions } from "../useSalesPreferences";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../PageViewTabs";
import { when } from "../dashboard/salesMeta";
import { AddCustomerSheet, CustomerActionSheet } from "./CustomerActions";
import {
  CUSTOMER_ACTION_PERMISSION,
  CUSTOMER_STATUS,
  CUSTOMER_TYPE,
  longDate,
  type CustomerAction,
} from "./customerMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

const EMPTY_FILTERS: Pick<CustomersQuery, "q" | "course" | "status" | "type" | "date"> = {
  q: "",
  course: "all",
  status: "all",
  type: "all",
  date: { preset: "all" },
};

function FilterSelect({
  label,
  value,
  all,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  all: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className={cn(
          "h-9 text-xs",
          value !== "all" && "border-primary/40 bg-primary-soft/40",
          className,
        )}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const ACTIONS: { action: CustomerAction; label: string; icon: typeof Pencil }[] = [
  { action: "edit", label: "Edit", icon: Pencil },
  { action: "order", label: "Create Order", icon: ShoppingCart },
  { action: "enroll", label: "Enroll", icon: GraduationCap },
  { action: "followup", label: "Add Follow-up", icon: CalendarPlus },
];

export function CustomersPage({
  state,
  onChange,
}: {
  state: CustomersQuery;
  onChange: (patch: Partial<CustomersQuery>) => void;
}) {
  const courseOptions = useCourseOptions(false);
  const navigate = useNavigate();
  const q = useSalesCustomers(state);
  const d = q.data;
  const k = d?.kpis;
  const [adding, setAdding] = useState(false);
  // Stage 1.3.4: buttons follow the role's permissions (the API enforces them).
  const can = useCan();
  const [target, setTarget] = useState<{
    customerId: string;
    name: string;
    action: CustomerAction;
  } | null>(null);

  const [text, setText] = useState(state.q);
  const [synced, setSynced] = useState(state.q);
  if (state.q !== synced) {
    setSynced(state.q);
    setText(state.q);
  }
  useEffect(() => {
    if (text === state.q) return;
    const t = setTimeout(() => onChange({ q: text }), 300);
    return () => clearTimeout(t);
  }, [text, state.q, onChange]);

  const filtered =
    state.q !== "" ||
    state.course !== "all" ||
    state.status !== "all" ||
    state.type !== "all" ||
    state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_FILTERS);
  };
  const view = (c: Pick<SalesCustomer, "id">) =>
    void navigate({ to: "/sales-agent/customers/$id", params: { id: c.id } });
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));
  const pct = (n: number) => (k?.total ? `${((n / k.total) * 100).toFixed(1)}% of customers` : "—");

  return (
    <PageContainer>
      <PageHeader
        title="Customers"
        description="Manage customers generated through your sales activity."
        actions={
          can("customers.create") ? (
            <Button className="h-9" onClick={() => setAdding(true)}>
              <Plus className="size-4" />
              Add Customer
            </Button>
          ) : undefined
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your customers"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Customer summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Customers"
              value={formatNumber(k?.total ?? 0)}
              hint="Everyone who has bought from you"
              icon={<Users />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="New This Month"
              value={formatNumber(k?.newThisMonth ?? 0)}
              hint={`First purchase in ${new Date().toLocaleDateString("en-GB", { month: "long" })}`}
              icon={<Sparkles />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Active Customers"
              value={formatNumber(k?.active ?? 0)}
              hint={`${pct(k?.active ?? 0)} · on a course or bought in 90 days`}
              icon={<UserRoundCheck />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Repeat Customers"
              value={formatNumber(k?.repeat ?? 0)}
              hint={`${pct(k?.repeat ?? 0)} · bought 2+ courses`}
              icon={<Repeat />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <PageViewTabs
            label="Customer status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            tabs={[
              { value: "all", label: "All customers" },
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive" },
            ]}
          />
          <section
            aria-labelledby="customers-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="customers-title" className="text-sm font-semibold">
                  All customers
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {d
                    ? `${formatNumber(d.total)} customer${d.total === 1 ? "" : "s"}${filtered ? ` ${d.total === 1 ? "matches" : "match"} your filters` : ""} · newest first`
                    : "Loading customers…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
                <div className="relative w-full xl:max-w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search customers"
                    placeholder="Name, customer ID, email or phone"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <FilterSelect
                    label="Course"
                    value={state.course}
                    all="All courses"
                    options={courseOptions}
                    onChange={(course) => onChange({ course })}
                    className="sm:w-44"
                  />
                  <FilterSelect
                    label="Customer type"
                    value={state.type}
                    all="All types"
                    options={[
                      { value: "new", label: "New · 1 order" },
                      { value: "repeat", label: "Repeat · 2+ orders" },
                    ]}
                    onChange={(v) => onChange({ type: v as CustomersQuery["type"] })}
                    className="sm:w-40"
                  />
                  <DateRangeFilter
                    value={state.date}
                    onChange={(date) => onChange({ date })}
                    className="col-span-2 sm:col-span-1 sm:w-44"
                  />
                  {filtered ? (
                    <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
                      <X className="size-4" />
                      Reset
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            {q.loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : !d || d.rows.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No customers match" : "No customers yet"}
                  description={
                    filtered
                      ? "Try a different search, filter or date range."
                      : "Leads you convert will appear here."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={reset}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                {/* "relative" keeps sr-only labels inside the scroll box on narrow screens. */}
                <div className="relative overflow-x-auto">
                  <table className="w-full min-w-[1240px] text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className={th}>Customer</th>
                        <th className={th}>Customer ID</th>
                        <th className={th}>Email</th>
                        <th className={th}>Phone</th>
                        <th className={th}>Courses</th>
                        <th className={cn(th, "text-right")}>Orders</th>
                        <th className={cn(th, "text-right")}>Total Value</th>
                        <th className={th}>Last Activity</th>
                        <th className={th}>Status</th>
                        <th className={cn(th, "text-right")}>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {d.rows.map((c) => {
                        const s = CUSTOMER_STATUS[c.status];
                        return (
                          <tr
                            key={c.id}
                            className="cursor-pointer transition-colors hover:bg-surface"
                            onClick={(e) => {
                              const t = e.target as HTMLElement;
                              if (!e.currentTarget.contains(t) || t.closest("button, a")) return;
                              view(c);
                            }}
                          >
                            <td className={td}>
                              <div className="flex items-center gap-3">
                                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
                                  {initials(c.name)}
                                </span>
                                <span className="min-w-0">
                                  <Link
                                    to="/sales-agent/customers/$id"
                                    params={{ id: c.id }}
                                    className="block whitespace-nowrap rounded-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                                  >
                                    {c.name}
                                  </Link>
                                  <span className="block whitespace-nowrap text-xs text-muted-foreground">
                                    {CUSTOMER_TYPE[c.type]} · since {longDate(c.since)}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className={cn(td, "whitespace-nowrap font-mono text-xs")}>
                              {c.id}
                            </td>
                            <td className={cn(td, "max-w-[220px]")}>
                              {c.email ? (
                                <span className="block truncate text-muted-foreground">
                                  {c.email}
                                </span>
                              ) : (
                                <span className="text-subtle-foreground">—</span>
                              )}
                            </td>
                            <td
                              className={cn(td, "tabular whitespace-nowrap text-muted-foreground")}
                            >
                              {c.phone}
                            </td>
                            <td className={cn(td, "max-w-[240px]")}>
                              <span className="flex items-center gap-1.5">
                                <span className="truncate">{c.courses[0]}</span>
                                {c.courses.length > 1 ? (
                                  <span
                                    className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground"
                                    title={c.courses.slice(1).join(", ")}
                                  >
                                    +{c.courses.length - 1}
                                  </span>
                                ) : null}
                              </span>
                            </td>
                            <td className={cn(td, "tabular text-right")}>{c.orders}</td>
                            <td
                              className={cn(td, "tabular whitespace-nowrap text-right font-medium")}
                            >
                              {formatCurrency(c.totalValue)}
                            </td>
                            <td
                              className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}
                            >
                              {when(c.lastActivityAt)}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={s.tone} label={s.label} />
                            </td>
                            <td className={cn(td, "text-right")}>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 text-muted-foreground"
                                    aria-label={`Actions for ${c.name}`}
                                  >
                                    <MoreHorizontal className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  <DropdownMenuItem onSelect={() => view(c)}>
                                    <Eye className="size-4" />
                                    View
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  {ACTIONS.filter((a) =>
                                    can(CUSTOMER_ACTION_PERMISSION[a.action]),
                                  ).map((a) => (
                                    <DropdownMenuItem
                                      key={a.action}
                                      onSelect={() =>
                                        setTarget({
                                          customerId: c.id,
                                          name: c.name,
                                          action: a.action,
                                        })
                                      }
                                    >
                                      <a.icon className="size-4" />
                                      {a.label}
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Customers pagination"
                    page={Math.min(state.page, pageCount)}
                    pageCount={pageCount}
                    pageSize={state.pageSize}
                    pageSizes={[20, 50, 100]}
                    total={d.total}
                    onPageChange={(page) => onChange({ page })}
                    onPageSizeChange={(pageSize) => onChange({ pageSize, page: 1 })}
                  />
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <AddCustomerSheet
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(id) => view({ id })}
      />
      <CustomerActionSheet target={target} onClose={() => setTarget(null)} />
    </PageContainer>
  );
}
