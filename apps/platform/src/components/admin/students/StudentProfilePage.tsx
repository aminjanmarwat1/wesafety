import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Award,
  BadgeCheck,
  BookOpen,
  Calendar,
  Copy,
  CreditCard,
  FolderInput,
  GraduationCap,
  LifeBuoy,
  LogIn,
  Mail,
  MapPin,
  MoreHorizontal,
  Pencil,
  Phone,
  Power,
  Share2,
  ShoppingBag,
  Trash2,
  UserPen,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useCan } from "@/hooks/useCan";
import {
  useStudentMutations,
  useStudentOptions,
  useStudentProfile,
} from "@/hooks/useAdminStudents";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  fullName,
  type StudentActivityItem,
  type StudentProfile,
  type StudentStatus,
} from "@/services/adminStudentsApi";
import { formatRelative } from "../activity/activityMeta";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { GroupBadge, StudentAvatar } from "./StudentBits";
import { AssignGroupDialog, EnrollDialog } from "./StudentDialogs";
import { StudentNotFound } from "./StudentFormPages";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { PROFILE_TABS, formatDay, type ProfileTab } from "./studentMeta";

const TAB_LABELS: Record<ProfileTab, string> = {
  overview: "Overview",
  courses: "Courses",
  orders: "Orders",
  activity: "Activity",
  referrals: "Referrals",
  loyalty: "Loyalty",
};

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{children || "—"}</dd>
    </div>
  );
}

function MiniStat({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="tabular block text-lg font-semibold text-foreground">{value}</span>
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
      </span>
    </div>
  );
}

// --- Tabs ---------------------------------------------------------------------------

function OverviewTab({ profile }: { profile: StudentProfile }) {
  const { student } = profile;
  const address = [
    student.address.line1,
    student.address.line2,
    student.address.city,
    student.address.province,
    student.address.postalCode,
    student.address.country,
  ]
    .filter(Boolean)
    .join(", ");
  const genders = {
    female: "Female",
    male: "Male",
    other: "Other",
    undisclosed: "Prefer not to say",
  };
  const contact = { email: "Email", phone: "Phone call", whatsapp: "WhatsApp" };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <DataCard title="Personal information">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Detail label="First name">{student.firstName}</Detail>
            <Detail label="Last name">{student.lastName}</Detail>
            <Detail label="Date of birth">
              {student.dateOfBirth ? formatDay(student.dateOfBirth) : ""}
            </Detail>
            <Detail label="Gender">{genders[student.gender]}</Detail>
            <Detail label="Nationality">{student.nationality}</Detail>
            <Detail label={student.nationality === "Pakistani" ? "CNIC" : "National ID"}>
              {student.nationalId}
            </Detail>
          </dl>
        </DataCard>
        <DataCard title="Contact & address">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Detail label="Email">{student.email}</Detail>
            <Detail label="Mobile">{student.phone}</Detail>
            <Detail label="Alternative number">{student.altPhone}</Detail>
            <Detail label="Preferred contact">{contact[student.preferredContact]}</Detail>
            <div className="sm:col-span-2">
              <Detail label="Address">{address}</Detail>
            </div>
          </dl>
        </DataCard>
      </div>
      <div className="space-y-4">
        <DataCard title="Learning summary">
          <dl className="grid grid-cols-2 gap-4">
            <Detail label="Enrolled courses">
              {formatNumber(profile.totals.enrolledCourses ?? 0)}
            </Detail>
            <Detail label="Active courses">{formatNumber(profile.totals.activeCourses)}</Detail>
            <Detail label="Completed">{formatNumber(profile.totals.completedCourses)}</Detail>
            <Detail label="Certificate nos. recorded by TST">
              {formatNumber(profile.totals.certificates ?? 0)}
            </Detail>
            <div className="col-span-2">
              <Detail label="Staff-recorded progress">{`${profile.totals.overallProgress ?? 0}%`}</Detail>
            </div>
          </dl>
        </DataCard>
        <DataCard title="Account">
          <dl className="space-y-3">
            <Detail label="Learner number">{student.id}</Detail>
            <Detail label="Account status">
              <StatusBadge status={student.status} />
            </Detail>
            <Detail label="Student type">
              {profile.studentType === "corporate" ? "Corporate" : "Individual"}
            </Detail>
            <Detail label="Registered">{formatDay(student.joinedAt)}</Detail>
            <Detail label="Username">{student.username}</Detail>
            <Detail label="Email verified">{student.emailVerified ? "Yes" : "Not yet"}</Detail>
            <Detail label="Source">
              {student.source}
              {student.referredBy ? ` · ${student.referredBy}` : ""}
            </Detail>
            <Detail label="Last active">
              {student.lastActiveAt ? formatRelative(student.lastActiveAt) : "Never signed in"}
            </Detail>
          </dl>
        </DataCard>
        <DataCard title="Internal notes">
          <p className="text-sm text-muted-foreground">{student.notes || "No notes yet."}</p>
        </DataCard>
      </div>
    </div>
  );
}

