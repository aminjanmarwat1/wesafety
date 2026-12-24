import { createContext, useContext, useEffect } from "react";

/**
 * Lets a page give its URL segment a readable breadcrumb label, e.g.
 * "/admin/courses/nebosh-igc" → Courses › NEBOSH International General Certificate.
 * The provider lives in `AdminShell`.
 */
export interface BreadcrumbLabels {
  labels: Record<string, string>;
  setLabel: (segment: string, label: string | null) => void;
}

export const BreadcrumbContext = createContext<BreadcrumbLabels | null>(null);

export function useBreadcrumbLabel(segment: string, label: string | undefined) {
  const context = useContext(BreadcrumbContext);
  const setLabel = context?.setLabel;
  useEffect(() => {
    if (!setLabel || !label) return;
    setLabel(segment, label);
    return () => setLabel(segment, null);
  }, [setLabel, segment, label]);
}
