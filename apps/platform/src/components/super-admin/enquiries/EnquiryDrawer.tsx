import type { ReactNode } from "react";
import {
  AlertTriangle,
  Ban,
  CircleCheck,
  Clock,
  EyeOff,
  Link2,
  Repeat,
  RotateCcw,
  Send,
  ShieldAlert,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { ApiError } from "@/api/client";
import type {
  Enquiry,
  EnquiryCourse,
  EnquiryDetail,
  EnquiryHistoryEvent,
  EnquiryNotificationStatus,
} from "@/api/enquiries";
import { useEnquiry } from "@/hooks/useEnquiries";
import { labelize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import type { StatusChange } from "./EnquiryStatusDialog";
import {
  CONTACT_LABEL,
  dateTime,
  isDenied,
  LANGUAGE_LABEL,
  LEAD_STATUS_LABEL,
  LINK_META,
  money,
  relative,
  REQUEST_META,
  shortDate,
  STATUS_META,
} from "./enquiryMeta";

function Section({
  title,
  children,
  testId,
}: {
  title: string;
  children: ReactNode;
  testId?: string;
}) {
  const id = `enq-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      data-testid={testId}
      className="border-t border-border pt-5 first:border-t-0 first:pt-0"
    >
      <h3
        id={id}
        className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground"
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

const None = () => <span className="font-normal text-muted-foreground">—</span>;
const val = (v: string | null | undefined) =>
  v ? <span className="break-words">{v}</span> : <None />;

const ICON: Record<EnquiryHistoryEvent["kind"], typeof Clock> = {
  submitted: Send,
  resubmitted: Repeat,
  assigned: UserPlus,
  linked: Link2,
  closed: CircleCheck,
  spam: Ban,
  reopened: RotateCcw,
  anonymised: EyeOff,
};

/** Stage 1.3.11: who was told about the enquiry, and what happened to each email. */
const NOTIFY_EVENT: Record<EnquiryNotificationStatus["event"], string> = {
  received: "New enquiry",
  assigned: "Assigned",
  closed: "Closed",
  reopened: "Reopened",
  other: "Update",
};

const EMAIL_STATUS: Record<
  EnquiryNotificationStatus["email"]["status"],
  { label: string; tone: "success" | "warning" | "danger" | "info" | "neutral" }
> = {
  none: { label: "No email", tone: "neutral" },
  queued: { label: "Email queued", tone: "info" },
  sending: { label: "Email sending", tone: "info" },
  retrying: { label: "Email retrying", tone: "warning" },
  sent: { label: "Email sent", tone: "success" },
  failed: { label: "Email failed", tone: "danger" },
  skipped: { label: "Email not sent", tone: "neutral" },
  scheduled: { label: "Email scheduled", tone: "info" },
  digest: { label: "In email summary", tone: "info" },
};

const EMAIL_REASON: Record<string, string> = {
  not_entitled: "no longer handles this enquiry",
  preferences: "email switched off",
  retention: "kept too long without sending",
  deferred: "the mail server asked to try later",
  recipient: "the mail server refused the address",
  rejected: "the mail server rejected it",
  connect: "could not reach the mail server",
  timeout: "the mail server did not answer",
  auth: "mail server sign-in failed",
  tls: "secure connection failed",
  delivery_unknown: "delivery could not be confirmed",
};

function emailDetail(e: EnquiryNotificationStatus["email"]): string | null {
  const reason = e.reason ? (EMAIL_REASON[e.reason] ?? labelize(e.reason)) : null;
  switch (e.status) {
    case "sent":
      return `Sent ${dateTime(e.sentAt ?? null)}`;
    case "retrying":
      return `Attempt ${e.attempts ?? 0} of ${e.maxAttempts ?? 0}${reason ? ` (${reason})` : ""}; next try ${dateTime(e.nextAttemptAt ?? null)}`;
    case "queued":
    case "sending":
      return `Queued ${dateTime(e.queuedAt)}`;
    case "scheduled":
      return `Held for the recipient's summary or quiet hours until ${dateTime(e.nextAttemptAt ?? null)}`;
    case "failed":
    case "skipped":
      return reason ? `Reason: ${reason}` : null;
    case "none":
      return "Email delivery is off, the recipient's email switch is off, or this event is not emailed.";
    default:
      return null;
  }
}

function NotificationList({ items }: { items: EnquiryNotificationStatus[] }) {
  if (!items.length) {
    return (
      <p className="text-sm text-muted-foreground">No one has been notified about this enquiry.</p>
    );
  }
  return (
    <ul className="divide-y divide-border/70" data-testid="enquiry-notifications">
      {items.map((n, i) => {
        const email = EMAIL_STATUS[n.email.status] ?? EMAIL_STATUS.none;
        const detail = emailDetail(n.email);
        return (
          <li
            key={`${n.event}-${i}`}
            className="py-2.5 first:pt-0"
            data-event={n.event}
            data-email={n.email.status}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 text-sm">
                <span className="font-medium">{NOTIFY_EVENT[n.event] ?? "Update"}</span>
                <span className="text-muted-foreground">
                  {" → "}
                  {n.recipient.name ?? "—"}
                  {n.recipient.role ? ` (${n.recipient.role})` : ""}
                </span>
              </p>
              <ToneBadge tone={email.tone} label={email.label} />
            </div>
            <p className="mt-0.5 text-[11px] text-subtle-foreground">
              {n.inApp.status === "none"
                ? "Not shown in the platform (switched off by the recipient)"
                : n.inApp.status === "read"
                  ? `In the platform ${dateTime(n.inApp.at)} · read ${dateTime(n.inApp.readAt)}`
                  : `In the platform ${dateTime(n.inApp.at)} · not read yet`}
            </p>
            {detail ? <p className="text-[11px] text-subtle-foreground">{detail}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Stage 1.3.12: the course the enquiry names — the website catalogue course (or the name as typed when it isn't
 * one), what was asked for, the fee the website publishes or that a quotation is needed, how the website registers
 * it, and the platform course a new CRM lead gets. Never an invented price.
 */
function CoursePanel({ c }: { c: EnquiryCourse }) {
  const link = LINK_META[c.link];
  const req = c.request ? REQUEST_META[c.request] : null;
  return (
    <div data-testid="enquiry-course" data-link={c.link} data-request={c.request ?? ""}>
      <div className="flex flex-wrap items-center gap-1.5">
        {req ? <ToneBadge tone={req.tone} label={c.requestLabel ?? req.label} /> : null}
        <ToneBadge tone={link.tone} label={link.label} />
      </div>
      <dl className="mt-2">
        <Row label="Course">
          {val(c.title)}
          {c.titleVi && c.titleVi !== c.title ? (
            <span className="block text-xs font-normal text-muted-foreground">{c.titleVi}</span>
          ) : null}
        </Row>
        {c.asWritten && c.asWritten !== c.title ? (
          <Row label="As written">{val(c.asWritten)}</Row>
        ) : null}
        {c.recognised ? (
          <Row label="Website course">
            <span className="font-mono text-xs">{c.ref}</span>
            {c.provider ? (
              <span className="block text-xs font-normal text-muted-foreground">
                {c.provider}
                {c.code ? ` · ${c.code}` : ""}
              </span>
            ) : null}
          </Row>
        ) : null}
        {c.format ? <Row label="Format">{c.format}</Row> : null}
        <Row label="Fee">
          {c.publishedFee ? (
            <span className="tabular">{money(c.publishedFee.amount, c.publishedFee.currency)}</span>
          ) : (
            <span className="font-normal text-muted-foreground">
              {c.request === "interest" ? "Not requested" : "Quotation"}
            </span>
          )}
        </Row>
        <Row label="Platform course">
          {c.platformCourse ? (
            <>
              <span className="font-mono text-xs">{c.platformCourse.code}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {c.platformCourse.title}
                {c.platformCourse.status !== "active"
                  ? ` (${labelize(c.platformCourse.status)})`
                  : ""}
              </span>
            </>
          ) : (
            <span className="font-normal text-muted-foreground">Not linked</span>
          )}
        </Row>
        {c.registrationLabel ? <Row label="Registration">{c.registrationLabel}</Row> : null}
      </dl>
      <p className="mt-2 text-xs text-muted-foreground" data-testid="enquiry-fee-note">
        {c.feeNote} {link.hint}.
      </p>
      {c.request === "interest" && c.publishedFees.length ? (
        <p className="mt-1 text-[11px] text-subtle-foreground">
          Published on the website:{" "}
          {c.publishedFees.map((f) => `${f.format} ${money(f.amount, f.currency)}`).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

/** Who the enquiry went to (or why not), shown at the top of the drawer. */
function AssignmentPanel({ d }: { d: EnquiryDetail }) {
  if (d.status === "assigned") {
    return (
      <dl data-testid="enquiry-assignment">
        <Row label="Sales agent">
          {d.assignedAgent?.name ?? "—"}
          {d.assignedAgent?.code ? (
            <span className="ml-1 font-mono text-xs text-muted-foreground">
              {d.assignedAgent.code}
            </span>
          ) : null}
        </Row>
        <Row label="CRM lead">
          <span className="font-mono">{d.lead?.number ?? "—"}</span>
          {d.lead?.status ? (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {LEAD_STATUS_LABEL[d.lead.status] ?? labelize(d.lead.status)}
            </span>
          ) : null}
        </Row>
        {d.course ? (
          <Row label="Lead course">
            {d.leadCourse ? (
              <span className="font-mono text-xs">{d.leadCourse}</span>
            ) : (
              <span className="font-normal text-muted-foreground">No course</span>
            )}
          </Row>
        ) : null}
        <Row label="Assigned by">{val(d.assignedBy)}</Row>
        <Row label="Assigned">{dateTime(d.assignedAt)}</Row>
      </dl>
    );
  }
  if (d.status === "closed" || d.status === "spam") {
    return (
      <dl data-testid="enquiry-assignment">
        <Row label="Status">{STATUS_META[d.status].label}</Row>
        <Row label="Reason">{val(d.statusReason)}</Row>
        <Row label="Changed">{dateTime(d.handledAt)}</Row>
      </dl>
    );
  }
  return (
    <div data-testid="enquiry-assignment" className="space-y-2 text-sm">
      <p className="text-muted-foreground">
        Not assigned yet. Assigning creates a CRM lead for a sales agent.
      </p>
      {d.matchingLeads.length ? (
        <div
          className="rounded-lg border border-warning/40 bg-warning-soft/40 p-3 text-xs"
          data-testid="matching-leads"
        >
          <p className="flex items-center gap-1.5 font-medium text-foreground">
            <AlertTriangle className="size-3.5" />
            This contact already has an open CRM lead
          </p>
          <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
            {d.matchingLeads.map((l) => (
              <li key={l.number}>
                <span className="font-mono text-foreground">{l.number}</span> ·{" "}
                {LEAD_STATUS_LABEL[l.status] ?? labelize(l.status)} ·{" "}
                {l.agent?.name ? `${l.agent.name} (${l.agent.code})` : "no sales agent yet"}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-muted-foreground">
            Assigning links this enquiry to that lead instead of creating a duplicate.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Read-only details of one enquiry, with its actions, consent record and history. */
export function EnquiryDrawer({
  id,
  onClose,
  onOpen,
  onAssign,
  onStatus,
}: {
  id: string | null;
  onClose: () => void;
  onOpen: (id: string) => void;
  onAssign: (id: string) => void;
  onStatus: (e: Enquiry, to: StatusChange["to"]) => void;
}) {
  const q = useEnquiry(id);
  const d = q.data;
  const notFound = q.error instanceof ApiError && q.error.status === 404;
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-lg"
        data-testid="enquiry-drawer"
      >
        {q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading enquiry</SheetTitle>
            <Skeleton className="h-14 w-64" />
            <Skeleton className="h-32" />
            <Skeleton className="h-48" />
          </div>
        ) : isDenied(q.error) ? (
          <div className="p-6" role="alert">
            <SheetTitle className="sr-only">No access</SheetTitle>
            <EmptyState
              icon={<ShieldAlert className="size-5 text-destructive" />}
              title="You don't have access to this enquiry"
              description="Only the Super Admin can view website enquiries."
            />
          </div>
        ) : notFound ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Enquiry not found</SheetTitle>
            <EmptyState
              title="Enquiry not found"
              description="It may have been removed under the retention policy."
            />
          </div>
        ) : q.error || !d ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Couldn't load enquiry</SheetTitle>
            <ErrorState title="We couldn't load this enquiry" onRetry={q.refetch} />
          </div>
        ) : (
          <>
            <div className="border-b border-border px-6 py-5 pr-12">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">{d.number}</span>
                <ToneBadge tone={STATUS_META[d.status].tone} label={STATUS_META[d.status].label} />
              </div>
              <SheetTitle className={cn("mt-1 truncate text-base", !d.name && "italic")}>
                {d.name ?? "Anonymised contact"}
              </SheetTitle>
              <SheetDescription className="text-xs">
                {d.typeLabel} · {d.marketLabel} · submitted {shortDate(d.createdAt)} (
                {relative(d.createdAt)})
              </SheetDescription>
              {d.anonymised ? (
                <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                  Anonymised under the retention policy on {dateTime(d.anonymisedAt)}. Personal
                  details were removed; it can no longer be assigned or changed.
                </p>
              ) : d.status === "new" ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" className="h-8" onClick={() => onAssign(d.id)}>
                    <UserPlus className="size-3.5" />
                    Assign to sales agent
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => onStatus(d, "closed")}
                  >
                    <CircleCheck className="size-3.5" />
                    Close enquiry
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-destructive hover:text-destructive"
                    onClick={() => onStatus(d, "spam")}
                  >
                    <Ban className="size-3.5" />
                    Mark as spam
                  </Button>
                </div>
              ) : d.status === "closed" || d.status === "spam" ? (
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => onStatus(d, "new")}
                  >
                    <RotateCcw className="size-3.5" />
                    Reopen
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  Follow-up continues on CRM lead{" "}
                  <span className="font-mono text-foreground">{d.lead?.number}</span> with{" "}
                  {d.assignedAgent?.name ?? "the sales agent"}.
                </p>
              )}
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <Section title="Assignment">
                <AssignmentPanel d={d} />
              </Section>
              {d.course ? (
                <Section title="Course">
                  <CoursePanel c={d.course} />
                </Section>
              ) : null}
              <Section title="Contact" testId="enquiry-contact">
                <dl>
                  <Row label="Name">{val(d.name)}</Row>
                  <Row label="Email">{val(d.email)}</Row>
                  <Row label="Phone">
                    {d.phone ? <span className="tabular">{d.phone}</span> : <None />}
                  </Row>
                  <Row label="Organisation">{val(d.organisation)}</Row>
                  <Row label="Country">{val(d.country)}</Row>
                  <Row label="Prefers">
                    {d.preferredContact ? (
                      (CONTACT_LABEL[d.preferredContact] ?? d.preferredContact)
                    ) : (
                      <None />
                    )}
                  </Row>
                  <Row label="Language">{LANGUAGE_LABEL[d.language] ?? d.language}</Row>
                </dl>
              </Section>
              <Section title="Enquiry" testId="enquiry-content">
                <dl>
                  <Row label="Type">{d.typeLabel}</Row>
                  <Row label="Market">
                    {d.marketLabel}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      prices in {d.currency}
                    </span>
                  </Row>
                  <Row label="Course">{val(d.courseInterest)}</Row>
                  {Object.entries(d.details ?? {}).map(([k, v]) => (
                    <Row key={k} label={labelize(k)}>
                      {val(v === null ? null : String(v))}
                    </Row>
                  ))}
                  <Row label="Source page">
                    {d.sourcePage ? (
                      <span className="break-all font-mono text-xs">{d.sourcePage}</span>
                    ) : (
                      <None />
                    )}
                  </Row>
                </dl>
                <div className="mt-2">
                  <p className="text-sm text-muted-foreground">Message</p>
                  {d.message ? (
                    <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-surface px-3 py-2 text-sm">
                      {d.message}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">No message.</p>
                  )}
                </div>
              </Section>
              <Section title="Consent and submission" testId="enquiry-consent">
                <dl>
                  <Row label="Consent to be contacted">
                    <span className="text-success">Given</span>
                  </Row>
                  <Row label="Consent recorded">{dateTime(d.consent.at)}</Row>
                  <Row label="Privacy notice">{val(d.consent.version)}</Row>
                  <Row label="Marketing consent">
                    {d.marketingConsent.given ? (
                      <>
                        Yes
                        <span className="block text-xs font-normal text-muted-foreground">
                          {dateTime(d.marketingConsent.at)}
                        </span>
                      </>
                    ) : (
                      <span className="font-normal text-muted-foreground">Not given</span>
                    )}
                  </Row>
                  <Row label="Submitted">{dateTime(d.createdAt)}</Row>
                  {d.duplicateCount > 0 ? (
                    <Row label="Sent again">
                      {d.duplicateCount}×
                      <span className="block text-xs font-normal text-muted-foreground">
                        last {dateTime(d.lastDuplicateAt)}
                      </span>
                    </Row>
                  ) : null}
                </dl>
              </Section>
              <Section title="History" testId="enquiry-history">
                <ol className="relative space-y-4 before:absolute before:bottom-1 before:left-[13px] before:top-1 before:w-px before:bg-border">
                  {d.history.map((h, i) => {
                    const Icon = ICON[h.kind] ?? Clock;
                    return (
                      <li key={`${h.kind}-${i}`} className="relative flex gap-3" data-kind={h.kind}>
                        <span className="relative grid size-7 shrink-0 place-items-center rounded-full border-2 border-card bg-muted text-muted-foreground">
                          <Icon className="size-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{h.title}</p>
                          {h.detail ? (
                            <p className="text-xs text-muted-foreground">{h.detail}</p>
                          ) : null}
                          <p className="mt-0.5 text-[11px] text-subtle-foreground">
                            {h.actor ? `${h.actor} · ` : ""}
                            {dateTime(h.at)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </Section>
              {d.notifications ? (
                <Section title="Notifications" testId="enquiry-notification-status">
                  <NotificationList items={d.notifications} />
                </Section>
              ) : null}
              {d.related.length ? (
                <Section title="Other enquiries from this contact">
                  <ul className="divide-y divide-border/70 text-sm">
                    {d.related.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => onOpen(r.id)}
                          className="flex w-full items-center justify-between gap-3 py-2 text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                        >
                          <span className="font-mono text-xs">{r.number}</span>
                          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                            {shortDate(r.createdAt)}
                          </span>
                          <ToneBadge
                            tone={STATUS_META[r.status].tone}
                            label={STATUS_META[r.status].label}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </Section>
              ) : null}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
