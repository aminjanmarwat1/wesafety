import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StudentGroup } from "@/services/adminStudentsApi";
import { GROUP_COLORS } from "./studentMeta";

const AVATAR_TONES = [
  "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300",
];

/** Initials avatar with a stable colour per student ID. */
export function StudentAvatar({
  id,
  name,
  size = "md",
}: {
  id: string;
  name: string;
  size?: "sm" | "md" | "lg";
}) {
  const tone = AVATAR_TONES[Number(id.replace(/\D/g, "")) % AVATAR_TONES.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold",
        { sm: "size-8 text-[11px]", md: "size-9 text-xs", lg: "size-16 text-lg" }[size],
        tone,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function GroupBadge({ group }: { group: Pick<StudentGroup, "name" | "color"> | null }) {
  if (!group) return <span className="text-xs text-muted-foreground">No group</span>;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-md border px-2 py-0.5 text-xs font-medium",
        GROUP_COLORS[group.color].badge,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", GROUP_COLORS[group.color].dot)} />
      <span className="truncate">{group.name}</span>
    </span>
  );
}
