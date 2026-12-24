import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Pencil,
  Search,
  SearchX,
  Trash2,
  UserCheck,
  UserX,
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
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/states";
import { errorMessage } from "@/api/client";
import { DEPARTMENTS, TEAM_ROLES, TEAM_STATUSES, type TeamMember, type TeamPage } from "@/api/team";
import { useTeamActions } from "@/hooks/useTeam";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { MemberAvatar } from "./MemberAvatar";
import { ResetPasswordDialog } from "./ResetPasswordDialog";
import {
  DEFAULT_DIR,
  EMPTY_TEAM_FILTERS,
  PAGE_SIZES,
  relative,
  ROLE_LABEL,
  shortDate,
  SORT_LABEL,
  STATUS_META,
  type SortKey,
  type TeamListState,
} from "./teamMeta";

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
}: {
  label: string;
  k: SortKey;
  state: TeamListState;
  onSort: (k: SortKey) => void;
}) {
  const active = state.sort === k;
  const Icon = !active ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={th}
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

type Pending =
  | { kind: "deactivate" | "delete"; member: TeamMember }
  | { kind: "reset"; member: TeamMember }
  | null;

function RowMenu({
  m,
  onView,
  onEdit,
  onAction,
}: {
  m: TeamMember;
  onView: () => void;
  onEdit: () => void;
  onAction: (p: Pending | { kind: "activate"; member: TeamMember }) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${m.name}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={onView}>
          <Eye className="size-4" />
          View
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil className="size-4" />
          Edit
        </DropdownMenuItem>
        {m.status === "active" ? (
          <DropdownMenuItem onSelect={() => onAction({ kind: "deactivate", member: m })}>
            <UserX className="size-4" />
            Deactivate
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => onAction({ kind: "activate", member: m })}>
            <UserCheck className="size-4" />
            Activate
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => onAction({ kind: "reset", member: m })}>
          <KeyRound className="size-4" />
          Reset password
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => onAction({ kind: "delete", member: m })}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="size-4" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TeamMembersTab({
  page: data,
  fetching,
  state,
  onChange,
  onView,
  onEdit,
}: {
  /** The current page from GET /api/team (search, filters, sort and paging run in the API). */
  page: TeamPage | undefined;
  fetching: boolean;
  state: TeamListState;
  onChange: (patch: Partial<TeamListState>) => void;
  onView: (id: string) => void;
  onEdit: (m: TeamMember) => void;
}) {
  const { setStatus, remove, restore } = useTeamActions();
  const [pending, setPending] = useState<Pending>(null);

  // Search text stays local while typing and reaches the URL after a pause.
  const [text, setText] = useState(state.q);
  const [synced, setSynced] = useState(state.q);
  if (state.q !== synced) {
    setSynced(state.q);
    setText(state.q);
  }
  useEffect(() => {
    if (text === state.q) return;
    const t = setTimeout(() => onChange({ q: text, page: 1 }), 250);
    return () => clearTimeout(t);
  }, [text, state.q, onChange]);

  const rows = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const pageCount = data?.pagination.totalPages ?? 1;
  const page = data?.pagination.page ?? state.page;
  const hasFilters =
    text.trim() !== "" ||
    state.role !== "all" ||
    state.department !== "all" ||
    state.status !== "all";
  const reset = () => {
    setText("");
    onChange({ ...EMPTY_TEAM_FILTERS, page: 1 });
  };
  const onSort = (k: SortKey) =>
    onChange({
      sort: k,
      dir: state.sort === k ? (state.dir === "asc" ? "desc" : "asc") : DEFAULT_DIR[k],
      page: 1,
    });

  function onAction(p: Pending | { kind: "activate"; member: TeamMember }) {
    if (p?.kind === "activate") {
      setStatus.mutate(
        { id: p.member.id, status: "active" },
        {
          onSuccess: () =>
            toast.success("Team member activated", {
              description: `${p.member.name} can sign in now.`,
            }),
          onError: (e) => toast.error(errorMessage(e, "Couldn't activate. Try again.")),
        },
      );
      return;
    }
    setPending(p);
  }

  const actionMenu = (m: TeamMember) => (
    <RowMenu m={m} onView={() => onView(m.id)} onEdit={() => onEdit(m)} onAction={onAction} />
  );

  return (
    <section aria-labelledby="members-title" className="rounded-xl border border-border bg-card">
      <div className="space-y-3 border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="members-title" className="text-sm font-semibold">
              Team members
            </h2>
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {data
                ? `${total} member${total === 1 ? "" : "s"}${hasFilters ? " match your filters" : ""} · sorted by ${SORT_LABEL[state.sort].toLowerCase()}`
                : "Loading team…"}
              {data && fetching ? (
                <Loader2 className="ml-1.5 inline size-3 animate-spin" aria-label="Updating" />
              ) : null}
            </p>
          </div>
          {/* Sorting on small screens (the table headers sort on larger ones). */}
          <div className="md:hidden">
            <Select
              value={`${state.sort}:${state.dir}`}
              onValueChange={(v) => {
                const [sort, dir] = v.split(":") as [SortKey, "asc" | "desc"];
                onChange({ sort, dir, page: 1 });
              }}
            >
              <SelectTrigger aria-label="Sort by" className="h-9 w-44 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name:asc">Name (A–Z)</SelectItem>
                <SelectItem value="name:desc">Name (Z–A)</SelectItem>
                <SelectItem value="joined:desc">Newest joined</SelectItem>
                <SelectItem value="joined:asc">Oldest joined</SelectItem>
                <SelectItem value="lastLogin:desc">Recent login</SelectItem>
                <SelectItem value="status:asc">Status</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search team members"
              placeholder="Search by name or email"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="h-9 pl-9"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <FilterSelect
              label="Role"
              value={state.role}
              all="All roles"
              options={TEAM_ROLES}
              onChange={(v) => onChange({ role: v as TeamListState["role"], page: 1 })}
              className="sm:w-44"
            />
            <FilterSelect
              label="Department"
              value={state.department}
              all="All departments"
              options={DEPARTMENTS.map((d) => ({ value: d, label: d }))}
              onChange={(v) => onChange({ department: v, page: 1 })}
              className="sm:w-44"
            />
            <FilterSelect
              label="Status"
              value={state.status}
              all="All statuses"
              options={TEAM_STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label }))}
              onChange={(v) => onChange({ status: v as TeamListState["status"], page: 1 })}
              className="col-span-2 sm:col-span-1 sm:w-36"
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

      {!data ? (
        <div className="space-y-3 p-5" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-10">
          <EmptyState
            icon={<SearchX className="size-5" />}
            title={hasFilters ? "No team members match" : "No team members yet"}
            description={
              hasFilters
                ? "Try a different name, role, department or status."
                : "Add your first team member to get started."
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
            <table className="w-full min-w-[880px] text-sm">
              <thead className="border-b border-border bg-surface/60">
                <tr>
                  <SortHeader label="Member" k="name" state={state} onSort={onSort} />
                  <th className={cn(th, "hidden 2xl:table-cell")}>Email</th>
                  <th className={th}>Role</th>
                  <th className={th}>Department</th>
                  <SortHeader label="Status" k="status" state={state} onSort={onSort} />
                  <SortHeader label="Last Login" k="lastLogin" state={state} onSort={onSort} />
                  <SortHeader label="Joined Date" k="joined" state={state} onSort={onSort} />
                  <th className={cn(th, "text-right")}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((m) => (
                  <tr key={m.id} className="transition-colors hover:bg-surface/70">
                    <td className={td}>
                      <button
                        type="button"
                        onClick={() => onView(m.id)}
                        className="flex min-w-0 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                        aria-label={`View ${m.name}`}
                      >
                        <MemberAvatar name={m.name} photo={m.photo} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{m.name}</span>
                          <span className="block max-w-52 truncate text-xs text-muted-foreground">
                            {m.email}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td
                      className={cn(
                        td,
                        "hidden max-w-56 truncate text-muted-foreground 2xl:table-cell",
                      )}
                    >
                      {m.email}
                    </td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {ROLE_LABEL[m.role]}
                      <span className="block text-xs text-muted-foreground">{m.jobTitle}</span>
                    </td>
                    <td className={cn(td, "whitespace-nowrap")}>{m.department}</td>
                    <td className={td}>
                      <ToneBadge
                        tone={STATUS_META[m.status].tone}
                        label={STATUS_META[m.status].label}
                      />
                    </td>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                      {relative(m.lastLoginAt)}
                    </td>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                      {shortDate(m.joinedAt)}
                    </td>
                    <td className={cn(td, "text-right")}>{actionMenu(m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on phones */}
          <ul className="divide-y divide-border/70 md:hidden" aria-label="Team members">
            {rows.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-4 py-4">
                <button
                  type="button"
                  onClick={() => onView(m.id)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left outline-none"
                  aria-label={`View ${m.name}`}
                >
                  <MemberAvatar name={m.name} photo={m.photo} className="size-10" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{m.name}</span>
                      <ToneBadge
                        tone={STATUS_META[m.status].tone}
                        label={STATUS_META[m.status].label}
                      />
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{m.email}</span>
                    <span className="mt-1.5 block text-xs">
                      {ROLE_LABEL[m.role]} · {m.department}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      Last login {relative(m.lastLoginAt).toLowerCase()} · joined{" "}
                      {shortDate(m.joinedAt)}
                    </span>
                  </span>
                </button>
                {actionMenu(m)}
              </li>
            ))}
          </ul>

          <div className="border-t border-border px-5 py-3">
            <AdminPagination
              label="Team members pagination"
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

      <ConfirmDialog
        open={pending?.kind === "deactivate"}
        onOpenChange={(o) => !o && setPending(null)}
        title="Deactivate team member"
        description={
          pending?.kind === "deactivate" ? (
            <>
              Are you sure you want to deactivate this team member?{" "}
              <strong>{pending.member.name}</strong> won't be able to sign in until you activate
              them again.
            </>
          ) : null
        }
        confirmLabel="Deactivate"
        onConfirm={async () => {
          if (pending?.kind !== "deactivate") return;
          try {
            await setStatus.mutateAsync({ id: pending.member.id, status: "inactive" });
          } catch (e) {
            toast.error(errorMessage(e, "Couldn't deactivate. Try again."));
            throw e;
          }
          toast.success("Team member deactivated", {
            description: `${pending.member.name} can no longer sign in.`,
          });
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "delete"}
        onOpenChange={(o) => !o && setPending(null)}
        title="Delete Team Member"
        description={
          pending?.kind === "delete" ? (
            <>
              This action will remove the team member from the platform.{" "}
              <strong>{pending.member.name}</strong> will lose access immediately.
            </>
          ) : null
        }
        confirmLabel="Delete Member"
        destructive
        onConfirm={async () => {
          if (pending?.kind !== "delete") return;
          let removed: TeamMember;
          try {
            removed = await remove.mutateAsync(pending.member.id);
          } catch (e) {
            toast.error(errorMessage(e, "Couldn't delete. Try again."));
            throw e;
          }
          toast("Team member deleted", {
            description: removed.name,
            action: {
              label: "Undo",
              onClick: () =>
                restore.mutate(removed.id, {
                  onError: (e) => toast.error(errorMessage(e, "Couldn't restore. Try again.")),
                }),
            },
          });
        }}
      />
      <ResetPasswordDialog
        member={pending?.kind === "reset" ? pending.member : null}
        onClose={() => setPending(null)}
      />
    </section>
  );
}
