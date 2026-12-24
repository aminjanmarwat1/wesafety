/**
 * Super Admin Courses page ↔ Core PHP API. The page keeps its own view shape (prices shown as
 * "price + original price", duration as "8 Weeks (60 Hours)", names in selects); everything
 * is stored in MySQL through `src/api/courses.ts`.
 */
import { ApiError } from "@/api/client";
import type {
  ApiCourse,
  ApiCourseLevel,
  ApiCourseModule,
  ApiCourseStatus,
  ApiCoverTone,
  ApiDeliveryMode,
  ApiDurationUnit,
  CoursePayload,
} from "@/api/courses";

export type CourseStatus = ApiCourseStatus;
export type CourseLevel = "Beginner" | "Intermediate" | "Advanced" | "All Levels";
export type DeliveryMode =
  | "Online Self-Paced"
  | "Live Virtual Classroom"
  | "In-Person Workshop"
  | "Blended Hybrid";

export type CourseModule = { id: string; title: string; durationHours: number; topicsCount: number };

/** One course as the Super Admin list and form show it. */
export interface Course {
  /** Database id. */
  id: number;
  code: string;
  title: string;
  categoryId: number | null;
  category: string;
  /** What a student pays (the sale price when there is one). */
  price: number;
  /** The regular price when the course is on sale. */
  originalPrice?: number | undefined;
  enrollments: number;
  revenue: number;
  commissionRate: number;
  status: CourseStatus;
  level: CourseLevel;
  deliveryMode: DeliveryMode;
  duration: string;
  language: string;
  instructorId: number | null;
  instructor: string;
  instructorRole: string;
  certificationBody: string;
  shortDescription: string;
  description: string;
  learningOutcomes: string[];
  loyaltyPoints: number | null;
  modules: CourseModule[];
  featured: boolean;
  certificate: boolean;
  bannerTheme: string;
  createdAt: string;
}

/** Accreditation bodies offered in the form (free text is stored, so others still display). */
export const CERTIFICATION_BODIES = [
  "NEBOSH UK Accredited",
  "IOSH Certified",
  "ISO 45001 / IRCA Recognized",
  "TST Academy Verified",
  "OSHA Safety Standards",
  "PMI Professional Development",
] as const;

const LEVELS: Record<ApiCourseLevel, CourseLevel> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  all_levels: "All Levels",
};
const MODES: Record<ApiDeliveryMode, DeliveryMode> = {
  online: "Online Self-Paced",
  live_virtual: "Live Virtual Classroom",
  classroom: "In-Person Workshop",
  blended: "Blended Hybrid",
};
/** Banner theme (form) ↔ cover tone (database, shared with the Admin pages). */
const THEME_TONE: Record<string, ApiCoverTone> = {
  navy: "blue",
  emerald: "emerald",
  purple: "violet",
  amber: "amber",
  crimson: "rose",
};
const invert = <K extends string, V extends string>(map: Record<K, V>) =>
  Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k])) as Record<V, K>;
const LEVELS_TO_API = invert(LEVELS);
const MODES_TO_API = invert(MODES);
const TONE_THEME = invert(THEME_TONE) as Partial<Record<ApiCoverTone, string>>;

const UNIT_LABEL: Record<ApiDurationUnit, [string, string]> = {
  hours: ["Hour", "Hours"],
  days: ["Day", "Days"],
  weeks: ["Week", "Weeks"],
  months: ["Month", "Months"],
};

export function formatDuration(value: number | null, unit: ApiDurationUnit, hours: number | null) {
  if (!value) return hours ? `${hours} Hours` : "";
  const label = UNIT_LABEL[unit][value === 1 ? 0 : 1];
  return `${value} ${label}${hours && unit !== "hours" ? ` (${hours} Hours)` : ""}`;
}

/** "8 Weeks (60 Hours)" → value/unit/hours, or null when it can't be read. */
export function parseDuration(
  text: string,
): { durationValue: number; durationUnit: ApiDurationUnit; durationHours: number | null } | null {
  const m = /^\s*(\d{1,4})\s*(hours?|hrs?|days?|weeks?|wks?|months?)\s*(?:\(\s*(\d{1,4})\s*(?:hours?|hrs?)\s*\))?\s*$/i.exec(
    text,
  );
  if (!m) return null;
  const word = m[2]!.toLowerCase();
  const unit: ApiDurationUnit = word.startsWith("h")
    ? "hours"
    : word.startsWith("d")
      ? "days"
      : word.startsWith("m")
        ? "months"
        : "weeks";
  const value = Number(m[1]);
  return {
    durationValue: value,
    durationUnit: unit,
    durationHours: m[3] ? Number(m[3]) : unit === "hours" ? value : null,
  };
}

