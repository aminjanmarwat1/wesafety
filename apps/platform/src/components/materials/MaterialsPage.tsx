import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { materialsApi, type Material, type MaterialInput } from "@/api/materials";
import { errorMessage } from "@/api/client";
import { sessionCacheKey } from "@/lib/portalAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
const blank: MaterialInput = { title: "", description: "", status: "draft" };
export function MaterialsPage({ manage = false }: { manage?: boolean }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<MaterialInput>(blank);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["materials", sessionCacheKey(), manage, search, page],
    queryFn: () => materialsApi.list(manage, search, page),
  });
  const open = (row?: Material) => {
    setEditing(row?.id ?? null);
    setForm(row ? { title: row.title, description: row.description, status: row.status } : blank);
    setFailure(null);
  };
  const upload = async (file?: File) => {
    setForm((current) => {
      const rest = { ...current };
      delete rest.file;
      return rest;
    });
    setFailure(null);
    if (!file) return;
    if (
      file.size === 0 ||
      file.size > 3 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)
    ) {
      setFailure("Choose a JPG, PNG, WebP or PDF file under 3 MB.");
      return;
    }
    setBusy(true);
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Unreadable file"));
        reader.onerror = () => reject(new Error("Unreadable file"));
        reader.readAsDataURL(file);
      });
      setForm((current) => ({ ...current, file: encoded }));
    } catch {
      setFailure("We couldn't read that file. Choose it again.");
    } finally {
      setBusy(false);
    }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || editing === undefined) return;
    setBusy(true);
    setFailure(null);
    try {
      if (editing === null) await materialsApi.create(form);
      else await materialsApi.update(editing, form);
      setEditing(undefined);
      setForm(blank);
      await client.invalidateQueries({ queryKey: ["materials"] });
    } catch (error) {
      setFailure(errorMessage(error, "We couldn't save the material. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const downloadFile = async (id: string) => {
    setDownloading(id);
    setDownloadError(null);
    try {
      await materialsApi.download(id, manage);
    } catch (error) {
      setDownloadError(errorMessage(error, "We couldn't download that material. Try again."));
    } finally {
      setDownloading(null);
    }
  };
  return (
    <PageContainer>
      <PageHeader
        title="Marketing materials"
        description={
          manage
            ? "Upload, publish and archive approved partner resources."
            : "Download the resources published by TST for affiliates."
        }
      />
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Search materials
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        {query.data?.canCreate && (
          <Button onClick={() => open()} disabled={busy}>
            New material
          </Button>
        )}
      </div>
      {editing !== undefined && (
        <form
          className="mb-6 space-y-4 rounded-xl border border-border bg-card p-5"
          onSubmit={(event) => void save(event)}
        >
          <h2 className="font-semibold">{editing === null ? "New material" : "Edit material"}</h2>
          <label className="block text-sm">
            Material title
            <Input
              required
              maxLength={160}
              value={form.title}
              disabled={busy}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>
          <label className="block text-sm">
            Description
            <Textarea
              maxLength={4000}
              value={form.description}
              disabled={busy}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <label className="block text-sm">
            Publication status
            <select
              aria-label="Material publication status"
              className="ml-3 rounded border bg-background p-2"
              value={form.status}
              disabled={busy}
              onChange={(event) =>
                setForm({ ...form, status: event.target.value as MaterialInput["status"] })
              }
            >
              {["draft", "published", "archived"].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          {editing === null ? (
            <label className="block text-sm">
              Material file
              <Input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                disabled={busy}
                onChange={(event) => void upload(event.target.files?.[0])}
              />
            </label>
          ) : (
            <p className="text-xs text-muted-foreground">
              The uploaded file is retained. Upload a new material for a new file version.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            JPG, PNG, WebP or PDF, under 3 MB. Files are protected downloads; publishing makes them
            available to affiliates, and archiving withdraws that access.
          </p>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || (editing === null && !form.file)}>
              {busy ? "Saving…" : "Save material"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setEditing(undefined);
                setForm(blank);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {downloadError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {downloadError}
        </p>
      )}
      {query.isError ? (
        <ErrorState
          title="Materials unavailable"
          description="We couldn't load the published resources."
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending ? (
        <LoadingState />
      ) : query.data.items.length === 0 ? (
        <EmptyState title="No materials found" description="No resources match this search." />
      ) : (
        <div className="space-y-4">
          {query.data.items.map((row) => (
            <article key={row.id} className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold">{row.title}</h2>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{row.description}</p>
              <p className="mt-3 text-xs text-muted-foreground">
                {row.mime} · {Math.ceil(row.sizeBytes / 1024)} KB{manage ? ` · ${row.status}` : ""}
              </p>
              <div className="mt-4 flex gap-2">
                <Button
                  variant="outline"
                  disabled={downloading !== null}
                  onClick={() => void downloadFile(row.id)}
                >
                  {downloading === row.id ? "Downloading…" : "Download"}
                </Button>
                {query.data.canEdit && (
                  <Button variant="outline" disabled={busy} onClick={() => open(row)}>
                    Edit
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {query.data && query.data.totalPages > 1 && (
        <nav aria-label="Material pages" className="mt-6 flex items-center gap-3">
          <Button
            variant="outline"
            disabled={query.data.page <= 1}
            onClick={() => setPage(query.data.page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm">
            Page {query.data.page} of {query.data.totalPages}
          </span>
          <Button
            variant="outline"
            disabled={query.data.page >= query.data.totalPages}
            onClick={() => setPage(query.data.page + 1)}
          >
            Next
          </Button>
        </nav>
      )}
    </PageContainer>
  );
}
