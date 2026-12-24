import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AffiliateSettingsPage } from "@/components/affiliate/settings/AffiliateSettingsPage";
import {
  SETTINGS_SECTION_KEYS,
  type SettingsSectionKey,
} from "@/components/affiliate/settings/settingsMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface SettingsSearch {
  section?: Exclude<SettingsSectionKey, "general"> | undefined;
}

export const Route = createFileRoute("/affiliate/_shell/settings")({
  head: () => ({
    meta: [
      { title: "Settings — TST Affiliate Partner Portal" },
      { name: "description", content: "Manage your account preferences." },
    ],
  }),
  validateSearch: (search: RawSearch): SettingsSearch => ({
    section: SETTINGS_SECTION_KEYS.find(
      (k): k is Exclude<SettingsSectionKey, "general"> =>
        k !== "general" && k === search["section"],
    ),
  }),
  component: SettingsRoute,
});

function SettingsRoute() {
  const { section } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSectionChange = useCallback(
    (next: SettingsSectionKey) =>
      void navigate({ search: { section: next === "general" ? undefined : next } }),
    [navigate],
  );
  return <AffiliateSettingsPage section={section ?? "general"} onSectionChange={onSectionChange} />;
}
