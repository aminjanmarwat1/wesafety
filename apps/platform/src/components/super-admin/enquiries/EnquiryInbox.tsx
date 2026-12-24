import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  CircleCheck,
  Eye,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  Search,
  SearchX,
  UserPlus,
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
import { EmptyState } from "@/components/common/states";
import {
  ENQUIRY_STATUSES,
  GROUP_STATUSES,
  type Enquiry,
  type EnquiryPage,
  type EnquirySort,
} from "@/api/enquiries";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import type { StatusChange } from "./EnquiryStatusDialog";
import {
  DEFAULT_DIR,
  LINK_META,
  PAGE_SIZES,
  relative,
  REQUEST_META,
  shortDate,
  SORT_LABEL,
  STATUS_META,
  type EnquiryViewState,
} from "./enquiryMeta";

/** Stage 1.3.12: the course a course enquiry names, what it asks for, and a warning when it isn't linked. */
function CourseLine({ e }: { e: Enquiry }) {
  if (!e.courseTitle && !e.courseRequest) return null;
  const req = e.courseRequest ? REQUEST_META[e.courseRequest] : null;
  const unlinked = e.courseLink && e.courseLink !== "linked" ? LINK_META[e.courseLink] : null;
  return (
    <span
      className="block truncate text-[11px] text-muted-foreground"
      data-testid="enquiry-course-line"
      data-request={e.courseRequest ?? ""}
      data-link={e.courseLink ?? ""}
      title={[e.courseTitle, e.courseRequestLabel, unlinked?.hint].filter(Boolean).join(" · ")}
    >
      {req ? <span className="font-medium text-foreground/80">{req.short}</span> : null}
      {req && e.courseTitle ? " · " : ""}
      {e.courseTitle}
      {unlinked ? <span className="text-warning-foreground"> · {unlinked.label}</span> : null}
    </span>
  );
}

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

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
  options: readonly { value: string; label: string }[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        className={cn(
          "h-9 bg-card text-xs",
          value !== "all" && "border-primary/40 bg-primary-soft/40",
          className,
        )}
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

function SortHeader({
  label,
  k,
  state,
  onSort,
  className,
}: {
  label: string;
  k: EnquirySort;
  state: EnquiryViewState;
  onSort: (k: EnquirySort) => void;
  className?: string;
}) {
  const active = state.sort === k;
  const Icon = !active ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={cn(th, className)}
      aria-sort={active ? (state.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn(
          "inline-flex items-center gap-1 rounded uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30",
          active && "text-foreground",
        )}
      >
        {label}
        <Icon className="size-3" />
      </button>
    </th>
  );
}

/** Status badge plus, once assigned, the agent and CRM lead it went to. */
export function EnquiryStatusCell({ e }: { e: Enquiry }) {
  const meta = STATUS_META[e.status];
  return (
    <div className="min-w-0">
      <ToneBadge tone={meta.tone} label={meta.label} />
      {e.status === "assigned" && (e.assignedAgent || e.lead) ? (
        <span className="mt-1 block max-w-44 truncate text-[11px] text-muted-foreground">
          {e.assignedAgent?.name ?? "Sales agent"}
          {e.lead ? ` · ${e.lead.number}` : ""}
        </span>
      ) : null}
    </div>
  );
}

const contactName = (e: Enquiry) => e.name ?? "Anonymised contact";

function RowMenu({
  e,
  onView,
  onAssign,
  onStatus,
}: {
  e: Enquiry;
  onView: () => void;
  onAssign: () => void;
  onStatus: (to: StatusChange["to"]) => void;
}) {
  const open = e.status === "new" && !e.anonymised;
  const reopen = (e.status === "closed" || e.status === "spam") && !e.anonymised;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Actions for ${e.number}`}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={onView}>
          <Eye className="size-4" />
          View details
        </DropdownMenuItem>
        {open ? (
          <>
            <DropdownMenuItem onSelect={onAssign}>
              <UserPlus className="size-4" />
              Assign to sales agent
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onStatus("closed")}>
              <CircleCheck className="size-4" />
              Close enquiry
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => onStatus("spam")}
              className="text-destructive focus:text-destructive"
            >
              <Ban className="size-4" />
              Mark as spam
            </DropdownMenuItem>
          </>
        ) : reopen ? (
          <DropdownMenuItem onSelect={() => onStatus("new")}>
            <RotateCcw className="size-4" />
            Reopen
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EnquiryInbox({
  page: data,
  fetching,
  refreshError,
  state,
  onChange,
  q,
  onSearch,
  onView,
  onAssign,
  onStatus,
}: {
  /** The current page from GET /api/enquiries (search, filters, sort and paging run in the API). */
  page: EnquiryPage | undefined;
  fetching: boolean;
  /** The latest refresh failed while older rows are still on screen. */
  refreshError: boolean;
  state: EnquiryViewState;
  onChange: (patch: Partial<EnquiryViewState>) => void;
  q: string;
  onSearch: (q: string) => void;
  onView: (id: string) => void;
  onAssign: (id: string) => void;
  onStatus: (e: Enquiry, to: StatusChange["to"]) => void;
}) {
  // Typing stays local and is applied after a pause, then the list starts again at page 1.
  const [text, setText] = useState(q);
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => {
      onSearch(text);
      onChange({ page: 1 });
    }, 300);
    return () => clearTimeout(t);
  }, [text, q, onSearch, onChange]);

  const rows = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const pageCount = data?.pagination.totalPages ?? 1;
  const page = data?.pagination.page ?? state.page;
  // Past the last page (e.g. after the only enquiry on it was assigned or closed): go to the last page.
  const pastEnd = Boolean(data) && rows.length === 0 && total > 0 && state.page > pageCount;
  useEffect(() => {
    if (pastEnd) onChange({ page: pageCount });
  }, [pastEnd, pageCount, onChange]);
  const statusOptions = (
    state.group === "all" ? ENQUIRY_STATUSES : GROUP_STATUSES[state.group]
  ).map((s) => ({ value: s, label: STATUS_META[s].label }));
  const marketOptions = Object.entries(data?.markets ?? {}).map(([value, m]) => ({
    value,
    label: m.label,
  }));
  const typeOptions = Object.entries(data?.types ?? {}).map(([value, label]) => ({
    value,
    label,
  }));
  const requestOptions = Object.entries(REQUEST_META).map(([value, m]) => ({
    value,
    label: data?.courseRequests?.[value as keyof typeof REQUEST_META] ?? m.label,
  }));
  const hasFilters =
    text.trim() !== "" ||
    state.status !== "all" ||
    state.market !== "all" ||
    state.type !== "all" ||
    state.request !== "all" ||
    state.course !== "all";
  const reset = () => {
    setText("");
    onSearch("");
    onChange({ status: "all", market: "all", type: "all", request: "all", course: "all", page: 1 });
  };
  const onSort = (k: EnquirySort) =>
    onChange({
      sort: k,
      dir: state.sort === k ? (state.dir === "asc" ? "desc" : "asc") : DEFAULT_DIR[k],
      page: 1,
    });
  const groupWord = state.group === "all" ? "" : `${state.group} `;

  const menu = (e: Enquiry) => (
    <RowMenu
      e={e}
      onView={() => onView(e.id)}
      onAssign={() => onAssign(e.id)}
      onStatus={(to) => onStatus(e, to)}
    />
  );

  return (
    <section aria-labelledby="enquiries-title" className="rounded-xl border border-border bg-card">
      <div className="space-y-3 border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="enquiries-title" className="text-sm font-semibold">
              {state.group === "closed"
                ? "Closed enquiries"
                : state.group === "active"
                  ? "Active enquiries"
                  : "All enquiries"}
            </h2>
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {data
                ? `${total} ${groupWord}enquir${total === 1 ? "y" : "ies"}${hasFilters ? " match your filters" : ""} · sorted by ${SORT_LABEL[state.sort].toLowerCase()}`
                : "Loading enquiries…"}
              {data && fetching ? (
                <Loader2 className="ml-1.5 inline size-3 animate-spin" aria-label="Updating" />
              ) : null}
              {data && refreshError && !fetching ? (
                <span className="ml-1.5 text-destructive">· couldn't refresh</span>
              ) : null}
            </p>
          </div>
          {/* Sorting on small screens (the table headers sort on larger ones). */}
          <div className="md:hidden">
            <Select
              value={`${state.sort}:${state.dir}`}
              onValueChange={(v) => {
                const [sort, dir] = v.split(":") as [EnquirySort, "asc" | "desc"];
                onChange({ sort, dir, page: 1 });
              }}
            >
              <SelectTrigger aria-label="Sort by" className="h-9 w-48 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="created:desc">Newest first</SelectItem>
                <SelectItem value="created:asc">Oldest first</SelectItem>
                <SelectItem value="name:asc">Contact (A–Z)</SelectItem>
                <SelectItem value="name:desc">Contact (Z–A)</SelectItem>
                <SelectItem value="status:asc">Status</SelectItem>
                <SelectItem value="market:asc">Market</SelectItem>
                <SelectItem value="type:asc">Enquiry type</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search enquiries"
              placeholder="Search name, email, phone, organisation or ENQ number"
              value={text}
              maxLength={100}
              onChange={(e) => setText(e.target.value)}
              className="h-9 pl-9"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <FilterSelect
              label="Status"
              value={state.status}
              all="All statuses"
              options={statusOptions}
              onChange={(v) => onChange({ status: v as EnquiryViewState["status"], page: 1 })}
              className="sm:w-36"
            />
            <FilterSelect
              label="Market"
              value={state.market}
              all="All markets"
              options={marketOptions}
              onChange={(v) => onChange({ market: v, page: 1 })}
              className="sm:w-36"
            />
            <FilterSelect
              label="Enquiry type"
              value={state.type}
              all="All enquiry types"
              options={typeOptions}
              onChange={(v) => onChange({ type: v, page: 1 })}
              className="col-span-2 sm:col-span-1 sm:w-56"
            />
            <FilterSelect
              label="Course request"
              value={state.request}
              all="All course requests"
              options={requestOptions}
              onChange={(v) => onChange({ request: v as EnquiryViewState["request"], page: 1 })}
              className="sm:w-52"
            />
            <FilterSelect
              label="Platform course"
              value={state.course}
              all="Any platform course"
              options={[{ value: "unlinked", label: "Course not linked" }]}
              onChange={(v) => onChange({ course: v as EnquiryViewState["course"], page: 1 })}
              className="sm:w-48"
            />
            {hasFilters ? (
              <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
                <X className="size-4" />
                Reset
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {!data || pastEnd ? (
        <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading enquiries">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-10" data-testid="enquiries-empty">
          <EmptyState
            icon={<SearchX className="size-5" />}
            title={
              hasFilters
                ? "No enquiries match"
                : state.group === "closed"
                  ? "No closed enquiries"
                  : state.group === "active"
                    ? "No active enquiries"
                    : "No website enquiries yet"
            }
            description={
              hasFilters
                ? "Try a different search, status, market, enquiry type or course filter."
                : state.group === "closed"
                  ? "Enquiries you close or mark as spam appear here."
                  : "New website enquiries arrive here unassigned, ready for you to assign."
            }
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={reset}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          {/* Table from tablet up */}
          <div className="relative hidden overflow-x-auto md:block">
            <table className="w-full min-w-[980px] text-sm" aria-label="Enquiries">
              <thead className="border-b border-border bg-surface/60">
                <tr>
                  <SortHeader label="Contact" k="name" state={state} onSort={onSort} />
                  <th className={th}>Email &amp; phone</th>
                  <SortHeader label="Market" k="market" state={state} onSort={onSort} />
                  <SortHeader label="Enquiry type" k="type" state={state} onSort={onSort} />
                  <SortHeader label="Submitted" k="created" state={state} onSort={onSort} />
                  <SortHeader label="Status" k="status" state={state} onSort={onSort} />
                  <th className={cn(th, "text-right")}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((e) => (
                  <tr
                    key={e.id}
                    className="transition-colors hover:bg-surface/70"
                    data-enquiry={e.number}
                  >
                    <td className={td}>
                      <button
                        type="button"
                        onClick={() => onView(e.id)}
                        className="block min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                        aria-label={`View ${e.number}`}
                      >
                        <span
                          className={cn(
                            "block max-w-56 truncate font-medium",
                            !e.name && "italic text-muted-foreground",
                          )}
                        >
                          {contactName(e)}
                        </span>
                        <span className="block font-mono text-[11px] text-muted-foreground">
                          {e.number}
                          {e.organisation ? ` · ${e.organisation}` : ""}
                        </span>
                      </button>
                    </td>
                    <td className={cn(td, "max-w-60")}>
                      <span className="block truncate">{e.email ?? "—"}</span>
                      <span className="block truncate text-xs text-muted-foreground tabular">
                        {e.phone ?? "—"}
                      </span>
                    </td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {e.marketLabel}
                      <span className="block text-xs text-muted-foreground">{e.currency}</span>
                    </td>
                    <td className={cn(td, "max-w-52")}>
                      <span className="block truncate">{e.typeLabel}</span>
                      <CourseLine e={e} />
                      {e.duplicateCount > 0 ? (
                        <span className="block text-[11px] text-muted-foreground">
                          Sent {e.duplicateCount + 1} times
                        </span>
                      ) : null}
                    </td>
                    <td
                      className={cn(td, "whitespace-nowrap text-muted-foreground")}
                      title={new Date(e.createdAt).toLocaleString()}
                    >
                      {shortDate(e.createdAt)}
                      <span className="block text-[11px]">{relative(e.createdAt)}</span>
                    </td>
                    <td className={td}>
                      <EnquiryStatusCell e={e} />
                    </td>
                    <td className={cn(td, "text-right")}>{menu(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on phones */}
          <ul className="divide-y divide-border/70 md:hidden" aria-label="Enquiries">
            {rows.map((e) => (
              <li key={e.id} className="flex items-start gap-3 px-4 py-4" data-enquiry={e.number}>
                <button
                  type="button"
                  onClick={() => onView(e.id)}
                  className="min-w-0 flex-1 text-left outline-none"
                  aria-label={`View ${e.number}`}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={cn("truncate font-medium", !e.name && "italic")}>
                      {contactName(e)}
                    </span>
                    <ToneBadge
                      tone={STATUS_META[e.status].tone}
                      label={STATUS_META[e.status].label}
                    />
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[e.email, e.phone].filter(Boolean).join(" · ") || "—"}
                  </span>
                  <span className="mt-1.5 block text-xs">
                    {e.typeLabel} · {e.marketLabel}
                  </span>
                  <CourseLine e={e} />
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    <span className="font-mono">{e.number}</span> · {shortDate(e.createdAt)}
                    {e.status === "assigned" && e.lead ? ` · ${e.lead.number}` : ""}
                  </span>
                </button>
                {menu(e)}
              </li>
            ))}
          </ul>

          <div className="border-t border-border px-5 py-3">
            <AdminPagination
              label="Enquiries pagination"
              page={page}
              pageCount={pageCount}
              pageSize={state.size}
              pageSizes={PAGE_SIZES}
              total={total}
              onPageChange={(p) => onChange({ page: p })}
              onPageSizeChange={(size) => onChange({ size, page: 1 })}
            />
          </div>
        </>
      )}
    </section>
  );
}
