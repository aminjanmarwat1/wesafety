import React from "react";
import {
  GraduationCap,
  BookOpen,
  ShoppingCart,
  ClipboardList,
  Users,
  UserCheck,
  Link2,
  Coins,
  ArrowUpRight,
  Sparkles,
  Megaphone,
  Bell,
  Sparkle,
} from "lucide-react";

export function getQuickActionIcon(iconName: string, className?: string) {
  const cn = className || "size-5";
  switch (iconName) {
    case "GraduationCap":
      return <GraduationCap className={cn} />;
    case "BookOpen":
      return <BookOpen className={cn} />;
    case "ShoppingCart":
      return <ShoppingCart className={cn} />;
    case "ClipboardList":
      return <ClipboardList className={cn} />;
    case "Users":
      return <Users className={cn} />;
    case "UserCheck":
      return <UserCheck className={cn} />;
    case "Link2":
      return <Link2 className={cn} />;
    case "Coins":
      return <Coins className={cn} />;
    case "ArrowUpRight":
      return <ArrowUpRight className={cn} />;
    case "Sparkles":
      return <Sparkles className={cn} />;
    case "Megaphone":
      return <Megaphone className={cn} />;
    case "Bell":
      return <Bell className={cn} />;
    default:
      return <Sparkle className={cn} />;
  }
}
