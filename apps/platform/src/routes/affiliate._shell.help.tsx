import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AffiliateHelpPage } from "@/components/affiliate/help/AffiliateHelpPage";
import {
  helpSearch,
  isFaqCategory,
  isTicketCategory,
  type HelpPageState,
  type HelpView,
  type TicketCategory,
} from "@/components/affiliate/help/helpMeta";
import type { RawSearch } from "@/lib/adminSearch";
import { GUIDE_SLUGS, type FaqCategory } from "@/content/help/affiliateHelp";

interface HelpSearch {
  view?: Exclude<HelpView, "home"> | undefined;
  q?: string | undefined;
  category?: FaqCategory | undefined;
  chapter?: string | undefined;
  topic?: TicketCategory | undefined;
  /** One of your support requests, open in a drawer (links from notifications). */
  request?: string | undefined;
}

const VIEWS: Exclude<HelpView, "home">[] = ["faq", "guide", "contact"];

export const Route = createFileRoute("/affiliate/_shell/help")({
  head: () => ({
    meta: [
      { title: "Help & Support — TST Affiliate Partner Portal" },
      { name: "description", content: "Answers, guides and support for TST affiliate partners." },
    ],
  }),
  validateSearch: (search: RawSearch): HelpSearch => {
    const q = search["q"];
    const chapter = search["chapter"];
    const request = search["request"];
    return {
      view: VIEWS.find((v) => v === search["view"]),
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      category: isFaqCategory(search["category"]) ? search["category"] : undefined,
      chapter: typeof chapter === "string" && GUIDE_SLUGS.includes(chapter) ? chapter : undefined,
      topic: isTicketCategory(search["topic"]) ? search["topic"] : undefined,
      request:
        typeof request === "string" && /^SUP-\d{1,12}$/i.test(request)
          ? request.toUpperCase()
          : undefined,
    };
  },
  component: HelpRoute,
});

function HelpRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const state: HelpPageState = {
    view: s.view ?? "home",
    q: s.q ?? "",
    category: s.category ?? null,
    chapter: s.chapter ?? null,
    topic: s.topic ?? null,
    request: s.request ?? null,
  };
  const onSearch = useCallback(
    (q: string) =>
      void navigate({ search: (prev) => ({ ...prev, q: q.trim() || undefined }), replace: true }),
    [navigate],
  );
  const onNavigate = useCallback(
    (next: Partial<HelpPageState>) => void navigate({ search: helpSearch(next) }),
    [navigate],
  );
  return <AffiliateHelpPage state={state} onSearch={onSearch} onNavigate={onNavigate} />;
}
