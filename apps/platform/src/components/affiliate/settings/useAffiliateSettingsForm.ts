import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AffiliateFieldError } from "@/lib/affiliatePortal";
import { focusById } from "../../admin/common/formUtils";

/**
 * Draft state for one settings section (the Affiliate twin of the Admin
 * `useSettingsForm`): tracks unsaved changes, saves — mapping a field error onto
 * `${idPrefix}-${field}` — cancels and restores defaults.
 */
export function useAffiliateSettingsForm<T>({
  saved,
  idPrefix,
  onSave,
  successMessage,
  onDirtyChange,
}: {
  saved: T;
  idPrefix: string;
  onSave: (value: T) => Promise<unknown>;
  successMessage: string;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState<T>(saved);
  const [baseKey, setBaseKey] = useState(savedKey);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);

  if (savedKey !== baseKey) {
    setBaseKey(savedKey);
    setDraft(saved);
  }

  const dirty = JSON.stringify(draft) !== savedKey;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  function set<K extends keyof T>(key: K, value: T[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => (e[key as string] ? { ...e, [key as string]: undefined } : e));
  }

  async function save() {
    setBusy(true);
    try {
      await onSave(draft);
      setErrors({});
      toast.success(successMessage);
    } catch (error) {
      if (error instanceof AffiliateFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`${idPrefix}-${error.field}`);
      } else toast.error("Couldn't save your settings. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return {
    draft,
    set,
    errors,
    busy,
    dirty,
    save,
    cancel: () => {
      setDraft(saved);
      setErrors({});
    },
    restore: (defaults: T) => {
      setDraft(structuredClone(defaults));
      setErrors({});
    },
    isDefault: (defaults: T) => JSON.stringify(draft) === JSON.stringify(defaults),
  };
}
