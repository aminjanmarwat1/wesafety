import { useMemo, useState } from "react";
import { Info, Loader2, Search, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { errorMessage } from "@/api/client";
import type { WebsiteCourseMapping } from "@/api/enquiries";
import { useCourseMappings, useEnquiryActions } from "@/hooks/useEnquiries";
import { labelize } from "@/lib/format";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { isDenied, LINK_META, money } from "./enquiryMeta";

const NONE = "none";

const REGISTRATION_SHORT: Record<string, string> = {
  dialog: "Website form",
  nebosh_page: "NEBOSH page (tst.edu.vn)",
  none: "No online registration",
};

type LinkFilter = "all" | "not_linked" | "linked" | "inactive";

/**
 * Stage 1.3.12: Super Admin → Enquiries → Course mapping. Every course a website enquiry form can name, and the
 * EXISTING platform course it is sold as. Nothing is pre-linked: a website course is linked only by choosing one of
 * this platform's courses (archived ones can't be chosen). A new CRM lead from an enquiry gets the linked course
 * while it is active; unlinked courses keep their website name and the lead has no course.
 */
export function CourseMappingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-3xl"
        data-testid="course-mapping"
      >
        {open ? <MappingBody /> : null}
      </SheetContent>
    </Sheet>
  );
}

