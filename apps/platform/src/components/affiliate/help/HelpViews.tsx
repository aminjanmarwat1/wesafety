import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Lightbulb,
  LifeBuoy,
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
import {
  FAQ_CATEGORIES,
  POPULAR_FAQS,
  type AffiliateFaq,
  type FaqCategory,
  type GuideBlock,
  type GuideChapter,
} from "@/content/help/affiliateHelp";
import {
  useAffiliateFaqs,
  useAffiliateHelpContent,
  useAffiliateHelpSearch,
} from "@/hooks/useAffiliateHelp";
import { cn } from "@/lib/utils";
import {
  CATEGORY_ICON,
  CATEGORY_TONE,
  TOPIC_FOR,
  categoryLabel,
  helpSearch,
  type HelpPageState,
} from "./helpMeta";

type Navigate = (next: Partial<HelpPageState>) => void;

export function HelpCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string | undefined;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card shadow-card" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function FaqAccordion({
  faqs,
  showCategory = false,
}: {
  faqs: AffiliateFaq[];
  showCategory?: boolean;
}) {
  return (
    <Accordion type="multiple" className="divide-y divide-border">
      {faqs.map((f) => (
        <AccordionItem key={f.id} value={f.id} className="border-0 px-5">
          <AccordionTrigger className="gap-3 hover:no-underline">
            <span className="min-w-0">
              <span className="block">{f.question}</span>
              {showCategory ? (
                <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                  {categoryLabel(f.category)}
                </span>
              ) : null}
            </span>
          </AccordionTrigger>
          <AccordionContent className="space-y-3">
            <p className="text-sm leading-relaxed text-muted-foreground">{f.answer}</p>
            {f.link ? (
              <Link
                to={f.link.to}
                className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {f.link.label}
                <ArrowRight className="size-3" />
              </Link>
            ) : null}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

function StillNeedHelp({ category }: { category: FaqCategory | null }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface/60 p-5 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
        <LifeBuoy className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Still need help?</p>
        <p className="text-xs text-muted-foreground">
          Send us a request — TST Support replies on the request.
        </p>
      </div>
      <Button asChild>
        <Link
          to="/affiliate/help"
          search={helpSearch({ view: "contact", topic: category ? TOPIC_FOR[category] : null })}
        >
          Contact Support
        </Link>
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Help Center (home)
// ---------------------------------------------------------------------------

export function HomeView() {
  const q = useAffiliateFaqs();
  const chapters = useAffiliateHelpContent().data?.chapters ?? [];
  const popular = POPULAR_FAQS;
  return (
    <div className="space-y-5">
      <section aria-label="Browse by topic">
        <h2 className="mb-3 text-sm font-semibold">Browse by topic</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {FAQ_CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICON[c.key];
            const count = q.data?.filter((f) => f.category === c.key).length;
            return (
              <Link
                key={c.key}
                to="/affiliate/help"
                search={helpSearch({ view: "faq", category: c.key })}
                className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-card outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-lg",
                    CATEGORY_TONE[c.key],
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                    {c.label}
                    <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </span>
                  <span className="block text-xs text-muted-foreground">{c.description}</span>
                  {count !== undefined ? (
                    <span className="mt-1 block text-[11px] font-medium text-muted-foreground">
                      {count} questions
                    </span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <HelpCard
          title="Common questions"
          description="Quick answers to what partners need most."
          action={
            <Link
              to="/affiliate/help"
              search={helpSearch({ view: "faq" })}
              className="text-xs font-medium text-primary hover:underline"
            >
              All FAQs
            </Link>
          }
        >
          {q.error ? (
            <div className="py-8">
              <ErrorState onRetry={q.refetch} />
            </div>
          ) : !q.data ? (
            <div className="space-y-3 p-5" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : (
            <FaqAccordion
              faqs={popular
                .map((id) => q.data!.find((f) => f.id === id))
                .filter((f): f is AffiliateFaq => Boolean(f))}
              showCategory
            />
          )}
        </HelpCard>

        <section
          aria-label="Affiliate Guide"
          className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card"
        >
          <span className="grid size-10 place-items-center rounded-lg bg-primary text-primary-foreground">
            <BookOpen className="size-5" />
          </span>
          <h2 className="mt-3 text-sm font-semibold">New here? Start with the Affiliate Guide</h2>
          <p className="text-xs text-muted-foreground">
            {chapters.length} short chapters · about {chapters.reduce((a, c) => a + c.readMins, 0)}{" "}
            minutes
          </p>
          <ol className="mt-3 flex-1 space-y-1">
            {chapters.slice(0, 5).map((c, i) => (
              <li key={c.slug}>
                <Link
                  to="/affiliate/help"
                  search={helpSearch({ view: "guide", chapter: c.slug })}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="tabular grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold">
                    {i + 1}
                  </span>
                  <span className="truncate">{c.title}</span>
                </Link>
              </li>
            ))}
          </ol>
          <Button asChild className="mt-3 w-full">
            <Link to="/affiliate/help" search={helpSearch({ view: "guide" })}>
              Read the guide
            </Link>
          </Button>
        </section>
      </div>

      <StillNeedHelp category={null} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// FAQs
// ---------------------------------------------------------------------------

export function FaqView({
  category,
  onNavigate,
}: {
  category: FaqCategory | null;
  onNavigate: Navigate;
}) {
  const q = useAffiliateFaqs();
  const list = (q.data ?? []).filter((f) => !category || f.category === category);
  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="FAQ categories" className="flex flex-wrap gap-2">
        {[{ key: null, label: "All" }, ...FAQ_CATEGORIES].map((c) => {
          const active = category === c.key;
          const count = (q.data ?? []).filter((f) => !c.key || f.category === c.key).length;
          return (
            <button
              key={c.key ?? "all"}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onNavigate({ view: "faq", category: c.key })}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {c.label}
              {q.data ? (
                <span className={cn("tabular text-[11px]", active ? "opacity-80" : "")}>
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <HelpCard
        title={category ? categoryLabel(category) : "All questions"}
        description={
          category
            ? FAQ_CATEGORIES.find((c) => c.key === category)?.description
            : "Everything partners ask about, in one place."
        }
      >
        {q.error ? (
          <div className="py-8">
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : !q.data ? (
          <div className="space-y-3 p-5" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : (
          <FaqAccordion faqs={list} showCategory={!category} />
        )}
      </HelpCard>

      <StillNeedHelp category={category} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Affiliate Guide
// ---------------------------------------------------------------------------

function Block({ b }: { b: GuideBlock }) {
  if (b.type === "p") return <p className="leading-relaxed text-muted-foreground">{b.text}</p>;
  if (b.type === "tip")
    return (
      <p className="flex gap-2 rounded-lg border border-info/20 bg-info-soft/50 px-3 py-2.5 text-sm">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-info" />
        <span>{b.text}</span>
      </p>
    );
  if (b.type === "steps")
    return (
      <ol className="space-y-2">
        {b.items.map((item, i) => (
          <li key={i} className="flex gap-3">
            <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
              {i + 1}
            </span>
            <span className="pt-0.5 text-muted-foreground">{item}</span>
          </li>
        ))}
      </ol>
    );
  return (
    <ul className="space-y-1.5">
      {b.items.map((item, i) => (
        <li key={i} className="flex gap-2 text-muted-foreground">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function GuideView({
  chapter,
  onNavigate,
}: {
  chapter: string | null;
  onNavigate: Navigate;
}) {
  const content = useAffiliateHelpContent();
  const GUIDE_CHAPTERS = content.data?.chapters ?? [];
  const index = Math.max(
    0,
    GUIDE_CHAPTERS.findIndex((c) => c.slug === chapter),
  );
  const c: GuideChapter | undefined = GUIDE_CHAPTERS[index];
  const prev = GUIDE_CHAPTERS[index - 1];
  const next = GUIDE_CHAPTERS[index + 1];
  const go = (slug: string) => {
    onNavigate({ view: "guide", chapter: slug });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (content.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState onRetry={content.refetch} />
      </div>
    );
  if (!c) return <Skeleton className="h-96 rounded-xl" />;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav
        aria-label="Guide chapters"
        className="h-fit rounded-xl border border-border bg-card p-2 shadow-card lg:sticky lg:top-20"
      >
        <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Affiliate Guide
        </p>
        <ol>
          {GUIDE_CHAPTERS.map((ch, i) => {
            const active = i === index;
            return (
              <li key={ch.slug}>
                <button
                  type="button"
                  aria-current={active ? "step" : undefined}
                  onClick={() => go(ch.slug)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary-soft font-medium text-primary"
                      : "text-muted-foreground hover:bg-surface hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "tabular grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                      active
                        ? "bg-primary text-primary-foreground"
                        : i < index
                          ? "bg-success-soft text-success"
                          : "bg-muted",
                    )}
                  >
                    {i < index ? <CheckCircle2 className="size-3" /> : i + 1}
                  </span>
                  <span className="truncate">{ch.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <article
        aria-labelledby="guide-title"
        className="min-w-0 rounded-xl border border-border bg-card shadow-card"
      >
        <header className="border-b border-border px-5 py-5 sm:px-8">
          <p className="text-xs font-medium text-primary">
            Chapter {index + 1} of {GUIDE_CHAPTERS.length}
          </p>
          <h2 id="guide-title" className="mt-1 text-xl font-semibold tracking-tight">
            {c.title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{c.summary}</p>
          <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
            <Clock className="size-3.5" />
            {c.readMins} min read
          </p>
          <div className="mt-3 h-1 rounded-full bg-muted" aria-hidden="true">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${((index + 1) / GUIDE_CHAPTERS.length) * 100}%` }}
            />
          </div>
        </header>
        <div className="space-y-4 px-5 py-6 text-sm sm:px-8">
          {c.blocks.map((b, i) => (
            <Block key={i} b={b} />
          ))}
          {c.link ? (
            <Button asChild variant="outline" size="sm">
              <Link to={c.link.to}>
                {c.link.label}
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          ) : null}
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-border px-5 py-4 sm:px-8">
          {prev ? (
            <Button variant="ghost" size="sm" onClick={() => go(prev.slug)} className="max-w-[48%]">
              <ArrowLeft className="size-4 shrink-0" />
              <span className="truncate">{prev.title}</span>
            </Button>
          ) : (
            <span />
          )}
          {next ? (
            <Button size="sm" onClick={() => go(next.slug)} className="max-w-[48%]">
              <span className="truncate">Next: {next.title}</span>
              <ArrowRight className="size-4 shrink-0" />
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline">
              <Link to="/affiliate/referral-links">
                Create your first link
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          )}
        </footer>
      </article>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Search results
// ---------------------------------------------------------------------------

export function SearchResults({ query, onClear }: { query: string; onClear: () => void }) {
  const q = useAffiliateHelpSearch(query);
  const d = q.data;
  const total = (d?.faqs.length ?? 0) + (d?.chapters.length ?? 0);
  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState onRetry={q.refetch} />
      </div>
    );
  if (!d)
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
    );
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground" role="status">
        {total ? (
          <>
            <span className="font-medium text-foreground">{total}</span> result
            {total === 1 ? "" : "s"} for “
            <span className="font-medium text-foreground">{query.trim()}</span>”
          </>
        ) : null}
      </p>
      {total === 0 ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <EmptyState
            icon={<SearchX className="size-5 text-muted-foreground" />}
            title={`No results for “${query.trim()}”`}
            description="Try another word, browse the FAQs, or ask the partner team."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" onClick={onClear}>
                  Clear search
                </Button>
                <Button asChild size="sm">
                  <Link to="/affiliate/help" search={helpSearch({ view: "contact" })}>
                    Contact Support
                  </Link>
                </Button>
              </div>
            }
          />
        </div>
      ) : (
        <>
          {d.faqs.length ? (
            <HelpCard title="Questions" description={`${d.faqs.length} matching FAQs`}>
              <FaqAccordion faqs={d.faqs} showCategory />
            </HelpCard>
          ) : null}
          {d.chapters.length ? (
            <HelpCard
              title="Affiliate Guide"
              description={`${d.chapters.length} matching chapters`}
            >
              <ul className="divide-y divide-border">
                {d.chapters.map((c) => (
                  <li key={c.slug}>
                    <Link
                      to="/affiliate/help"
                      search={helpSearch({ view: "guide", chapter: c.slug })}
                      className="flex items-center gap-3 px-5 py-3.5 outline-none hover:bg-surface/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <BookOpen className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{c.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {c.summary}
                        </span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            </HelpCard>
          ) : null}
          <StillNeedHelp category={null} />
        </>
      )}
    </div>
  );
}
