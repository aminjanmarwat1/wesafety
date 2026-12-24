import { Bell, Briefcase, Monitor, Settings2, ShieldCheck, type LucideIcon } from "lucide-react";
import type { SettingsSection } from "@/services/salesAgentPortalApi";

export type SettingsTab = SettingsSection | "general" | "security";

export const SETTINGS_SECTIONS: {
  key: SettingsTab;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    key: "general",
    label: "General",
    description: "Language, timezone and currency.",
    icon: Settings2,
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "Choose what you're notified about.",
    icon: Bell,
  },
  {
    key: "sales",
    label: "Sales Preferences",
    description: "Defaults for follow-ups, new leads and course lists.",
    icon: Briefcase,
  },
  {
    key: "display",
    label: "Display",
    description: "Theme, sidebar and table density.",
    icon: Monitor,
  },
  {
    key: "security",
    label: "Security",
    description: "Your password and where you're signed in.",
    icon: ShieldCheck,
  },
];