function CoursesTab({
  profile,
  onEnroll,
  canEnroll,
}: {
  profile: StudentProfile;
  onEnroll: () => void;
  canEnroll: boolean;
}) {
  const { courseTitle, intakeLabel } = useStudentOptions();
  const enrollments = [...profile.student.enrollments].sort((a, b) =>
    b.enrolledAt.localeCompare(a.enrolledAt),
  );
  return (
    <DataCard
      title="Enrolled courses"
      description={`${enrollments.length} ${enrollments.length === 1 ? "enrollment" : "enrollments"}`}
      padded={false}
      actions={
        canEnroll ? (
          <Button size="sm" variant="outline" onClick={onEnroll}>
            <GraduationCap className="size-4" />
            Enroll
          </Button>
        ) : undefined
      }
    >
      {enrollments.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="size-5" />}
          title="No courses yet"
          description="Enroll this student to get them started."
        />
      ) : (
        <ul className="divide-y divide-border">
          {enrollments.map((enrollment) => (
            <li
              key={enrollment.id}
              className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-center"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">
                  {courseTitle(enrollment.courseId)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {enrollment.id} · {intakeLabel(enrollment.intake)} · enrolled{" "}
                  {formatDay(enrollment.enrolledAt)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuenow={enrollment.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${courseTitle(enrollment.courseId)} staff-recorded progress`}
                >
                  <div
                    className={cn(
                      "h-full rounded-full",
                      enrollment.status === "completed" ? "bg-success" : "bg-primary",
                    )}
                    style={{ width: `${enrollment.progress}%` }}
                  />
                </div>
                <span className="tabular w-10 text-right text-xs font-medium text-muted-foreground">
                  {enrollment.progress}%
                </span>
              </div>
              <StatusBadge status={enrollment.status} />
            </li>
          ))}
        </ul>
      )}
    </DataCard>
  );
}

function OrdersTab({ profile }: { profile: StudentProfile }) {
  const { courseTitle } = useStudentOptions();
  return (
    <DataCard
      title="Orders"
      description={`${formatCurrency(profile.totals.spend)} paid across ${profile.orders.filter((o) => o.status === "paid").length} orders`}
      padded={false}
    >
      {profile.orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="size-5" />}
          title="No orders yet"
          description="Course purchases will appear here."
        />
      ) : (
        <div className="relative overflow-x-auto scrollbar-slim">
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Order
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Course
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Method
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Amount
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {profile.orders.map((order) => (
                <tr key={order.id} className="border-b border-border/70 last:border-0">
                  <td className="px-5 py-3">
                    <p className="font-mono text-xs font-medium text-foreground">{order.id}</p>
                    <p className="text-xs text-muted-foreground">{formatDay(order.date)}</p>
                  </td>
                  <td className="max-w-[240px] truncate px-5 py-3 text-muted-foreground">
                    {courseTitle(order.courseId)}
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">{order.method}</td>
                  <td className="tabular px-5 py-3 text-right font-medium text-foreground">
                    {formatCurrency(order.amount)}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={order.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DataCard>
  );
}

const ACTIVITY_ICONS: Record<StudentActivityItem["kind"], { icon: ReactNode; tone: string }> = {
  registration: { icon: <UserPlus className="size-4" />, tone: "bg-primary-soft text-primary" },
  enrollment: { icon: <GraduationCap className="size-4" />, tone: "bg-info-soft text-info" },
  payment: { icon: <CreditCard className="size-4" />, tone: "bg-success-soft text-success" },
  completion: { icon: <BadgeCheck className="size-4" />, tone: "bg-success-soft text-success" },
  login: { icon: <LogIn className="size-4" />, tone: "bg-muted text-muted-foreground" },
  support: {
    icon: <LifeBuoy className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
  profile: { icon: <UserPen className="size-4" />, tone: "bg-muted text-muted-foreground" },
};

function ActivityTab({ profile }: { profile: StudentProfile }) {
  return (
    <DataCard title="Activity" description="Most recent first">
      {profile.activity.length === 0 ? (
        <EmptyState title="No activity yet" />
      ) : (
        <ol className="space-y-0">
          {profile.activity.map((item, index) => {
            const { icon, tone } = ACTIVITY_ICONS[item.kind];
            return (
              <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                {index < profile.activity.length - 1 ? (
                  <span
                    className="absolute bottom-0 left-4 top-9 w-px bg-border"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={cn(
                    "relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
                    tone,
                  )}
                >
                  {icon}
                </span>
                <div className="min-w-0 pt-1">
                  <p className="text-sm text-foreground">{item.text}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDay(item.at)} · {formatRelative(item.at)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </DataCard>
  );
}

/**
 * How this learner was referred: their affiliate attribution (live first, else the latest).
 * Learners have no referral codes of their own — referrals reward affiliate partners only.
 */
function ReferralsTab({ profile }: { profile: StudentProfile }) {
  const r = profile.referral;
  const linkClass = "outline-none hover:text-primary hover:underline focus-visible:underline";
  return (
    <div className="space-y-4">
      <DataCard
        title="Referred by"
        description="The affiliate this learner's orders are attributed to."
      >
        {r ? (
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <Detail label="Affiliate">
              <Link
                to="/admin/affiliates/$id"
                params={{ id: r.affiliateId }}
                className={cn("font-medium", linkClass)}
              >
                {r.affiliate}
              </Link>
              <span className="text-muted-foreground"> · {r.code}</span>
            </Detail>
            <Detail label="Referral">
              <Link
                to="/admin/referrals/$id"
                params={{ id: r.id }}
                className={cn("font-mono", linkClass)}
              >
                {r.id}
              </Link>
              <span className="ml-2 align-middle">
                <StatusBadge status={r.status} />
              </span>
            </Detail>
            <Detail label="How">{r.sourceLabel}</Detail>
            <Detail label="Linked to the learner">
              {r.registeredAt ? formatDay(r.registeredAt) : "—"}
            </Detail>
          </dl>
        ) : (
          <EmptyState
            icon={<Share2 className="size-5" />}
            title="No affiliate referral"
            description="This learner didn't join through an affiliate link or code."
          />
        )}
      </DataCard>
      <p className="text-xs text-muted-foreground">
        Learner accounts don't have referral codes and don't earn points for referrals — referrals
        are credited to affiliate partners only.
      </p>
    </div>
  );
}
function LoyaltyTab({ profile }: { profile: StudentProfile }) {
  const { loyalty } = profile;
  const progress = loyalty.nextTier
    ? Math.min(100, Math.round((loyalty.lifetimePoints / loyalty.nextTier.at) * 100))
    : 100;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5 shadow-card lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">Current tier</p>
              <p className="mt-1 flex items-center gap-2 text-2xl font-semibold text-foreground">
                <Award className="size-6 text-amber-500" />
                {loyalty.tier}
              </p>
            </div>
            <div className="text-right">
              <p className="tabular text-2xl font-semibold text-foreground">
                {formatNumber(loyalty.points)}
              </p>
              <p className="text-xs text-muted-foreground">points available</p>
            </div>
          </div>
          <div className="mt-5">
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress to next tier"
            >
              <div className="h-full rounded-full bg-amber-500" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {loyalty.nextTier
                ? `${formatNumber(loyalty.nextTier.at - loyalty.lifetimePoints)} more lifetime points to reach ${loyalty.nextTier.name}.`
                : "Highest tier reached."}
            </p>
          </div>
        </div>
        <MiniStat
          label="Lifetime points"
          value={formatNumber(loyalty.lifetimePoints)}
          icon={<Award className="size-4" />}
        />
      </div>
      <DataCard title="Points history" padded={false}>
        {loyalty.history.length === 0 ? (
          <EmptyState
            icon={<Award className="size-5" />}
            title="No points yet"
            description="Points come from paid orders, course completions and sign-up (see Earning rules) — never from referrals."
          />
        ) : (
          <ul className="divide-y divide-border">
            {loyalty.history.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{entry.description}</span>
                  <span className="text-xs text-muted-foreground">{formatDay(entry.date)}</span>
                </span>
                <span
                  className={cn(
                    "tabular text-sm font-semibold",
                    entry.points >= 0 ? "text-success" : "text-destructive",
                  )}
                >
                  {entry.points >= 0 ? "+" : ""}
                  {formatNumber(entry.points)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DataCard>
    </div>
  );
}

// --- Page ---------------------------------------------------------------------------

export function StudentProfilePage({
  id,
  tab,
  onTabChange,
}: {
  id: string;
  tab: ProfileTab;
  onTabChange: (tab: ProfileTab) => void;
}) {
  const navigate = useNavigate();
  const profile = useStudentProfile(id);
  useBreadcrumbLabel(id, profile.data ? fullName(profile.data.student) : undefined);
  const { setStatus, remove } = useStudentMutations();
  const can = useCan();
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (profile.loading) {
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-10 w-full max-w-96 rounded-lg" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </PageContainer>
    );
  }
  if (profile.error) {
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={profile.refetch} />
        </div>
      </PageContainer>
    );
  }
  if (!profile.data) {
    return (
      <PageContainer>
        <StudentNotFound id={id} />
      </PageContainer>
    );
  }

  const data = profile.data;
  const { student } = data;
  const name = fullName(student);

  async function changeStatus(next: StudentStatus) {
    try {
      await setStatus([student.id], next);
      toast.success(
        `${name} ${{ active: "activated", inactive: "deactivated", suspended: "suspended", pending: "marked as pending" }[next]}.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update the status.");
    }
  }

  return (
    <PageContainer>
      {/* Header */}
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <StudentAvatar id={student.id} name={name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  {name}
                </h1>
                <StatusBadge status={student.status} />
              </div>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">{student.id}</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="size-3.5" />
                  {student.email}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="size-3.5" />
                  {student.phone}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-3.5" />
                  {student.address.city}, {student.address.country}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="size-3.5" />
                  Joined {formatDay(student.joinedAt)}
                </span>
              </div>
              <div className="mt-3">
                <GroupBadge group={data.group} />
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {can("students.edit") ? (
              <>
                <Button asChild variant="outline" size="sm">
                  <Link to="/admin/students/$id/edit" params={{ id: student.id }}>
                    <Pencil className="size-4" />
                    Edit
                  </Link>
                </Button>
                <Button size="sm" onClick={() => setEnrollOpen(true)}>
                  <GraduationCap className="size-4" />
                  Enroll
                </Button>
              </>
            ) : null}
            {can("students.edit") || can("students.groups") || can("students.delete") ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="size-9"
                    aria-label="More actions"
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {can("students.groups") ? (
                    <DropdownMenuItem onSelect={() => setGroupOpen(true)}>
                      <FolderInput className="size-4" />
                      Assign group
                    </DropdownMenuItem>
                  ) : null}
                  {can("students.edit") ? (
                    <>
                      <DropdownMenuItem
                        onSelect={() =>
                          void changeStatus(student.status === "active" ? "inactive" : "active")
                        }
                      >
                        <Power className="size-4" />
                        {student.status === "active" ? "Deactivate" : "Activate"}
                      </DropdownMenuItem>
                      {student.status !== "suspended" ? (
                        <DropdownMenuItem onSelect={() => void changeStatus("suspended")}>
                          <Power className="size-4" />
                          Suspend
                        </DropdownMenuItem>
                      ) : null}
                    </>
                  ) : null}
                  {can("students.delete") ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => setConfirmDelete(true)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="size-4" />
                        Delete student
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-5 lg:grid-cols-4">
          {[
            { label: "Active courses", value: formatNumber(data.totals.activeCourses) },
            { label: "Completed", value: formatNumber(data.totals.completedCourses) },
            { label: "Total spend", value: formatCurrency(data.totals.spend, { compact: true }) },
            { label: "Loyalty points", value: formatNumber(data.loyalty.points) },
          ].map((stat) => (
            <div key={stat.label}>
              <p className="tabular text-lg font-semibold text-foreground">{stat.value}</p>
              <p className="text-xs text-muted-foreground">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Tabs (URL-backed so a tab can be linked to) */}
      <div
        role="tablist"
        aria-label="Student sections"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
      >
        {PROFILE_TABS.map((key) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`tab-${key}`}
              aria-selected={active}
              aria-controls={`panel-${key}`}
              onClick={() => onTabChange(key)}
              onKeyDown={(event) => {
                const index = PROFILE_TABS.indexOf(key);
                const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                if (!delta) return;
                const next =
                  PROFILE_TABS[(index + delta + PROFILE_TABS.length) % PROFILE_TABS.length]!;
                onTabChange(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
              tabIndex={active ? 0 : -1}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {TAB_LABELS[key]}
              {key === "courses" ? (
                <span className="ml-1.5 text-xs text-muted-foreground">
                  {student.enrollments.length}
                </span>
              ) : null}
              {key === "orders" ? (
                <span className="ml-1.5 text-xs text-muted-foreground">{data.orders.length}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" ? <OverviewTab profile={data} /> : null}
        {tab === "courses" ? (
          <CoursesTab
            profile={data}
            onEnroll={() => setEnrollOpen(true)}
            canEnroll={can("enrollments.create")}
          />
        ) : null}
        {tab === "orders" ? <OrdersTab profile={data} /> : null}
        {tab === "activity" ? <ActivityTab profile={data} /> : null}
        {tab === "referrals" ? <ReferralsTab profile={data} /> : null}
        {tab === "loyalty" ? <LoyaltyTab profile={data} /> : null}
      </div>

      <EnrollDialog
        student={enrollOpen ? { id: student.id, name } : null}
        onOpenChange={setEnrollOpen}
      />
      <AssignGroupDialog
        target={
          groupOpen ? { ids: [student.id], label: name, currentGroupId: student.groupId } : null
        }
        onOpenChange={setGroupOpen}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        destructive
        title={`Delete ${name}?`}
        description="They'll be archived and lose portal access. Their orders, payments, enrollments and history are kept."
        confirmLabel="Delete student"
        onConfirm={async () => {
          try {
            await remove([student.id]);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't delete the student.");
            throw error;
          }
          toast.success(`${name} was archived.`);
          await navigate({ to: "/admin/students" });
        }}
      />
    </PageContainer>
  );
}
