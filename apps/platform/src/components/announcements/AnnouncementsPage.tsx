import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { announcementsApi, type Announcement, type AnnouncementInput } from "@/api/announcements";
import { errorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { toast } from "sonner";
import { sessionCacheKey } from "@/lib/portalAuth";

const blank: AnnouncementInput = { title: "", body: "", audience: "all", status: "draft" };
const audiences = ["all", "admin", "sales_agent", "affiliate", "student"] as const;
const statuses = ["draft", "published", "archived"] as const;

export function AnnouncementsPage({ manage = false }: { manage?: boolean }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<AnnouncementInput>(blank);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["announcements", sessionCacheKey(), manage, search, page],
    queryFn: () => announcementsApi.list(manage, search, page),
  });
  const open = (row?: Announcement) => {
    setEditing(row?.id ?? null);
    setForm(
      row
        ? { title: row.title, body: row.body, audience: row.audience, status: row.status }
        : blank,
    );
    setFailure(null);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || editing === undefined) return;
    setSaving(true);
    setFailure(null);
    try {
      if (editing === null) await announcementsApi.create(form);
      else await announcementsApi.update(editing, form);
      setEditing(undefined);
      await client.invalidateQueries({ queryKey: ["announcements"] });
      toast.success("Announcement saved");
    } catch (error) {
      setFailure(errorMessage(error, "We couldn't save the announcement. Try again."));
    } finally {
      setSaving(false);
    }
  };
  return (
    <PageContainer>
      <PageHeader
        title="Announcements"
        description={
          manage
            ? "Manage messages for learners, partners and staff."
            : "Published messages for your portal."
        }
      />
      <div className="mb-5 flex flex-wrap gap-3">
        <Input
          aria-label="Search announcements"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search announcements"
          className="max-w-sm"
        />
        {q.data?.canCreate && <Button onClick={() => open()}>New announcement</Button>}
      </div>
      {editing !== undefined && (
        <form
          onSubmit={(event) => void save(event)}
          className="mb-6 space-y-4 rounded-xl border border-border bg-card p-5"
        >
          <h2 className="font-semibold">
            {editing === null ? "New announcement" : "Edit announcement"}
          </h2>
          <label className="block text-sm">
            Title
            <Input
              required
              maxLength={160}
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>
          <label className="block text-sm">
            Message
            <Textarea
              required
              maxLength={10000}
              rows={6}
              value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
            />
          </label>
          <label className="block text-sm">
            Audience
            <select
              aria-label="Audience"
              className="ml-3 rounded border bg-background p-2"
              value={form.audience}
              onChange={(event) =>
                setForm({ ...form, audience: event.target.value as AnnouncementInput["audience"] })
              }
            >
              {audiences.map((value) => (
                <option key={value} value={value}>
                  {value.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Publication status
            <select
              aria-label="Publication status"
              className="ml-3 rounded border bg-background p-2"
              value={form.status}
              onChange={(event) =>
                setForm({ ...form, status: event.target.value as AnnouncementInput["status"] })
              }
            >
              {statuses.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            Published messages appear in the selected audience's feed. Drafts and archived messages
            are visible only to authorized staff. This does not send email.
          </p>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <div className="flex gap-2">
            <Button disabled={saving} type="submit">
              {saving ? "Saving…" : "Save announcement"}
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
          title="We couldn't load announcements"
          description="Try again to load the current messages."
          onRetry={() => void q.refetch()}
        />
      ) : q.isPending ? (
        <LoadingState />
      ) : q.data.items.length === 0 ? (
        <EmptyState
          title="No announcements found"
          description={
            search ? "Try a different search." : "There are no messages available in this view."
          }
        />
      ) : (
        <div className="space-y-4">
          {q.data.items.map((row) => (
            <article key={row.id} className="rounded-xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">{row.title}</h2>
                {q.data.canEdit && (
                  <Button size="sm" variant="outline" onClick={() => open(row)}>
                    Edit
                  </Button>
                )}
              </div>
              {manage && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {row.status} · {row.audience.replaceAll("_", " ")}
                </p>
              )}
              <p className="mt-3 whitespace-pre-wrap break-words text-sm">{row.body}</p>
              {row.publishedAt && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Published{" "}
                  {new Date(row.publishedAt).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })}{" "}
                  PKT
                </p>
              )}
            </article>
          ))}
        </div>
      )}
      {q.data && q.data.totalPages > 1 && (
        <nav aria-label="Announcement pages" className="mt-5 flex items-center gap-3">
          <Button
            variant="outline"
            disabled={q.data.page <= 1 || q.isFetching}
            onClick={() => setPage(q.data.page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm">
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
