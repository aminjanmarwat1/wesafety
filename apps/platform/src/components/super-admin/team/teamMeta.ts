import { TEAM_ROLES, type TeamRole, type TeamStatus } from "@/api/team";

export const ROLE_LABEL = Object.fromEntries(TEAM_ROLES.map((r) => [r.value, r.label])) as Record<
  TeamRole,
  string
>;

export const STATUS_META: Record<
  TeamStatus,
  { label: string; tone: "success" | "neutral" | "warning" }
> = {
  active: { label: "Active", tone: "success" },
  inactive: { label: "Inactive", tone: "neutral" },
  pending: { label: "Pending", tone: "warning" },
};

export type TeamTab = "members" | "roles" | "apps";

export type SortKey = "name" | "joined" | "lastLogin" | "status";
export type SortDir = "asc" | "desc";

export const SORT_LABEL: Record<SortKey, string> = {
  name: "Name",
  joined: "Joined date",
  lastLogin: "Last login",
  status: "Status",
};

/** Team Members view, as kept in the URL (and sent to GET /api/team). */
export interface TeamListState {
  q: string;
  role: TeamRole | "all";
  department: string;
  status: TeamStatus | "all";
  sort: SortKey;
  dir: SortDir;
  page: number;
  size: number;
}

export const PAGE_SIZES = [10, 20, 50] as const;

export const EMPTY_TEAM_FILTERS: Pick<TeamListState, "q" | "role" | "department" | "status"> = {
  q: "",
  role: "all",
  department: "all",
  status: "all",
};

/** Natural default direction for each column. */
export const DEFAULT_DIR: Record<SortKey, SortDir> = {
  name: "asc",
  joined: "desc",
  lastLogin: "desc",
  status: "asc",
};

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const dateTime = (iso: string) =>
  `${shortDate(iso)}, ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

export function relative(iso: string | null) {
  if (!iso) return "Never";
  const mins = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 30) return `${d} days ago`;
  const m = Math.round(d / 30);
  if (m < 12) return `${m} month${m === 1 ? "" : "s"} ago`;
  const y = Math.round(m / 12);
  return `${y} year${y === 1 ? "" : "s"} ago`;
}
