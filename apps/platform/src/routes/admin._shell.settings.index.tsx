import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/admin/settings/SettingsPage";
import { isSection } from "@/components/admin/settings/settingsMeta";
import type { RawSearch } from "@/lib/adminSearch";
import type { SettingsSection } from "@/services/adminSettingsApi";

interface SettingsSearch {
  section?: Exclude<SettingsSection, "general"> | undefined;
}

export const Route = createFileRoute("/admin/_shell/settings/")({
  head: () => ({ meta: [{ title: "Settings — TST Partner Admin" }] }),
  validateSearch: (search: RawSearch): SettingsSearch => {
    const s = search["section"];
    return { section: isSection(s) && s !== "general" ? s : undefined };
  },
  component: SettingsRoute,
});

function SettingsRoute() {
  const { section } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSectionChange = useCallback(
    (next: SettingsSection) =>
      void navigate({ search: { section: next === "general" ? undefined : next } }),
    [navigate],
  );
  return <SettingsPage section={section ?? "general"} onSectionChange={onSectionChange} />;
}
