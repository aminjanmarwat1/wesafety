import { cn } from "@/lib/utils";

/** Cover gradients by the course's tone (the same tones Admin → Courses sets). */
const TONES: Record<string, string> = {
  blue: "from-[#2563eb] to-[#1d4ed8]",
  navy: "from-[#1e3a8a] to-[#172554]",
  sky: "from-[#60a5fa] to-[#2563eb]",
  indigo: "from-[#4f6bed] to-[#3730a3]",
  teal: "from-[#0ea5b7] to-[#0e7490]",
  slate: "from-[#64748b] to-[#334155]",
  emerald: "from-emerald-500 to-teal-600",
  amber: "from-amber-400 to-orange-500",
  violet: "from-violet-500 to-fuchsia-600",
  rose: "from-rose-500 to-red-600",
  cyan: "from-cyan-500 to-sky-600",
};

export interface CoverSource {
  /** Short label (e.g. "NEBOSH IGC"). */
  code: string;
  cover: string;
  awardingBody: string;
  /** The course image, when TST uploaded one. */
  imageUrl?: string | null | undefined;
}

/**
 * Course artwork: the course image when there is one, otherwise a gradient in the course's tone
 * with its short code and a quiet geometric pattern.
 */
export function CourseCover({
  course,
  className,
  size = "md",
}: {
  course: CoverSource;
  className?: string;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const tone = TONES[course.cover] ?? TONES["blue"];
  if (course.imageUrl)
    return (
      <div
        className={cn("relative isolate overflow-hidden bg-muted", className)}
        role="img"
        aria-label={`${course.code} course cover`}
      >
        <img src={course.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
        {size !== "xs" ? (
          <span
            className={cn(
              "absolute left-3 top-3 w-fit rounded-md bg-black/45 font-semibold tracking-wide text-white backdrop-blur-sm",
              size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]",
            )}
          >
            {course.awardingBody}
          </span>
        ) : null}
      </div>
    );
  // Thumbnail: just the course code, centred and small enough for "NEBOSH" in 36px.
  if (size === "xs")
    return (
      <div
        className={cn(
          "grid place-items-center overflow-hidden bg-gradient-to-br text-white",
          tone,
          className,
        )}
        role="img"
        aria-label={`${course.code} course cover`}
      >
        <span
          className={cn(
            "px-0.5 text-center font-semibold leading-none tracking-[-0.02em]",
            course.code.length > 5 ? "text-[7.5px]" : "text-[9px]",
          )}
        >
          {course.code}
        </span>
      </div>
    );
  return (
    <div
      className={cn(
        "relative isolate overflow-hidden bg-gradient-to-br text-white",
        tone,
        className,
      )}
      role="img"
      aria-label={`${course.code} course cover`}
    >
      <div
        className="absolute -right-6 -top-10 size-32 rounded-full border-[14px] border-white/10"
        aria-hidden="true"
      />
      <div
        className="absolute -bottom-12 -left-8 size-36 rounded-full bg-white/10"
        aria-hidden="true"
      />
      <div
        className="absolute inset-0 opacity-[0.12] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:14px_14px]"
        aria-hidden="true"
      />
      <div
        className={cn(
          "relative flex h-full flex-col justify-between",
          size === "sm" ? "p-3" : "p-4",
        )}
      >
        <span
          className={cn(
            "w-fit rounded-md bg-white/15 font-semibold tracking-wide backdrop-blur-sm",
            size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]",
          )}
        >
          {course.awardingBody}
        </span>
        <span
          className={cn(
            "font-semibold tracking-[-0.02em]",
            size === "lg" ? "text-4xl" : size === "sm" ? "text-lg" : "text-2xl",
          )}
        >
          {course.code}
        </span>
      </div>
    </div>
  );
}
