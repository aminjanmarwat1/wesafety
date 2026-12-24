import { GraduationCap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CourseStatus, CoverTone } from "./courseTypes";
import { STATUS_META, TONES } from "./courseMeta";

/** Course cover: the uploaded image, or a branded gradient with the course initials. */
export function CourseThumb({
  title,
  cover,
  image,
  size = "sm",
  className,
}: {
  title: string;
  cover: CoverTone;
  image: string | null;
  size?: "sm" | "lg" | "hero";
  className?: string;
}) {
  const initials = title
    .split(/\s+/)
    .filter((word) => /^[A-Za-z0-9]/.test(word))
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const box = {
    sm: "h-9 w-12 rounded-md text-[11px]",
    lg: "h-20 w-28 rounded-lg text-lg",
    hero: "aspect-[16/9] w-full rounded-xl text-3xl",
  }[size];

  if (image) {
    return <img src={image} alt="" className={cn("shrink-0 object-cover", box, className)} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden bg-gradient-to-br font-semibold text-white",
        TONES[cover].cover,
        box,
        className,
      )}
    >
      {size === "hero" ? (
        <GraduationCap className="absolute right-4 top-4 size-6 opacity-40" />
      ) : null}
      {initials || "C"}
    </span>
  );
}

export function CourseStatusBadge({ status }: { status: CourseStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

export function CategoryBadge({ name, color }: { name: string; color: CoverTone }) {
  return (
    <span
      title={name}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 truncate rounded-md border px-2 py-0.5 text-xs font-medium",
        TONES[color].soft,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", TONES[color].dot)} />
      <span className="truncate">{name}</span>
    </span>
  );
}
