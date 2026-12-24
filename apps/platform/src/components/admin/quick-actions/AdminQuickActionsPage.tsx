import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { History, Search, SearchX, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState } from "@/components/common/states";
import { useQuickActionPrefs } from "@/hooks/useQuickActionPrefs";

import { formatRelative } from "../activity/activityMeta";
import { DashboardTabs } from "../dashboard/DashboardTabs";
import {
  ADMIN_QUICK_ACTIONS,
  CATEGORIES,
  QUICK_ACTIONS_BY_ID,
  matchesSearch,
  type AdminQuickAction,
} from "./adminQuickActions";
import { QuickActionCard, QuickActionChip } from "./QuickActionCards";

const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4";

function SectionHeader({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode | undefined;
  title: string;
  description?: string | undefined;
  action?: ReactNode | undefined;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-foreground">
          {icon}
          {title}
        </h2>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-border bg-card/60 px-4 py-5 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** Shortcuts to the real pages for everyday Admin tasks (nothing is done from here directly). */
export function AdminQuickActionsPage() {
  const navigate = useNavigate();
  const { prefs, toggleFavorite, markUsed, clearRecent } = useQuickActionPrefs();
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // "/" jumps to search, like most SaaS command surfaces.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, [contenteditable=true], [role=dialog]");
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const favorites = new Set(prefs.favorites);
  const favoriteActions = ADMIN_QUICK_ACTIONS.filter((action) => favorites.has(action.id));
  const recentActions = prefs.recent.flatMap((entry) => {
    const action = QUICK_ACTIONS_BY_ID.get(entry.id);
    return action ? [{ action, usedAt: entry.usedAt }] : [];
  });
  const results = ADMIN_QUICK_ACTIONS.filter((action) => matchesSearch(action, search));
  const searching = search.trim() !== "";

  const open = (action: AdminQuickAction) => {
    markUsed(action.id);
    void navigate({ to: action.to, search: action.create ? { create: true } : {} });
  };
  const card = (action: AdminQuickAction, meta?: string) => (
    <QuickActionCard
      key={action.id}
      action={action}
      favorite={favorites.has(action.id)}
      meta={meta}
      onOpen={open}
      onToggleFavorite={toggleFavorite}
    />
  );

  return (
    <PageContainer>
      <DashboardTabs />
      <PageHeader
        title="Quick Actions"
        description="Start everyday tasks in a couple of clicks."
        actions={
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSearch("");
                if (event.key === "Enter" && results[0]) open(results[0]);
              }}
              placeholder="Search actions…"
              aria-label="Search actions"
              className="h-9 bg-card pl-9 pr-9"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                /
              </kbd>
            )}
          </div>
        }
      />

      {searching ? (
        <section aria-live="polite">
          <SectionHeader
            title={`${results.length} ${results.length === 1 ? "result" : "results"}`}
            description={results.length > 0 ? "Press Enter to open the first match." : undefined}
          />
          {results.length > 0 ? (
            <div className={GRID}>{results.map((action) => card(action))}</div>
          ) : (
            <div className="rounded-xl border border-border bg-card shadow-card">
              <EmptyState
                icon={<SearchX className="size-5" />}
                title={`No actions match "${search.trim()}"`}
                description="Try a different word, like student, order or email."
                action={
                  <Button variant="outline" size="sm" onClick={() => setSearch("")}>
                    Clear search
                  </Button>
                }
              />
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-8">
          <section>
            <SectionHeader
              icon={<History className="size-4 text-primary" />}
              title="Recently Used"
              action={
                recentActions.length > 0 ? (
                  <button
                    type="button"
                    onClick={clearRecent}
                    className="rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    Clear
                  </button>
                ) : undefined
              }
            />
            {recentActions.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {recentActions.map(({ action, usedAt }) => (
                  <QuickActionChip
                    key={action.id}
                    action={action}
                    subtitle={`Used ${formatRelative(usedAt).toLowerCase()}`}
                    onOpen={open}
                  />
                ))}
              </div>
            ) : (
              <Hint>Actions you open will show up here.</Hint>
            )}
          </section>

          <section>
            <SectionHeader
              icon={<Star className="size-4 fill-amber-500 text-amber-500" />}
              title="Favorite Actions"
            />
            {favoriteActions.length > 0 ? (
              <div className={GRID}>{favoriteActions.map((action) => card(action))}</div>
            ) : (
              <Hint>
                Star any action to pin it here. <Star className="inline size-3.5 align-[-2px]" />
              </Hint>
            )}
          </section>

          {CATEGORIES.map((category) => {
            const actions = ADMIN_QUICK_ACTIONS.filter((action) => action.category === category.id);
            return (
              <section key={category.id}>
                <SectionHeader
                  title={category.id}
                  description={category.description}
                  action={
                    <span className="text-xs text-muted-foreground">{actions.length} actions</span>
                  }
                />
                <div className={GRID}>{actions.map((action) => card(action))}</div>
              </section>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
