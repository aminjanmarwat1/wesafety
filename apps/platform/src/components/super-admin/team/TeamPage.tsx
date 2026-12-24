import { useState } from "react";
import { CircleCheck, Clock, Plus, UserMinus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useTeamMembers } from "@/hooks/useTeam";
import type { TeamMember } from "@/api/team";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { ApplicationAccessTab } from "./ApplicationAccessTab";
import { MemberDrawer } from "./MemberDrawer";
import { MemberFormSheet } from "./MemberFormSheet";
import { RolesPermissionsTab } from "./RolesPermissionsTab";
import { TeamMembersTab } from "./TeamMembersTab";
import type { TeamListState, TeamTab } from "./teamMeta";

/** Super Admin → Team: members and roles & permissions, as page-level tabs. */
export function TeamPage({
  tab,
  onTab,
  state,
  onChange,
  memberId,
  onMember,
}: {
  tab: TeamTab;
  onTab: (t: TeamTab) => void;
  state: TeamListState;
  onChange: (patch: Partial<TeamListState>) => void;
  memberId: string | null;
  onMember: (id: string | null) => void;
}) {
  const q = useTeamMembers(state);
  const summary = q.data?.summary;
  const [form, setForm] = useState<{
    mode: "create" | "edit";
    member?: TeamMember;
    key: number;
  } | null>(null);

  const openCreate = () => setForm({ mode: "create", key: Date.now() });
  const openEdit = (member: TeamMember) => {
    onMember(null);
    setForm({ mode: "edit", member, key: Date.now() });
  };

  return (
    <PageContainer>
      <PageHeader
        title="Team"
        description="Manage team members, roles, permissions, and account status."
        actions={
          <Button onClick={openCreate}>
            <Plus className="size-4" />
            Add Team Member
          </Button>
        }
      />

      {q.error && !q.data ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState title="We couldn't load the team" onRetry={q.refetch} />
        </div>
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Team summary"
            className="grid grid-cols-2 gap-x-6 gap-y-6 sm:gap-x-8 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Team Members"
              value={String(summary?.total ?? 0)}
              hint="Excluding Super Admin"
              icon={<Users />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Active"
              value={String(summary?.byStatus.active ?? 0)}
              hint="Can sign in"
              icon={<CircleCheck />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Inactive"
              value={String(summary?.byStatus.inactive ?? 0)}
              hint="Sign-in disabled"
              icon={<UserMinus />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending"
              value={String(summary?.byStatus.pending ?? 0)}
              hint="Invited, not signed in yet"
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <PageViewTabs
            label="Team view"
            value={tab}
            onChange={onTab}
            className="max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "members", label: "Team Members", count: summary?.total },
              { value: "roles", label: "Roles & Permissions" },
              { value: "apps", label: "Application Access" },
            ]}
          />

          {tab === "apps" ? (
            <ApplicationAccessTab />
          ) : tab === "members" ? (
            <TeamMembersTab
              page={q.data}
              fetching={q.fetching}
              state={state}
              onChange={onChange}
              onView={(id) => onMember(id)}
              onEdit={openEdit}
            />
          ) : (
            <RolesPermissionsTab />
          )}
        </div>
      )}

      <MemberDrawer id={memberId} onClose={() => onMember(null)} onEdit={openEdit} />
      {form ? (
        <MemberFormSheet
          key={form.key}
          mode={form.mode}
          member={form.member}
          open
          onOpenChange={(o) => !o && setForm(null)}
        />
      ) : null}
    </PageContainer>
  );
}
