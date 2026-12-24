/**
 * Super Admin → Team, backed by the Core PHP API (/api/team). Types, the form's
 * client-side checks (the API re-validates everything, including uniqueness) and the calls.
 */

import { ApiError, http } from "./client";

export type TeamRole = "admin" | "salesAgent" | "support" | "finance" | "marketing";
export type TeamStatus = "active" | "inactive" | "pending";

export const TEAM_ROLES: { value: TeamRole; label: string; description: string }[] = [
  {
    value: "admin",
    label: "Admin / Manager",
    description: "Runs day-to-day operations across the platform.",
  },
  {
    value: "salesAgent",
    label: "Sales Agent",
    description: "Works leads and customers, and places orders.",
  },
  {
    value: "support",
    label: "Support",
    description: "Helps learners with accounts, orders and enrollments.",
  },
  {
    value: "finance",
    label: "Finance",
    description: "Handles commissions, wallets, payouts and reporting.",
  },
  {
    value: "marketing",
    label: "Marketing",
    description: "Manages affiliates, referrals and campaigns.",
  },
];

export const TEAM_STATUSES: TeamStatus[] = ["active", "inactive", "pending"];

export const DEPARTMENTS = [
  "Management",
  "Sales",
  "Customer Support",
  "Finance",
  "Marketing",
  "Operations",
] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** The API uses snake_case role slugs; the UI keeps its camelCase values. */
const TO_API: Record<TeamRole, string> = {
  admin: "admin",
  salesAgent: "sales_agent",
  support: "support",
  finance: "finance",
  marketing: "marketing",
};
const FROM_API = Object.fromEntries(Object.entries(TO_API).map(([k, v]) => [v, k])) as Record<
  string,
  TeamRole
>;
export const roleToApi = (role: TeamRole) => TO_API[role];
export const roleFromApi = (slug: string): TeamRole => FROM_API[slug] ?? "admin";

export interface TeamMember {
  /** Public id (UUID). */
  id: string;
  name: string;
  email: string;
  phone: string;
  username: string;
  role: TeamRole;
  department: Department;
  jobTitle: string;
  status: TeamStatus;
  /** URL of the stored photo, or a data URL while editing. */
  photo: string | null;
  joinedAt: string;
  /** Null for invited members who haven't signed in yet. */
  lastLoginAt: string | null;
  lastActivityAt: string | null;
  mustChangePassword: boolean;
}

export interface TeamActivity {
  id: string;
  action: string;
  title: string;
  detail: string;
  at: string;
}

export interface TeamSummary {
  total: number;
  byStatus: Record<TeamStatus, number>;
  byRole: Record<TeamRole, number>;
}

