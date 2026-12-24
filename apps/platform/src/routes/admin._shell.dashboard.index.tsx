import { createFileRoute } from "@tanstack/react-router";
import { AdminDashboardPage } from "@/components/admin/dashboard/AdminDashboardPage";
import { parseRangeSearch, rangeToSearch, searchToRange } from "@/lib/adminSearch";
import type { DashboardRange } from "@/services/adminDashboardApi";

export const Route = createFileRoute("/admin/_shell/dashboard/")({
  head: () => ({
    meta: [
      { title: "Dashboard — TST Partner Admin" },
      {
        name: "description",
        content: "Monitor your daily course operations and customer activity.",
      },
    ],
  }),
  validateSearch: parseRangeSearch,
  component: AdminDashboardRoute,
});

function AdminDashboardRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  function handleRangeChange(next: DashboardRange) {
    navigate({ search: rangeToSearch(next), replace: true });
  }

  return <AdminDashboardPage range={searchToRange(search)} onRangeChange={handleRangeChange} />;
}
