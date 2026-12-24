import { useMemo } from "react";
import { buildAffiliateHelp, searchHelp } from "@/content/help/affiliateHelp";
import { useHelpMeta } from "./useHelp";

/**
 * Affiliate Help: the FAQs and Affiliate Guide (static content with the partner's real figures
 * from /api/help). Support requests use the shared hooks in useHelp.ts.
 */
export function useAffiliateHelpContent() {
  const meta = useHelpMeta();
  const data = useMemo(
    () => (meta.data ? buildAffiliateHelp(meta.data.facts) : undefined),
    [meta.data],
  );
  return { data, loading: meta.loading, error: meta.error, refetch: meta.refetch };
}

export function useAffiliateFaqs() {
  const c = useAffiliateHelpContent();
  return { ...c, data: c.data?.faqs };
}

export function useAffiliateHelpSearch(query: string) {
  const c = useAffiliateHelpContent();
  const q = query.trim();
  const data = useMemo(() => (c.data && q ? searchHelp(c.data, q) : undefined), [c.data, q]);
  return { ...c, data, fetching: false };
}
