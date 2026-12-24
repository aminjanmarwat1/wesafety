/** Maps Core PHP course data to the Admin Courses view types, and form input back to payloads. */
import { ApiError } from "@/api/client";
import type { ApiCourseCategory } from "@/api/course-categories";
import type { ApiCourseInstructor } from "@/api/course-instructors";
import type {
  ApiCourse,
  ApiCourseLevel,
  ApiDeliveryMode,
  CourseDetail,
  CourseList,
  CoursePayload,
} from "@/api/courses";
import { FieldError } from "@/services/adminStudentsApi";
import type {
  CategoryWithCounts,
  Course,
  CourseInput,
  CourseLevel,
  CourseListResult,
  CourseProfile,
  CourseRow,
  DeliveryMode,
  InstructorWithCounts,
} from "./courseTypes";

const LEVELS: Record<ApiCourseLevel, CourseLevel> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  all_levels: "All levels",
};
const MODES: Record<ApiDeliveryMode, DeliveryMode> = {
  online: "Online",
  live_virtual: "Live online",
  classroom: "Classroom",
  blended: "Blended",
};
const invert = <K extends string, V extends string>(map: Record<K, V>) =>
  Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k])) as Record<V, K>;
const LEVELS_TO_API = invert(LEVELS);
const MODES_TO_API = invert(MODES);

/** Field names the API uses that the Admin form calls something else. */
const FIELD_ALIASES: Record<string, string> = {
  shortDescription: "subtitle",
  durationValue: "durationWeeks",
  durationHours: "hours",
  coverTone: "cover",
  code: "title",
};

/** A FieldError carrying every field the API rejected (forms show them all). */
export class CourseFieldErrors extends FieldError {
  readonly errors: Record<string, string>;
  constructor(field: string, message: string, errors: Record<string, string>) {
    super(field, message);
    this.errors = errors;
  }
}

/** API 422 → CourseFieldErrors (with Admin field names); anything else keeps the API's safe message. */
export async function withCourseFieldErrors<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && e.errors && Object.keys(e.errors).length) {
      const errors: Record<string, string> = {};
      for (const [field, message] of Object.entries(e.errors)) {
        errors[FIELD_ALIASES[field] ?? field] ??= message;
      }
      const [field, message] = Object.entries(errors)[0] as [string, string];
      throw new CourseFieldErrors(field, message, errors);
    }
    throw e;
  }
}

/** Weeks shown in the Admin form for any stored duration unit. */
function weeksOf(value: number | null, unit: ApiCourse["durationUnit"], hours: number | null) {
  if (!value) return hours ? Math.max(1, Math.round(hours / 8)) : 1;
  switch (unit) {
    case "weeks":
      return value;
    case "months":
      return Math.min(104, value * 4);
    case "days":
      return Math.max(1, Math.round(value / 7));
    default:
      return Math.max(1, Math.round(value / 40));
  }
}

export function toCourse(c: ApiCourse): Course {
  return {
    id: String(c.id),
    code: c.code,
    title: c.title,
    shortTitle: c.shortTitle === c.title ? "" : c.shortTitle,
    subtitle: c.shortDescription,
    description: c.description,
    categoryId: c.categoryId ? String(c.categoryId) : "",
    instructorId: c.instructorId ? String(c.instructorId) : "",
    level: LEVELS[c.level],
    deliveryMode: MODES[c.deliveryMode],
    durationWeeks: weeksOf(c.durationValue, c.durationUnit, c.durationHours),
    hours: c.durationHours ?? 0,
    duration: { value: c.durationValue, unit: c.durationUnit },
    language: c.language,
    awardingBody: c.awardingBody,
    certificate: c.certificate,
    intakes: c.intakes,
    price: c.price,
    salePrice: c.salePrice,
    installments: c.installments,
    affiliateCommission: c.commissionRate,
    status: c.status,
    featured: c.featured,
    cover: c.coverTone,
    image: c.imageUrl,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    publishedAt: c.publishedAt,
  };
}

