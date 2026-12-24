import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export function MemberAvatar({
  name,
  photo,
  className,
}: {
  name: string;
  photo: string | null;
  className?: string;
}) {
  return photo ? (
    <img
      src={photo}
      alt=""
      className={cn("size-9 shrink-0 rounded-full object-cover", className)}
    />
  ) : (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary",
        className,
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
