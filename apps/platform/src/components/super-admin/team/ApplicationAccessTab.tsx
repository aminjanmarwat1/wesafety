import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useApplicationCatalogue, useApplicationUserSearch } from "@/hooks/useApplications";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { UserApplicationsPanel } from "./UserApplicationsPanel";

const STATUS: Record<string, { label: string; tone: "success" | "neutral" | "warning" }> = {
  active: { label: "Active", tone: "success" },
  inactive: { label: "Switched off", tone: "neutral" },
  not_ready: { label: "Not ready", tone: "warning" },
};

const humanize = (slug: string) => slug.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Super Admin → Team → Application Access (Stage 1.3.3): the application catalogue (status and the
 * roles that open each one by default) and per-account access for any user — staff, sales agents,
 * affiliates and learners. Deny by default: an application is open only when granted.
 */
export function ApplicationAccessTab() {
  const catalogue = useApplicationCatalogue();
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setTerm(query), 300);
    return () => clearTimeout(t);
  }, [query]);
  const users = useApplicationUserSearch(term);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-3" aria-labelledby="apps-catalogue">
        <h2 id="apps-catalogue" className="text-sm font-semibold">
          Applications
        </h2>
        {catalogue.loading ? (
          <Skeleton className="h-64" />
        ) : catalogue.error || !catalogue.data ? (
          <ErrorState title="Applications couldn't be loaded" onRetry={catalogue.refetch} />
        ) : (
          <ul className="space-y-2">
            {catalogue.data.map((a) => (
              <li key={a.slug} className="rounded-lg border border-border px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{a.name}</span>
                  <ToneBadge
                    tone={STATUS[a.status]?.tone ?? "neutral"}
                    label={STATUS[a.status]?.label ?? a.status}
                  />
                </div>
                {a.description ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">{a.description}</p>
                ) : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  Default for:{" "}
                  <span className="font-medium text-foreground">
                    {a.defaultRoles.length ? a.defaultRoles.map(humanize).join(", ") : "no role"}
                  </span>
                  {a.grants || a.revokes
                    ? ` · ${a.grants} granted, ${a.revokes} revoked individually`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="apps-user">
        <h2 id="apps-user" className="text-sm font-semibold">
          Manage an account&apos;s access
        </h2>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-9 pl-9"
            placeholder="Search by name or email"
            aria-label="Search accounts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {term.trim().length >= 2 ? (
          users.loading ? (
            <Skeleton className="h-16" />
          ) : users.data && users.data.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {users.data.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60"
                    aria-label={`Manage ${u.name}`}
                    onClick={() => setSelected(u.id)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{u.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {u.email} · {u.roleName}
                      </span>
                    </span>
                    {u.protected ? <ToneBadge tone="info" label="Protected" /> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No accounts match.</p>
          )
        ) : null}
        {selected ? <UserApplicationsPanel key={selected} id={selected} /> : null}
      </section>
    </div>
  );
}
