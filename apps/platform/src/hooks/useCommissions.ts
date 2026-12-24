import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { commissionsApi, type CommissionListParams } from "@/api/commissions";
import { commissionRulesApi, type RuleInput, type RuleState } from "@/api/commission-rules";

/** Pages read and change commissions only through these hooks (real API, MySQL). */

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
    forbidden: q.error instanceof ApiError && q.error.status === 403,
    fetching: q.isFetching,
    refreshing: q.isFetching && !q.isPending,
    refetch: () => void q.refetch(),
  };
}

export function useCommissionsList(params: CommissionListParams, enabled = true) {
  return view(
    useQuery({
      queryKey: ["commissions", "list", params],
      queryFn: () => commissionsApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
      enabled,
    }),
  );
}

export function useCommissionStats(
  params: { affiliate?: string; date_from?: string; date_to?: string } = {},
  enabled = true,
) {
  return view(
    useQuery({
      queryKey: ["commissions", "stats", params],
      queryFn: () => commissionsApi.stats(params),
      retry: false,
      enabled,
    }),
  );
}

export function useCommissionOptions(enabled = true) {
  return view(
    useQuery({
      queryKey: ["commissions", "options"],
      queryFn: () => commissionsApi.options(),
      staleTime: 60_000,
      retry: false,
      enabled,
    }),
  );
}

export function useCommissionDetail(id: string | null) {
  return view(
    useQuery({
      queryKey: ["commissions", "detail", id],
      queryFn: () => commissionsApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

export function useMyCommissions(params: Omit<CommissionListParams, "affiliate" | "student">) {
  return view(
    useQuery({
      queryKey: ["commissions", "mine", params],
      queryFn: () => commissionsApi.mine(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useMyCommissionDetail(id: string | null) {
  return view(
    useQuery({
      queryKey: ["commissions", "mine-detail", id],
      queryFn: () => commissionsApi.mineGet(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

export function useCommissionRules(params: { search?: string; state?: RuleState | "all" } = {}) {
  return view(
    useQuery({
      queryKey: ["commission-rules", "list", params],
      queryFn: () => commissionRulesApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useRulePreview(input: { affiliate: string; course: number } | null) {
  return view(
    useQuery({
      queryKey: ["commission-rules", "preview", input],
      queryFn: () => commissionRulesApi.preview(input!.affiliate, input!.course),
      enabled: input !== null,
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

/** Commission changes also move affiliate, referral, link, order and wallet figures. */
const KEYS = [
  "commissions",
  "wallets",
  "commission-rules",
  "affiliates",
  "affiliate-me",
  "referrals",
  "affiliate-links",
  "admin-orders",
];

export function useCommissionMutations() {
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
      approve: (id: string) => run(commissionsApi.approve(id)),
      reverse: (id: string, reason: string) => run(commissionsApi.reverse(id, reason)),
      restore: (id: string) => run(commissionsApi.restore(id)),
      createRule: (input: RuleInput) => run(commissionRulesApi.create(input)),
      updateRule: (id: string, input: Partial<RuleInput>) =>
        run(commissionRulesApi.update(id, input)),
      setRuleActive: (id: string, active: boolean) =>
        run(active ? commissionRulesApi.activate(id) : commissionRulesApi.deactivate(id)),
      deleteRule: (id: string) => run(commissionRulesApi.remove(id)),
    };
  }, [queryClient]);
}

/** Business-day YYYY-MM-DD for a preset ("30d" = last 30 days incl. today). */
export function presetFrom(preset: "all" | "30d" | "90d" | "12m"): string | undefined {
  if (preset === "all") return undefined;
  const days = preset === "30d" ? 29 : preset === "90d" ? 89 : 364;
  const d = new Date(Date.now() + 5 * 3600e3 - days * 86400e3);
  return d.toISOString().slice(0, 10);
}
