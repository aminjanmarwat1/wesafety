import type { CourseStatus, CoverTone } from "./courseTypes";

export const COURSE_PAGE_SIZES = [10, 25, 50] as const;

export const STATUS_META: Record<CourseStatus, { label: string; className: string; dot: string }> =
  {
    active: {
      label: "Active",
      className: "bg-success-soft text-success border-success/20",
      dot: "bg-success",
    },
    draft: { label: "Draft", className: "bg-info-soft text-info border-info/20", dot: "bg-info" },
    inactive: {
      label: "Inactive",
      className: "bg-warning-soft text-warning border-warning/20",
      dot: "bg-warning",
    },
    archived: {
      label: "Archived",
      className: "bg-muted text-muted-foreground border-border",
      dot: "bg-muted-foreground",
    },
  };

/** Cover gradients (used when no image is uploaded) and category colours. */
export const TONES: Record<CoverTone, { label: string; cover: string; dot: string; soft: string }> =
  {
    blue: {
      label: "Blue",
      cover: "from-blue-500 to-indigo-600",
      dot: "bg-blue-500",
      soft: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
    },
    emerald: {
      label: "Green",
      cover: "from-emerald-500 to-teal-600",
      dot: "bg-emerald-500",
      soft: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
    },
    amber: {
      label: "Amber",
      cover: "from-amber-400 to-orange-500",
      dot: "bg-amber-500",
      soft: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
    },
    violet: {
      label: "Violet",
      cover: "from-violet-500 to-fuchsia-600",
      dot: "bg-violet-500",
      soft: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800",
    },
    rose: {
      label: "Rose",
      cover: "from-rose-500 to-red-600",
      dot: "bg-rose-500",
      soft: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
    },
    cyan: {
      label: "Cyan",
      cover: "from-cyan-500 to-sky-600",
      dot: "bg-cyan-500",
      soft: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800",
    },
    slate: {
      label: "Slate",
      cover: "from-slate-500 to-slate-700",
      dot: "bg-slate-500",
      soft: "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-800",
    },
  };

export const COURSE_TABS = [
  "overview",
  "information",
  "pricing",
  "students",
  "enrollments",
  "sales",
  "affiliates",
  "activity",
] as const;
export type CourseTab = (typeof COURSE_TABS)[number];

export const COURSE_TAB_LABELS: Record<CourseTab, string> = {
  overview: "Overview",
  information: "Course Information",
  pricing: "Pricing",
  students: "Students",
  enrollments: "Enrollments",
  sales: "Sales",
  affiliates: "Affiliate Performance",
  activity: "Activity",
};

export type CourseRowAction = "duplicate" | "activate" | "deactivate" | "archive" | "delete";
