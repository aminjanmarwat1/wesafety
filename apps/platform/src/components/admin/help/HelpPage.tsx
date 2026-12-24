import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageContainer } from "@/components/layout/PageContainer";
import { useHelpSearch } from "@/hooks/useAdminHelp";
import { cn } from "@/lib/utils";
import { ContactView } from "./ContactView";
import { DocsView, FaqView, HomeView, SearchResults } from "./HelpViews";
import { HELP_VIEWS, POPULAR_SEARCHES, helpSearch, type HelpPageState } from "./helpMeta";

function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const fetching = useHelpSearch(value).fetching;

  // Follow the URL (back button, popular searches) — but not our own debounced
  // updates, which would undo anything typed since they were sent.
  const [synced, setSynced] = useState(value);
  const [sent, setSent] = useState(value);
  if (value !== synced) {
    setSynced(value);
    if (value.trim() !== sent.trim()) setText(value);
  }

  useEffect(() => {
    if (text.trim() === value.trim()) return;
    const t = setTimeout(() => {
      setSent(text);
      onSearch(text);
    }, 300);
    return () => clearTimeout(t);
  }, [text, value, onSearch]);

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        type="search"
        role="searchbox"
        aria-label="Search help"
        placeholder="Search guides and questions — e.g. “refund”, “payout limit”"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onSearch(text);
          if (e.key === "Escape" && text) {
            e.preventDefault();
            setText("");
            onSearch("");
          }
        }}
        className="h-12 rounded-xl bg-card pl-12 pr-12 text-base text-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {fetching ? (
        <Loader2 className="absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : text ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            onSearch("");
            input.current?.focus();
          }}
          className="absolute right-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

export function HelpPage({
  state,
  onSearch,
  onNavigate,
}: {
  state: HelpPageState;
  onSearch: (q: string) => void;
  onNavigate: (next: Partial<HelpPageState>) => void;
}) {
  const searching = state.q.trim().length > 0;
  // The full hero on the Help Center and search; a slimmer one elsewhere.
  const compact = !searching && state.view !== "home";

  return (
    <PageContainer>
      <section
        aria-labelledby="help-title"
        className={cn(
          "relative mb-8 overflow-hidden rounded-2xl border border-border bg-card px-5 text-foreground sm:px-10",
          compact ? "py-5 sm:py-6" : "py-8 sm:py-10",
        )}
      >
        <div
          className="pointer-events-none absolute inset-0 text-primary opacity-[0.07] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:18px_18px]"
          aria-hidden="true"
        />
        <div className="relative mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
            Help &amp; Support
          </p>
          <h1
            id="help-title"
            className={cn(
              "mt-1 font-semibold tracking-tight",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl",
            )}
          >
            How can we help?
          </h1>
          {compact ? null : (
            <p className="mt-2 text-sm opacity-90">
              Guides and answers for running the TST Partner Admin panel.
            </p>
          )}
          <div className={cn("text-left", compact ? "mt-3" : "mt-5")}>
            <SearchBox value={state.q} onSearch={onSearch} />
          </div>
          {compact ? null : (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="opacity-80">Popular:</span>
              {POPULAR_SEARCHES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSearch(s)}
                  className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground outline-none transition-colors hover:bg-primary-soft hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <nav
        aria-label="Help sections"
        className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-border px-4 scrollbar-slim sm:mx-0 sm:px-0"
      >
        {HELP_VIEWS.map((v) => {
          const active = !searching && state.view === v.key;
          return (
            <Link
              key={v.key}
              to="/admin/help"
              search={helpSearch({ view: v.key })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative whitespace-nowrap px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v.label}
              {active ? (
                <span
                  className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary"
                  aria-hidden="true"
                />
              ) : null}
            </Link>
          );
        })}
      </nav>

      {searching ? (
        <SearchResults query={state.q} onClear={() => onSearch("")} />
      ) : state.view === "faq" ? (
        <FaqView
          category={state.category}
          onCategory={(category) => onNavigate({ view: "faq", category })}
        />
      ) : state.view === "docs" ? (
        <DocsView
          category={state.category}
          article={state.article}
          onCategory={(category) => onNavigate({ view: "docs", category })}
        />
      ) : state.view === "contact" ? (
        <ContactView about={state.about} />
      ) : (
        <HomeView />
      )}
    </PageContainer>
  );
}