function MappingBody() {
  const q = useCourseMappings(true);
  const { mapCourse } = useEnquiryActions();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<LinkFilter>("all");
  const [saving, setSaving] = useState<string | null>(null);
  const data = q.data;

  const rows = useMemo(() => {
    const f = text.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (i) =>
        (filter === "all" || i.link === filter) &&
        (!f ||
          i.title.toLowerCase().includes(f) ||
          (i.titleVi ?? "").toLowerCase().includes(f) ||
          i.ref.toLowerCase().includes(f) ||
          (i.provider ?? "").toLowerCase().includes(f) ||
          (i.platformCourse?.code ?? "").toLowerCase().includes(f)),
    );
  }, [data, text, filter]);

  async function save(item: WebsiteCourseMapping, value: string) {
    const courseId = value === NONE ? null : Number(value);
    if ((item.platformCourse?.id ?? null) === courseId) return;
    setSaving(item.ref);
    try {
      const r = await mapCourse.mutateAsync({ ref: item.ref, courseId });
      toast.success(
        r.platformCourse
          ? `${item.title} linked to ${r.platformCourse.code}`
          : `${item.title} unlinked`,
      );
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't save the course link. Try again."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <SheetTitle className="text-base">Course mapping</SheetTitle>
        <SheetDescription className="text-xs">
          Link each website course to the platform course it is sold as. New CRM leads from
          enquiries get the linked course; unlinked courses keep their website name and the lead has
          no course. Fees shown are the ones the website publishes; PKR is always quoted.
        </SheetDescription>
      </div>
      {q.loading ? (
        <div className="space-y-3 p-6" aria-busy="true">
          <Skeleton className="h-10" />
          <Skeleton className="h-64" />
        </div>
      ) : isDenied(q.error) ? (
        <div className="p-6" role="alert">
          <EmptyState
            icon={<ShieldAlert className="size-5 text-destructive" />}
            title="You don't have access to course mapping"
            description="Only the Super Admin can view and link website courses."
          />
        </div>
      ) : q.error || !data ? (
        <div className="p-6">
          <ErrorState title="We couldn't load the website courses" onRetry={q.refetch} />
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <dl
            className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"
            data-testid="course-mapping-summary"
          >
            {[
              ["Website courses", data.summary.websiteCourses],
              ["Linked", data.summary.linked],
              ["Not linked", data.summary.notLinked + data.summary.inactive],
              ["Platform courses", data.summary.platformCourses],
            ].map(([label, n]) => (
              <div key={label} className="rounded-lg border border-border px-3 py-2">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular">{n}</dd>
              </div>
            ))}
          </dl>
          {data.summary.platformCourses === 0 ? (
            <Alert data-testid="no-platform-courses">
              <Info className="size-4" />
              <AlertTitle>The platform has no courses to link yet</AlertTitle>
              <AlertDescription>
                Add the courses under Courses first. Until then every website course stays unlinked:
                enquiries still reach this inbox and become CRM leads without a course.
              </AlertDescription>
            </Alert>
          ) : null}
          {data.summary.unrecognisedEnquiries > 0 ? (
            <p className="text-xs text-muted-foreground" data-testid="unrecognised-count">
              {data.summary.unrecognisedEnquiries} course enquir
              {data.summary.unrecognisedEnquiries === 1 ? "y names" : "ies name"} a course that
              isn't in the website catalogue. They keep the name as written.
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Find a website course"
                placeholder="Find by course, provider, reference or platform code"
                value={text}
                maxLength={100}
                onChange={(e) => setText(e.target.value)}
                className="h-9 pl-9"
              />
            </div>
            <Select value={filter} onValueChange={(v) => setFilter(v as LinkFilter)}>
              <SelectTrigger aria-label="Link status" className="h-9 sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All website courses</SelectItem>
                <SelectItem value="not_linked">Not linked</SelectItem>
                <SelectItem value="linked">Linked</SelectItem>
                <SelectItem value="inactive">Linked course inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {rows.length} of {data.items.length} website courses
          </p>
          {rows.length === 0 ? (
            <EmptyState title="No website course matches" description="Try another search." />
          ) : (
            <ul className="divide-y divide-border/70 rounded-lg border border-border">
              {rows.map((i) => {
                const link = LINK_META[i.link];
                return (
                  <li
                    key={i.ref}
                    className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_16rem]"
                    data-ref={i.ref}
                    data-link={i.link}
                  >
                    <div className="min-w-0 text-sm">
                      <p className="font-medium">{i.title}</p>
                      {i.titleVi && i.titleVi !== i.title ? (
                        <p className="text-xs text-muted-foreground">{i.titleVi}</p>
                      ) : null}
                      <p className="mt-0.5 text-[11px] text-subtle-foreground">
                        <span className="font-mono">{i.ref}</span>
                        {i.provider ? ` · ${i.provider}` : ""}
                        {i.code ? ` ${i.code}` : ""}
                        {i.registration
                          ? ` · ${REGISTRATION_SHORT[i.registration] ?? labelize(i.registration)}`
                          : ""}
                      </p>
                      <p className="text-[11px] text-subtle-foreground">
                        {i.publishedFees.length
                          ? `Published: ${i.publishedFees.map((f) => `${f.format} ${money(f.amount, f.currency)}`).join(" · ")}`
                          : "No published fee (quotation)"}
                        {i.enquiries.total
                          ? ` · ${i.enquiries.total} enquir${i.enquiries.total === 1 ? "y" : "ies"} (${i.enquiries.open} unassigned)`
                          : ""}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Select
                        value={i.platformCourse ? String(i.platformCourse.id) : NONE}
                        onValueChange={(v) => void save(i, v)}
                        disabled={saving !== null || data.platformCourses.length === 0}
                      >
                        <SelectTrigger
                          aria-label={`Platform course for ${i.title}`}
                          className="h-9 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Not linked</SelectItem>
                          {/* A course linked earlier and archived since stays visible until changed. */}
                          {i.platformCourse &&
                          !data.platformCourses.some((c) => c.id === i.platformCourse?.id) ? (
                            <SelectItem value={String(i.platformCourse.id)} disabled>
                              {i.platformCourse.code} · {i.platformCourse.title} (
                              {labelize(i.platformCourse.status)})
                            </SelectItem>
                          ) : null}
                          {data.platformCourses.map((c) => (
                            <SelectItem key={c.id} value={String(c.id)}>
                              {c.code} · {c.title}
                              {c.status !== "active" ? ` (${labelize(c.status)})` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="flex items-center gap-2">
                        <ToneBadge tone={link.tone} label={link.label} />
                        {saving === i.ref ? (
                          <Loader2 className="size-3.5 animate-spin" aria-label="Saving" />
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
