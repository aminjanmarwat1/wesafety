import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { SupportInbox } from "@/components/support/SupportInbox";
import { useCan } from "@/hooks/useCan";
import type { RawSearch } from "@/lib/adminSearch";

interface SupportSearch {
  /** A request open in the drawer (links from notifications). */
  request?: string | undefined;
}

export const Route = createFileRoute("/admin/_shell/support")({
  head: () => ({
    meta: [
      { title: "Support Requests — TST Partner Admin" },
      {
        name: "description",
        content: "Support requests from learners, affiliates and sales agents.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): SupportSearch => {
    const r = search["request"];
    return {
      request: typeof r === "string" && /^SUP-\d{1,12}$/i.test(r) ? r.toUpperCase() : undefined,
    };
  },
  component: SupportRoute,
});

function SupportRoute() {
  const { request } = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  // useCan resolves after mount; don't flash the no-access message before it does.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <PageContainer>
      <PageHeader
        title="Support Requests"
        description="Requests from learners, affiliates and sales agents. Reply, add internal notes and track their status."
      />
      {!ready ? null : can("support.view") ? (
        <SupportInbox
          portal="admin"
          openId={request ?? null}
          onOpen={(id) => void navigate({ search: { request: id ?? undefined }, replace: !id })}
        />
      ) : (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <EmptyState
            icon={<ShieldAlert className="size-5" />}
            title="You can't view support requests"
            description="Your role needs the Support “view” permission. Ask a Super Admin if you should have access."
          />
        </div>
      )}
    </PageContainer>
  );
}
