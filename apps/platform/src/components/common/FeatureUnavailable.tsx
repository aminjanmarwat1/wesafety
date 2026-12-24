import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";

/**
 * An honest placeholder for a module the platform doesn't have yet. It replaces pages that used
 * to show demo data, so nothing invented reaches real users. `action` points to the real page
 * that covers the need today, if there is one.
 */
export function FeatureUnavailable({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description: string;
  children: ReactNode;
  action?: { label: string; to: string } | undefined;
}) {
  return (
    <PageContainer>
      <PageHeader title={title} description={description} />
      <section
        role="status"
        className="flex flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center shadow-card"
      >
        <span className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <Hourglass className="size-5" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-base font-semibold">Not available yet</h2>
        <div className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          {children}
        </div>
        {action ? (
          <Button asChild variant="outline" className="mt-5">
            <Link to={action.to as "/"}>
              {action.label}
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        ) : null}
      </section>
    </PageContainer>
  );
}
