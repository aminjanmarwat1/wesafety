import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/api/client";
import { courseCategoriesApi } from "@/api/course-categories";
import { courseInstructorsApi } from "@/api/course-instructors";
import { coursesApi, type ApiCourse, type CourseSort } from "@/api/courses";
import {
  toCategory,
  toCourse,
  toInstructor,
  toListResult,
  toPayload,
  toProfile,
  withCourseFieldErrors,
} from "@/components/admin/courses/courseAdapters";
import type {
  CategoryInput,
  Course,
  CourseInput,
  CourseListQuery,
  CourseStatus,
} from "@/components/admin/courses/courseTypes";
import type { MockScenario } from "@/services/adminDashboardApi";

/** Pages read and change courses only through these hooks (Core PHP API via src/api/courses.ts). */

export function useCoursesList(query: CourseListQuery, scenario: MockScenario = "default") {
  const result = useQuery({
    queryKey: ["admin-courses", "list", query, scenario],
    queryFn: async () => {
      // `?mock=error|empty` still previews those states without touching the data.
      if (scenario === "error") throw new Error("Preview of the error state.");
      const list = await coursesApi.list({
        q: query.search.trim() || undefined,
        status: query.status === "all" ? undefined : query.status,
        category: query.categoryId === "all" ? undefined : query.categoryId,
        instructor: query.instructorId === "all" ? undefined : query.instructorId,
        sort: query.sort as CourseSort,
        dir: query.dir,
        page: query.page,
        per_page: query.pageSize,
      });
      const result = toListResult(list);
      return scenario === "empty" ? { ...result, items: [], total: 0 } : result;
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

export function useCourseProfile(id: string) {
  const result = useQuery({
    queryKey: ["admin-courses", "profile", id],
    queryFn: async () => {
      try {
        return toProfile(await coursesApi.get(id));
      } catch (e) {
        // A missing course is "not found", not an error state.
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useCourseCategories() {
  const result = useQuery({
    queryKey: ["admin-courses", "categories"],
    queryFn: async () => (await courseCategoriesApi.list()).map(toCategory),
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useInstructors() {
  const result = useQuery({
    queryKey: ["admin-courses", "instructors"],
    queryFn: async () => (await courseInstructorsApi.list()).map(toInstructor),
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

/** A save result: the course, plus why the image couldn't be uploaded (the course is saved either way). */
export interface CourseSaveResult {
  course: Course;
  imageError: string | null;
}

/**
 * All course/category changes. Students read course titles and statuses too, so both
 * modules' caches are refreshed after every change.
 */
export function useCourseMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-courses"] }),
        queryClient.invalidateQueries({ queryKey: ["courses"] }),
        // Students show course titles; refetch now so they're current on the next visit.
        queryClient.invalidateQueries({ queryKey: ["admin-students"], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["students"], refetchType: "all" }),
      ]);
      return result;
    }

    /** Uploads a newly picked image (data URL) or removes a cleared one. */
    async function syncImage(saved: ApiCourse, image: string | null, previous: string | null) {
      try {
        if (image?.startsWith("data:")) return { saved: await coursesApi.uploadImage(saved.id, image), imageError: null };
        if (image === null && previous) return { saved: await coursesApi.removeImage(saved.id), imageError: null };
      } catch (e) {
        return { saved, imageError: errorMessage(e, "The image couldn't be uploaded.") };
      }
      return { saved, imageError: null };
    }

    async function save(id: string | null, input: CourseInput, previousImage: string | null): Promise<CourseSaveResult> {
      const payload = toPayload(input);
      const saved = await withCourseFieldErrors(
        id ? coursesApi.update(id, payload) : coursesApi.create(payload),
      );
      const { saved: final, imageError } = await syncImage(saved, input.image, previousImage);
      return { course: toCourse(final), imageError };
    }

    async function setStatus(id: string, status: CourseStatus) {
      const request =
        status === "active"
          ? coursesApi.activate(id)
          : status === "inactive"
            ? coursesApi.deactivate(id)
            : status === "archived"
              ? coursesApi.archive(id)
              : coursesApi.update(id, { status });
      return toCourse(await request);
    }

    return {
      create: (input: CourseInput) => run(save(null, input, null)),
      update: (id: string, input: CourseInput, previousImage: string | null) =>
        run(save(id, input, previousImage)),
      duplicate: (id: string) => run(coursesApi.duplicate(id).then(toCourse)),
      setStatus: (id: string, status: CourseStatus) => run(setStatus(id, status)),
      remove: (id: string) => run(coursesApi.remove(id).then(() => undefined)),
      createCategory: (input: CategoryInput) =>
        run(withCourseFieldErrors(courseCategoriesApi.create(input)).then(toCategory)),
      updateCategory: (id: string, input: CategoryInput) =>
        run(withCourseFieldErrors(courseCategoriesApi.update(id, input)).then(() => undefined)),
      deleteCategory: (id: string, moveTo: string | null) =>
        run(courseCategoriesApi.remove(id, moveTo).then((r) => r.moved)),
    };
  }, [queryClient]);
}
