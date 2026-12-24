import { Link, useRouterState } from "@tanstack/react-router";
import { isChildActive, moduleTabsFor } from "@/config/adminNavigation";
import { useCan } from "@/hooks/useCan";
import { cn } from "@/lib/utils";

/**
 * Page-level navigation for the current module (e.g. All Students · Add Student ·
 * Student Groups · Import Students). The sidebar only lists modules; their pages
 * live here. Same look as the Dashboard's Overview / Activity / Quick Actions tabs.
 */
export function ModuleTabs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search as Record<string, unknown> });
  const can = useCan();
  const module = moduleTabsFor(pathname);
  if (!module) return null;
  const tabs = module.tabs.filter((tab) => !tab.permission || can(tab.permission));

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 sm:px-8 sm:pt-8 lg:px-10 lg:pt-10 print:hidden">
      <nav
        aria-label={module.label}
        className="-mx-4 overflow-x-auto px-4 scrollbar-slim sm:mx-0 sm:px-0"
      >
        <div className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted/80 p-0.5 text-muted-foreground">
          {tabs.map((tab) => {
            const active = isChildActive(tab, pathname, search, module.tabs);
            return (
              <Link
                key={`${tab.path}-${tab.title}`}
                to={tab.path as "/admin/dashboard"}
                search={tab.search ?? {}}
                // Our `active` decides (the router would also match "All Orders" on ?status=…).
                activeOptions={{ exact: true, includeSearch: true }}
                activeProps={{ "aria-current": active ? "page" : undefined }}
                inactiveProps={{ "aria-current": active ? "page" : undefined }}
                className={cn(
                  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/30",
                  active
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgb(15_23_42/0.06)]"
                    : "hover:text-foreground",
                )}
              >
                {tab.title}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
