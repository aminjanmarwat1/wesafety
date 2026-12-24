import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BookOpen,
  HelpCircle,
  LifeBuoy,
  MessageSquarePlus,
  SearchX,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { HELP_CATEGORIES, type HelpCategory, type HelpFaq } from "@/content/help/adminHelp";
import { useHelpArticles, useHelpFaqs, useHelpOverview, useHelpSearch } from "@/hooks/useAdminHelp";
import { useMyRequests } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { RequestDrawer } from "../../support/RequestDrawer";
import { ArticleReader } from "./ArticleReader";
import {
  ArticleRow,
  CategoryIcon,
  ContactCard,
  HelpCard,
  Highlight,
  TicketStatusBadge,
} from "./HelpBits";
import { helpSearch } from "./helpMeta";

function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-4" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-3">
          <Skeleton className="size-7 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ContactButton({ label = "Contact support" }: { label?: string }) {
  return (
    <Button asChild className="w-full">
      <Link to="/admin/help" search={helpSearch({ view: "contact" })}>
        <MessageSquarePlus className="size-4" />
        {label}
      </Link>
    </Button>
  );
}

function FaqList({ faqs, query = "" }: { faqs: HelpFaq[]; query?: string }) {
  return (
    <Accordion type="multiple" className="px-5">
      {faqs.map((f) => (
        <AccordionItem key={f.id} value={f.id} className="border-border last:border-b-0">
          <AccordionTrigger className="gap-3 hover:no-underline">
            <span>
              <Highlight text={f.question} query={query} />
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-muted-foreground">
            <p>
              <Highlight text={f.answer} query={query} />
            </p>
            {f.articleSlug ? (
              <Link
                to="/admin/help"
                search={helpSearch({ view: "docs", article: f.articleSlug, category: f.category })}
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Read the full guide
                <ArrowRight className="size-3" />
              </Link>
            ) : null}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

// ---------------------------------------------------------------------------
// Help Center (home)
// ---------------------------------------------------------------------------

export function HomeView() {
  const q = useHelpOverview();
  const tickets = useMyRequests();
  const [openId, setOpenId] = useState<string | null>(null);
  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState onRetry={q.refetch} />
      </div>
    );
  const d = q.data;
  const open = (tickets.data?.items ?? []).filter((t) => t.status !== "resolved");

  return (
    <div className="space-y-6">
      <section aria-labelledby="help-topics">
        <h2 id="help-topics" className="mb-3 text-sm font-semibold">
          Browse by topic
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {d
            ? d.categories.map((c) => (
                <Link
                  key={c.key}
                  to="/admin/help"
                  search={helpSearch({ view: "docs", category: c.key })}
                  className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-card outline-none transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-elevated focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <CategoryIcon category={c.key} size="lg" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold group-hover:text-primary">
                      {c.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {c.description}
                    </span>
                    <span className="mt-2 block text-[11px] font-medium text-muted-foreground">
                      {c.articles} {c.articles === 1 ? "guide" : "guides"} · {c.faqs} FAQs
                    </span>
                  </span>
                </Link>
              ))
            : Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <HelpCard
            title="Start here"
            description="Guides for the most common tasks."
            action={
              <Link
                to="/admin/help"
                search={helpSearch({ view: "docs" })}
                className="shrink-0 text-xs font-medium text-primary hover:underline"
              >
                All guides
              </Link>
            }
          >
            {d ? (
              <div className="grid grid-cols-1 gap-x-2 p-2 md:grid-cols-2">
                {d.startHere.map((a) => (
                  <ArticleRow key={a.id} article={a} />
                ))}
              </div>
            ) : (
              <ListSkeleton rows={6} />
            )}
          </HelpCard>

          <HelpCard
            title="Frequently asked questions"
            description="Quick answers to common questions."
            action={
              <Link
                to="/admin/help"
                search={helpSearch({ view: "faq" })}
                className="shrink-0 text-xs font-medium text-primary hover:underline"
              >
                All FAQs
              </Link>
            }
          >
            {d ? <FaqList faqs={d.topFaqs} /> : <ListSkeleton rows={4} />}
          </HelpCard>
        </div>

        <aside className="space-y-5">
          <ContactCard action={<ContactButton label="Send a request" />} />
          <HelpCard title="Your requests" description="Support requests you've sent.">
            {tickets.loading ? (
              <ListSkeleton rows={2} />
            ) : open.length === 0 ? (
              <p className="px-5 py-4 text-xs text-muted-foreground">No open requests.</p>
            ) : (
              <ul className="divide-y divide-border">
                {open.slice(0, 3).map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setOpenId(t.id)}
                      className="w-full px-5 py-3 text-left outline-none hover:bg-surface/60 focus-visible:bg-surface"
                    >
                      <p className="truncate text-sm font-medium">{t.subject}</p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="font-mono">{t.id}</span>
                        <TicketStatusBadge status={t.status} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t border-border px-5 py-3">
              <Link
                to="/admin/help"
                search={helpSearch({ view: "contact" })}
                className="text-xs font-medium text-primary hover:underline"
              >
                See all requests
              </Link>
            </div>
          </HelpCard>
        </aside>
      </div>
      <RequestDrawer id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// FAQ
// ---------------------------------------------------------------------------

function CategoryChips({
  value,
  counts,
  onChange,
}: {
  value: HelpCategory | null;
  counts: Record<string, number> | null;
  onChange: (c: HelpCategory | null) => void;
}) {
  const chip = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
      active
        ? "border-primary/40 bg-primary-soft text-primary"
        : "border-border bg-card text-muted-foreground hover:text-foreground",
    );
  return (
    <div
      role="radiogroup"
      aria-label="FAQ category"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-slim sm:mx-0 sm:flex-wrap sm:px-0"
    >
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        onClick={() => onChange(null)}
        className={chip(value === null)}
      >
        All
      </button>
      {HELP_CATEGORIES.filter((c) => !counts || (counts[c.key] ?? 0) > 0).map((c) => (
        <button
          key={c.key}
          type="button"
          role="radio"
          aria-checked={value === c.key}
          onClick={() => onChange(c.key)}
          className={chip(value === c.key)}
        >
          {c.label}
          {counts ? <span className="tabular opacity-70">{counts[c.key] ?? 0}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function FaqView({
  category,
  onCategory,
}: {
  category: HelpCategory | null;
  onCategory: (c: HelpCategory | null) => void;
}) {
  const all = useHelpFaqs(null);
  const counts = all.data
    ? all.data.reduce<Record<string, number>>((acc, f) => {
        acc[f.category] = (acc[f.category] ?? 0) + 1;
        return acc;
      }, {})
    : null;
  const faqs = (all.data ?? []).filter((f) => !category || f.category === category);
  const groups = HELP_CATEGORIES.map((c) => ({
    ...c,
    faqs: faqs.filter((f) => f.category === c.key),
  })).filter((g) => g.faqs.length);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <CategoryChips value={category} counts={counts} onChange={onCategory} />
        {all.error ? (
          <div className="rounded-xl border border-border bg-card py-10 shadow-card">
            <ErrorState onRetry={all.refetch} />
          </div>
        ) : all.loading ? (
          <div className="rounded-xl border border-border bg-card shadow-card">
            <ListSkeleton rows={6} />
          </div>
        ) : (
          groups.map((g) => (
            <HelpCard
              key={g.key}
              title={g.label}
              description={`${g.faqs.length} ${g.faqs.length === 1 ? "question" : "questions"}`}
            >
              <FaqList faqs={g.faqs} />
            </HelpCard>
          ))
        )}
      </div>
      <aside className="space-y-5">
        <ContactCard
          action={
            <>
              <p className="mb-3 text-xs text-muted-foreground">
                Didn't find your answer? Send us a request.
              </p>
              <ContactButton />
            </>
          }
        />
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Documentation
// ---------------------------------------------------------------------------

export function DocsView({
  category,
  article,
  onCategory,
}: {
  category: HelpCategory | null;
  article: string | null;
  onCategory: (c: HelpCategory | null) => void;
}) {
  const list = useHelpArticles(null);
  const articles = list.data ?? [];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <nav
          aria-label="Documentation topics"
          className="sticky top-20 rounded-xl border border-border bg-card p-2 shadow-card"
        >
          <button
            type="button"
            onClick={() => onCategory(null)}
            aria-current={!category && !article ? "page" : undefined}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              !category && !article
                ? "bg-primary-soft font-medium text-primary"
                : "text-muted-foreground hover:bg-surface hover:text-foreground",
            )}
          >
            <BookOpen className="size-4" />
            All guides
          </button>
          {HELP_CATEGORIES.map((c) => {
            const active = category === c.key;
            const count = articles.filter((a) => a.category === c.key).length;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => onCategory(c.key)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary-soft font-medium text-primary"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                )}
              >
                <CategoryIcon category={c.key} size="sm" />
                <span className="flex-1 truncate">{c.label}</span>
                <span className="tabular text-[11px] opacity-70">{count}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0">
        {article ? (
          <ArticleReader slug={article} />
        ) : (
          <>
            <div className="mb-4 lg:hidden">
              <CategoryChips
                value={category}
                counts={articles.reduce<Record<string, number>>((acc, a) => {
                  acc[a.category] = (acc[a.category] ?? 0) + 1;
                  return acc;
                }, {})}
                onChange={onCategory}
              />
            </div>
            {list.error ? (
              <div className="rounded-xl border border-border bg-card py-10 shadow-card">
                <ErrorState onRetry={list.refetch} />
              </div>
            ) : list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <ListSkeleton rows={8} />
              </div>
            ) : (
              <div className="space-y-5">
                {HELP_CATEGORIES.filter((c) => !category || c.key === category).map((c) => {
                  const items = articles.filter((a) => a.category === c.key);
                  return (
                    <section
                      key={c.key}
                      aria-labelledby={`docs-${c.key}`}
                      className="rounded-xl border border-border bg-card shadow-card"
                    >
                      <div className="flex items-center gap-3 border-b border-border px-5 py-4">
                        <CategoryIcon category={c.key} />
                        <div>
                          <h2 id={`docs-${c.key}`} className="text-sm font-semibold">
                            {c.label}
                          </h2>
                          <p className="text-xs text-muted-foreground">{c.description}</p>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-x-2 p-2 md:grid-cols-2">
                        {items.map((a) => (
                          <ArticleRow key={a.id} article={a} compact showCategory={false} />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Search results
// ---------------------------------------------------------------------------

export function SearchResults({ query, onClear }: { query: string; onClear: () => void }) {
  const q = useHelpSearch(query);
  const r = q.data;
  const total = r ? r.articles.length + r.faqs.length : 0;

  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState onRetry={q.refetch} />
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5" aria-live="polite" aria-busy={q.fetching}>
        <p className="text-sm text-muted-foreground">
          {q.loading ? (
            "Searching…"
          ) : (
            <>
              <span className="font-semibold text-foreground">{total}</span>{" "}
              {total === 1 ? "result" : "results"} for{" "}
              <span className="font-semibold text-foreground">“{query}”</span>
            </>
          )}
        </p>
        {q.loading ? (
          <div className="rounded-xl border border-border bg-card shadow-card">
            <ListSkeleton rows={5} />
          </div>
        ) : total === 0 ? (
          <div className="rounded-xl border border-border bg-card py-6 shadow-card">
            <EmptyState
              icon={<SearchX className="size-5 text-muted-foreground" />}
              title="No matching help"
              description="Try different words, browse the topics, or ask our support team."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" onClick={onClear}>
                    Clear search
                  </Button>
                  <Button asChild size="sm">
                    <Link to="/admin/help" search={helpSearch({ view: "contact" })}>
                      <LifeBuoy className="size-4" />
                      Contact support
                    </Link>
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <>
            {r && r.articles.length ? (
              <HelpCard title="Guides" description={`${r.articles.length} matching`}>
                <div className="p-2">
                  {r.articles.map((a) => (
                    <ArticleRow key={a.id} article={a} query={query} />
                  ))}
                </div>
              </HelpCard>
            ) : null}
            {r && r.faqs.length ? (
              <HelpCard title="Questions" description={`${r.faqs.length} matching`}>
                <FaqList faqs={r.faqs} query={query} />
              </HelpCard>
            ) : null}
          </>
        )}
      </div>
      <aside className="space-y-5">
        <ContactCard
          action={
            <>
              <p className="mb-3 flex items-start gap-1.5 text-xs text-muted-foreground">
                <HelpCircle className="mt-px size-3.5 shrink-0" />
                Can't find what you need? Our team can help.
              </p>
              <ContactButton />
            </>
          }
        />
      </aside>
    </div>
  );
}
