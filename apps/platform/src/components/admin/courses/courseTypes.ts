/**
 * View types for the Admin Courses pages. The data comes from the Core PHP API
 * (`src/api/courses.ts`) through `courseAdapters.ts`; these shapes are what the existing
 * components render and edit.
 */
import type { ApiDurationUnit } from "@/api/courses";

export type CourseStatus = "active" | "draft" | "inactive" | "archived";
export type CourseLevel = "Beginner" | "Intermediate" | "Advanced" | "All levels";
export type DeliveryMode = "Online" | "Live online" | "Classroom" | "Blended";
export type CoverTone = "blue" | "emerald" | "amber" | "violet" | "rose" | "cyan" | "slate";

export interface Course {
  /** Database id (as a string, for routes). */
  id: string;
  code: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  description: string;
  categoryId: string;
  instructorId: string;
  level: CourseLevel;
  deliveryMode: DeliveryMode;
  durationWeeks: number;
  hours: number;
  /** The stored duration, kept so saving without touching "weeks" doesn't rewrite it. */
  duration: { value: number | null; unit: ApiDurationUnit };
  language: string;
  awardingBody: string;
  certificate: boolean;
  intakes: string[];
  price: number;
  salePrice: number | null;
  installments: boolean;
  /** Set by a Super Admin; Admins only see it. */
  affiliateCommission: number;
  status: CourseStatus;
  featured: boolean;
  cover: CoverTone;
  /** Stored image URL, or a data URL the user just picked (uploaded on save). */
  image: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface CourseCategory {
  id: string;
  name: string;
  description: string;
  color: CoverTone;
  createdAt: string;
}

export interface Instructor {
  id: string;
  name: string;
  title: string;
  email: string;
  bio: string;
  joinedAt: string;
}

export type CourseSortKey = "title" | "price" | "students" | "enrollments" | "updated";

export interface CourseListQuery {
  search: string;
  status: CourseStatus | "all";
  categoryId: string | "all";
  instructorId: string | "all";
  sort: CourseSortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface CourseRow {
  id: string;
  code: string;
  title: string;
  cover: CoverTone;
  image: string | null;
  categoryId: string;
  categoryName: string;
  categoryColor: CoverTone;
  instructorId: string;
  instructorName: string;
  price: number;
  salePrice: number | null;
  students: number;
  enrollments: number;
  status: CourseStatus;
  featured: boolean;
  updatedAt: string;
}

export interface CourseListResult {
  items: CourseRow[];
  total: number;
  page: number;
  pageCount: number;
  stats: { total: number; active: number; draft: number; inactive: number; archived: number };
}

export type CourseInput = Omit<
  Course,
  "id" | "code" | "createdAt" | "updatedAt" | "publishedAt" | "affiliateCommission"
>;

export interface CourseEnrollmentRecord {
  enrollment: {
    id: string;
    courseId: string;
    intake: string;
    completedAt: string | null;
    cancelledAt: string | null;
    status: "active" | "pending" | "completed" | "cancelled";
    progress: number;
    enrolledAt: string;
  };
  student: { id: string; name: string; email: string; status: string; city: string };
}

export interface CourseProfile {
  course: Course;
  category: CourseCategory | null;
  instructor: Instructor | null;
  stats: {
    students: number;
    activeEnrollments: number;
    completed: number;
    totalEnrollments: number;
    completionRate: number;
    averageProgress: number;
    revenue: number;
  };
  enrollments: (CourseEnrollmentRecord & { amount: number })[];
  sales: {
    months: { month: string; revenue: number; orders: number }[];
    orders: number;
    refunds: number;
    averageOrder: number;
  };
  affiliates: {
    name: string;
    clicks: number;
    signups: number;
    conversions: number;
    revenue: number;
    commission: number;
  }[];
  activity: {
    id: string;
    text: string;
    at: string;
    kind: "created" | "published" | "updated" | "enrollment" | "archived";
  }[];
}

export interface CategoryWithCounts extends CourseCategory {
  courseCount: number;
  studentCount: number;
}

export interface InstructorWithCounts extends Instructor {
  courseCount: number;
  publishedCount: number;
  studentCount: number;
  categories: string[];
}

export type CategoryInput = Pick<CourseCategory, "name" | "description" | "color">;

export const effectivePrice = (course: Pick<Course, "price" | "salePrice">) =>
  course.salePrice !== null && course.salePrice < course.price ? course.salePrice : course.price;

export function emptyCourseInput(): CourseInput {
  return {
    title: "",
    shortTitle: "",
    subtitle: "",
    description: "",
    categoryId: "",
    instructorId: "",
    level: "Beginner",
    deliveryMode: "Online",
    durationWeeks: 4,
    hours: 32,
    duration: { value: null, unit: "weeks" },
    language: "English",
    awardingBody: "TST Partner",
    certificate: true,
    intakes: [],
    price: 0,
    salePrice: null,
    installments: false,
    status: "draft",
    featured: false,
    cover: "blue",
    image: null,
  };
}

export function courseToInput(course: Course): CourseInput {
  const {
    id: _id,
    code: _code,
    createdAt: _c,
    updatedAt: _u,
    publishedAt: _p,
    affiliateCommission: _a,
    ...input
  } = course;
  return { ...input, intakes: [...input.intakes], duration: { ...input.duration } };
}
