import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { StudentHelpPage } from "@/components/student/help/StudentHelpPage";
import { HELP_CATEGORIES, type HelpCategoryId } from "@/content/help/studentHelp";
import type { RawSearch } from "@/lib/adminSearch";

interface HelpSearch {
  q?: string | undefined;
  category?: HelpCategoryId | undefined;
  /** One of your support requests, open in a drawer (links from notifications). */
  request?: string | undefined;
}

export const Route = createFileRoute("/student/_shell/help")({
  head: () => ({
    meta: [
      { title: "Help & Support — TST Learner Portal" },
      { name: "description", content: "Find answers or contact our support team." },
    ],
  }),
  // The search, topic and open request live in the URL so they can be linked to.
  validateSearch: (search: RawSearch): HelpSearch => {
    const q = search["q"];
    const r = search["request"];
    return {
      q: typeof q === "string" && q.trim() ? q.slice(0, 80) : undefined,
      category: HELP_CATEGORIES.find((c) => c.id === search["category"])?.id,
      request: typeof r === "string" && /^SUP-\d{1,12}$/i.test(r) ? r.toUpperCase() : undefined,
    };
  },
  component: HelpRoute,
});

function HelpRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: { q?: string; category?: HelpCategoryId | null }) =>
      void navigate({
        search: (prev) => ({
          ...prev,
          q: "q" in patch ? patch.q?.trim() || undefined : prev.q,
          category: "category" in patch ? (patch.category ?? undefined) : prev.category,
        }),
        replace: true,
      }),
    [navigate],
  );
  const onRequest = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, request: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <StudentHelpPage
      query={search.q ?? ""}
      category={search.category ?? null}
      onChange={onChange}
      requestId={search.request ?? null}
      onRequest={onRequest}
    />
  );
}
