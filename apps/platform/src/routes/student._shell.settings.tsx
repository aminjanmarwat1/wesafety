import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  STUDENT_SETTINGS_SECTIONS,
  type StudentSettingsTab,
} from "@/components/student/settings/settingsMeta";
import { StudentSettingsPage } from "@/components/student/settings/StudentSettingsPage";
import type { RawSearch } from "@/lib/adminSearch";

interface SettingsSearch {
  section?: Exclude<StudentSettingsTab, "general"> | undefined;
}

export const Route = createFileRoute("/student/_shell/settings")({
  head: () => ({ meta: [{ title: "Settings — TST Learner Portal" }] }),
  validateSearch: (search: RawSearch): SettingsSearch => ({
    section: STUDENT_SETTINGS_SECTIONS.map((x) => x.key).find(
      (k): k is Exclude<StudentSettingsTab, "general"> =>
        k !== "general" && k === search["section"],
    ),
  }),
  component: SettingsRoute,
});

function SettingsRoute() {
  const { section } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSectionChange = useCallback(
    (s: StudentSettingsTab) =>
      void navigate({ search: { section: s === "general" ? undefined : s }, replace: true }),
    [navigate],
  );
  return <StudentSettingsPage section={section ?? "general"} onSectionChange={onSectionChange} />;
}
