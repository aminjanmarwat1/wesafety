import { useRef, useState, type ReactNode } from "react";
import {
  Award,
  BookOpen,
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  LogIn,
  Mail,
  MapPin,
  Monitor,
  Pencil,
  Smartphone,
  Star,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useMyLoyalty } from "@/hooks/useLoyalty";
import { useProfileActions, useStudentProfile } from "@/hooks/useStudentPortal";
import { formatNumber, initials } from "@/lib/format";
import { errorMessage } from "@/api/client";
import type { ProfileEvent, StudentProfile } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { ago, dateTime, dayDate } from "../studentMeta";
import { EditProfileSheet } from "./EditProfileSheet";
import { resizePhoto } from "./photo";

const NOT_SET = <span className="font-normal text-muted-foreground">Not provided</span>;

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

function Card({
  id,
  title,
  action,
  children,
  className,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`rounded-xl border border-border bg-card p-5 sm:p-6 ${className ?? ""}`}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={id} className="text-[15px] font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}

function Avatar({ p, onPhoto }: { p: StudentProfile; onPhoto: (file: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative w-fit shrink-0">
      {p.photo ? (
        <img
          src={p.photo}
          alt={`${p.name}'s profile photo`}
          className="size-20 rounded-full object-cover ring-4 ring-card sm:size-24"
        />
      ) : (
        <span
          className="grid size-20 place-items-center rounded-full bg-primary-soft text-2xl font-semibold text-primary ring-4 ring-card sm:size-24 sm:text-3xl"
          aria-label={`${p.name} (no photo)`}
        >
          {initials(p.name)}
        </span>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          onPhoto(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="outline"
            className="absolute -bottom-0.5 -right-0.5 size-8 rounded-full bg-card shadow-card"
            aria-label="Change profile photo"
          >
            <Camera className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuItem onSelect={() => input.current?.click()}>
            <Camera className="size-4" />
            {p.photo ? "Change photo" : "Upload photo"}
          </DropdownMenuItem>
          {p.photo ? (
            <DropdownMenuItem
              onSelect={() => onPhoto(null)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-4" />
              Remove photo
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function Timeline({
  items,
  empty,
}: {
  items: (ProfileEvent & { icon?: typeof Clock })[];
  empty: string;
}) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="space-y-4">
      {items.map((e) => {
        const Icon = e.icon ?? CheckCircle2;
        return (
          <li key={e.id} className="flex gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">{e.title}</p>
              <p className="truncate text-xs text-muted-foreground" title={e.detail}>
                {e.detail}
              </p>
              <p className="mt-0.5 text-[11px] text-subtle-foreground" title={dateTime(e.at)}>
                {ago(e.at)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ProfilePage() {
  const q = useStudentProfile();
  const loyaltyPoints = useMyLoyalty().data?.available ?? 0;
  // The signed-in learner's own student record (from the server).
  const p = q.data;
  const { photo } = useProfileActions();
  const [editing, setEditing] = useState(false);
  const [editKey, setEditKey] = useState(0);

  async function onPhoto(file: File | null) {
    try {
      const dataUrl = file ? await resizePhoto(file) : null;
      await photo.mutateAsync(dataUrl);
      toast.success(file ? "Profile photo updated" : "Profile photo removed");
    } catch (e) {
      toast.error(errorMessage(e, "We couldn't update your photo."));
    }
  }

  const openEdit = () => {
    setEditKey((k) => k + 1);
    setEditing(true);
  };

  return (
    <PageContainer>
      <PageHeader
        title="My Profile"
        description="Your personal details and learning at a glance."
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your profile"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !p ? (
        <div className="space-y-6" aria-busy="true">
          <Skeleton className="h-40 rounded-xl" />
          <div className="grid gap-6 lg:grid-cols-3">
            <Skeleton className="h-72 rounded-xl lg:col-span-2" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Header */}
          <section
            aria-label="Profile summary"
            className="relative overflow-hidden rounded-xl border border-border bg-card"
          >
            <div
              className="h-20 bg-gradient-to-r from-primary-soft via-primary-soft/60 to-card sm:h-24"
              aria-hidden="true"
            />
            <div className="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end sm:justify-between sm:px-6 sm:pb-6">
              <div className="-mt-10 flex flex-col gap-4 sm:-mt-12 sm:flex-row sm:items-end">
                <Avatar p={p} onPhoto={(f) => void onPhoto(f)} />
                <div className="min-w-0 sm:pb-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold tracking-[-0.01em]">{p.name}</h2>
                    <ToneBadge
                      tone={p.status === "active" ? "success" : "warning"}
                      label={p.status ? p.status[0]!.toUpperCase() + p.status.slice(1) : "—"}
                    />
                  </div>
                  <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <dt className="sr-only">Student ID</dt>
                      <UserRound className="size-3.5" aria-hidden="true" />
                      <dd className="font-mono text-xs">{p.studentId}</dd>
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <dt className="sr-only">Email</dt>
                      <Mail className="size-3.5" aria-hidden="true" />
                      <dd className="truncate">{p.email}</dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="size-3.5" aria-hidden="true" />
                      <dt>Member since</dt>
                      <dd>
                        {new Date(p.memberSince).toLocaleDateString("en-GB", {
                          month: "long",
                          year: "numeric",
                        })}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
              <Button onClick={openEdit} className="sm:mb-1">
                <Pencil className="size-4" />
                Edit Profile
              </Button>
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card
                id="personal-title"
                title="Personal Information"
                action={
                  <Button variant="ghost" size="sm" className="h-8 text-primary" onClick={openEdit}>
                    Edit
                  </Button>
                }
              >
                <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                  <Field label="Full name">{p.name}</Field>
                  <Field label="Email">{p.email}</Field>
                  <Field label="Phone">
                    <span className="tabular">{p.phone || NOT_SET}</span>
                  </Field>
                  <Field label="Date of birth">
                    {p.dateOfBirth ? longDate(p.dateOfBirth) : NOT_SET}
                  </Field>
                  <Field label="Gender">{p.gender}</Field>
                </dl>
              </Card>

              <Card
                id="address-title"
                title="Address"
                action={
                  <Button variant="ghost" size="sm" className="h-8 text-primary" onClick={openEdit}>
                    Edit
                  </Button>
                }
              >
                <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                  <Field label="Country">{p.country || NOT_SET}</Field>
                  <Field label="City">{p.city || NOT_SET}</Field>
                  <div className="sm:col-span-2">
                    <Field label="Address">
                      <span className="inline-flex items-start gap-1.5">
                        <MapPin
                          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        {p.address || NOT_SET}
                      </span>
                    </Field>
                  </div>
                </dl>
              </Card>
            </div>

            <Card id="summary-title" title="Learning Summary">
              <dl className="divide-y divide-border/70">
                {[
                  {
                    label: "Enrolled Courses",
                    value: formatNumber(p.summary.enrolled),
                    icon: BookOpen,
                  },
                  {
                    label: "Completed Courses",
                    value: formatNumber(p.summary.completed),
                    icon: CheckCircle2,
                  },
                  // Certificates and study time come from the LMS, which isn't connected yet.
                  {
                    label: "Certificates",
                    value: "Not available",
                    icon: Award,
                  },
                  {
                    label: "Learning Hours",
                    value: "Not available",
                    icon: Clock,
                  },
                  {
                    label: "Loyalty Points",
                    value: formatNumber(loyaltyPoints),
                    icon: Star,
                  },
                ].map((r) => (
                  <div
                    key={r.label}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <dt className="flex items-center gap-2.5 text-sm text-muted-foreground">
                      <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
                        <r.icon className="size-4" />
                      </span>
                      {r.label}
                    </dt>
                    <dd
                      className={
                        r.value === "Not available"
                          ? "text-xs font-medium text-muted-foreground"
                          : "tabular text-lg font-semibold"
                      }
                    >
                      {r.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>

          <Card id="activity-title" title="Account Activity">
            <div className="grid gap-8 md:grid-cols-3">
              <div className="min-w-0">
                <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Recent logins
                </h3>
                <Timeline
                  empty="No sign-ins yet."
                  items={p.logins
                    .map((l) => ({
                      ...l,
                      icon:
                        l.title === "Password changed"
                          ? KeyRound
                          : l.device.includes("Android") || l.device.includes("iOS")
                            ? Smartphone
                            : l.title === "Signed in"
                              ? LogIn
                              : Monitor,
                    }))
                    .slice(0, 3)}
                />
              </div>
              <div className="min-w-0">
                <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Course activity
                </h3>
                <Timeline
                  empty="No course activity yet."
                  items={p.courseActivity.map((e) => ({ ...e, icon: BookOpen }))}
                />
              </div>
              <div className="min-w-0">
                <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Certificate activity
                </h3>
                <p className="text-sm text-muted-foreground">
                  Certificates are issued through the LMS, which can't confirm them here yet.
                  Contact TST support if you need help with a certificate.
                </p>
              </div>
            </div>
            <p className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">
              Joined {dayDate(p.memberSince)}. Don't recognise a sign-in? Change your password and
              contact support.
            </p>
          </Card>

          <EditProfileSheet key={editKey} profile={p} open={editing} onOpenChange={setEditing} />
        </div>
      )}
    </PageContainer>
  );
}
