import {
  Award,
  BookOpen,
  CreditCard,
  Gift,
  ListChecks,
  Rocket,
  Star,
  UserRound,
} from "lucide-react";
import type { HelpCategoryId } from "@/content/help/studentHelp";

export const CATEGORY_ICON: Record<HelpCategoryId, typeof Rocket> = {
  "getting-started": Rocket,
  courses: BookOpen,
  enrollments: ListChecks,
  payments: CreditCard,
  certificates: Award,
  referrals: Gift,
  rewards: Star,
  account: UserRound,
};
