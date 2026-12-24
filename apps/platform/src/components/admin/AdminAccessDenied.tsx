import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";

/**
 * Shown inside the Admin portal when the signed-in role doesn't hold the permission a page
 * needs (Phase 1.3.1). UI only: the API refuses the same requests with 403 whatever the
 * browser renders, so this replaces a page that would otherwise only show API errors.
 */
export function AdminAccessDenied() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-10 sm:px-8 lg:px-10" role="alert">
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          icon={<ShieldAlert className="size-5 text-destructive" />}
          title="You don't have access to this page"
          description="Your role doesn't include permission for this module. Ask a Super Admin if you need access."
          action={
            <Button asChild variant="outline">
              <Link to="/admin/dashboard">Go to the dashboard</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
