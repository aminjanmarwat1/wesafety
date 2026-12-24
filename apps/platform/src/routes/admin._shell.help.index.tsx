import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { HelpPage } from "@/components/admin/help/HelpPage";
import {
  helpSearch,
  isHelpCategory,
  type HelpPageState,
  type HelpView,
} from "@/components/admin/help/helpMeta";
import { RequestDrawer } from "@/components/support/RequestDrawer";
import type { HelpCategory } from "@/content/help/adminHelp";
import type { RawSearch } from "@/lib/adminSearch";

interface HelpSearch {
  view?: Exclude<HelpView, "home"> | undefined;
  q?: string | undefined;
  category?: HelpCategory | undefined;
  /** Article slug open in Documentation. */
  article?: string | undefined;
  /** Article a support request is about. */
  about?: string | undefined;
  /** One of your support requests, open in a drawer (links from notifications). */
  request?: string | undefined;
}

const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : undefined;

export const Route = createFileRoute("/admin/_shell/help/")({
  head: () => ({ meta: [{ title: "Help & Support — TST Partner Admin" }] }),
  validateSearch: (search: RawSearch): HelpSearch => {
    const view = search["view"];
    const request = str(search["request"]);
    return {
      view: view === "faq" || view === "docs" || view === "contact" ? view : undefined,
      q: str(search["q"]),
      category: isHelpCategory(search["category"]) ? search["category"] : undefined,
      article: str(search["article"]),
      about: str(search["about"]),
      request: request && /^SUP-\d{1,12}$/i.test(request) ? request.toUpperCase() : undefined,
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
    article: s.article ?? null,
    about: s.about ?? null,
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
  return (
    <>
      <HelpPage state={state} onSearch={onSearch} onNavigate={onNavigate} />
      <RequestDrawer
        id={s.request ?? null}
        onClose={() =>
          void navigate({ search: (prev) => ({ ...prev, request: undefined }), replace: true })
        }
      />
    </>
  );
}
