import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Handshake, Info, Link2, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { LearnerReferral } from "@/api/referrals";
import { useStudentReferral } from "@/hooks/useStudentPortal";
import { dayDate } from "../studentMeta";

/**
 * Referrals for learners — real data only. TST's referral programme runs through affiliate
 * partners: a learner sees how they joined (the partner whose link or code they used) and how to
 * become a partner. Learners have no referral codes of their own and earn no points for referrals.
 */

function HowYouJoined({ data }: { data: LearnerReferral }) {
  const r = data.referredBy;
  return (
    <section
      aria-labelledby="joined-title"
      className="rounded-xl border border-border bg-card p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
          {r ? <UserCheck className="size-5" /> : <Link2 className="size-5" />}
        </span>
        <div className="min-w-0">
          <h2 id="joined-title" className="text-[15px] font-semibold">
            How you joined
          </h2>
          {r ? (
            <>
              <p className="mt-1 text-sm">
                You joined through <span className="font-semibold">{r.partner}</span>
                {r.source === "manual"
                  ? " — TST linked your account to this partner."
                  : `'s ${r.source === "code" ? "referral code" : "referral link"}.`}
              </p>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Partner code</dt>
                  <dd className="mt-0.5 font-mono font-medium">{r.code}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">How</dt>
                  <dd className="mt-0.5 font-medium">{r.sourceLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Linked to your account</dt>
                  <dd className="mt-0.5 font-medium">{r.joinedAt ? dayDate(r.joinedAt) : "—"}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              You joined TST directly — no partner referral is linked to your account.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function NoLearnerCodes() {
  return (
    <section
      aria-labelledby="codes-title"
      className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-5"
    >
      <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div>
        <h2 id="codes-title" className="text-sm font-semibold">
          Learner accounts don't have referral codes
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          TST's referral programme runs through approved affiliate partners. Referring friends from
          a learner account doesn't earn points or discounts — partners earn commission instead.
        </p>
      </div>
    </section>
  );
}

function BecomePartner() {
  return (
    <section
      aria-labelledby="partner-title"
      className="rounded-xl border border-border bg-gradient-to-br from-primary-soft/60 via-card to-card p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-primary">
            <Handshake className="size-5" />
          </span>
          <div>
            <h2 id="partner-title" className="text-[15px] font-semibold">
              Become a referral partner
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Approved partners get their own referral links and earn commission on courses paid for
              by the people they refer. TST reviews every application.
            </p>
            <p className="mt-2 max-w-xl text-xs leading-relaxed text-muted-foreground">
              A partner account is separate from your learner account — apply with an email address
              that isn't used for your learner sign-in.
            </p>
          </div>
        </div>
        <Button asChild className="shrink-0">
          <Link to="/affiliate/register">
            Apply to become a partner
            <ArrowUpRight className="size-4" />
          </Link>
        </Button>
      </div>
    </section>
  );
}

export function ReferralsPage() {
  const q = useStudentReferral();
  return (
    <PageContainer>
      <PageHeader
        title="Referrals"
        description="How you joined TST, and how to refer others as a partner."
      />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your referral details"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !q.data ? (
        <div className="space-y-6" aria-busy="true">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-6">
          <HowYouJoined data={q.data} />
          <NoLearnerCodes />
          <BecomePartner />
        </div>
      )}
    </PageContainer>
  );
}
