import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Shared building blocks for Admin forms (same look as the Add Student form):
 * a titled section card, a labelled field with error/hint, and chip-style radios.
 * Every control gets an explicit `id` so errors can focus it (see `formUtils.ts`).
 */

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error: string | undefined;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-xs">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="flex items-center gap-1.5 text-xs font-medium text-destructive"
        >
          <AlertCircle className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormSection({
  id,
  icon,
  title,
  description,
  children,
  grid = true,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  /** Two-column field grid (default) or a plain stack. */
  grid?: boolean;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card"
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          {icon}
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-sm font-semibold text-foreground">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className={cn("p-5", grid ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : "space-y-4")}>
        {children}
      </div>
    </section>
  );
}

export function ChoiceChips<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: { value: T; label: string; description?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p id={`${id}-label`} className="text-xs font-medium">
        {label}
      </p>
      <div
        id={id}
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        tabIndex={-1}
        className="flex flex-wrap gap-2 outline-none"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              value === option.value
                ? "border-primary/40 bg-primary-soft font-medium text-foreground"
                : "border-border text-muted-foreground hover:bg-surface hover:text-foreground",
            )}
          >
            {option.label}
            {option.description ? (
              <span className="block text-[11px] font-normal text-muted-foreground">
                {option.description}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}
