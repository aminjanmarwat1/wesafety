import { useRef, useState } from "react";
import {
  Briefcase,
  Camera,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  Loader2,
  Mail,
  MapPin,
  ShieldCheck,
  ShieldOff,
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
import { PageContainer } from "@/components/layout/PageContainer";
import { useAdminProfile, useProfileMutations } from "@/hooks/useAdminProfile";
import { cn } from "@/lib/utils";
import type { AdminProfile } from "@/services/adminProfileApi";
import { ProfileAvatar } from "./ProfileAvatar";
import {
  ActivitySection,
  ContactSection,
  ProfileInfoSection,
  RoleSection,
} from "./ProfileSections";
import { SecuritySection } from "./SecuritySection";
import { toSquarePhoto } from "./photoUtils";
import { ago, longDate } from "./profileMeta";

const NAV = [
  { id: "profile", label: "Profile information", icon: UserRound },
  { id: "contact", label: "Contact information", icon: Mail },
  { id: "role", label: "Role information", icon: Briefcase },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "activity", label: "Activity", icon: FileText },
];

function PhotoControl({ p }: { p: AdminProfile }) {
  const { setPhoto } = useProfileMutations();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      await setPhoto(await toSquarePhoto(file));
      toast.success("Profile photo updated.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't use that image.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="relative w-fit shrink-0">
      <ProfileAvatar
        name={p.name}
        photo={p.photo}
        className="size-24 border-4 border-card text-2xl shadow-elevated sm:size-28"
      />
      {busy ? (
        <span className="absolute inset-1 grid place-items-center rounded-full bg-black/40">
          <Loader2 className="size-6 animate-spin text-white" />
        </span>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        id="pf-photo"
        aria-label="Upload a profile photo"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      {p.photo ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="outline"
              className="absolute bottom-1 right-1 size-8 rounded-full shadow-sm"
              aria-label="Change profile photo"
            >
              <Camera className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => input.current?.click()}>
              <Camera className="size-4" />
              Upload a new photo
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() =>
                void setPhoto(null).then(() => toast.success("Profile photo removed."))
              }
            >
              <Trash2 className="size-4" />
              Remove photo
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button
          size="icon"
          variant="outline"
          className="absolute bottom-1 right-1 size-8 rounded-full shadow-sm"
          aria-label="Upload a profile photo"
          onClick={() => input.current?.click()}
        >
          <Camera className="size-4" />
        </Button>
      )}
    </div>
  );
}

function Completion({ p }: { p: AdminProfile }) {
  const items = [
    { label: "Add a profile photo", done: Boolean(p.photo) },
    { label: "Add a phone number", done: Boolean(p.phone) },
    { label: "Add your city", done: Boolean(p.location) },
  ];
  const pct = Math.round((items.filter((i) => i.done).length / items.length) * 100);
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">Profile strength</span>
        <span className="tabular font-semibold text-primary">{pct}%</span>
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <ul className="mt-3 space-y-1.5 text-xs">
        {items.map((i) => (
          <li
            key={i.label}
            className={cn(
              "flex items-center gap-2",
              i.done ? "text-muted-foreground line-through" : "text-foreground",
            )}
          >
            {i.done ? (
              <CheckCircle2 className="size-3.5 text-success" />
            ) : (
              <Circle className="size-3.5 text-muted-foreground" />
            )}
            {i.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProfilePage() {
  const q = useAdminProfile();
  const p = q.data;

  if (q.loading)
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true" aria-label="Loading your profile">
          <Skeleton className="h-56 rounded-xl" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_1fr]">
            <Skeleton className="hidden h-64 rounded-xl lg:block" />
            <div className="space-y-4">
              <Skeleton className="h-48 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          </div>
        </div>
      </PageContainer>
    );
  if (q.error || !p)
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your profile"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      </PageContainer>
    );

  const current = p.sessions.find((s) => s.current);
  return (
    <PageContainer>
      <section
        className="mb-5 overflow-hidden rounded-xl border border-border bg-card shadow-card"
        aria-label="Profile summary"
      >
        <div
          className="relative h-28 border-b border-border bg-primary-soft/70 sm:h-32"
          aria-hidden="true"
        >
          <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:16px_16px]" />
        </div>
        <div className="px-5 pb-5 sm:px-6">
          <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
              <PhotoControl p={p} />
              <div className="min-w-0 sm:pt-16">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{p.name}</h1>
                <p className="text-sm text-muted-foreground">{p.jobTitle || "Admin"}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 font-semibold text-primary">
                    <ShieldCheck className="size-3.5" />
                    {p.role}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium">
                    <Briefcase className="size-3.5" />
                    {p.department}
                  </span>
                  {p.location ? (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <MapPin className="size-3.5" />
                      {p.location}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">Member since</dt>
              <dd className="text-sm font-medium">{longDate(p.joinedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Signed in</dt>
              <dd className="flex items-center gap-1 text-sm font-medium">
                <Clock className="size-3.5 text-muted-foreground" />
                {current ? ago(current.signedInAt) : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Two-factor</dt>
              <dd className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
                <ShieldOff className="size-3.5" />
                {p.twoFactor.enabled
                  ? "Enabled"
                  : p.twoFactor.available
                    ? "Not enabled"
                    : "Unavailable"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Active sessions</dt>
              <dd className="text-sm font-medium">{p.sessions.length}</dd>
            </div>
          </dl>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-4">
            <nav
              aria-label="Profile sections"
              className="rounded-xl border border-border bg-card p-2 shadow-card"
            >
              {NAV.map((n) => (
                <a
                  key={n.id}
                  href={`#${n.id}`}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground outline-none transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <n.icon className="size-4" />
                  {n.label}
                </a>
              ))}
            </nav>
            <Completion p={p} />
          </div>
        </aside>
        <div className="min-w-0 space-y-5">
          <ProfileInfoSection p={p} />
          <ContactSection p={p} />
          <RoleSection p={p} />
          <SecuritySection p={p} />
          <ActivitySection p={p} />
        </div>
      </div>
    </PageContainer>
  );
}
