import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  ShoppingCart,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useSalesLead, useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCoursePrice, useSalesTerms } from "../useSalesPreferences";
import {
  LOST_REASONS,
  SalesFieldError,
  type ContactChannel,
  type LeadDetail,
  type LeadPriority,
  type LeadStatus,
} from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { SelectControl } from "../../admin/settings/SettingsBits";
import {
  COMMISSION_STATUS,
  FOLLOW_UP_STATUS,
  LEAD_STATUS,
  PRIORITY,
  when,
} from "../dashboard/salesMeta";
import { ActivityTimeline } from "./ActivityTimeline";
import { LeadFields, PriorityPicker, type LeadErrors, type LeadValues } from "./LeadForm";
import {
  CHANNELS,
  STAGE_DOT,
  isClosed,
  isOverdue,
  shortDate,
  telHref,
  todayIso,
  valuesFromLead,
  whatsappHref,
  type LeadMode,
} from "./leadsMeta";

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `lead-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className="border-t border-border pt-5 first:border-t-0 first:pt-0"
    >
      <h3
        id={id}
        className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground"
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

/** The open stages in order; converted and lost are where a lead ends up. */
const PATH: LeadStatus[] = [
  "new",
  "contacted",
  "interested",
  "follow_up",
  "qualified",
  "converted",
];

function StageTrack({ status }: { status: LeadStatus }) {
  const at = PATH.indexOf(status);
  return (
    <ol className="flex gap-1" aria-label="Pipeline progress">
      {PATH.map((s, i) => {
        const reached = status !== "lost" && i <= at;
        return (
          <li key={s} className="min-w-0 flex-1">
            <span
              className={cn(
                "block h-1.5 rounded-full",
                reached ? (status === "converted" ? "bg-success" : "bg-primary") : "bg-muted",
              )}
              aria-hidden="true"
            />
            <span
              className={cn(
                "mt-1.5 block truncate text-[10.5px]",
                s === status ? "font-semibold text-foreground" : "text-subtle-foreground",
              )}
            >
              {LEAD_STATUS[s].label}
              {s === status ? <span className="sr-only"> (current)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Details
// ---------------------------------------------------------------------------

/** Stage 1.3.12: "USD 1,250.00" — a fee exactly as the website publishes it. */
const publishedFee = (f: { amount: string; currency: string }) =>
  `${f.currency} ${Number(f.amount).toLocaleString("en-US", {
    minimumFractionDigits: f.currency === "VND" ? 0 : 2,
    maximumFractionDigits: f.currency === "VND" ? 0 : 2,
  })}`;

/** Stage 1.3.12: the website enquiries behind the lead (source, course, request, published fee or quotation). */
function WebsiteEnquiries({ items }: { items: NonNullable<LeadDetail["websiteEnquiries"]> }) {
  return (
    <div className="space-y-4" data-testid="lead-website-enquiries">
      {items.map((e) => (
        <dl key={e.number} data-enquiry={e.number} data-request={e.course?.request ?? ""}>
          <Row label="Enquiry">
            <span className="font-mono">{e.number}</span>
            <span className="block text-xs font-normal text-muted-foreground">
              {e.typeLabel} · {shortDate(e.receivedAt)}
            </span>
          </Row>
          <Row label="Source">
            {e.source} · {e.marketLabel}
            <span className="block text-xs font-normal text-muted-foreground">
              prices in {e.currency}
              {e.sourcePage ? ` · ${e.sourcePage}` : ""}
            </span>
          </Row>
          {e.course ? (
            <>
              <Row label="Course">
                {e.course.title ?? "—"}
                <span className="block text-xs font-normal text-muted-foreground">
                  {e.course.platformCourse
                    ? `Platform course ${e.course.platformCourse.code}`
                    : e.course.recognised
                      ? "Website course, not linked to a platform course"
                      : "Not in the website catalogue (as written)"}
                </span>
              </Row>
              {e.course.requestLabel ? <Row label="Request">{e.course.requestLabel}</Row> : null}
              {e.course.format ? <Row label="Format">{e.course.format}</Row> : null}
              <Row label="Fee">
                {e.course.publishedFee ? (
                  <span className="tabular">{publishedFee(e.course.publishedFee)}</span>
                ) : (
                  <span className="font-normal text-muted-foreground">
                    {e.course.request === "interest" ? "Not requested" : "Quotation"}
                  </span>
                )}
              </Row>
            </>
          ) : null}
          {e.preferredDate ? <Row label="Preferred date">{e.preferredDate}</Row> : null}
          {e.seats ? <Row label="Seats">{e.seats}</Row> : null}
          {e.course ? (
            <p className="mt-1 text-xs text-muted-foreground">{e.course.feeNote}</p>
          ) : null}
        </dl>
      ))}
    </div>
  );
}

function Details({ d }: { d: LeadDetail }) {
  const { rate: COMMISSION_RATE } = useSalesTerms();
  const l = d.lead;
  const closed = isClosed(l);
  const overdue = !closed && isOverdue(l.nextFollowUpAt);
  return (
    <div className="space-y-5">
      <Section title="Contact information">
        <dl>
          <Row label="Phone">
            <a href={telHref(l.phone)} className="tabular text-primary hover:underline">
              {l.phone}
            </a>
          </Row>
          <Row label="Email">
            {l.email ? (
              <a href={`mailto:${l.email}`} className="break-all text-primary hover:underline">
                {l.email}
              </a>
            ) : (
              <span className="font-normal text-muted-foreground">Not provided</span>
            )}
          </Row>
        </dl>
      </Section>

      <Section title="Course interest">
        <dl>
          <Row label="Course">
            {l.course ||
              (d.websiteEnquiries?.[0]?.course?.title ? (
                <>
                  {d.websiteEnquiries[0].course.title}
                  <span className="block text-xs font-normal text-muted-foreground">
                    From the website enquiry (no platform course)
                  </span>
                </>
              ) : (
                <span className="font-normal text-muted-foreground">Not set</span>
              ))}
          </Row>
          <Row label="Lead source">{l.source}</Row>
          <Row label="Assigned">{shortDate(l.createdAt)}</Row>
        </dl>
      </Section>

      {d.websiteEnquiries?.length ? (
        <Section title="Website enquiry">
          <WebsiteEnquiries items={d.websiteEnquiries} />
        </Section>
      ) : null}

      <Section title="Pipeline status">
        <div className="mb-3 flex items-center justify-between gap-3">
          <ToneBadge tone={LEAD_STATUS[l.status].tone} label={LEAD_STATUS[l.status].label} />
          <span className="text-xs text-muted-foreground">{LEAD_STATUS[l.status].next}</span>
        </div>
        {l.status === "lost" ? (
          <p className="rounded-lg bg-destructive/5 px-3 py-2 text-xs text-destructive">
            Lost · {l.lostReason ?? "No reason given"}
          </p>
        ) : (
          <StageTrack status={l.status} />
        )}
        <dl className="mt-3">
          <Row label="Last contact">{when(l.lastContactAt)}</Row>
          {!closed ? (
            <Row label="Next follow-up">
              <span className={cn(overdue && "text-destructive")}>
                {l.nextFollowUpAt ? when(l.nextFollowUpAt) : "Not booked"}
                {overdue ? " · overdue" : ""}
              </span>
            </Row>
          ) : null}
        </dl>
      </Section>

      <Section title="Expected value">
        <div className="flex items-end justify-between gap-3">
          <p className="tabular text-xl font-semibold tracking-[-0.01em]">
            {formatCurrency(l.expectedValue)}
          </p>
          <p className="text-xs text-muted-foreground">
            {l.status === "converted" ? "Your commission" : "Commission if they enrol"}:{" "}
            <span className="tabular font-medium text-success">
              {formatCurrency(Math.round((l.expectedValue * COMMISSION_RATE) / 100))}
            </span>
          </p>
        </div>
        {d.orders.length ? (
          <ul className="mt-3 divide-y divide-border/70 rounded-lg border border-border">
            {d.orders.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <span className="min-w-0">
                  <span className="font-mono font-medium">{o.id}</span>
                  <span className="block truncate text-muted-foreground">
                    {o.course} · {shortDate(o.date)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular font-medium">{formatCurrency(o.amount)}</span>
                  <ToneBadge
                    tone={COMMISSION_STATUS[o.status].tone}
                    label={COMMISSION_STATUS[o.status].label}
                  />
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section title="Notes">
        {l.notes ? (
          <p className="whitespace-pre-line text-sm leading-relaxed">{l.notes}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        )}
      </Section>

      <Section title="Follow-up history">
        {d.followUps.length ? (
          <ul className="space-y-2.5">
            {d.followUps.map((f) => {
              const s = FOLLOW_UP_STATUS[f.status];
              return (
                <li key={f.id} className="flex items-start gap-3 text-sm">
                  <span
                    className={cn("mt-1.5 size-2 shrink-0 rounded-full", PRIORITY[f.priority].dot)}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      {when(f.at)} · {PRIORITY[f.priority].label} priority
                    </p>
                    <p className="truncate">{f.note}</p>
                  </div>
                  <ToneBadge tone={s.tone} label={s.label} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No follow-ups yet.</p>
        )}
      </Section>

      <Section title="Activity timeline">
        <ActivityTimeline items={d.activity} />
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Action forms
// ---------------------------------------------------------------------------

function ActionForm({
  submit,
  busy,
  onCancel,
  children,
  tone = "default",
}: {
  submit: string;
  busy: boolean;
  onCancel: () => void;
  children: ReactNode;
  tone?: "default" | "destructive";
}) {
  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>
      <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={tone === "destructive" ? "destructive" : "default"}
          disabled={busy}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {submit}
        </Button>
      </div>
    </>
  );
}

function useFormState<T extends object>(initial: T) {
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<LeadErrors>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<T>) => {
    setF((s) => ({ ...s, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) next[k] = undefined;
      return next;
    });
  };
  /** Runs a save; field errors land on the field (ids are `${prefix}-<field>`). */
  async function run(prefix: string, fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`${prefix}-${error.field}`);
      } else toast.error(error instanceof Error ? error.message : "Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return { f, set, errors, busy, run };
}

function EditForm({ d, onBack }: { d: LeadDetail; onBack: () => void }) {
  const { updateLead } = useSalesMutations();
  const s = useFormState<LeadValues>(valuesFromLead(d.lead));
  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void s.run("edit", async () => {
          await updateLead(d.lead.id, {
            name: s.f.name,
            email: s.f.email,
            phone: s.f.phone,
            course: s.f.course,
            source: s.f.source,
            priority: s.f.priority,
            expectedValue: Number(s.f.expectedValue) || 0,
            notes: s.f.notes,
          });
          toast.success("Lead updated.", { description: s.f.name.trim() });
          onBack();
        });
      }}
    >
      <ActionForm submit="Save changes" busy={s.busy} onCancel={onBack}>
        <LeadFields
          prefix="edit"
          values={s.f}
          errors={s.errors}
          onChange={s.set}
          withFollowUp={false}
        />
      </ActionForm>
    </form>
  );
}

function ContactForm({ d, onBack }: { d: LeadDetail; onBack: () => void }) {
  const { logContact } = useSalesMutations();
  const s = useFormState({ channel: "call" as ContactChannel, note: "" });
  const l = d.lead;
  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void s.run("contact", async () => {
          await logContact(l.id, { channel: s.f.channel, note: s.f.note });
          toast.success("Contact logged.", { description: l.name });
          onBack();
        });
      }}
    >
      <ActionForm submit="Log contact" busy={s.busy} onCancel={onBack}>
        <div className="grid grid-cols-3 gap-2">
          <Button asChild variant="outline" className="h-auto flex-col gap-1 py-3 text-xs">
            <a href={telHref(l.phone)}>
              <Phone className="size-4" />
              Call
            </a>
          </Button>
          <Button asChild variant="outline" className="h-auto flex-col gap-1 py-3 text-xs">
            <a href={whatsappHref(l.phone)} target="_blank" rel="noreferrer">
              <MessageCircle className="size-4" />
              WhatsApp
            </a>
          </Button>
          {l.email ? (
            <Button asChild variant="outline" className="h-auto flex-col gap-1 py-3 text-xs">
              <a href={`mailto:${l.email}`}>
                <Mail className="size-4" />
                Email
              </a>
            </Button>
          ) : (
            <Button variant="outline" className="h-auto flex-col gap-1 py-3 text-xs" disabled>
              <Mail className="size-4" />
              No email
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Reach out, then note how it went so it shows on the timeline.
        </p>
        <div className="space-y-1.5">
          <p id="contact-channel-label" className="text-xs font-medium">
            How did you contact them?
          </p>
          <div
            role="radiogroup"
            aria-labelledby="contact-channel-label"
            className="grid grid-cols-4 gap-2"
          >
            {CHANNELS.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={s.f.channel === c.value}
                onClick={() => s.set({ channel: c.value })}
                className={cn(
                  "rounded-lg border px-2 py-2 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
                  s.f.channel === c.value
                    ? "border-primary/40 bg-primary-soft font-medium"
                    : "border-border text-muted-foreground hover:bg-surface",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <FormField id="contact-note" label="Outcome" required error={s.errors["note"]}>
          <Textarea
            {...inputA11y("contact-note", s.errors["note"])}
            className={cn("min-h-24", s.errors["note"] && "border-destructive")}
            value={s.f.note}
            maxLength={300}
            placeholder="e.g. Interested in the March batch; wants the fee plan"
            onChange={(e) => s.set({ note: e.target.value })}
          />
        </FormField>
      </ActionForm>
    </form>
  );
}

function ScheduleForm({ d, onBack }: { d: LeadDetail; onBack: () => void }) {
  const { recordFollowUp } = useSalesMutations();
  const tomorrow = new Date(Date.now() + 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const s = useFormState({
    date: `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`,
    time: "11:00",
    priority: d.lead.priority as LeadPriority,
    note: "",
  });
  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void s.run("schedule", async () => {
          const f = await recordFollowUp({ leadId: d.lead.id, ...s.f, contacted: false });
          toast.success("Follow-up scheduled.", { description: `${d.lead.name} · ${when(f.at)}` });
          onBack();
        });
      }}
    >
      <ActionForm submit="Schedule follow-up" busy={s.busy} onCancel={onBack}>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="schedule-date" label="Date" required error={s.errors["date"]}>
            <Input
              {...inputA11y("schedule-date", s.errors["date"])}
              type="date"
              min={todayIso()}
              value={s.f.date}
              onChange={(e) => s.set({ date: e.target.value })}
            />
          </FormField>
          <FormField id="schedule-time" label="Time" required error={s.errors["time"]}>
            <Input
              {...inputA11y("schedule-time", s.errors["time"])}
              type="time"
              value={s.f.time}
              onChange={(e) => s.set({ time: e.target.value })}
            />
          </FormField>
        </div>
        <PriorityPicker
          id="schedule-priority"
          value={s.f.priority}
          onChange={(priority) => s.set({ priority })}
        />
        <FormField
          id="schedule-note"
          label="What's the call about?"
          required
          error={s.errors["note"]}
        >
          <Textarea
            {...inputA11y("schedule-note", s.errors["note"])}
            className={cn("min-h-24", s.errors["note"] && "border-destructive")}
            value={s.f.note}
            maxLength={240}
            placeholder="e.g. Share batch dates and the fee plan"
            onChange={(e) => s.set({ note: e.target.value })}
          />
        </FormField>
      </ActionForm>
    </form>
  );
}

function ConvertForm({ d, onBack }: { d: LeadDetail; onBack: () => void }) {
  const { convertLead } = useSalesMutations();
  const price = useCoursePrice()(d.lead.course);
  const { rate, pendingDays } = useSalesTerms();
  const s = useFormState({ payment: "paid" as "paid" | "partial" | "pending" });
  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void s.run("convert", async () => {
          const o = await convertLead(d.lead.id, s.f.payment);
          toast.success("Lead converted.", {
            description: `${o.id} · ${formatCurrency(o.amount)} · ${formatCurrency(o.commission)} commission once the payment is verified`,
          });
          onBack();
        });
      }}
    >
      <ActionForm submit="Convert to customer" busy={s.busy} onCancel={onBack}>
        <p className="text-sm text-muted-foreground">
          This records an order for{" "}
          <span className="font-medium text-foreground">{d.lead.name}</span> and moves them to
          Converted. Payments you record are verified by TST; commission then stays pending for{" "}
          {pendingDays} days.
        </p>
        <dl className="rounded-lg border border-border px-4 py-2">
          <Row label="Course">{d.lead.course}</Row>
          <Row label="Price">{formatCurrency(price)}</Row>
        </dl>
        <FormField
          id="convert-payment"
          label="Payment received"
          error={s.errors["payment"]}
          hint={`Your commission: ${formatCurrency(Math.round((price * rate) / 100))} (${rate}%)`}
        >
          <SelectControl
            id="convert-payment"
            value={s.f.payment}
            options={[
              { value: "paid", label: "Paid in full" },
              { value: "partial", label: "Instalments · half now" },
              { value: "pending", label: "Not yet — awaiting payment" },
            ]}
            onChange={(payment) => s.set({ payment })}
          />
        </FormField>
      </ActionForm>
    </form>
  );
}
function LostForm({ d, onBack }: { d: LeadDetail; onBack: () => void }) {
  const { markLost } = useSalesMutations();
  const s = useFormState({ reason: "", note: "" });
  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void s.run("lost", async () => {
          await markLost(d.lead.id, s.f.reason, s.f.note);
          toast.success("Lead marked as lost.", { description: `${d.lead.name} · ${s.f.reason}` });
          onBack();
        });
      }}
    >
      <ActionForm submit="Mark as lost" busy={s.busy} onCancel={onBack} tone="destructive">
        <p className="text-sm text-muted-foreground">
          Upcoming follow-ups with {d.lead.name} will be cancelled. You can reopen the lead later by
          moving it back into the pipeline.
        </p>
        <FormField id="lost-reason" label="Reason" required error={s.errors["reason"]}>
          <SelectControl
            id="lost-reason"
            value={s.f.reason}
            placeholder="Why didn't it work out?"
            error={s.errors["reason"]}
            options={LOST_REASONS.map((r) => ({ value: r, label: r }))}
            onChange={(reason) => s.set({ reason })}
          />
        </FormField>
        <FormField id="lost-note" label="Note" error={s.errors["note"]}>
          <Textarea
            {...inputA11y("lost-note", s.errors["note"])}
            className="min-h-20"
            value={s.f.note}
            maxLength={300}
            placeholder="Optional"
            onChange={(e) => s.set({ note: e.target.value })}
          />
        </FormField>
      </ActionForm>
    </form>
  );
}

const MODE_TITLE: Record<Exclude<LeadMode, "view">, string> = {
  edit: "Edit lead",
  contact: "Contact",
  schedule: "Schedule follow-up",
  convert: "Convert to customer",
  lost: "Mark as lost",
};

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

function Body({
  d,
  mode,
  onMode,
}: {
  d: LeadDetail;
  mode: LeadMode;
  onMode: (m: LeadMode) => void;
}) {
  const l = d.lead;
  const closed = isClosed(l);
  // Actions that don't apply to a closed lead fall back to the details view.
  const allowed =
    mode === "view" ||
    mode === "edit" ||
    (mode === "convert" && l.status !== "converted") ||
    ((mode === "contact" || mode === "schedule" || mode === "lost") && !closed);
  const view = allowed ? mode : "view";
  const back = () => onMode("view");

  const actions: { mode: LeadMode; label: string; icon: typeof Phone; show: boolean }[] = [
    { mode: "edit", label: "Edit", icon: Pencil, show: true },
    { mode: "contact", label: "Contact", icon: Phone, show: !closed },
    { mode: "schedule", label: "Schedule Follow-up", icon: Plus, show: !closed },
    { mode: "convert", label: "Convert", icon: ShoppingCart, show: l.status !== "converted" },
    { mode: "lost", label: "Mark Lost", icon: XCircle, show: !closed },
  ];

  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        {view !== "view" ? (
          <button
            type="button"
            onClick={back}
            className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <ArrowLeft className="size-3.5" />
            Back to lead
          </button>
        ) : null}
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
            {initials(l.name)}
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-base">
              {view === "view" ? l.name : MODE_TITLE[view]}
            </SheetTitle>
            <SheetDescription className="flex flex-wrap items-center gap-x-2 text-xs">
              {view === "view" ? (
                <>
                  <span className="font-mono">{l.id}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={cn("size-1.5 rounded-full", PRIORITY[l.priority].dot)}
                      aria-hidden="true"
                    />
                    {PRIORITY[l.priority].label} priority
                  </span>
                </>
              ) : (
                <>
                  {l.name} · {l.course}
                </>
              )}
            </SheetDescription>
          </div>
          {view === "view" ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium">
              <span className={cn("size-2 rounded-full", STAGE_DOT[l.status])} aria-hidden="true" />
              {LEAD_STATUS[l.status].label}
            </span>
          ) : null}
        </div>
        {view === "view" ? (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Lead actions">
            {actions
              .filter((a) => a.show)
              .map((a) => (
                <Button
                  key={a.mode}
                  size="sm"
                  variant={a.mode === "convert" ? "default" : "outline"}
                  className={cn(
                    "h-8",
                    a.mode === "lost" &&
                      "text-destructive hover:bg-destructive/5 hover:text-destructive",
                  )}
                  onClick={() => onMode(a.mode)}
                >
                  <a.icon className="size-3.5" />
                  {a.label}
                </Button>
              ))}
          </div>
        ) : null}
      </div>

      {view === "view" ? (
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <Details d={d} />
        </div>
      ) : view === "edit" ? (
        <EditForm d={d} onBack={back} />
      ) : view === "contact" ? (
        <ContactForm d={d} onBack={back} />
      ) : view === "schedule" ? (
        <ScheduleForm d={d} onBack={back} />
      ) : view === "convert" ? (
        <ConvertForm d={d} onBack={back} />
      ) : (
        <LostForm d={d} onBack={back} />
      )}
    </>
  );
}

export function LeadDrawer({
  id,
  mode,
  onMode,
  onClose,
}: {
  id: string | null;
  mode: LeadMode;
  onMode: (m: LeadMode) => void;
  onClose: () => void;
}) {
  const q = useSalesLead(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Lead</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading lead</SheetTitle>
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24" />
            <Skeleton className="h-72" />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Lead not found</SheetTitle>
            <EmptyState
              title="Lead not found"
              description="It may have been removed. Check the link and try again."
            />
          </div>
        ) : (
          // Remount per lead + mode so each form starts from the lead's current values.
          <Body key={`${q.data.lead.id}-${mode}`} d={q.data} mode={mode} onMode={onMode} />
        )}
      </SheetContent>
    </Sheet>
  );
}
