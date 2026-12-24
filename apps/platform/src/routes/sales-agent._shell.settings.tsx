import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  SETTINGS_SECTIONS,
  type SettingsTab,
} from "@/components/sales-agent/settings/settingsMeta";
import { SettingsPage } from "@/components/sales-agent/settings/SettingsPage";
import type { RawSearch } from "@/lib/adminSearch";

interface SettingsSearch {
  /** Open section; General when absent. */
  section?: Exclude<SettingsTab, "general"> | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/settings")({
  head: () => ({
    meta: [
      { title: "Settings — TST Sales Agent Portal" },
      { name: "description", content: "Your preferences for the Sales Agent portal." },
    ],
  }),
  validateSearch: (search: RawSearch): SettingsSearch => ({
    section: SETTINGS_SECTIONS.map((s) => s.key).find(
      (k): k is Exclude<SettingsTab, "general"> => k === search["section"] && k !== "general",
    ),
  }),
  component: SettingsRoute,
});

function SettingsRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSectionChange = useCallback(
    (section: SettingsTab) =>
      void navigate({
        search: { section: section === "general" ? undefined : section },
        replace: true,
      }),
    [navigate],
  );
  return <SettingsPage section={s.section ?? "general"} onSectionChange={onSectionChange} />;
}
