import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { isRangePreset } from "@/components/affiliate/dashboard/affiliateMeta";
import {
  ReferralsPage,
  type ReferralsPageState,
} from "@/components/affiliate/referrals/ReferralsPage";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";
import type { AffiliateRangePreset } from "@/lib/affiliatePortal";
import type { ApiReferralStatus } from "@/api/referrals";
import { REFERRAL_STAGES } from "@/lib/referralMeta";

interface ReferralsSearch {
  range?: Exclude<AffiliateRangePreset, "30d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  status?: ApiReferralStatus | undefined;
  /** Referral link code. */
  link?: string | undefined;
  q?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Referral open in the drawer. */
  ref?: string | undefined;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined);

export const Route = createFileRoute("/affiliate/_shell/referrals")({
  head: () => ({
    meta: [
      { title: "Referrals — TST Affiliate Partner Portal" },
      { name: "description", content: "Track customers referred through your affiliate links." },
    ],
  }),
  validateSearch: (search: RawSearch): ReferralsSearch => {
    const raw = search["range"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    const custom = raw === "custom" && from && to && from <= to;
    const status = search["status"];
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const ref = str(search["ref"]);
    return {
      range: custom
        ? "custom"
        : isRangePreset(raw) && raw !== "30d" && raw !== "custom"
          ? raw
          : undefined,
      from: custom ? from : undefined,
      to: custom ? to : undefined,
      status: REFERRAL_STAGES.find((s) => s === status),
      link: (() => {
        const v = str(search["link"]);
        return v && /^[A-Z0-9][A-Z0-9-]{2,39}$/.test(v) ? v : undefined;
      })(),
      q: str(search["q"]),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      ref: ref && /^REF-\d+$/.test(ref) ? ref : undefined,
    };
  },
  component: ReferralsRoute,
});

function toState(s: ReferralsSearch): ReferralsPageState {
  return {
    range: { preset: s.range ?? "30d", from: s.from, to: s.to },
    status: s.status ?? "all",
    link: s.link ?? null,
    q: s.q ?? "",
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function ReferralsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<ReferralsPageState>) =>
      void navigate({
        search: (prev) => {
          // Any change other than paging goes back to page 1.
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          return {
            ref: prev.ref,
            range: next.range.preset === "30d" ? undefined : next.range.preset,
            from: next.range.preset === "custom" ? next.range.from : undefined,
            to: next.range.preset === "custom" ? next.range.to : undefined,
            status: next.status === "all" ? undefined : next.status,
            link: next.link ?? undefined,
            q: next.q.trim() || undefined,
            page: next.page > 1 ? next.page : undefined,
            size: next.pageSize === 50 || next.pageSize === 100 ? next.pageSize : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, ref: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <ReferralsPage
      state={toState(search)}
      selectedId={search.ref ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
