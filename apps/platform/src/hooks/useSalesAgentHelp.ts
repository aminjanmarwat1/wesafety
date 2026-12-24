import { useMemo } from "react";
import { buildSalesHelp, searchHelp } from "@/content/help/salesHelp";
import { useHelpMeta } from "./useHelp";

/**
 * Sales Agent Help: the FAQs and Sales Guide (static content with the agent's real figures from
 * /api/help). Support requests use the shared hooks in useHelp.ts.
 */
export function useSalesHelpContent() {
  const meta = useHelpMeta();
  const data = useMemo(
    () => (meta.data ? buildSalesHelp(meta.data.facts) : undefined),
    [meta.data],
  );
  return { data, loading: meta.loading, error: meta.error, refetch: meta.refetch };
}

export function useSalesFaqs() {
  const c = useSalesHelpContent();
  return { ...c, data: c.data?.faqs };
}

export function useSalesHelpSearch(query: string) {
  const c = useSalesHelpContent();
  const q = query.trim();
  const data = useMemo(() => (c.data && q ? searchHelp(c.data, q) : undefined), [c.data, q]);
  return { ...c, data, fetching: false };
}
