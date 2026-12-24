import { Bell, Globe, GraduationCap, Lock, ShieldCheck } from "lucide-react";

export const STUDENT_SETTINGS_SECTIONS = [
  {
    key: "general",
    label: "General",
    icon: Globe,
    description: "Language, timezone and currency.",
  },
  {
    key: "notifications",
    label: "Notifications",
    icon: Bell,
    description: "Choose what you hear about.",
  },
  {
    key: "learning",
    label: "Learning Preferences",
    icon: GraduationCap,
    description: "How My Courses lists your courses.",
  },
  {
    key: "privacy",
    label: "Privacy",
    icon: Lock,
    description: "Who can see your profile and learning.",
  },
  {
    key: "security",
    label: "Security",
    icon: ShieldCheck,
    description: "Your password and where you're signed in.",
  },
] as const;

export type StudentSettingsTab = (typeof STUDENT_SETTINGS_SECTIONS)[number]["key"];

/** Notification preferences (stored on the server by NotificationService). */
export interface StudentNotificationPrefs {
  email: boolean;
  course: boolean;
  certificate: boolean;
  order: boolean;
  reward: boolean;
  announcement: boolean;
}

/** Learning preferences (stored on the server in the learner's account preferences). */
export interface StudentLearningPrefs {
  courseView: "grid" | "list";
  /** Legacy flag from the retired course player; kept so saved preferences round-trip. */
  resume: boolean;
}

export interface StudentPreferences {
  learning: StudentLearningPrefs;
}

export const STUDENT_NOTIFICATION_DEFAULTS: StudentNotificationPrefs = {
  email: true,
  course: true,
  certificate: true,
  order: true,
  reward: true,
  announcement: true,
};

export const STUDENT_LEARNING_DEFAULTS: StudentLearningPrefs = { courseView: "grid", resume: true };

export interface StudentSettings {
  notifications: StudentNotificationPrefs;
  learning: StudentLearningPrefs;
  /** False while the platform has no email delivery — the email preference is only stored. */
  emailDelivery: boolean;
  savedAt: { learning: string | null };
}

export type StudentSettingsSection = "notifications" | "learning";