export interface TeamPage {
  items: TeamMember[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  summary: TeamSummary;
}

export interface TeamListQuery {
  q: string;
  role: TeamRole | "all";
  department: string;
  status: TeamStatus | "all";
  sort: "name" | "joined" | "lastLogin" | "status";
  dir: "asc" | "desc";
  page: number;
  size: number;
}

// ---------------------------------------------------------------------------
// Client-side checks (instant feedback; the API is the authority)
// ---------------------------------------------------------------------------

export interface MemberInput {
  name: string;
  email: string;
  phone: string;
  department: Department | "";
  jobTitle: string;
  role: TeamRole | "";
  status: TeamStatus;
  photo: string | null;
}

export interface NewMemberInput extends MemberInput {
  username: string;
  password: string;
}

/** Thrown when the API rejects fields (422); `errors` has every field message. */
export class TeamFieldError extends Error {
  constructor(
    public field: string,
    message: string,
    public errors: Record<string, string> = { [field]: message },
  ) {
    super(message);
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateMember(m: MemberInput): Partial<Record<keyof NewMemberInput, string>> {
  const e: Partial<Record<keyof NewMemberInput, string>> = {};
  const name = m.name.trim();
  if (!name) e.name = "Full name is required.";
  else if (name.length < 3) e.name = "Enter the member's full name.";
  else if (name.length > 60) e.name = "Keep the name under 60 characters.";
  const email = m.email.trim().toLowerCase();
  if (!email) e.email = "Email is required.";
  else if (!EMAIL.test(email)) e.email = "Enter a valid email address.";
  const digits = m.phone.replace(/\D/g, "");
  if (!m.phone.trim()) e.phone = "Phone number is required.";
  else if (!/^\+?[\d\s()-]+$/.test(m.phone) || digits.length < 10 || digits.length > 15)
    e.phone = "Enter a valid phone number, e.g. +92 300 1234567.";
  if (!m.department) e.department = "Choose a department.";
  if (!m.jobTitle.trim()) e.jobTitle = "Job title is required.";
  if (!m.role) e.role = "Choose a role.";
  else if (!TEAM_ROLES.some((r) => r.value === m.role)) e.role = "That role can't be assigned.";
  return e;
}

export function validateUsername(username: string): string | null {
  const u = username.trim();
  if (!u) return "Username is required.";
  if (!/^[a-z0-9._]{3,30}$/.test(u))
    return "Use 3–30 lowercase letters, numbers, dots or underscores.";
  return null;
}

/**
 * A random temporary password that meets the default policy (12 characters, every class),
 * generated in the browser — the Super Admin shares it, the API only stores its hash.
 */
export function generateTemporaryPassword(): string {
  const sets = ["ABCDEFGHJKMNPQRSTUVWXYZ", "abcdefghjkmnpqrstuvwxyz", "23456789", "!@#$%&*?"];
  const all = sets.join("");
  const rand = (n: number) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0]! % n;
  };
  const chars = sets.map((s) => s[rand(s.length)]!);
  while (chars.length < 12) chars.push(all[rand(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

/** Suggests a username from an email (the API reports it if it's taken). */
export function suggestUsername(nameOrEmail: string): string {
  return (
    nameOrEmail
      .split("@")[0]!
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 24) || "member"
  );
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

type ApiMember = Omit<TeamMember, "role"> & { role: string };

const toMember = (m: ApiMember): TeamMember => ({ ...m, role: roleFromApi(m.role) });

function toBody(input: MemberInput) {
  return {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    department: input.department,
    jobTitle: input.jobTitle.trim(),
    role: input.role ? roleToApi(input.role) : "",
    status: input.status,
    photo: input.photo,
  };
}

/** Field errors come back as TeamFieldError; everything else stays an ApiError. */
async function withFieldErrors<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && e.firstField) {
      const [field, message] = e.firstField;
      throw new TeamFieldError(field, message, e.errors);
    }
    throw e;
  }
}

export const teamApi = {
  list: async (q: TeamListQuery): Promise<TeamPage> => {
    const data = await http.get<
      Omit<TeamPage, "items" | "summary"> & {
        items: ApiMember[];
        summary: Omit<TeamSummary, "byRole"> & { byRole: Record<string, number> };
      }
    >("/api/team", {
      q: q.q.trim(),
      role: q.role === "all" ? "" : roleToApi(q.role),
      department: q.department === "all" ? "" : q.department,
      status: q.status === "all" ? "" : q.status,
      sort: q.sort,
      dir: q.dir,
      page: q.page,
      per_page: q.size,
    });
    const byRole = Object.fromEntries(TEAM_ROLES.map((r) => [r.value, 0])) as Record<
      TeamRole,
      number
    >;
    for (const [slug, n] of Object.entries(data.summary.byRole)) byRole[roleFromApi(slug)] = n;
    return { ...data, items: data.items.map(toMember), summary: { ...data.summary, byRole } };
  },

  member: async (id: string) => {
    try {
      const d = await http.get<{
        member: ApiMember;
        activity: TeamActivity[];
        summary: { logins: number; actions30d: number };
      }>(`/api/team/${encodeURIComponent(id)}`);
      return { ...d, member: toMember(d.member) };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },

  create: (input: NewMemberInput) =>
    withFieldErrors(
      http
        .post<ApiMember>("/api/team", {
          ...toBody(input),
          username: input.username.trim(),
          password: input.password,
        })
        .then(toMember),
    ),

  update: (id: string, input: MemberInput) =>
    withFieldErrors(
      http.put<ApiMember>(`/api/team/${encodeURIComponent(id)}`, toBody(input)).then(toMember),
    ),

  setStatus: (id: string, status: "active" | "inactive") =>
    http
      .post<ApiMember>(
        `/api/team/${encodeURIComponent(id)}/${status === "active" ? "activate" : "deactivate"}`,
      )
      .then(toMember),

  /**
   * Sets the temporary password the Super Admin chose, requires a new password at the
   * member's next sign-in and signs them out everywhere. The API never returns a password.
   */
  resetPassword: (id: string, temporaryPassword: string) =>
    withFieldErrors(
      http.post<{ email: string; mustChangePassword: true; sessionsRevoked: number }>(
        `/api/team/${encodeURIComponent(id)}/reset-password`,
        { temporaryPassword },
      ),
    ),

  /** Soft delete; `restore` undoes it. */
  remove: (id: string) =>
    http.delete<ApiMember>(`/api/team/${encodeURIComponent(id)}`).then(toMember),

  restore: (id: string) =>
    http.post<ApiMember>(`/api/team/${encodeURIComponent(id)}/restore`).then(toMember),

  /** Assigned roles, available portals, permission summary and the roles that can be added (Stage 1.3.2). */
  roles: (id: string) => http.get<MemberRoles>(`/api/team/${encodeURIComponent(id)}/roles`),

  /** Adds an additional role. `confirm` is required when the role brings sensitive permissions. */
  grantRole: (id: string, role: string, confirm: boolean) =>
    http.post<MemberRoles>(`/api/team/${encodeURIComponent(id)}/roles`, { role, confirm }),

  /** Removes an additional role (the primary role is changed with Edit). */
  revokeRole: (id: string, role: string) =>
    http.delete<MemberRoles>(
      `/api/team/${encodeURIComponent(id)}/roles/${encodeURIComponent(role)}`,
    ),
};

// ---------------------------------------------------------------------------
// Additional roles (Stage 1.3.2). The API decides everything shown here: which roles grant,
// the portals and the effective permissions. The UI only displays it.
// ---------------------------------------------------------------------------

export interface MemberRoleEntry {
  slug: string;
  name: string;
  portal: string | null;
  primary: boolean;
  active: boolean;
  /** Whether the role currently gives access (false: disabled, or doesn't apply). */
  granting: boolean;
  /** Why it doesn't grant: inactive | no_portal | other_portal | protected | not_assignable | super_admin_exclusive. */
  reason: string | null;
  assignedAt: string | null;
}

export interface MemberRoles {
  member: { id: string; name: string; email: string };
  roles: MemberRoleEntry[];
  portals: string[];
  permissions: { total: number; modules: Record<string, string[]>; sensitive: string[] };
  assignable: { slug: string; name: string; adds: string[]; sensitive: string[] }[];
  multiRole: { supported: boolean; reason: string | null };
}
