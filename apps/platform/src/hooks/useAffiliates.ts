import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  affiliatesApi,
  type AffiliateInput,
  type AffiliateListParams,
  type CreateAffiliateInput,
  type PerformanceParams,
  type UpdateMeInput,
} from "@/api/affiliates";
import { affiliateLinksApi, type LinkInput, type LinkListParams } from "@/api/affiliate-links";
import { referralsApi, type ReferralListParams } from "@/api/referrals";
import type { AffiliateRange } from "@/lib/affiliatePortal";

/**
 * Affiliates, referral links and referrals — all from the Core PHP API. Staff pages and the
 * affiliate portal share these hooks; the API scopes an affiliate to their own records.
 */

function view<T>(q: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
  error: unknown;
}) {
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    notFound: q.error instanceof ApiError && q.error.status === 404,
    fetching: q.isFetching,
    refreshing: q.isFetching && !q.isPending,
    refetch: () => void q.refetch(),
  };
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** A portal date range → date_from / date_to (local calendar days). */
export function rangeDates(range: AffiliateRange): { date_from: string; date_to: string } {
  const today = new Date();
  const back = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - days);
    return ymd(d);
  };
  switch (range.preset) {
    case "today":
      return { date_from: ymd(today), date_to: ymd(today) };
    case "7d":
      return { date_from: back(6), date_to: ymd(today) };
    case "month":
      return {
        date_from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)),
        date_to: ymd(today),
      };
    case "3m":
      return { date_from: back(89), date_to: ymd(today) };
    case "year":
      return { date_from: ymd(new Date(today.getFullYear(), 0, 1)), date_to: ymd(today) };
    case "custom":
      if (range.from && range.to) return { date_from: range.from, date_to: range.to };
      return { date_from: back(29), date_to: ymd(today) };
    case "30d":
    default:
      return { date_from: back(29), date_to: ymd(today) };
  }
}

/** "Last 30 days", "This month", "02 Sep – 01 Oct 2026"… */
export function rangeLabel(range: AffiliateRange) {
  switch (range.preset) {
    case "today":
      return "Today";
    case "7d":
      return "Last 7 days";
    case "30d":
      return "Last 30 days";
    case "month":
      return "This month";
    case "3m":
      return "Last 3 months";
    case "year":
      return "This year";
    default: {
      const { date_from, date_to } = rangeDates(range);
      const f = (iso: string) =>
        new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });
      return `${f(date_from)} – ${f(date_to)}`;
    }
  }
}

/** % change vs the previous period, or null when there's nothing to compare. */
export function changeOf(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

// ------------------------------------------------------------------ staff

export function useAffiliatesList(params: AffiliateListParams) {
  return view(
    useQuery({
      queryKey: ["affiliates", "list", params],
      queryFn: () => affiliatesApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useAffiliateDetail(id: string | null) {
  return view(
    useQuery({
      queryKey: ["affiliates", "detail", id],
      queryFn: () => affiliatesApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

export function useAffiliatesPerformance(params: PerformanceParams) {
  return view(
    useQuery({
      queryKey: ["affiliates", "performance", params],
      queryFn: () => affiliatesApi.performance(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

// ------------------------------------------------------------------ the signed-in affiliate

export function useMyAffiliate(enabled = true) {
  return view(
    useQuery({
      queryKey: ["affiliate-me", "profile"],
      queryFn: affiliatesApi.me,
      enabled,
      retry: false,
    }),
  );
}

export function useMyPerformance(range: AffiliateRange) {
  const params = rangeDates(range);
  return view(
    useQuery({
      queryKey: ["affiliate-me", "performance", params],
      queryFn: () => affiliatesApi.myPerformance(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

// ------------------------------------------------------------------ links (own or staff)

export function useLinks(params: LinkListParams) {
  return view(
    useQuery({
      queryKey: ["affiliate-links", "list", params],
      queryFn: () => affiliateLinksApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useLinkDetail(code: string | null, range: AffiliateRange) {
  const params = rangeDates(range);
  return view(
    useQuery({
      queryKey: ["affiliate-links", "detail", code, params],
      queryFn: () => affiliateLinksApi.get(code!, params),
      enabled: code !== null,
      retry: false,
    }),
  );
}

// ------------------------------------------------------------------ referrals (own or staff)

export function useReferralsList(params: ReferralListParams) {
  return view(
    useQuery({
      queryKey: ["referrals", "list", params],
      queryFn: () => referralsApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useReferralDetail(id: string | null) {
  return view(
    useQuery({
      queryKey: ["referrals", "detail", id],
      queryFn: () => referralsApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

// ------------------------------------------------------------------ mutations

const KEYS = [
  "affiliates",
  "affiliate-links",
  "referrals",
  "affiliate-me",
  "admin-orders",
  "orders",
  "admin-students",
  "students",
];

export function useAffiliateMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await Promise.all(
        KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key], refetchType: "all" })),
      );
      return result;
    }
    return {
      create: (body: CreateAffiliateInput) => run(affiliatesApi.create(body)),
      update: (id: string, body: Partial<AffiliateInput>) => run(affiliatesApi.update(id, body)),
      approve: (id: string) => run(affiliatesApi.approve(id)),
      reject: (id: string, reason: string) => run(affiliatesApi.reject(id, reason)),
      suspend: (id: string, reason: string) => run(affiliatesApi.suspend(id, reason)),
      activate: (id: string) => run(affiliatesApi.activate(id)),
      deactivate: (id: string, reason?: string) => run(affiliatesApi.deactivate(id, reason)),
      updateMe: (body: UpdateMeInput) => run(affiliatesApi.updateMe(body)),
      createLink: (body: LinkInput) => run(affiliateLinksApi.create(body)),
      updateLink: (code: string, body: Omit<LinkInput, "code" | "affiliateId">) =>
        run(affiliateLinksApi.update(code, body)),
      setLinkActive: (code: string, active: boolean) =>
        run(active ? affiliateLinksApi.activate(code) : affiliateLinksApi.deactivate(code)),
      rejectReferral: (id: string, reason: string) => run(referralsApi.reject(id, reason)),
      restoreReferral: (id: string) => run(referralsApi.restore(id)),
    };
  }, [queryClient]);
}

/** The first field error of an API 422, else its message, else the fallback. */
export function apiErrorMessage(e: unknown, fallback: string) {
  if (e instanceof ApiError && e.errors) {
    const first = Object.values(e.errors)[0];
    if (first) return first;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Field errors of an API 422 (empty when the error wasn't field-specific). */
export function apiFieldErrors(e: unknown): Record<string, string> {
  return e instanceof ApiError ? e.errors : {};
}
