import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LeadsPage } from "@/components/sales-agent/leads/LeadsPage";
import type { RawSearch } from "@/lib/adminSearch";
import { DATE_RANGE_PRESETS, ISO_DAY, type DateRangePreset } from "@/lib/dateRange";
import {
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  type LeadPriority,
  type LeadSource,
  type LeadStatus,
  type LeadsQuery,
} from "@/api/sales";

interface LeadsSearch {
  view?: "list" | undefined;
  q?: string | undefined;
  course?: string | undefined;
  status?: LeadStatus | undefined;
  source?: LeadSource | undefined;
  priority?: LeadPriority | undefined;
  /** Defaults to the last 30 days, like the dashboard. */
  date?: Exclude<DateRangePreset, "30d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Lead open in the drawer. */
  lead?: string | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/leads")({
  head: () => ({
    meta: [
      { title: "Leads — TST Sales Agent Portal" },
      { name: "description", content: "Manage prospects and track your sales pipeline." },
    ],
  }),
  // Every filter lives in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): LeadsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const lead = search["lead"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    let date = DATE_RANGE_PRESETS.find(
      (p): p is Exclude<DateRangePreset, "30d"> => p === search["date"] && p !== "30d",
    );
    const custom = date === "custom" && from && to && from <= to;
    if (date === "custom" && !custom) date = undefined;
    return {
      view: search["view"] === "list" ? "list" : undefined,
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      course:
        typeof search["course"] === "string" && search["course"].trim()
          ? search["course"].trim().slice(0, 200)
          : undefined,
      status: LEAD_STATUSES.find((s) => s === search["status"]),
      source: LEAD_SOURCES.find((s) => s === search["source"]),
      priority: LEAD_PRIORITIES.find((p) => p === search["priority"]),
      date,
      from: custom ? from : undefined,
      to: custom ? to : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      lead: typeof lead === "string" && /^LD-\d+$/.test(lead) ? lead : undefined,
    };
  },
  component: LeadsRoute,
});

function toState(s: LeadsSearch): LeadsQuery {
  return {
    view: s.view ?? "pipeline",
    q: s.q ?? "",
    course: s.course ?? "all",
    status: s.status ?? "all",
    source: s.source ?? "all",
    priority: s.priority ?? "all",
    date: { preset: s.date ?? "30d", from: s.from, to: s.to },
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function LeadsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<LeadsQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          const custom = next.date.preset === "custom";
          return {
            lead: prev.lead,
            view: next.view === "list" ? "list" : undefined,
            q: next.q.trim() || undefined,
            course: next.course === "all" ? undefined : next.course,
            status: next.status === "all" ? undefined : next.status,
            source: next.source === "all" ? undefined : next.source,
            priority: next.priority === "all" ? undefined : next.priority,
            date: next.date.preset === "30d" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
            page: next.page > 1 ? next.page : undefined,
            size: next.pageSize === 50 || next.pageSize === 100 ? next.pageSize : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, lead: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <LeadsPage
      state={toState(search)}
      selectedId={search.lead ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
