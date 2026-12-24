import { useState } from "react";
import { toast } from "sonner";
import type { ApplicationAccessChange, UserApplicationEntry } from "@/api/applications";
import { errorMessage } from "@/api/client";
import { ConfirmDialog } from "@/components/admin/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApplicationActions, useUserApplications } from "@/hooks/useApplications";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";

/** Why an application is closed (the API decides; this explains it). */
const REASON: Record<string, string> = {
  not_ready: "Not ready yet — can't be granted",
  inactive: "Switched off",
  role: "Not available for this account's roles",
  revoked: "Revoked for this account",
  not_granted: "Not granted (no access by default)",
};

/** Why an application is open. */
const SOURCE: Record<string, string> = {
  super_admin: "Super Admin — always",
  role: "From the role defaults",
  granted: "Granted to this account",
};

interface Pending {
  app: UserApplicationEntry;
  access: ApplicationAccessChange;
}

/**
 * Stage 1.3.3: one account's application access, with grant / revoke / reset for the Super Admin.
 * Every value comes from the API, which re-checks every rule (and refuses protected accounts).
 */
export function UserApplicationsPanel({ id }: { id: string }) {
  const q = useUserApplications(id);
  const actions = useApplicationActions();
  const [pending, setPending] = useState<Pending | null>(null);

  if (q.loading) return <Skeleton className="h-32" />;
  if (q.error || !q.data) {
    return (
      <p className="text-sm text-muted-foreground">
        Application access couldn't be loaded.{" "}
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={q.refetch}
        >
          Try again
        </button>
      </p>
    );
  }
  const d = q.data;

  async function apply() {
    if (!pending) return;
    try {
      await actions.set.mutateAsync({
        id,
        app: pending.app.slug,
        access: pending.access,
        confirm: true,
      });
      toast.success(
        pending.access === "grant"
          ? `Granted the ${pending.app.name}.`
          : pending.access === "revoke"
            ? `Revoked the ${pending.app.name}.`
            : `The ${pending.app.name} follows the role defaults again.`,
      );
    } catch (e) {
      toast.error(errorMessage(e, "Application access couldn't be changed."));
      throw e;
    }
  }

  const closesAll = pending?.access === "revoke" && pending.app.slug === d.portalApplication;

  return (
    <div className="space-y-3" data-testid="user-applications">
      {!d.manageable && d.reason ? (
        <p className="text-xs text-muted-foreground">{d.reason}</p>
      ) : null}
      <ul className="space-y-2">
        {d.applications.map((a) => {
          const action: {
            label: string;
            access: ApplicationAccessChange;
            destructive: boolean;
          } | null = !d.manageable
            ? null
            : a.override === "revoke"
              ? { label: "Restore", access: "default", destructive: false }
              : a.override === "grant"
                ? { label: "Remove grant", access: "default", destructive: true }
                : a.access
                  ? { label: "Revoke", access: "revoke", destructive: true }
                  : a.reason === "not_granted"
                    ? { label: "Grant", access: "grant", destructive: false }
                    : null;
          return (
            <li
              key={a.slug}
              className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{a.name}</span>
                  <ToneBadge
                    tone={a.access ? "success" : "neutral"}
                    label={a.access ? "Access" : "No access"}
                  />
                  {a.status === "not_ready" ? <ToneBadge tone="warning" label="Not ready" /> : null}
                  {a.slug === d.portalApplication ? (
                    <ToneBadge tone="info" label="Signs in here" />
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {a.access ? SOURCE[a.source ?? ""] : (REASON[a.reason ?? ""] ?? a.reason)}
                </p>
              </div>
              {action ? (
                <Button
                  type="button"
                  size="sm"
                  variant={action.destructive ? "ghost" : "outline"}
                  className={
                    action.destructive
                      ? "h-7 shrink-0 text-destructive hover:text-destructive"
                      : "h-7 shrink-0"
                  }
                  aria-label={`${action.label}: ${a.name}`}
                  onClick={() => setPending({ app: a, access: action.access })}
                >
                  {action.label}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={
          pending
            ? pending.access === "grant"
              ? `Grant the ${pending.app.name}?`
              : pending.access === "revoke"
                ? `Revoke the ${pending.app.name}?`
                : `Reset the ${pending.app.name} to the role defaults?`
            : ""
        }
        confirmLabel={
          pending?.access === "grant"
            ? "Grant access"
            : pending?.access === "revoke"
              ? "Revoke access"
              : "Reset"
        }
        destructive={pending?.access === "revoke"}
        onConfirm={apply}
        description={
          pending
            ? closesAll
              ? `This is the application ${d.user.name} signs in to: revoking it closes ALL of their access to the platform, from their next request. Their account, roles and data stay.`
              : `This applies to ${d.user.name} only, from their next request. Their roles don't change.`
            : null
        }
      />
    </div>
  );
}
