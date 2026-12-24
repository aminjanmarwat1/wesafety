import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/services/adminStudentsApi";
import { focusById } from "../common/formUtils";

export type SettingsErrors = Record<string, string | undefined>;

/**
 * Draft state for one settings section: tracks unsaved changes against the saved
 * value, saves (mapping a service FieldError onto its field), cancels and restores
 * defaults. Field ids are `${idPrefix}-${field}` so errors can focus them.
 */
export function useSettingsForm<T>({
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
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [busy, setBusy] = useState(false);

  // The saved value changed (after a save): start again from it.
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
      if (error instanceof FieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`${idPrefix}-${error.field}`);
      } else toast.error("Couldn't save your settings. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setDraft(saved);
    setErrors({});
  }

  function restore(defaults: T) {
    setDraft(structuredClone(defaults));
    setErrors({});
  }

  const isDefault = (defaults: T) => JSON.stringify(draft) === JSON.stringify(defaults);

  return { draft, setDraft, set, errors, setErrors, busy, dirty, save, cancel, restore, isDefault };
}