export function toCourse(c: ApiCourse): Course {
  const onSale = c.salePrice !== null && c.salePrice < c.price;
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    categoryId: c.categoryId,
    category: c.category?.name ?? "Uncategorised",
    price: c.effectivePrice,
    originalPrice: onSale ? c.price : undefined,
    enrollments: c.enrollmentsCount,
    revenue: c.revenue,
    commissionRate: c.commissionRate,
    status: c.status,
    level: LEVELS[c.level],
    deliveryMode: MODES[c.deliveryMode],
    duration: formatDuration(c.durationValue, c.durationUnit, c.durationHours),
    language: c.language,
    instructorId: c.instructorId,
    instructor: c.instructor?.name ?? "",
    instructorRole: c.instructor?.title ?? "",
    certificationBody: c.awardingBody,
    shortDescription: c.shortDescription,
    description: c.description,
    learningOutcomes: c.learningOutcomes,
    loyaltyPoints: c.loyaltyPoints,
    modules: c.modules.map((m, i) => ({ ...m, id: `mod-${i + 1}` })),
    featured: c.featured,
    certificate: c.certificate,
    bannerTheme: TONE_THEME[c.coverTone] ?? "navy",
    createdAt: new Date(c.createdAt).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
  };
}

export interface CourseFormValues {
  title: string;
  code: string;
  categoryId: number | null;
  level: CourseLevel;
  deliveryMode: DeliveryMode;
  duration: string;
  language: string;
  shortDescription: string;
  description: string;
  learningOutcomes: string[];
  price: number;
  originalPrice: number;
  commissionRate: number;
  loyaltyPoints: number;
  modules: CourseModule[];
  instructorId: number | null;
  certificationBody: string;
  status: CourseStatus;
  featured: boolean;
  bannerTheme: string;
  certificate: boolean;
}

/** Form → payload. The form's "price" is what students pay; a higher original price makes it a sale. */
export function toPayload(v: CourseFormValues, mode: "create" | "edit"): CoursePayload {
  const onSale = v.originalPrice > v.price && v.price > 0;
  const duration = parseDuration(v.duration);
  const modules: ApiCourseModule[] = v.modules.map(({ title, durationHours, topicsCount }) => ({
    title,
    durationHours,
    topicsCount,
  }));
  return {
    ...(mode === "create" && v.code.trim() ? { code: v.code.trim() } : {}),
    title: v.title.trim(),
    categoryId: v.categoryId,
    level: LEVELS_TO_API[v.level],
    deliveryMode: MODES_TO_API[v.deliveryMode],
    // Unreadable durations are caught by the form before saving.
    durationValue: duration?.durationValue ?? null,
    durationUnit: duration?.durationUnit ?? "weeks",
    durationHours: duration?.durationHours ?? null,
    language: v.language,
    shortDescription: v.shortDescription.trim(),
    description: v.description.trim(),
    learningOutcomes: v.learningOutcomes,
    price: onSale ? v.originalPrice : v.price,
    salePrice: onSale ? v.price : null,
    commissionRate: v.commissionRate,
    loyaltyPoints: v.loyaltyPoints,
    modules,
    instructorId: v.instructorId,
    awardingBody: v.certificationBody,
    status: v.status,
    featured: v.status === "active" && v.featured,
    coverTone: THEME_TONE[v.bannerTheme] ?? "blue",
    certificate: v.certificate,
  };
}

/** API field names → this form's field names. */
const FIELD_ALIASES: Record<string, string> = {
  categoryId: "category",
  durationValue: "duration",
  durationUnit: "duration",
  durationHours: "duration",
  salePrice: "price",
  awardingBody: "certificationBody",
  instructorId: "instructor",
};

/** The API's field errors renamed for this form, or null when it isn't a validation error. */
export function formErrors(e: unknown): Record<string, string> | null {
  if (!(e instanceof ApiError) || e.status !== 422 || !e.errors) return null;
  const out: Record<string, string> = {};
  for (const [field, message] of Object.entries(e.errors)) {
    out[FIELD_ALIASES[field] ?? field] ??= message;
  }
  return out;
}

/** The first field error of an API 422 (e.g. "A category with this name already exists."), else the API message. */
export function firstErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.errors) {
    const first = Object.values(e.errors)[0];
    if (first) return first;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}
