import { createFileRoute } from "@tanstack/react-router";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { SupportInbox } from "@/components/support/SupportInbox";
import type { RawSearch } from "@/lib/adminSearch";

interface HelpSearch {
  /** A request open in the drawer (links from notifications). */
  request?: string | undefined;
}

export const Route = createFileRoute("/_shell/help")({
  head: () => ({
    meta: [
      { title: "Help & Support — TST Partner Platform" },
      {
        name: "description",
        content: "Support requests from learners, affiliates, sales agents and Admins.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): HelpSearch => {
    const r = search["request"];
    return {
      request: typeof r === "string" && /^SUP-\d{1,12}$/i.test(r) ? r.toUpperCase() : undefined,
    };
  },
  component: HelpRoute,
});

/**
 * Super Admin Help & Support: the support inbox. Super Admins answer requests from every portal —
 * including the Admins' own requests, which only they see.
 */
function HelpRoute() {
  const { request } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PageContainer>
      <PageHeader
        title="Help & Support"
        description="Support requests from learners, affiliates, sales agents and Admins. Reply, add internal notes and track their status."
      />
      <SupportInbox
        portal="sa"
        openId={request ?? null}
        onOpen={(id) => void navigate({ search: { request: id ?? undefined }, replace: !id })}
      />
    </PageContainer>
  );
}
