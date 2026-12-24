import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  Clock,
  FileQuestion,
  Lightbulb,
  MessageSquarePlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { HelpBlock } from "@/content/help/adminHelp";
import { useHelpArticle } from "@/hooks/useAdminHelp";
import { cn } from "@/lib/utils";
import { ArticleRow, CategoryIcon, HelpCard } from "./HelpBits";
import { categoryLabel, helpSearch } from "./helpMeta";

function Block({ block }: { block: HelpBlock }) {
  switch (block.type) {
    case "h":
      return <h2 className="pt-2 text-base font-semibold tracking-tight">{block.text}</h2>;
    case "p":
      return <p className="leading-relaxed text-foreground/90">{block.text}</p>;
    case "list":
      return (
        <ul className="list-disc space-y-1.5 pl-5 leading-relaxed text-foreground/90 marker:text-muted-foreground">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "steps":
      return (
        <ol className="space-y-2.5">
          {block.items.map((item, i) => (
            <li key={item} className="flex gap-3 leading-relaxed">
              <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                {i + 1}
              </span>
              <span className="pt-0.5 text-foreground/90">{item}</span>
            </li>
          ))}
        </ol>
      );
    case "tip":
      return (
        <div className="flex gap-3 rounded-lg border border-info/20 bg-info-soft/60 px-4 py-3">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-info" />
          <p className="text-sm leading-relaxed">{block.text}</p>
        </div>
      );
  }
}

export function ArticleReader({ slug }: { slug: string }) {
  const q = useHelpArticle(slug);
  const data = q.data;

  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState onRetry={q.refetch} />
      </div>
    );
  if (q.loading)
    return (
      <div
        className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-card"
        aria-busy="true"
      >
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (!data)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <EmptyState
          icon={<FileQuestion className="size-5 text-muted-foreground" />}
          title="We couldn't find that article"
          description="It may have been moved or renamed."
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/help" search={helpSearch({ view: "docs" })}>
                Browse all guides
              </Link>
            </Button>
          }
        />
      </div>
    );

  const { article, readMins, related, faqs } = data;
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
      <article className="min-w-0 rounded-xl border border-border bg-card shadow-card">
        <header className="border-b border-border px-5 py-5 sm:px-8 sm:py-6">
          <nav
            aria-label="Article location"
            className="flex flex-wrap items-center gap-1.5 text-xs"
          >
            <Link
              to="/admin/help"
              search={helpSearch({ view: "docs" })}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Documentation
            </Link>
            <span className="text-muted-foreground/60">/</span>
            <Link
              to="/admin/help"
              search={helpSearch({ view: "docs", category: article.category })}
              className="text-muted-foreground hover:text-foreground"
            >
              {categoryLabel(article.category)}
            </Link>
          </nav>
          <div className="mt-4 flex items-start gap-3">
            <CategoryIcon category={article.category} size="lg" />
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{article.title}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{article.summary}</p>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3.5" />
                  {readMins} min read
                </span>

                <span className="font-mono">{article.id}</span>
              </p>
            </div>
          </div>
        </header>

        <div className="space-y-4 px-5 py-6 text-sm sm:px-8">
          {article.blocks.map((b, i) => (
            <Block key={i} block={b} />
          ))}
          {article.link ? (
            <div className="pt-2">
              <Button asChild variant="outline" size="sm">
                <Link to={article.link.to as "/admin/dashboard"} search={article.link.search ?? {}}>
                  {article.link.label}
                  <ArrowUpRight className="size-4" />
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      </article>

      <aside className="space-y-5">
        {related.length ? (
          <HelpCard title="Related guides">
            <div className="p-2">
              {related.map((a) => (
                <ArticleRow key={a.id} article={a} compact showCategory={false} />
              ))}
            </div>
          </HelpCard>
        ) : null}
        {faqs.length ? (
          <HelpCard title="Related questions">
            <ul className="divide-y divide-border">
              {faqs.map((f) => (
                <li key={f.id} className="px-5 py-3">
                  <p className="text-sm font-medium">{f.question}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{f.answer}</p>
                </li>
              ))}
            </ul>
          </HelpCard>
        ) : null}
        <div className={cn("rounded-xl border border-border bg-card p-5 shadow-card")}>
          <p className="text-sm font-semibold">Still need help?</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Send a request and we'll include this article so the team has context.
          </p>
          <Button asChild size="sm" className="mt-3 w-full">
            <Link to="/admin/help" search={helpSearch({ view: "contact", about: article.slug })}>
              <MessageSquarePlus className="size-4" />
              Contact support
            </Link>
          </Button>
        </div>
      </aside>
    </div>
  );
}
