import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { TeamPage } from "@/components/super-admin/team/TeamPage";
import {
  DEFAULT_DIR,
  PAGE_SIZES,
  type SortDir,
  type SortKey,
  type TeamListState,
  type TeamTab,
} from "@/components/super-admin/team/teamMeta";
import { DEPARTMENTS, TEAM_ROLES, TEAM_STATUSES, type TeamRole, type TeamStatus } from "@/api/team";
import type { RawSearch } from "@/lib/adminSearch";

interface TeamSearch {
  tab?: "roles" | "apps" | undefined;
  q?: string | undefined;
  role?: TeamRole | undefined;
  department?: string | undefined;
  status?: TeamStatus | undefined;
  sort?: SortKey | undefined;
  dir?: SortDir | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Member open in the details drawer. */
  member?: string | undefined;
}

const SORTS: SortKey[] = ["name", "joined", "lastLogin", "status"];

/**
 * Super Admin → Team. Lives inside the Super Admin layout (`_shell`), so the Super Admin
 * guard protects it even though the address sits under /admin.
 */
export const Route = createFileRoute("/_shell/admin/team")({
  head: () => ({ meta: [{ title: "Team — TST Partner Super Admin" }] }),
  // Tab, filters, sorting, page and the open member live in the URL.
  validateSearch: (s: RawSearch): TeamSearch => {
    const q = s["q"];
    const page = Number(s["page"]);
    const size = Number(s["size"]);
    const member = s["member"];
    return {
      tab: s["tab"] === "roles" || s["tab"] === "apps" ? s["tab"] : undefined,
      q: typeof q === "string" && q.trim() ? q.slice(0, 80) : undefined,
      role: TEAM_ROLES.find((r) => r.value === s["role"])?.value,
      department: DEPARTMENTS.find((d) => d === s["department"]),
      status: TEAM_STATUSES.find((x) => x === s["status"]),
      sort: SORTS.find((x) => x === s["sort"]),
      dir: s["dir"] === "asc" || s["dir"] === "desc" ? s["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: PAGE_SIZES.find((x) => x === size),
      member:
        typeof member === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(member)
          ? member
          : undefined,
    };
  },
  component: TeamRoute,
});

function toState(s: TeamSearch): TeamListState {
  const sort = s.sort ?? "name";
  return {
    q: s.q ?? "",
    role: s.role ?? "all",
    department: s.department ?? "all",
    status: s.status ?? "all",
    sort,
    dir: s.dir ?? DEFAULT_DIR[sort],
    page: s.page ?? 1,
    size: s.size ?? 10,
  };
}

function TeamRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<TeamListState>) =>
      void navigate({
        search: (prev) => {
          const next = { ...toState(prev), ...patch };
          return {
            tab: prev.tab,
            member: prev.member,
            q: next.q.trim() || undefined,
            role: next.role === "all" ? undefined : next.role,
            department: next.department === "all" ? undefined : next.department,
            status: next.status === "all" ? undefined : next.status,
            sort: next.sort === "name" ? undefined : next.sort,
            dir: next.dir === DEFAULT_DIR[next.sort] ? undefined : next.dir,
            page: next.page > 1 ? next.page : undefined,
            size: next.size === 10 ? undefined : next.size,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onTab = useCallback(
    (t: TeamTab) =>
      void navigate({
        search: (prev) => ({ ...prev, tab: t === "members" ? undefined : t }),
        replace: true,
      }),
    [navigate],
  );
  const onMember = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, member: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <TeamPage
      tab={search.tab ?? "members"}
      onTab={onTab}
      state={toState(search)}
      onChange={onChange}
      memberId={search.member ?? null}
      onMember={onMember}
    />
  );
}
