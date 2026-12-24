import { DEFAULT_PASSWORD_POLICY, type PasswordPolicy } from "@/api/auth";
import type { PlatformSettings } from "@/api/settings";

const pkr = (n: number) => `PKR ${n.toLocaleString("en-US")}`;

/** Readable names for the permission modules (Roles & Permissions). */
const MODULE_LABEL: Record<string, string> = {
  students: "students",
  courses: "courses",
  orders: "orders",
  enrollments: "enrollments",
  affiliates: "affiliates",
  referrals: "referrals",
  campaigns: "campaigns",
  sales_agents: "sales agents",
  leads: "leads",
  customers: "customers",
  commissions: "commissions",
  commission_rules: "commission rules",
  wallets: "wallets",
  payouts: "payouts",
  transactions: "transactions",
  reports: "reports",
  financial_reports: "financial reports",
  loyalty: "loyalty",
  payments: "payments",
};

/** What your role can do, from the permissions it has on the server. */
export function roleCan(permissions: string[]): string[] {
  const manage = new Set<string>();
  const view = new Set<string>();
  for (const p of permissions) {
    const [module, action] = p.split(".");
    if (!module || !MODULE_LABEL[module]) continue;
    if (action === "view") view.add(module);
    else manage.add(module);
  }
  const label = (s: Set<string>) =>
    [...s].map((m) => MODULE_LABEL[m]!).sort((a, b) => a.localeCompare(b));
  const out: string[] = [];
  const m = label(manage);
  const v = label(new Set([...view].filter((x) => !manage.has(x))));
  if (m.length) out.push(`Manage ${m.join(", ")}`);
  if (v.length) out.push(`View ${v.join(", ")}`);
  return out;
}

/** The limits the API enforces for staff other than the Super Admin (server configuration). */
export function roleLimits(p: PlatformSettings): { label: string; value: string }[] {
  return [
    { label: "Refunds", value: `Up to ${pkr(p.orders.adminRefundLimit)}` },
    { label: "Affiliate commission rate", value: `Up to ${p.commissions.adminMaxRate}%` },
    { label: "Sales agent commission rate", value: `Up to ${p.sales.adminMaxRate}%` },
    { label: "Flat-fee commission rules", value: `Up to ${pkr(p.commissions.adminMaxFixed)}` },
    {
      label: "Loyalty point adjustments",
      value: `Up to ${p.loyalty.adminAdjustLimit.toLocaleString("en-US")} points`,
    },
    {
      label: "Reward prices",
      value: `Up to ${p.loyalty.adminRewardLimit.toLocaleString("en-US")} points`,
    },
  ];
}

export const ROLE_CANNOT = [
  "Manage users, roles and permissions",
  "Change platform settings",
  "Anything your role doesn't have a permission for",
];

export const DEPARTMENTS_NOTE = "Your role and department are managed by a Super Admin.";
export const dateTime = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const longDate = (v: string) =>
  new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });

export function ago(v: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(v).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 2) return "Just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  const months = Math.floor(d / 30);
  return d === 1
    ? "Yesterday"
    : d < 30
      ? `${d} days ago`
      : months === 1
        ? "1 month ago"
        : `${months} months ago`;
}

/**
 * 0–4 score with a label, for the password strength meter. `checks` are the rules the server's
 * current policy enforces (pass `usePasswordPolicy()`; the Super Admin can change it in Settings).
 */
export function passwordStrength(pw: string, policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY) {
  const upper = /[A-Z]/.test(pw);
  const lower = /[a-z]/.test(pw);
  const caseLabel =
    policy.requireUpper && policy.requireLower
      ? "Upper- and lower-case letters"
      : policy.requireUpper
        ? "An upper-case letter"
        : "A lower-case letter";
  const checks = [
    {
      id: "length",
      label: `At least ${policy.minLength} characters`,
      ok: pw.length >= policy.minLength,
      on: true,
    },
    {
      id: "case",
      label: caseLabel,
      ok: (!policy.requireUpper || upper) && (!policy.requireLower || lower),
      on: policy.requireUpper || policy.requireLower,
    },
    { id: "number", label: "A number", ok: /\d/.test(pw), on: policy.requireNumber },
    { id: "symbol", label: "A symbol", ok: /[^A-Za-z0-9]/.test(pw), on: policy.requireSymbol },
  ]
    .filter((c) => c.on)
    .map(({ id, label, ok }) => ({ id, label, ok }));
  // The meter rewards variety and length whatever the policy requires.
  const variety = [upper && lower, /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
  const score = (pw.length >= policy.minLength ? 1 : 0) + variety + (pw.length >= 14 ? 1 : 0);
  const label = !pw
    ? ""
    : score <= 1
      ? "Weak"
      : score === 2
        ? "Fair"
        : score === 3
          ? "Good"
          : "Strong";
  return { checks, score: Math.min(4, score), label };
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "A";
