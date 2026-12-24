import { Link } from "@tanstack/react-router";
import { ArrowLeft, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer } from "@/components/layout/PageContainer";
import { usePayoutDetail } from "@/hooks/usePayouts";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { PayoutActionBar, PayoutDetailBody, PayoutHeadline } from "./PayoutDetailView";
import { usePayoutActions } from "./usePayoutActions";

function NotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<SearchX className="size-5" />}
        title="Payout not found"
        description={`There's no payout with ID ${id}.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/payouts">Back to payouts</Link>
          </Button>
        }
      />
    </div>
  );
}

export function PayoutDetailPage({ id }: { id: string }) {
  const query = usePayoutDetail(id);
  useBreadcrumbLabel(id, query.data ? query.data.payout.id : undefined);
  const actions = usePayoutActions();

  if (query.loading)
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-40 rounded-xl" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Skeleton className="h-96 rounded-xl xl:col-span-2" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        </div>
      </PageContainer>
    );
  if (query.notFound || (!query.error && !query.data))
    return (
      <PageContainer>
        <NotFound id={id} />
      </PageContainer>
    );
  if (query.error || !query.data)
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState
            {...(query.forbidden ? { title: "You don't have access to payouts" } : {})}
            onRetry={query.forbidden ? undefined : query.refetch}
          />
        </div>
      </PageContainer>
    );

  const d = query.data;
  return (
    <PageContainer>
      <section className="mb-4 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <Link
          to="/admin/payouts"
          className="mb-3 inline-flex items-center gap-1.5 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5" />
          All payouts
        </Link>
        <PayoutHeadline detail={d} />
        <PayoutActionBar detail={d} onAction={(a) => actions.run(a, d.payout)} />
      </section>
      <PayoutDetailBody detail={d} portal="admin" />
      {actions.dialogs}
    </PageContainer>
  );
}
