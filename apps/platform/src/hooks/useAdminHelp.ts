import { useMemo } from "react";
import {
  HELP_CATEGORIES,
  START_HERE,
  buildAdminHelp,
  searchHelp,
  suggestHelp,
  summarize,
  type HelpCategory,
} from "@/content/help/adminHelp";
import { useHelpMeta, useMyRequests } from "./useHelp";

/**
 * Admin Help: static guides and FAQs (figures from the server's real settings via /api/help) and
 * the Admin's own support requests (real, from /api/support).
 */

function useContent() {
  const meta = useHelpMeta();
  const content = useMemo(() => (meta.data ? buildAdminHelp(meta.data.facts) : null), [meta.data]);
  return { content, loading: meta.loading, error: meta.error, refetch: meta.refetch };
}

const state = <T>(c: ReturnType<typeof useContent>, data: T | undefined) => ({
  data,
  loading: c.loading,
  error: c.error,
  refetch: c.refetch,
});

export function useHelpOverview() {
  const c = useContent();
  const mine = useMyRequests();
  const data = useMemo(() => {
    if (!c.content) return undefined;
    const { articles, faqs } = c.content;
    return {
      categories: HELP_CATEGORIES.map((cat) => ({
        ...cat,
        articles: articles.filter((a) => a.category === cat.key).length,
        faqs: faqs.filter((f) => f.category === cat.key).length,
      })),
      startHere: START_HERE.map((slug) => articles.find((a) => a.slug === slug))
        .filter((a) => a !== undefined)
        .map(summarize),
      topFaqs: faqs.filter((_, i) => [0, 1, 5, 9].includes(i)),
      openRequests: mine.data?.counts.active ?? 0,
    };
  }, [c.content, mine.data]);
  return state(c, data);
}

export function useHelpArticles(category: HelpCategory | null) {
  const c = useContent();
  const data = useMemo(
    () => c.content?.articles.filter((a) => !category || a.category === category).map(summarize),
    [c.content, category],
  );
  return state(c, data);
}

export function useHelpArticle(slug: string | null) {
  const c = useContent();
  const data = useMemo(() => {
    if (!c.content || !slug) return undefined;
    const a = c.content.articles.find((x) => x.slug === slug);
    if (!a) return null;
    return {
      article: a,
      readMins: summarize(a).readMins,
      related: c.content.articles
        .filter((x) => x.category === a.category && x.slug !== a.slug)
        .map(summarize),
      faqs: c.content.faqs.filter((f) => f.articleSlug === a.slug),
    };
  }, [c.content, slug]);
  return { ...state(c, data), loading: Boolean(slug) && c.loading };
}

export function useHelpFaqs(category: HelpCategory | null) {
  const c = useContent();
  const data = useMemo(
    () => c.content?.faqs.filter((f) => !category || f.category === category),
    [c.content, category],
  );
  return state(c, data);
}

export function useHelpSearch(query: string) {
  const c = useContent();
  const q = query.trim();
  const data = useMemo(
    () => (c.content && q ? searchHelp(c.content, q) : undefined),
    [c.content, q],
  );
  return { ...state(c, data), loading: Boolean(q) && c.loading, fetching: false };
}

/** Guides that might answer a support request, from its subject. */
export function useHelpSuggestions(subject: string) {
  const c = useContent();
  const s = subject.trim();
  return useMemo(
    () => (c.content && s.length >= 4 ? suggestHelp(c.content.articles, s) : []),
    [c.content, s],
  );
}
