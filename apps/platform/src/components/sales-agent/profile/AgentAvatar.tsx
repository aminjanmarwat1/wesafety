import { useSalesProfile } from "@/hooks/useSalesAgentPortal";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The agent's uploaded photo, or their initials — kept in sync across the portal. */
export function AgentAvatar({
  name,
  className,
  photo,
}: {
  name: string;
  className?: string;
  /** Pass to override the stored photo (e.g. a preview). */
  photo?: string | null | undefined;
}) {
  const q = useSalesProfile();
  const src = photo !== undefined ? photo : (q.data?.agent.photo ?? null);
  return src ? (
    <img src={src} alt="" className={cn("shrink-0 rounded-full object-cover", className)} />
  ) : (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-primary-soft font-semibold text-primary",
        className,
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
