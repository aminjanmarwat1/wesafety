import { cn } from "@/lib/utils";
import { initialsOf } from "./profileMeta";

/** The Admin's photo, or their initials on the brand colour. */
export function ProfileAvatar({
  name,
  photo,
  className,
}: {
  name: string;
  photo: string | null | undefined;
  className?: string;
}) {
  return photo ? (
    <img src={photo} alt="" className={cn("shrink-0 rounded-full object-cover", className)} />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-primary font-semibold text-primary-foreground",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
