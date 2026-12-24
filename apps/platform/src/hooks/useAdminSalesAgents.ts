import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  salesAgentsApi,
  type AgentInput,
  type AgentListQuery,
  type AgentPeriod,
  type CommissionOverviewQuery,
  type LeadInput,
  type LeadStage,
  type PayoutDetailsInput,
  type SalesAgentStatus,
} from "@/api/salesAgents";

/** Pages read and change sales agents only through these hooks, never the data source directly. */

function view<T>(result: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

export function useSalesAgentsList(query: AgentListQuery) {
  return view(
    useQuery({
      queryKey: ["admin-sales-agents", "list", query],
      queryFn: () => salesAgentsApi.list(query),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useSalesAgent(id: string) {
  return view(
    useQuery({
      queryKey: ["admin-sales-agents", "detail", id],
      queryFn: () => salesAgentsApi.get(id),
      retry: false,
    }),
  );
}

export function useSalesTeam(period: AgentPeriod) {
  return view(
    useQuery({
      queryKey: ["admin-sales-agents", "team", period],
      queryFn: () => salesAgentsApi.team(period),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useAgentCommissions(query: CommissionOverviewQuery) {
  return view(
    useQuery({
      queryKey: ["admin-sales-agents", "commissions", query],
      queryFn: () => salesAgentsApi.commissions(query),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

/** Regions, courses, limits and what the signed-in staff member may do. */
export function useSalesAgentOptions() {
  return view(
    useQuery({
      queryKey: ["admin-sales-agents", "options"],
      queryFn: salesAgentsApi.options,
      staleTime: 5 * 60_000,
    }),
  );
}

export function useSalesAgentMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>, alsoOrders = false): Promise<R> {
      const result = await request;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-sales-agents"], refetchType: "all" }),
        alsoOrders
          ? queryClient.invalidateQueries({ queryKey: ["admin-orders"], refetchType: "all" })
          : null,
      ]);
      return result;
    }
    return {
      create: (input: AgentInput) => run(salesAgentsApi.create(input)),
      update: (
        id: string,
        input: { region?: string; phone?: string; payout?: PayoutDetailsInput },
      ) => run(salesAgentsApi.update(id, input)),
      setStatus: (id: string, status: SalesAgentStatus) =>
        run(salesAgentsApi.setStatus(id, status)),
      setTarget: (id: string, target: number) => run(salesAgentsApi.setTarget(id, target)),
      setRate: (id: string, rate: number) => run(salesAgentsApi.setRate(id, rate)),
      addLead: (id: string, input: LeadInput) => run(salesAgentsApi.addLead(id, input)),
      setLeadStage: (id: string, leadId: string, stage: LeadStage) =>
        run(salesAgentsApi.setLeadStage(id, leadId, stage)),
      assignLead: (leadId: string, agentId: string) =>
        run(salesAgentsApi.assignLead(leadId, agentId)),
    };
  }, [queryClient]);
}
