import { useMemo, useState, type ReactNode } from "react";
import { History, Info, Lock, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { ApiError, errorMessage } from "@/api/client";
import type {
  ApiRoleInfo,
  CatalogueModule,
  CataloguePermission,
  PermissionCatalogue,
} from "@/api/roles";
import {
  usePermissionCatalogue,
  useRoleHistory,
  useTeamActions,
  useTeamRoles,
} from "@/hooks/useTeam";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { ago } from "../../admin/profile/profileMeta";
import { SaveBar } from "../../admin/settings/SettingsBits";

const CRUD = ["view", "create", "edit", "delete"] as const;
const sorted = (names: Iterable<string>) => [...new Set(names)].sort();

/**
 * Super Admin → Team → Roles & Permissions (Stage 1.3.4). Everything shown comes from the API: the
 * permission catalogue (labels, the portal each permission works in, sensitive, not checked yet) and
 * each role's stored permissions with what may be changed. Saving sends the full list with the version
 * it started from; the API re-checks every rule (protected role, your own role, portal scope, reserved
 * modules, sensitive confirmation) and enforces the result on every request.
 */
export function RolesPermissionsTab() {
  const roles = useTeamRoles();
  const catalogue = usePermissionCatalogue();
  const [slug, setSlug] = useState("admin");

  if (roles.error || catalogue.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10">
        <ErrorState
          title="We couldn't load roles"
          onRetry={() => {
            roles.refetch();
            catalogue.refetch();
          }}
        />
      </div>
    );

  const list = roles.data ?? [];
  const role = list.find((r) => r.slug === slug) ?? list[0];

  return (
    <div className="space-y-6">
      <section aria-labelledby="roles-title">
        <div className="mb-3">
          <h2 id="roles-title" className="text-[15px] font-semibold">
            Roles
          </h2>
          <p className="text-xs text-muted-foreground">
            Choose a role to review or change what it can do. Changes apply to every account with
            the role from its next request.
          </p>
        </div>
        {roles.loading || catalogue.loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((r) => (
              <li key={r.slug}>
                <RoleCard
                  role={r}
                  catalogue={catalogue.data!}
                  active={role?.slug === r.slug}
                  onSelect={() => setSlug(r.slug)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Permission matrix">
        {role && catalogue.data ? (
          <RolePermissionEditor
            key={`${role.slug}:${role.permissionsVersion}`}
            role={role}
            catalogue={catalogue.data}
          />
        ) : (
          <Skeleton className="h-96 rounded-xl" />
        )}
      </section>
    </div>
  );
}

function moduleSummary(role: ApiRoleInfo, catalogue: PermissionCatalogue): string[] {
  const held = new Set(role.permissions);
  return catalogue.modules
    .filter((m) => m.permissions.some((p) => held.has(p.name) && role.applicable.includes(p.name)))
    .map((m) => m.label);
}

function RoleCard({
  role,
  catalogue,
  active,
  onSelect,
}: {
  role: ApiRoleInfo;
  catalogue: PermissionCatalogue;
  active: boolean;
  onSelect: () => void;
}) {
  const superAdmin = role.slug === "super_admin";
  const modules = superAdmin ? [] : moduleSummary(role, catalogue);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      aria-label={`Role ${role.name}`}
      className={cn(
        "flex h-full w-full flex-col rounded-xl border bg-card p-4 text-left outline-none transition-all hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring/30",
        active ? "border-primary/50 ring-1 ring-primary/20" : "border-border",
        superAdmin && "border-dashed bg-surface/60",
      )}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          {superAdmin ? <ShieldCheck className="size-4 text-primary" /> : null}
          {role.name}
        </span>
        <span className="flex items-center gap-1.5">
          {role.status !== "active" ? (
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
              Disabled
            </span>
          ) : null}
          {role.isProtected ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
              <Lock className="size-3" />
              Protected
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Users className="size-3" />
            {role.usersCount}
          </span>
        </span>
      </span>
      <span className="mt-1 text-xs text-muted-foreground">
        {catalogue.portals[role.permissionPortal ?? ""] ?? role.permissionPortal}
        {role.description ? ` · ${role.description}` : ""}
      </span>
      <span className="mt-3 flex flex-wrap gap-1">
        {superAdmin ? (
          <span className="rounded-md bg-primary-soft/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary">
            Every permission
          </span>
        ) : modules.length ? (
          modules.map((m) => (
            <span
              key={m}
              className="rounded-md bg-primary-soft/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary"
            >
              {m}
            </span>
          ))
        ) : (
          <span className="text-[11px] text-muted-foreground">No permissions</span>
        )}
      </span>
    </button>
  );
}

/** The permissions of one role; remounted (key) whenever the saved list changes. */
function RolePermissionEditor({
  role,
  catalogue,
}: {
  role: ApiRoleInfo;
  catalogue: PermissionCatalogue;
}) {
  const { savePermissions } = useTeamActions();
  const saved = useMemo(() => sorted(role.permissions), [role.permissions]);
  const [draft, setDraft] = useState<Set<string>>(() => new Set(role.permissions));
  const [confirming, setConfirming] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const applicable = useMemo(() => new Set(role.applicable), [role.applicable]);
  const byName = useMemo(
    () => new Map(catalogue.modules.flatMap((m) => m.permissions.map((p) => [p.name, p] as const))),
    [catalogue],
  );
  const readOnly = !role.manageable;

  const current = sorted(draft);
  const dirty = current.join() !== saved.join();
  const added = current.filter((n) => !saved.includes(n));
  const removed = saved.filter((n) => !draft.has(n));
  const sensitiveAdded = added.filter((n) => byName.get(n)?.sensitive);
  const defaults = sorted(role.defaults);

  // Only the modules whose permissions work in this role's portal.
  const modules = catalogue.modules
    .map((m) => ({ ...m, permissions: m.permissions.filter((p) => applicable.has(p.name)) }))
    .filter((m) => m.permissions.length > 0);
  const groups = [...new Set(modules.map((m) => m.group))];

  function toggle(p: CataloguePermission, on: boolean) {
    setDraft((d) => {
      const next = new Set(d);
      if (on) {
        next.add(p.name);
        if (p.requires) next.add(p.requires);
      } else {
        next.delete(p.name);
        // A module's View is needed by its other permissions: removing it removes them.
        for (const other of byName.values()) if (other.requires === p.name) next.delete(other.name);
      }
      return next;
    });
  }

  async function save() {
    try {
      await savePermissions.mutateAsync({
        role: role.slug,
        permissions: current,
        version: role.permissionsVersion,
        confirm: true,
      });
      setSavedAt(new Date().toISOString());
      toast.success("Permissions saved", { description: `${role.name} permissions were updated.` });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't save permissions. Try again."));
      // Someone else changed this role meanwhile: the list reloads (and this editor remounts).
      if (e instanceof ApiError && e.code === "permissions_changed") setConfirming(false);
      throw e;
    }
  }

  if (role.slug === "super_admin") {
    return (
      <Notice icon={ShieldCheck} title="Super Admin · every permission">
        {role.reason} Team, roles, application access and platform settings stay with the Super
        Admin.
      </Notice>
    );
  }
  if (!role.applicable.length) {
    return (
      <Notice icon={Info} title={`Permissions · ${role.name}`}>
        {role.reason}
      </Notice>
    );
  }

  return (
    <div className="space-y-4" data-testid="role-permissions">
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold">Permissions · {role.name}</h3>
            <p className="text-xs text-muted-foreground">
              {current.filter((n) => applicable.has(n)).length} of {role.applicable.length}{" "}
              permissions for the{" "}
              {catalogue.portals[role.permissionPortal ?? ""] ?? role.permissionPortal}. Create,
              Edit and Delete include View.
            </p>
          </div>
          {role.status !== "active" ? (
            <p className="text-xs font-medium text-warning">
              This role is disabled: its permissions grant nothing until it is active again.
            </p>
          ) : null}
        </div>
        {readOnly && role.reason ? (
          <p className="flex items-center gap-2 border-b border-border bg-surface/60 px-5 py-2.5 text-xs text-muted-foreground">
            <Lock className="size-3.5" />
            {role.reason}
          </p>
        ) : null}
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="border-b border-border bg-surface/60">
              <tr>
                <th className="px-5 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                  Module
                </th>
                {CRUD.map((a) => (
                  <th
                    key={a}
                    className="w-20 px-4 py-3 text-center text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground"
                  >
                    {a}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group} className="divide-y divide-border/70">
                <tr className="bg-surface/40">
                  <th
                    colSpan={5}
                    className="px-5 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                  >
                    {group}
                  </th>
                </tr>
                {modules
                  .filter((m) => m.group === group)
                  .map((m) => (
                    <ModuleRows
                      key={m.slug}
                      module={m}
                      role={role}
                      draft={draft}
                      readOnly={readOnly}
                      onToggle={toggle}
                    />
                  ))}
              </tbody>
            ))}
          </table>
        </div>
        {role.ineffective.length ? (
          <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
            Stored but with no effect for this role (outside its portal):{" "}
            {role.ineffective.join(", ")}. They grant nothing and are kept until removed.
          </p>
        ) : null}
      </div>

      {!readOnly ? (
        <SaveBar
          dirty={dirty}
          busy={savePermissions.isPending}
          savedAt={savedAt}
          canRestore={current.join() !== defaults.join()}
          idleText={
            saved.join() === defaults.join()
              ? "Matches the role's default permissions."
              : "Customised: differs from the role's default permissions."
          }
          onCancel={() => setDraft(new Set(saved))}
          onRestore={() => setDraft(new Set(defaults))}
          onSave={() => setConfirming(true)}
        />
      ) : null}

      <RoleHistory slug={role.slug} />

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Save ${role.name} permissions?`}
        confirmLabel="Save permissions"
        destructive={sensitiveAdded.length > 0}
        onConfirm={save}
        description={
          <div className="space-y-2">
            <p>
              This applies to all {role.usersCount} {role.name} account
              {role.usersCount === 1 ? "" : "s"} from their next request.
            </p>
            {added.length ? <p>Adds: {added.join(", ")}.</p> : null}
            {removed.length ? <p>Removes: {removed.join(", ")}.</p> : null}
            {sensitiveAdded.length ? (
              <p className="flex items-start gap-1.5 font-medium text-destructive">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                Sensitive access: {sensitiveAdded.join(", ")}.
              </p>
            ) : null}
          </div>
        }
      />
    </div>
  );
}

function ModuleRows({
  module,
  role,
  draft,
  readOnly,
  onToggle,
}: {
  module: CatalogueModule;
  role: ApiRoleInfo;
  draft: Set<string>;
  readOnly: boolean;
  onToggle: (p: CataloguePermission, on: boolean) => void;
}) {
  const crud = new Map(module.permissions.filter((p) => p.crud).map((p) => [p.action, p]));
  const extras = module.permissions.filter((p) => !p.crud);
  const any = module.permissions.some((p) => draft.has(p.name));
  return (
    <>
      <tr className={cn(!any && "text-muted-foreground")}>
        <td className={cn("px-5 py-2.5", any && "font-medium")}>{module.label}</td>
        {CRUD.map((a) => {
          const p = crud.get(a);
          return (
            <td key={a} className="px-4 py-2.5 text-center">
              {p ? (
                <Checkbox
                  checked={draft.has(p.name)}
                  disabled={readOnly || !p.enforced}
                  onCheckedChange={(v) => onToggle(p, Boolean(v))}
                  title={p.enforced ? p.description : "Not used by the platform yet"}
                  aria-label={`${role.name}: ${p.label} ${module.label}${p.enforced ? "" : " (not used yet)"}`}
                />
              ) : (
                <span className="text-muted-foreground/50" aria-hidden="true">
                  —
                </span>
              )}
            </td>
          );
        })}
      </tr>
      {extras.length ? (
        <tr>
          <td colSpan={5} className="px-5 pb-3 pt-0">
            <ul className="grid gap-1.5 pl-3 sm:grid-cols-2">
              {extras.map((p) => (
                <li key={p.name}>
                  <label
                    className={cn(
                      "flex items-center gap-2.5 text-[13px]",
                      readOnly || !p.enforced ? "cursor-not-allowed" : "cursor-pointer",
                    )}
                  >
                    <Checkbox
                      checked={draft.has(p.name)}
                      disabled={readOnly || !p.enforced}
                      onCheckedChange={(v) => onToggle(p, Boolean(v))}
                      aria-label={`${role.name}: ${p.label}${p.enforced ? "" : " (not used yet)"}`}
                    />
                    <span className={cn(!p.enforced && "text-muted-foreground")}>
                      {p.label}
                      {p.sensitive ? (
                        <span className="ml-1.5 rounded bg-destructive-soft px-1 py-px text-[10px] font-medium text-destructive">
                          Sensitive
                        </span>
                      ) : null}
                      {!p.enforced ? (
                        <span className="ml-1.5 text-[10.5px]">Not used yet</span>
                      ) : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function RoleHistory({ slug }: { slug: string }) {
  const q = useRoleHistory(slug);
  if (q.loading) return <Skeleton className="h-20 rounded-xl" />;
  if (q.error || !q.data) return null;
  return (
    <section
      className="rounded-xl border border-border bg-card px-5 py-4"
      aria-label="Recent changes"
    >
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <History className="size-4 text-muted-foreground" />
        Recent changes
      </h3>
      {q.data.length ? (
        <ul className="space-y-2">
          {q.data.slice(0, 8).map((h) => (
            <li key={h.id} className="text-xs">
              <span className="font-medium text-foreground">{h.description}</span>
              <span className="text-muted-foreground">
                {" "}
                · {h.actor ?? "System"}
                {h.at ? ` · ${ago(h.at)}` : ""}
              </span>
              {h.added.length || h.removed.length ? (
                <span className="block text-muted-foreground">
                  {h.added.length ? `+ ${h.added.join(", ")}` : ""}
                  {h.added.length && h.removed.length ? "  " : ""}
                  {h.removed.length ? `− ${h.removed.join(", ")}` : ""}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No permission changes recorded yet.</p>
      )}
    </section>
  );
}

function Notice({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Info;
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      className="rounded-xl border border-border bg-card px-5 py-4"
      data-testid="role-permissions"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 text-primary" />
        {title}
      </h3>
      <p className="mt-1.5 text-xs text-muted-foreground">{children}</p>
    </div>
  );
}
