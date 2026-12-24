import { Link, useRouterState } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

const TABS = [
  { label: "Overview", to: "/admin/dashboard" },
  { label: "Activity", to: "/admin/dashboard/activity" },
  { label: "Quick Actions", to: "/admin/dashboard/quick-actions" },
] as const;

/** Route-backed tabs styled like the shared `TabsList`, so each view has its own URL. */
export function DashboardTabs() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname.replace(/\/$/, ""),
  });

  return (
    <nav
      aria-label="Dashboard views"
      className="mb-6 inline-flex h-9 items-center rounded-lg bg-muted p-1 text-muted-foreground"
    >
      {TABS.map((tab) => {
        const active = pathname === tab.to;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "bg-background text-foreground shadow" : "hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
