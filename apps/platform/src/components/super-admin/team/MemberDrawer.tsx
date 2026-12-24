import type { ReactNode } from "react";
import {
  Clock,
  KeyRound,
  LogIn,
  LogOut,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Undo2,
  UserCheck,
  UserPlus,
  UserRound,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { TeamMember } from "@/api/team";
import { useTeamMember } from "@/hooks/useTeam";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { MemberAvatar } from "./MemberAvatar";
import { MemberRolesPanel } from "./MemberRolesPanel";
import { UserApplicationsPanel } from "./UserApplicationsPanel";
import { dateTime, relative, ROLE_LABEL, STATUS_META } from "./teamMeta";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `tmd-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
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

/** Timeline icon per activity-log action (user_activity_logs.action). */
const ICON: Record<string, typeof Clock> = {
  "auth.login": LogIn,
  "auth.logout": LogOut,
  "auth.login_failed": ShieldAlert,
  "team.member_created": UserPlus,
  "team.member_updated": UserRound,
  "team.role_changed": ShieldCheck,
  "team.role_granted": ShieldCheck,
  "team.role_revoked": ShieldAlert,
  "applications.access_granted": ShieldCheck,
  "applications.access_revoked": ShieldAlert,
  "applications.access_reset": Undo2,
  "team.member_activated": UserCheck,
  "team.member_deactivated": UserX,
  "team.password_reset": KeyRound,
  "auth.password_changed": KeyRound,
  "auth.password_change_forced": KeyRound,
  "auth.password_check_failed": ShieldAlert,
  "team.member_deleted": Trash2,
  "team.member_restored": Undo2,
};

/** Read-only details for one member, with their recent activity from the audit log. */
export function MemberDrawer({
  id,
  onClose,
  onEdit,
}: {
  id: string | null;
  onClose: () => void;
  onEdit: (m: TeamMember) => void;
}) {
  const q = useTeamMember(id);
  const d = q.data;
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md">
        {q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading team member</SheetTitle>
            <Skeleton className="h-14 w-56" />
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Couldn't load team member</SheetTitle>
            <ErrorState title="We couldn't load this member" onRetry={q.refetch} />
          </div>
        ) : !d ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Team member not found</SheetTitle>
            <EmptyState title="Team member not found" description="They may have been removed." />
          </div>
        ) : (
          <>
            <div className="border-b border-border px-6 py-5 pr-12">
              <div className="flex items-center gap-3.5">
                <MemberAvatar
                  name={d.member.name}
                  photo={d.member.photo}
                  className="size-14 text-base"
                />
                <div className="min-w-0 flex-1">
                  <SheetTitle className="truncate text-base">{d.member.name}</SheetTitle>
                  <SheetDescription className="truncate text-xs">
                    {d.member.jobTitle} · {d.member.department}
                  </SheetDescription>
                  <div className="mt-1.5">
                    <ToneBadge
                      tone={STATUS_META[d.member.status].tone}
                      label={STATUS_META[d.member.status].label}
                    />
                  </div>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="mt-4 h-8"
                onClick={() => onEdit(d.member)}
              >
                <Pencil className="size-3.5" />
                Edit
              </Button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <Section title="Profile">
                <dl>
                  <Row label="Name">{d.member.name}</Row>
                  <Row label="Email">
                    <span className="break-all">{d.member.email}</span>
                  </Row>
                  <Row label="Phone">
                    <span className="tabular">{d.member.phone}</span>
                  </Row>
                  <Row label="Role">{ROLE_LABEL[d.member.role]}</Row>
                  <Row label="Department">{d.member.department}</Row>
                  <Row label="Status">
                    <ToneBadge
                      tone={STATUS_META[d.member.status].tone}
                      label={STATUS_META[d.member.status].label}
                    />
                  </Row>
                </dl>
              </Section>
              <Section title="Roles & access">
                <MemberRolesPanel id={d.member.id} />
              </Section>
              <Section title="Applications">
                <UserApplicationsPanel id={d.member.id} />
              </Section>
              <Section title="Account information">
                <dl>
                  <Row label="Username">
                    <span className="font-mono text-xs">{d.member.username}</span>
                  </Row>
                  <Row label="Account created">{dateTime(d.member.joinedAt)}</Row>
                  <Row label="Last login">
                    {d.member.lastLoginAt ? (
                      dateTime(d.member.lastLoginAt)
                    ) : (
                      <span className="font-normal text-muted-foreground">Never</span>
                    )}
                  </Row>
                  <Row label="Last activity">
                    {d.member.lastActivityAt ? (
                      relative(d.member.lastActivityAt)
                    ) : (
                      <span className="font-normal text-muted-foreground">—</span>
                    )}
                  </Row>
                  <Row label="Account status">
                    {d.member.status === "pending"
                      ? "Invited · hasn't signed in"
                      : d.member.status === "inactive"
                        ? "Sign-in disabled"
                        : "Can sign in"}
                  </Row>
                </dl>
              </Section>
              <Section title="Activity">
                {d.activity.length ? (
                  <ol className="relative space-y-4 before:absolute before:bottom-1 before:left-[13px] before:top-1 before:w-px before:bg-border">
                    {d.activity.map((a) => {
                      const Icon = ICON[a.action] ?? Clock;
                      return (
                        <li key={a.id} className="relative flex gap-3">
                          <span className="relative grid size-7 shrink-0 place-items-center rounded-full border-2 border-card bg-muted text-muted-foreground">
                            <Icon className="size-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{a.title}</p>
                            <p className="truncate text-xs text-muted-foreground">{a.detail}</p>
                            <p
                              className="mt-0.5 text-[11px] text-subtle-foreground"
                              title={dateTime(a.at)}
                            >
                              {relative(a.at)}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
                )}
              </Section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
