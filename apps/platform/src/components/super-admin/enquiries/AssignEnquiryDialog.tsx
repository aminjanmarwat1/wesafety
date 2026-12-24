import { useMemo, useState } from "react";
import { CheckCircle2, Link2, Loader2, Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { ApiError, errorMessage } from "@/api/client";
import type { EligibleAgent, Enquiry, EnquiryDetail } from "@/api/enquiries";
import { useEligibleAgents, useEnquiry, useEnquiryActions } from "@/hooks/useEnquiries";
import { labelize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LEAD_STATUS_LABEL, STATUS_META } from "./enquiryMeta";

type Done = { enquiry: Enquiry; linked: boolean };

/**
 * Stage 1.3.12: the course the new lead gets (only an active linked platform course), or why it gets none. A linked
 * existing lead keeps its own course. Lead value is never set from a website fee.
 */
function courseOutcome(d: EnquiryDetail, linking: boolean): string | null {
  const c = d.course;
  if (!c) return null;
  const name = c.title ?? "the course";
  if (linking)
    return `Course: ${name}. The existing lead keeps its own course; this enquiry's course is added to its activity.`;
  switch (c.link) {
    case "linked":
      return `Course: the new lead gets platform course ${c.platformCourse?.code} (${c.platformCourse?.title}).`;
    case "inactive":
      return `Course: ${name} is linked to ${c.platformCourse?.code}, which is not active, so the new lead has no course. The lead notes name the website course.`;
    case "not_linked":
      return `Course: ${name} is not linked to a platform course yet, so the new lead has no course. The lead notes name the website course.`;
    default:
      return `Course: "${name}" is not in the website catalogue, so the new lead has no course. The lead notes keep the name as written.`;
  }
}

function OptionButton({
  selected,
  disabled,
  onSelect,
  children,
  label,
}: {
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
        selected ? "border-primary bg-primary-soft/40" : "border-border hover:bg-surface",
        disabled && "cursor-not-allowed opacity-60 hover:bg-transparent",
      )}
    >
      <span
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded-full border",
          selected ? "border-primary" : "border-muted-foreground/40",
        )}
      >
        {selected ? <span className="size-2 rounded-full bg-primary" /> : null}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

/**
 * Assigns one enquiry (POST /api/enquiries/{id}/assign). When the contact already has an open CRM lead, the only
 * choice offered is to link to it: the API refuses a second lead for the same contact either way. Otherwise the
 * Super Admin picks an eligible sales agent; the confirm button names exactly what will happen.
 */
