import type { ReactNode } from "react";
import { AlertCircle, Loader2, Lock, RotateCcw, Save, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { ago } from "../profile/profileMeta";

/** A titled card holding one group of settings rows. */
export function SettingsCard({
  id,
  icon,
  title,
  description,
  action,
  children,
  flush = true,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
  /** Rows separated by dividers (default) or padded free content. */
  flush?: boolean;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-xl border border-border bg-card shadow-card"
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-title`} className="text-sm font-semibold text-foreground">
            {title}
          </h3>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      <div className={flush ? "divide-y divide-border" : "p-5"}>{children}</div>
    </section>
  );
}

/** Label + description on the left, a control on the right (stacked on phones). */
export function SettingRow({
  id,
  label,
  description,
  error,
  children,
}: {
  id: string;
  label: string;
  description?: ReactNode;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_260px] sm:items-start sm:gap-6">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      </div>
      <div className="min-w-0">
        {children}
        {error ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-destructive"
          >
            <AlertCircle className="mt-px size-3.5 shrink-0" />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
  lockedNote,
}: {
  id: string;
  label: string;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shown instead of the description's end when the toggle can't be changed. */
  lockedNote?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <label
          htmlFor={id}
          className={cn(
            "text-sm font-medium",
            disabled ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {label}
        </label>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        {lockedNote ? (
          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Lock className="size-3" />
            {lockedNote}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

export function SelectControl<T extends string>({
  id,
  value,
  options,
  onChange,
  error,
  className,
  ariaLabel,
  placeholder,
  disabled,
}: {
  id: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  error?: string | undefined;
  className?: string;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)} disabled={disabled ?? false}>
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn("h-10 w-full", error && "border-destructive", className)}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Whole-number input with an optional "PKR" prefix or "%" / "points" suffix. */
export function NumberInput({
  id,
  value,
  onChange,
  prefix,
  suffix,
  error,
  grouped = false,
  disabled,
}: {
  id: string;
  value: number;
  onChange: (value: number) => void;
  prefix?: string;
  suffix?: string;
  error?: string | undefined;
  /** Show thousands separators (for amounts). */
  grouped?: boolean;
  disabled?: boolean;
}) {
  const text = value === 0 ? "" : grouped ? value.toLocaleString("en-US") : String(value);
  return (
    <div
      className={cn(
        "flex h-10 items-center rounded-md border border-input bg-transparent text-sm shadow-xs focus-within:ring-2 focus-within:ring-ring",
        error && "border-destructive focus-within:ring-destructive",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      {prefix ? (
        <span className="pl-3 text-xs font-medium text-muted-foreground">{prefix}</span>
      ) : null}
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        value={text}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "").slice(0, 9)) || 0)}
        className="tabular h-full min-w-0 flex-1 bg-transparent px-3 outline-none"
      />
      {suffix ? (
        <span className="pr-3 text-xs font-medium text-muted-foreground">{suffix}</span>
      ) : null}
    </div>
  );
}

/**
 * Shown under settings that the platform can't act on yet: the controls above it are disabled
 * and nothing is saved for them.
 */
export function NotAvailable({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-dashed border-border-strong bg-surface/60 px-4 py-3 text-xs text-muted-foreground">
      <Lock className="mt-px size-3.5 shrink-0" />
      <span>
        <span className="font-medium text-foreground">Not available yet.</span> {children}
      </span>
    </p>
  );
}

/** Read-only values a Super Admin controls, shown for context. */
export function ManagedCard({
  title,
  items,
  note,
}: {
  title: string;
  items: { label: string; value: string }[];
  note?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="rounded-xl border border-dashed border-border-strong bg-surface/60 p-5"
    >
      <div className="flex items-center gap-2">
        <Lock className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          Managed by a Super Admin
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {items.map((i) => (
          <div key={i.label} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="text-muted-foreground">{i.label}</dt>
            <dd className="tabular text-right font-medium">{i.value}</dd>
          </div>
        ))}
      </dl>
      {note ? <p className="mt-3 text-xs text-muted-foreground">{note}</p> : null}
    </section>
  );
}

/** Sticky footer with Save / Cancel for the open section. */
export function SaveBar({
  dirty,
  busy,
  savedAt,
  onSave,
  onCancel,
  onRestore,
  canRestore,
  idleText = "Using the default settings.",
}: {
  dirty: boolean;
  busy: boolean;
  savedAt: string | null;
  onSave: () => void;
  onCancel: () => void;
  onRestore: () => void;
  canRestore: boolean;
  /** Shown when nothing is unsaved and nothing was saved yet. */
  idleText?: string;
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:shadow-card">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
          {dirty ? (
            <>
              <span className="size-2 rounded-full bg-warning" aria-hidden="true" />
              <span className="font-medium text-foreground">You have unsaved changes.</span>
            </>
          ) : savedAt ? (
            `All changes saved · last saved ${ago(savedAt).toLowerCase()}`
          ) : (
            idleText
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onRestore}
            disabled={!canRestore || busy}
            className="text-muted-foreground"
          >
            <Undo2 className="size-4" />
            Restore defaults
          </Button>
          <Button variant="outline" size="sm" onClick={onCancel} disabled={!dirty || busy}>
            <RotateCcw className="size-4" />
            Cancel
          </Button>
          <Button size="sm" onClick={onSave} disabled={!dirty || busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}
