import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  courseCategoriesApi,
  type CourseCategoryPayload,
} from "@/api/course-categories";
import {
  courseInstructorsApi,
  type CourseInstructorPayload,
} from "@/api/course-instructors";
import { coursesApi, type CourseListParams, type CoursePayload } from "@/api/courses";
import { toCourse } from "@/components/courses/courseAdapters";

/** Super Admin Courses page data (Core PHP API). Admin pages use `useAdminCourses.ts`. */

export function useCoursesPage(params: CourseListParams) {
  const result = useQuery({
    queryKey: ["courses", "list", params],
    queryFn: async () => {
      const list = await coursesApi.list(params);
      return { ...list, items: list.items.map(toCourse) };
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

export function useCourse(id: number | undefined) {
  const result = useQuery({
    queryKey: ["courses", "detail", id],
    queryFn: async () => toCourse((await coursesApi.get(id!)).course),
    enabled: id !== undefined,
    retry: false,
  });
  return {
    data: result.data,
    loading: id !== undefined && result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useCourseCategoryList() {
  const result = useQuery({
    queryKey: ["courses", "categories"],
    queryFn: courseCategoriesApi.list,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useCourseInstructorList() {
  const result = useQuery({
    queryKey: ["courses", "instructors"],
    queryFn: courseInstructorsApi.list,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

/** Every course change refreshes both Courses pages and the Student pages that show courses. */
export function useCourseActionsApi() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["courses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-courses"] }),
        queryClient.invalidateQueries({ queryKey: ["students"], refetchType: "all" }),
        queryClient.invalidateQueries({ queryKey: ["admin-students"], refetchType: "all" }),
      ]);
      return result;
    }
    return {
      create: (body: CoursePayload) => run(coursesApi.create(body).then(toCourse)),
      update: (id: number, body: CoursePayload) => run(coursesApi.update(id, body).then(toCourse)),
      activate: (id: number) => run(coursesApi.activate(id).then(toCourse)),
      deactivate: (id: number) => run(coursesApi.deactivate(id).then(toCourse)),
      archive: (id: number) => run(coursesApi.archive(id).then(toCourse)),
      duplicate: (id: number) => run(coursesApi.duplicate(id).then(toCourse)),
      remove: (id: number) => run(coursesApi.remove(id)),
      createCategory: (body: CourseCategoryPayload) => run(courseCategoriesApi.create(body)),
      updateCategory: (id: number, body: CourseCategoryPayload) =>
        run(courseCategoriesApi.update(id, body)),
      deleteCategory: (id: number, moveTo?: number | null) =>
        run(courseCategoriesApi.remove(id, moveTo)),
      createInstructor: (body: CourseInstructorPayload) => run(courseInstructorsApi.create(body)),
      updateInstructor: (id: number, body: CourseInstructorPayload) =>
        run(courseInstructorsApi.update(id, body)),
      deleteInstructor: (id: number) => run(courseInstructorsApi.remove(id)),
    };
  }, [queryClient]);
}
