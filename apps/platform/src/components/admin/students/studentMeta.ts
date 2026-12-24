import type { GroupColor, SortKey, StudentGroup } from "@/services/adminStudentsApi";

export type ColumnKey =
  "id" | "email" | "phone" | "courses" | "enrollment" | "group" | "status" | "joined";

/** Toggleable table columns (Student and Actions are always shown). */
export const COLUMNS: { key: ColumnKey; label: string; sort?: SortKey }[] = [
  { key: "id", label: "Learner No.", sort: "id" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "courses", label: "Courses", sort: "courses" },
  { key: "enrollment", label: "Enrollment" },
  { key: "group", label: "Group" },
  { key: "status", label: "Account", sort: "status" },
  { key: "joined", label: "Registered", sort: "joined" },
];

/** Group is extra detail, so it starts hidden. */
export const DEFAULT_COLUMNS: ColumnKey[] = [
  "id",
  "email",
  "phone",
  "courses",
  "enrollment",
  "status",
  "joined",
];

export type RowAction = "enroll" | "group" | "toggleStatus" | "delete";

export const GROUP_COLORS: Record<GroupColor, { label: string; dot: string; badge: string }> = {
  blue: {
    label: "Blue",
    dot: "bg-blue-500",
    badge:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
  },
  emerald: {
    label: "Green",
    dot: "bg-emerald-500",
    badge:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
  },
  amber: {
    label: "Amber",
    dot: "bg-amber-500",
    badge:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
  },
  violet: {
    label: "Violet",
    dot: "bg-violet-500",
    badge:
      "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800",
  },
  rose: {
    label: "Rose",
    dot: "bg-rose-500",
    badge:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
  },
  cyan: {
    label: "Cyan",
    dot: "bg-cyan-500",
    badge:
      "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800",
  },
};

export const STUDENT_PAGE_SIZES = [10, 25, 50] as const;

export const PROFILE_TABS = [
  "overview",
  "courses",
  "orders",
  "activity",
  "referrals",
  "loyalty",
] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export function formatDay(iso: string) {
  if (!iso) return "—";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function groupById(groups: StudentGroup[] | undefined, id: string | null) {
  return id ? (groups?.find((group) => group.id === id) ?? null) : null;
}

/** Escapes a value for CSV (quotes, commas, newlines). */
function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