export function AssignEnquiryDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        data-testid="assign-dialog"
      >
        {id ? <AssignBody key={id} id={id} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function AssignBody({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useEnquiry(id);
  const agents = useEligibleAgents(true);
  const { assign } = useEnquiryActions();
  const [agentCode, setAgentCode] = useState<string | null>(null);
  const [leadNo, setLeadNo] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const d = detail.data;
  const linkable = (d?.matchingLeads ?? []).filter((l) => l.agent);
  const mustLink = Boolean(d?.matchingLeads.length);
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (agents.data ?? []).filter(
      (a) =>
        !f ||
        a.name.toLowerCase().includes(f) ||
        a.code.toLowerCase().includes(f) ||
        (a.region ?? "").toLowerCase().includes(f),
    );
  }, [agents.data, filter]);
  const agent: EligibleAgent | undefined = agents.data?.find((a) => a.code === agentCode);
  const chosenLead =
    linkable.find((l) => l.number === leadNo) ?? (linkable.length === 1 ? linkable[0] : undefined);

  async function submit() {
    if (!d) return;
    setError(null);
    const target = mustLink
      ? chosenLead
        ? { lead: chosenLead.number }
        : null
      : agent
        ? { agent: agent.code }
        : null;
    if (!target) return;
    try {
      const result = await assign.mutateAsync({ id: d.id, target });
      setDone({ enquiry: result, linked: result.linkedExistingLead });
      toast.success(
        result.linkedExistingLead
          ? `${result.number} linked to lead ${result.lead?.number}`
          : `${result.number} assigned as lead ${result.lead?.number}`,
        result.assignedAgent?.name
          ? { description: `Sales agent: ${result.assignedAgent.name}` }
          : {},
      );
    } catch (e) {
      // 409 existing_lead / already_assigned / enquiry_not_open: the enquiry query refreshes (useEnquiryActions),
      // so the dialog shows the new situation together with the API's own message.
      const fieldMsg = e instanceof ApiError ? (e.errors["lead"] ?? e.errors["agent"]) : undefined;
      setError(
        [errorMessage(e, "Couldn't assign the enquiry. Try again."), fieldMsg]
          .filter(Boolean)
          .join(" "),
      );
    }
  }

  if (done) {
    const e = done.enquiry;
    return (
      <div data-testid="assign-done">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="size-5 text-success" />
            {done.linked ? "Linked to the existing lead" : "Assigned as a new CRM lead"}
          </DialogTitle>
          <DialogDescription>
            {e.number} is now assigned. The sales agent follows it up in the CRM and is notified
            according to their notification settings.
          </DialogDescription>
        </DialogHeader>
        <dl className="my-4 space-y-2 rounded-lg border border-border bg-surface/60 p-4 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">CRM lead</dt>
            <dd className="font-mono font-semibold" data-testid="assigned-lead">
              {e.lead?.number}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Sales agent</dt>
            <dd className="font-medium">
              {e.assignedAgent?.name}{" "}
              <span className="font-mono text-xs text-muted-foreground">
                {e.assignedAgent?.code}
              </span>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Enquiry</dt>
            <dd className="font-mono">{e.number}</dd>
          </div>
        </dl>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {mustLink ? "Link to the existing lead" : "Assign to a sales agent"}
        </DialogTitle>
        <DialogDescription>
          {d ? (
            <>
              <span className="font-mono">{d.number}</span> · {d.name ?? "Anonymised contact"} ·{" "}
              {d.typeLabel} · {d.marketLabel}
            </>
          ) : (
            "Loading the enquiry…"
          )}
        </DialogDescription>
      </DialogHeader>

      {detail.loading ? (
        <div className="space-y-2 py-2" aria-busy="true">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : detail.error || !d ? (
        <ErrorState title="We couldn't load this enquiry" onRetry={detail.refetch} />
      ) : d.status !== "new" || d.anonymised ? (
        <p
          className="rounded-lg bg-muted px-3 py-3 text-sm"
          role="status"
          data-testid="assign-unavailable"
        >
          {d.anonymised
            ? "This enquiry was anonymised and can no longer be assigned."
            : d.status === "assigned"
              ? `${d.number} is already assigned${d.lead ? ` (lead ${d.lead.number}${d.assignedAgent?.name ? `, ${d.assignedAgent.name}` : ""})` : ""}.`
              : `${d.number} is ${STATUS_META[d.status].label.toLowerCase()}. Reopen it before assigning.`}
        </p>
      ) : mustLink ? (
        <div className="space-y-3 py-1" data-testid="assign-link">
          <p className="text-sm text-muted-foreground">
            This contact already has an open CRM lead. To avoid a duplicate, the enquiry is linked
            to it and its sales agent stays in charge. A new lead can't be created.
          </p>
          <div role="radiogroup" aria-label="Existing lead" className="space-y-2">
            {d.matchingLeads.map((l) => (
              <OptionButton
                key={l.number}
                label={`Lead ${l.number}`}
                selected={chosenLead?.number === l.number}
                disabled={!l.agent}
                onSelect={() => setLeadNo(l.number)}
              >
                <span className="font-mono font-medium">{l.number}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {LEAD_STATUS_LABEL[l.status] ?? labelize(l.status)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {l.agent
                    ? `${l.agent.name} (${l.agent.code})`
                    : "No sales agent yet: assign the lead in the CRM first"}
                </span>
              </OptionButton>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3 py-1" data-testid="assign-agents">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Find a sales agent"
              placeholder="Find by name, agent code or region"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-9 pl-9"
            />
          </div>
          {agents.loading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : agents.error ? (
            <ErrorState title="We couldn't load the sales agents" onRetry={agents.refetch} />
          ) : !agents.data?.length ? (
            <p className="rounded-lg bg-muted px-3 py-3 text-sm" role="status">
              There are no active sales agents. Add or activate one under Sales Agents first.
            </p>
          ) : (
            <div
              role="radiogroup"
              aria-label="Sales agent"
              className="max-h-72 space-y-2 overflow-y-auto pr-1"
            >
              {shown.map((a) => (
                <OptionButton
                  key={a.code}
                  label={`${a.name} ${a.code}`}
                  selected={agentCode === a.code}
                  onSelect={() => setAgentCode(a.code)}
                >
                  <span className="font-medium">{a.name}</span>
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{a.code}</span>
                  {a.onLeave ? (
                    <span className="ml-2 rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning-foreground">
                      On leave
                    </span>
                  ) : null}
                  <span className="block text-xs text-muted-foreground">
                    {a.region ?? "No region"} · {a.openLeads} open lead
                    {a.openLeads === 1 ? "" : "s"}
                  </span>
                </OptionButton>
              ))}
              {!shown.length ? (
                <p className="py-2 text-sm text-muted-foreground">No agent matches.</p>
              ) : null}
            </div>
          )}
        </div>
      )}

      {d && d.status === "new" && !d.anonymised ? (
        <div
          className="mt-2 rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-xs text-muted-foreground"
          data-testid="assign-summary"
        >
          {mustLink
            ? chosenLead
              ? `Links ${d.number} to lead ${chosenLead.number} (${chosenLead.agent?.name}). No new lead is created; the agent is notified according to their settings.`
              : "Choose the lead to link."
            : agent
              ? `Creates one CRM lead (source: Website) for ${d.name ?? "this contact"} and assigns it to ${agent.name}${agent.onLeave ? ", who is on leave" : ""}. The enquiry moves to Assigned and the agent is notified according to their settings.`
              : "Choose the sales agent who should follow up."}
        </div>
      ) : null}
      {d && d.status === "new" && !d.anonymised && courseOutcome(d, mustLink) ? (
        <p
          className="mt-1 px-1 text-xs text-muted-foreground"
          data-testid="assign-course"
          data-link={d.course?.link ?? ""}
        >
          {courseOutcome(d, mustLink)}
          {d.course && d.course.request !== "interest" ? ` ${d.course.feeNote}` : ""}
        </p>
      ) : null}

      {error ? (
        <p
          className="mt-2 rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <DialogFooter className="mt-2 gap-2">
        <Button variant="outline" onClick={onClose} disabled={assign.isPending}>
          Cancel
        </Button>
        {d && d.status === "new" && !d.anonymised ? (
          <Button
            onClick={() => void submit()}
            disabled={assign.isPending || (mustLink ? !chosenLead : !agent)}
          >
            {assign.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : mustLink ? (
              <Link2 className="size-4" />
            ) : (
              <UserPlus className="size-4" />
            )}
            {mustLink
              ? chosenLead
                ? `Link to ${chosenLead.number}`
                : "Link to lead"
              : agent
                ? `Assign to ${agent.name}`
                : "Assign"}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );
}
