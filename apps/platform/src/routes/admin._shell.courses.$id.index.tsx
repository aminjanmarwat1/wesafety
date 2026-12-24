import { createFileRoute } from "@tanstack/react-router";
import { CourseProfilePage } from "@/components/admin/courses/CourseProfilePage";
import { COURSE_TABS, type CourseTab } from "@/components/admin/courses/courseMeta";
import type { RawSearch } from "@/lib/adminSearch";

export const Route = createFileRoute("/admin/_shell/courses/$id/")({
  head: () => ({ meta: [{ title: "Course — TST Partner Admin" }] }),
  // The open tab is in the URL (?tab=sales) so it survives reloads and can be linked to.
  validateSearch: (search: RawSearch): { tab?: CourseTab | undefined } => ({
    tab: COURSE_TABS.find((tab) => tab === search["tab"] && tab !== "overview"),
  }),
  component: CourseProfileRoute,
});

function CourseProfileRoute() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <CourseProfilePage
      id={id}
      tab={tab ?? "overview"}
      onTabChange={(next) =>
        navigate({ search: { tab: next === "overview" ? undefined : next }, replace: true })
      }
    />
  );
}
