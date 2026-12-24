import { createFileRoute } from "@tanstack/react-router";
import { StudentProfilePage } from "@/components/admin/students/StudentProfilePage";
import { PROFILE_TABS, type ProfileTab } from "@/components/admin/students/studentMeta";
import type { RawSearch } from "@/lib/adminSearch";

export const Route = createFileRoute("/admin/_shell/students/$id/")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} — Students — TST Partner Admin` }] }),
  // The open tab is in the URL (?tab=orders) so it survives reloads and can be linked to.
  validateSearch: (search: RawSearch): { tab?: ProfileTab | undefined } => ({
    tab: PROFILE_TABS.find((tab) => tab === search["tab"] && tab !== "overview"),
  }),
  component: StudentProfileRoute,
});

function StudentProfileRoute() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <StudentProfilePage
      id={id}
      tab={tab ?? "overview"}
      onTabChange={(next) =>
        navigate({ search: { tab: next === "overview" ? undefined : next }, replace: true })
      }
    />
  );
}