export function toRow(c: ApiCourse): CourseRow {
  return {
    id: String(c.id),
    code: c.code,
    title: c.title,
    cover: c.coverTone,
    image: c.imageUrl,
    categoryId: c.categoryId ? String(c.categoryId) : "",
    categoryName: c.category?.name ?? "Uncategorised",
    categoryColor: c.category?.color ?? "slate",
    instructorId: c.instructorId ? String(c.instructorId) : "",
    instructorName: c.instructor?.name ?? "Unassigned",
    price: c.price,
    salePrice: c.salePrice,
    students: c.studentsCount,
    enrollments: c.enrollmentsCount,
    status: c.status,
    featured: c.featured,
    updatedAt: c.updatedAt,
  };
}

export function toListResult(list: CourseList): CourseListResult {
  return {
    items: list.items.map(toRow),
    total: list.pagination.total,
    page: list.pagination.page,
    pageCount: list.pagination.totalPages,
    stats: {
      total: list.stats.total,
      active: list.stats.active,
      draft: list.stats.draft,
      inactive: list.stats.inactive,
      archived: list.stats.archived,
    },
  };
}

export function toProfile(d: CourseDetail): CourseProfile {
  const c = d.course;
  return {
    course: toCourse(c),
    category: c.category
      ? { id: String(c.category.id), name: c.category.name, color: c.category.color, description: "", createdAt: "" }
      : null,
    instructor: c.instructor
      ? { id: String(c.instructor.id), name: c.instructor.name, title: c.instructor.title, email: c.instructor.email, bio: c.instructor.bio, joinedAt: "" }
      : null,
    stats: d.stats,
    enrollments: d.enrollments.map((e) => ({
      amount: e.amount,
      student: e.student,
      enrollment: {
        id: e.id,
        courseId: String(c.id),
        intake: e.intake,
        completedAt: e.completedAt,
        cancelledAt: e.cancelledAt,
        status: e.status,
        progress: e.progress,
        enrolledAt: e.enrolledAt,
      },
    })),
    sales: d.sales,
    affiliates: d.affiliates,
    activity: d.activity,
  };
}

export function toCategory(c: ApiCourseCategory): CategoryWithCounts {
  return {
    id: String(c.id),
    name: c.name,
    description: c.description,
    color: c.color,
    createdAt: c.createdAt,
    courseCount: c.courseCount,
    studentCount: c.studentCount,
  };
}

export function toInstructor(i: ApiCourseInstructor): InstructorWithCounts {
  return {
    id: String(i.id),
    name: i.name,
    title: i.title,
    email: i.email,
    bio: i.bio,
    joinedAt: i.createdAt,
    courseCount: i.courseCount,
    publishedCount: i.activeCourseCount,
    studentCount: i.studentCount,
    categories: i.categories,
  };
}


/** Admin form values → API payload (the image is uploaded separately). */
export function toPayload(input: CourseInput): CoursePayload {
  const keepDuration =
    input.duration.value !== null &&
    weeksOf(input.duration.value, input.duration.unit, input.hours) === input.durationWeeks;
  return {
    title: input.title,
    shortTitle: input.shortTitle,
    shortDescription: input.subtitle,
    description: input.description,
    categoryId: input.categoryId ? Number(input.categoryId) : null,
    instructorId: input.instructorId ? Number(input.instructorId) : null,
    level: LEVELS_TO_API[input.level],
    deliveryMode: MODES_TO_API[input.deliveryMode],
    language: input.language,
    durationValue: keepDuration ? input.duration.value : input.durationWeeks,
    durationUnit: keepDuration ? input.duration.unit : "weeks",
    durationHours: input.hours,
    awardingBody: input.awardingBody,
    certificate: input.certificate,
    intakes: input.intakes,
    price: input.price,
    salePrice: input.salePrice,
    installments: input.installments,
    status: input.status,
    featured: input.featured,
    coverTone: input.cover,
  };
}
