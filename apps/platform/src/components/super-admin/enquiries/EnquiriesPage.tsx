import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Ban, BookOpen, CircleCheck, Info, Inbox, ShieldAlert, UserCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { Enquiry, EnquiryGroup } from "@/api/enquiries";
import { useEnquiryList } from "@/hooks/useEnquiries";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { AssignEnquiryDialog } from "./AssignEnquiryDialog";
import { CourseMappingSheet } from "./CourseMappingSheet";
import { EnquiryDrawer } from "./EnquiryDrawer";
import { EnquiryInbox } from "./EnquiryInbox";
import { EnquiryStatusDialog, type StatusChange } from "./EnquiryStatusDialog";
import { isDenied, type EnquiryViewState } from "./enquiryMeta";

/** Shown when the API refuses the inbox (403): the browser never decides who may see enquiries. */
function EnquiriesAccessDenied() {
  return (
    <div className="rounded-xl border border-border bg-card" role="alert">
      <EmptyState
        icon={<ShieldAlert className="size-5 text-destructive" />}
        title="You don't have access to website enquiries"
        description="Only the Super Admin can view and assign website enquiries. The server refused this request."
        action={
          <Button asChild variant="outline">
            <Link to="/dashboard">Go to the dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}

export type EnquiryAction =
  { kind: "assign"; id: string } | ({ kind: "status" } & StatusChange) | null;

/** Super Admin → Enquiries (Stage 1.3.9): the central inbox of public website enquiries. */
export function EnquiriesPage({
  state,
  onChange,
  enquiryId,
  onOpen,
}: {
  state: EnquiryViewState;
  onChange: (patch: Partial<EnquiryViewState>) => void;
  enquiryId: string | null;
  onOpen: (id: string | null) => void;
}) {
  // Search text stays in memory only (never in the URL or browser history): it is often an email or phone.
  const [q, setQ] = useState("");
  const list = useEnquiryList({ ...state, q });
  const data = list.data;
  const counts = data?.counts;
  const [action, setAction] = useState<EnquiryAction>(null);
  // Stage 1.3.12: website course → platform course links.
  const [mapping, setMapping] = useState(false);

  const onGroup = (group: EnquiryGroup) => onChange({ group, status: "all", page: 1 });
  const askStatus = (enquiry: Enquiry, to: StatusChange["to"]) =>
    setAction({ kind: "status", enquiry, to });

  const denied = isDenied(list.error);
  return (
    <PageContainer>
      <PageHeader
        title="Enquiries"
        description="Website enquiries from Vietnam and Pakistan. Assign each one to a sales agent as a CRM lead, or close it."
        actions={
          denied ? undefined : (
            <Button variant="outline" size="sm" onClick={() => setMapping(true)}>
              <BookOpen className="size-4" />
              Course mapping
            </Button>
          )
        }
      />

      {denied ? (
        <EnquiriesAccessDenied />
      ) : list.error && !data ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load the enquiries"
            description="The enquiry service didn't answer. Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Enquiry summary"
            className="grid grid-cols-2 gap-x-6 gap-y-6 sm:gap-x-8 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Unassigned"
              value={String(counts?.new ?? 0)}
              hint="Waiting for a sales agent"
              icon={<Inbox />}
              loading={list.loading}
              error={Boolean(list.error)}
            />
            <AdminKpiCard
              label="Assigned"
              value={String(counts?.assigned ?? 0)}
              hint="Now CRM leads"
              icon={<UserCheck />}
              loading={list.loading}
              error={Boolean(list.error)}
            />
            <AdminKpiCard
              label="Closed"
              value={String(counts?.closed ?? 0)}
              hint="No follow-up needed"
              icon={<CircleCheck />}
              loading={list.loading}
              error={Boolean(list.error)}
            />
            <AdminKpiCard
              label="Spam"
              value={String(counts?.spam ?? 0)}
              hint="Not genuine enquiries"
              icon={<Ban />}
              loading={list.loading}
              error={Boolean(list.error)}
            />
          </section>

          {data && !data.intake.enabled ? (
            <Alert data-testid="intake-off">
              <Info className="size-4" />
              <AlertTitle>The public enquiry intake is switched off</AlertTitle>
              <AlertDescription>
                Website forms aren't connected yet, so no new enquiries arrive. Switching the intake
                on is a separate, approved step.
              </AlertDescription>
            </Alert>
          ) : data && !data.intake.configured ? (
            <Alert variant="destructive" data-testid="intake-misconfigured">
              <ShieldAlert className="size-4" />
              <AlertTitle>The intake is on but not fully configured</AlertTitle>
              <AlertDescription>
                Website submissions are refused until its settings are complete.
              </AlertDescription>
            </Alert>
          ) : null}

          <PageViewTabs
            label="Enquiry view"
            value={state.group}
            onChange={onGroup}
            className="max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              {
                value: "active",
                label: "Active",
                count: counts ? counts.new + counts.assigned : undefined,
              },
              {
                value: "closed",
                label: "Closed",
                count: counts ? counts.closed + counts.spam : undefined,
              },
              {
                value: "all",
                label: "All",
                count: counts
                  ? counts.new + counts.assigned + counts.closed + counts.spam
                  : undefined,
              },
            ]}
          />

          <EnquiryInbox
            page={data}
            fetching={list.fetching}
            refreshError={Boolean(list.error)}
            state={state}
            onChange={onChange}
            q={q}
            onSearch={setQ}
            onView={(id) => onOpen(id)}
            onAssign={(id) => setAction({ kind: "assign", id })}
            onStatus={askStatus}
          />
        </div>
      )}

      <EnquiryDrawer
        id={denied ? null : enquiryId}
        onClose={() => onOpen(null)}
        onOpen={(id) => onOpen(id)}
        onAssign={(id) => setAction({ kind: "assign", id })}
        onStatus={askStatus}
      />
      <AssignEnquiryDialog
        id={action?.kind === "assign" ? action.id : null}
        onClose={() => setAction(null)}
      />
      <EnquiryStatusDialog
        change={action?.kind === "status" ? action : null}
        onClose={() => setAction(null)}
      />
      <CourseMappingSheet open={mapping && !denied} onClose={() => setMapping(false)} />
    </PageContainer>
  );
}
