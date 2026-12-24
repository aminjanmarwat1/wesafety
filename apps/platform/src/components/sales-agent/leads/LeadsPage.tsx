import { useEffect, useState } from "react";
import {
  BadgeCheck,
  Columns3,
  List,
  PhoneCall,
  Plus,
  Search,
  SearchX,
  UserPlus,
  UserRoundCheck,
  Users,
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
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import { useSalesLeads } from "@/hooks/useSalesAgentPortal";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  type LeadsQuery,
  type SalesLead,
} from "@/api/sales";
import { useCourseOptions } from "../useSalesPreferences";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { LEAD_STATUS, PRIORITY } from "../dashboard/salesMeta";
import { AddLeadSheet } from "./LeadForm";
import { LeadDrawer } from "./LeadDrawer";
import { LeadPipeline } from "./LeadPipeline";
import { LeadTable } from "./LeadTable";
import type { LeadMode } from "./leadsMeta";

const EMPTY_FILTERS: Pick<LeadsQuery, "q" | "course" | "status" | "source" | "priority" | "date"> =
  {
    q: "",
    course: "all",
    status: "all",
    source: "all",
    priority: "all",
    date: { preset: "30d" },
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

export function LeadsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: LeadsQuery;
  selectedId: string | null;
  onChange: (patch: Partial<LeadsQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const courseOptions = useCourseOptions(false);
  const q = useSalesLeads(state);
  const d = q.data;
  const k = d?.kpis;
  const [adding, setAdding] = useState(false);
  // Stage 1.3.4: buttons follow the role's permissions (the API enforces them).
  const can = useCan();
  const [mode, setMode] = useState<LeadMode>("view");

  // Search is typed locally and pushed to the URL after a short pause.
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
    state.source !== "all" ||
    state.priority !== "all" ||
    state.date.preset !== "30d";
  const reset = () => {
    setText("");
    onChange(EMPTY_FILTERS);
  };
  const open = (lead: SalesLead, m: LeadMode = "view") => {
    setMode(m);
    onSelect(lead.id);
  };
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));
  const range = d?.rangeLabel ?? "";
  // Data for the other view is still loading after a switch — show the skeleton, not stale rows.
  const viewReady = state.view === "pipeline" ? Boolean(d?.columns) : Boolean(d && !d.columns);

  return (
    <PageContainer>
      <PageHeader
        title="Leads"
        description="Manage prospects and track your sales pipeline."
        actions={
          can("leads.create") ? (
            <Button className="h-9" onClick={() => setAdding(true)}>
              <Plus className="size-4" />
              Add Lead
            </Button>
          ) : undefined
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your leads"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Lead summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-5"
          >
            <AdminKpiCard
              label="Total Leads"
              value={formatNumber(k?.total ?? 0)}
              hint={`Assigned · ${range}`}
              icon={<Users />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="New Leads"
              value={formatNumber(k?.newLeads ?? 0)}
              hint="Not contacted yet"
              icon={<UserPlus />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Contacted"
              value={formatNumber(k?.contacted ?? 0)}
              hint="Reached at least once"
              icon={<PhoneCall />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Qualified"
              value={formatNumber(k?.qualified ?? 0)}
              hint={k?.total ? `${((k.qualified / k.total) * 100).toFixed(1)}% of leads` : "—"}
              icon={<BadgeCheck />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Converted"
              value={formatNumber(k?.converted ?? 0)}
              hint={k?.total ? `${((k.converted / k.total) * 100).toFixed(1)}% conversion` : "—"}
              icon={<UserRoundCheck />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <section aria-label="Leads" className="space-y-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
              <div
                role="radiogroup"
                aria-label="View"
                className="inline-flex shrink-0 self-start rounded-lg border border-border bg-card p-0.5"
              >
                {(
                  [
                    { value: "pipeline", label: "Pipeline", icon: Columns3 },
                    { value: "list", label: "List", icon: List },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.value}
                    type="button"
                    role="radio"
                    aria-checked={state.view === v.value}
                    onClick={() => onChange({ view: v.value })}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
                      state.view === v.value
                        ? "bg-primary-soft text-primary"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <v.icon className="size-3.5" />
                    {v.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full xl:max-w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search leads"
                  placeholder="Name, phone, email or ID"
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
                  label="Status"
                  value={state.status}
                  all="All statuses"
                  options={LEAD_STATUSES.map((s) => ({ value: s, label: LEAD_STATUS[s].label }))}
                  onChange={(v) => onChange({ status: v as LeadsQuery["status"] })}
                  className="sm:w-36"
                />
                <FilterSelect
                  label="Source"
                  value={state.source}
                  all="All sources"
                  options={LEAD_SOURCES.map((s) => ({ value: s, label: s }))}
                  onChange={(v) => onChange({ source: v as LeadsQuery["source"] })}
                  className="sm:w-36"
                />
                <FilterSelect
                  label="Priority"
                  value={state.priority}
                  all="Any priority"
                  options={LEAD_PRIORITIES.map((p) => ({ value: p, label: PRIORITY[p].label }))}
                  onChange={(v) => onChange({ priority: v as LeadsQuery["priority"] })}
                  className="sm:w-32"
                />
                <DateRangeFilter
                  value={state.date}
                  onChange={(date) => onChange({ date })}
                  className="sm:w-44"
                />
                {filtered ? (
                  <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
                    <X className="size-4" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>

            <p className="text-xs text-muted-foreground" aria-live="polite">
              {d
                ? `${formatNumber(d.total)} lead${d.total === 1 ? "" : "s"}${filtered ? ` ${d.total === 1 ? "matches" : "match"} your filters` : ""} · assigned ${range.toLowerCase()}`
                : "Loading leads…"}
              {state.view === "pipeline" && d?.total
                ? " · drag a card to move it between stages"
                : ""}
            </p>

            {d && d.total === 0 ? (
              <div className="rounded-xl border border-border bg-card py-10">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No leads match" : "No leads yet"}
                  description={
                    filtered
                      ? "Try a different search, filter or date range."
                      : "Leads you add or get assigned will appear here."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={reset}>
                        Clear filters
                      </Button>
                    ) : can("leads.create") ? (
                      <Button size="sm" onClick={() => setAdding(true)}>
                        <Plus className="size-4" />
                        Add Lead
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : state.view === "pipeline" ? (
              <LeadPipeline
                columns={viewReady ? d?.columns : null}
                loading={q.loading || !viewReady}
                onOpen={(l) => open(l)}
                onRequest={open}
              />
            ) : (
              <div className="rounded-xl border border-border bg-card">
                {!viewReady || !d ? (
                  <div className="space-y-3 p-5" aria-busy="true">
                    {Array.from({ length: 8 }, (_, i) => (
                      <Skeleton key={i} className="h-11 w-full" />
                    ))}
                  </div>
                ) : (
                  <>
                    <LeadTable
                      rows={d.rows}
                      selectedId={selectedId}
                      onOpen={(l) => open(l)}
                      onRequest={open}
                    />
                    <div className="border-t border-border px-5 py-3">
                      <AdminPagination
                        label="Leads pagination"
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
              </div>
            )}
          </section>
        </div>
      )}

      <AddLeadSheet
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(id) => {
          setMode("view");
          onSelect(id);
        }}
      />
      <LeadDrawer
        id={selectedId}
        mode={mode}
        onMode={setMode}
        onClose={() => {
          onSelect(null);
          setMode("view");
        }}
      />
    </PageContainer>
  );
}
