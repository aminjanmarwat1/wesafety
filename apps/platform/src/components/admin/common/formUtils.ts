import { cn } from "@/lib/utils";

/** id + ARIA wiring for an input rendered inside `FormField`. */
export function inputA11y(id: string, error: string | undefined) {
  return {
    id,
    "aria-invalid": Boolean(error),
    "aria-describedby": error ? `${id}-error` : undefined,
    className: cn("h-10", error && "border-destructive focus-visible:ring-destructive"),
  };
}

/** Scroll a field into view and focus it (used after validation fails). */
export function focusById(id: string) {
  const element = document.getElementById(id);
  element?.scrollIntoView({ block: "center", behavior: "smooth" });
  element?.focus({ preventScroll: true });
}
