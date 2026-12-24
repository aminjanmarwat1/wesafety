import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { campaignsApi, type CampaignInput, type Campaign } from "@/api/campaigns";
import { affiliateLinksApi } from "@/api/affiliate-links";
import { errorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { formatNumber, formatCurrency } from "@/lib/format";
import { sessionCacheKey } from "@/lib/portalAuth";

const blank: CampaignInput = { name: "", description: "", status: "draft", linkCodes: [] };
const statuses = ["draft", "active", "paused", "ended"] as const;

export function CampaignsPage() {
  const ownerKey = sessionCacheKey();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<CampaignInput>(blank);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["campaigns", ownerKey, search, page, from, to],
    queryFn: () => campaignsApi.list(search, page, from, to),
  });
  const links = useQuery({
    queryKey: ["campaign-links", ownerKey],
    queryFn: () => affiliateLinksApi.list(),
    retry: false,
  });
  const open = (row?: Campaign) => {
    setEditing(row?.id ?? null);
    setForm(
      row
        ? {
            name: row.name,
            description: row.description,
            status: row.status,
            linkCodes: row.links.map((link) => link.code),
          }
        : blank,
    );
    setFailure(null);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || editing === undefined || !links.data || links.isError) return;
    setSaving(true);
    setFailure(null);
    try {
      if (editing === null) await campaignsApi.create(form);
      else await campaignsApi.update(editing, form);
      setEditing(undefined);
      await client.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (error) {
      setFailure(errorMessage(error, "We couldn't save your campaign. Try again."));
    } finally {
      setSaving(false);
    }
  };
  return (
    <PageContainer>
      <PageHeader
        title="Campaigns"
        description="Group your referral links and review their recorded performance."
      />
      <p className="mb-4 text-sm text-muted-foreground">
        Statistics use the reporting period shown below. Membership changes change the grouped
        totals. Campaign status does not turn referral links on or off and does not send messages.
      </p>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Search campaigns
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="text-sm">
          From date
          <Input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="text-sm">
          To date
          <Input
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <Button onClick={() => open()} disabled={!q.data?.canEdit || !links.data || links.isError}>
          New campaign
        </Button>
        <Button asChild variant="outline">
          <Link to="/affiliate/referral-links">Manage referral links</Link>
        </Button>
      </div>
      {q.data && (
        <p className="mb-4 text-xs text-muted-foreground">
          Reporting period: {q.data.range.from} to {q.data.range.to} (Asia/Karachi)
        </p>
      )}
      {links.isError && (
        <ErrorState
          title="Referral links unavailable"
          description="Load your links before changing campaign membership."
          onRetry={() => void links.refetch()}
        />
      )}
      {editing !== undefined && (
        <form
          className="mb-6 space-y-4 rounded-xl border border-border bg-card p-5"
          onSubmit={(event) => void save(event)}
        >
          <h2 className="font-semibold">{editing === null ? "New campaign" : "Edit campaign"}</h2>
          <label className="block text-sm">
            Campaign name
            <Input
              required
              maxLength={120}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className="block text-sm">
            Description
            <Textarea
              maxLength={2000}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <label className="block text-sm">
            Status
            <select
              aria-label="Campaign status"
              className="ml-3 rounded border bg-background p-2"
              value={form.status}
              onChange={(event) =>
                setForm({ ...form, status: event.target.value as CampaignInput["status"] })
              }
            >
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Included referral links</legend>
            {links.data?.items
              .filter((link) => !link.isDefault)
              .map((link) => (
                <label key={link.code} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.linkCodes.includes(link.code)}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        linkCodes: event.target.checked
                          ? [...form.linkCodes, link.code]
                          : form.linkCodes.filter((code) => code !== link.code),
                      })
                    }
                  />
                  {link.name} · {link.code} ({link.status})
                </label>
              ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">
            Your default partner-code link is excluded. A link can belong to one campaign; remove it
            from its current group before moving it. Historical link activity is retained.
          </p>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={saving || links.isError || !links.data}>
              {saving ? "Saving…" : "Save campaign"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setEditing(undefined)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {q.isError ? (
        <ErrorState
          title="Campaigns unavailable"
          description="We couldn't load the current campaigns."
          onRetry={() => void q.refetch()}
        />
      ) : q.isPending ? (
        <LoadingState />
      ) : q.data.items.length === 0 ? (
        <EmptyState
          title="No campaigns found"
          description="Create a campaign or change your search."
        />
      ) : (
        <div className="space-y-4">
          {q.data.items.map((row) => (
            <article className="rounded-xl border border-border bg-card p-5" key={row.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">{row.name}</h2>
                {q.data.canEdit && (
                  <Button variant="outline" size="sm" onClick={() => open(row)}>
                    Edit
                  </Button>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {row.status} · {row.links.length} links
              </p>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm">{row.description}</p>
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Clicks</dt>
                  <dd>{formatNumber(row.stats.clicks)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Referrals</dt>
                  <dd>{formatNumber(row.stats.referrals)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Conversions</dt>
                  <dd>{formatNumber(row.stats.conversions)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Orders</dt>
                  <dd>{formatNumber(row.stats.orders)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Revenue</dt>
                  <dd>{formatCurrency(row.stats.revenue)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Commission</dt>
                  <dd>{formatCurrency(row.stats.commission)}</dd>
                </div>
              </dl>
              <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                {row.links.map((link) => (
                  <li key={link.code}>
                    {link.name} · {link.code}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
      {q.data && q.data.totalPages > 1 && (
        <nav aria-label="Campaign pages" className="mt-5 flex items-center gap-3">
          <Button
            variant="outline"
            disabled={q.data.page <= 1 || q.isFetching}
            onClick={() => setPage(q.data.page - 1)}
          >
            Previous
          </Button>
          <span>
            Page {q.data.page} of {q.data.totalPages}
          </span>
          <Button
            variant="outline"
            disabled={q.data.page >= q.data.totalPages || q.isFetching}
            onClick={() => setPage(q.data.page + 1)}
          >
            Next
          </Button>
        </nav>
      )}
    </PageContainer>
  );
}
