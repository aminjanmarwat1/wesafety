import { Link, useRouterState } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

/**
 * Page-level navigation for a module whose pages are separate routes (the
 * sidebar lists only the module). Same segmented look as the Admin ModuleTabs.
 */
export function PageTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: { title: string; path: string }[];
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 sm:px-8 sm:pt-8 lg:px-10 lg:pt-10">
      <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 scrollbar-slim sm:mx-0 sm:px-0">
        <div className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted/80 p-0.5 text-muted-foreground">
          {tabs.map((tab) => {
            const active = pathname === tab.path || pathname.startsWith(`${tab.path}/`);
            return (
              <Link
                key={tab.path}
                to={tab.path as never}
                aria-current={active ? "page" : undefined}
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
