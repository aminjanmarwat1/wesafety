import { useState } from "react";
import { Plus, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import type { MemberRoleEntry, MemberRoles } from "@/api/team";
import { ConfirmDialog } from "@/components/admin/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useTeamActions, useTeamMemberRoles } from "@/hooks/useTeam";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";

const PORTAL_LABEL: Record<string, string> = {
  super_admin: "Super Admin",
  admin: "Admin portal",
  sales_agent: "Sales Agent portal",
  affiliate: "Affiliate portal",
  student: "Learner portal",
};

/** Why an assigned role gives no access (the API decides; this only explains it). */
const REASON: Record<string, string> = {
  inactive: "Role disabled — grants nothing",
  no_portal: "Opens no portal — grants nothing",
  other_portal: "Different portal from the primary role — not applied",
  protected: "Protected role — not applied",
  not_assignable: "Not assignable — not applied",
  super_admin_exclusive: "Super Admin can't combine roles — not applied",
};

/**
 * Super Admin → Team → member → Roles & access (Stage 1.3.2). Shows every assigned role (primary first),
 * the portals and the permissions they add up to, and lets the Super Admin add or remove additional
 * roles. Every change is confirmed and decided by the API, which re-checks all rules and logs it.
 */
export function MemberRolesPanel({ id }: { id: string }) {
  const q = useTeamMemberRoles(id);
  const actions = useTeamActions();
  const [choice, setChoice] = useState("");
  const [adding, setAdding] = useState<MemberRoles["assignable"][number] | null>(null);
  const [removing, setRemoving] = useState<MemberRoleEntry | null>(null);

  if (q.loading) return <Skeleton className="h-28" />;
  if (q.error || !q.data) {
    return (
      <p className="text-sm text-muted-foreground">
        Roles couldn't be loaded.{" "}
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
  const modules = Object.entries(d.permissions.modules);

  async function add() {
    if (!adding) return;
    try {
      await actions.grantRole.mutateAsync({ id, role: adding.slug, confirm: true });
      toast.success(`Added the ${adding.name} role.`);
      setChoice("");
    } catch (e) {
      toast.error(errorMessage(e, "The role couldn't be added."));
      throw e;
    }
  }

  async function remove() {
    if (!removing) return;
    try {
      await actions.revokeRole.mutateAsync({ id, role: removing.slug });
      toast.success(`Removed the ${removing.name} role.`);
    } catch (e) {
      toast.error(errorMessage(e, "The role couldn't be removed."));
      throw e;
    }
  }

  return (
    <div className="space-y-4" data-testid="member-roles">
      <ul className="space-y-2">
        {d.roles.map((r) => (
          <li
            key={r.slug}
            className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-medium">{r.name}</span>
                {r.primary ? <ToneBadge tone="info" label="Primary" /> : null}
                {!r.granting ? <ToneBadge tone="warning" label="No access" /> : null}
              </div>
              {!r.granting && r.reason ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {REASON[r.reason] ?? r.reason}
                </p>
              ) : null}
            </div>
            {!r.primary ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 shrink-0 text-destructive hover:text-destructive"
                onClick={() => setRemoving(r)}
                aria-label={`Remove the ${r.name} role`}
              >
                <X className="size-3.5" />
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      </ul>

      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Portal access</dt>
          <dd className="text-right font-medium">
            {d.portals.length ? d.portals.map((p) => PORTAL_LABEL[p] ?? p).join(", ") : "None"}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Permissions</dt>
          <dd className="text-right font-medium">
            {d.permissions.total} across {modules.length} module{modules.length === 1 ? "" : "s"}
            {d.permissions.sensitive.length ? ` · ${d.permissions.sensitive.length} sensitive` : ""}
          </dd>
        </div>
      </dl>
      {modules.length ? (
        <details className="rounded-lg bg-muted/50 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-foreground">
            Permission summary
          </summary>
          <ul className="mt-2 space-y-0.5 text-muted-foreground">
            {modules.map(([module, list]) => (
              <li key={module}>
                <span className="font-medium text-foreground">{module}</span>: {list.join(", ")}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {d.multiRole.supported ? (
        d.assignable.length ? (
          <div className="flex items-center gap-2">
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger className="h-9 flex-1" aria-label="Role to add">
                <SelectValue placeholder="Add a role…" />
              </SelectTrigger>
              <SelectContent>
                {d.assignable.map((a) => (
                  <SelectItem key={a.slug} value={a.slug}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              className="h-9"
              disabled={!choice}
              onClick={() => setAdding(d.assignable.find((a) => a.slug === choice) ?? null)}
            >
              <Plus className="size-3.5" />
              Add role
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Every role that can be added is already assigned.
          </p>
        )
      ) : (
        <p className="text-xs text-muted-foreground">{d.multiRole.reason}</p>
      )}

      <ConfirmDialog
        open={adding !== null}
        onOpenChange={(open) => !open && setAdding(null)}
        title={adding ? `Add the ${adding.name} role?` : ""}
        confirmLabel="Add role"
        onConfirm={add}
        description={
          adding ? (
            <div className="space-y-2">
              <p>
                {d.member.name} keeps their current roles and also gets {adding.adds.length}{" "}
                permission
                {adding.adds.length === 1 ? "" : "s"} from {adding.name}. It applies from their next
                request.
              </p>
              {adding.sensitive.length ? (
                <p className="flex items-start gap-1.5 text-warning-foreground">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                  <span>Sensitive: {adding.sensitive.join(", ")}</span>
                </p>
              ) : null}
            </div>
          ) : null
        }
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? `Remove the ${removing.name} role?` : ""}
        confirmLabel="Remove role"
        destructive
        onConfirm={remove}
        description={
          removing
            ? `${d.member.name} loses the permissions only ${removing.name} gives, from their next request. Their other roles stay.`
            : null
        }
      />
    </div>
  );
}
