import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { isRangePreset } from "@/components/affiliate/dashboard/affiliateMeta";
import { ReferralLinksPage } from "@/components/affiliate/links/ReferralLinksPage";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";
import type { AffiliateRange, AffiliateRangePreset } from "@/lib/affiliatePortal";

interface LinksSearch {
  range?: Exclude<AffiliateRangePreset, "30d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Link whose analytics drawer is open. */
  link?: string | undefined;
}

export const Route = createFileRoute("/affiliate/_shell/referral-links")({
  head: () => ({
    meta: [
      { title: "Referral Links — TST Affiliate Partner Portal" },
      { name: "description", content: "Create and manage your links for promoting courses." },
    ],
  }),
  validateSearch: (search: RawSearch): LinksSearch => {
    const raw = search["range"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    const link =
      typeof search["link"] === "string" && /^[A-Z0-9][A-Z0-9-]{2,39}$/.test(search["link"])
        ? search["link"]
        : undefined;
    if (raw === "custom")
      return from && to && from <= to ? { range: "custom", from, to, link } : { link };
    return {
      range: isRangePreset(raw) && raw !== "30d" && raw !== "custom" ? raw : undefined,
      link,
    };
  },
  component: ReferralLinksRoute,
});

function ReferralLinksRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const range: AffiliateRange = { preset: s.range ?? "30d", from: s.from, to: s.to };
  const onRangeChange = useCallback(
    (next: AffiliateRange) =>
      void navigate({
        search: (prev) => ({
          link: prev.link,
          range: next.preset === "30d" ? undefined : next.preset,
          from: next.preset === "custom" ? next.from : undefined,
          to: next.preset === "custom" ? next.to : undefined,
        }),
        replace: true,
      }),
    [navigate],
  );
  const onAnalytics = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, link: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <ReferralLinksPage
      range={range}
      analyticsId={s.link ?? null}
      onRangeChange={onRangeChange}
      onAnalytics={onAnalytics}
    />
  );
}
