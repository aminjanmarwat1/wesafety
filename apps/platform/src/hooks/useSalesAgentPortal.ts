import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  salesAgentApi,
  type CommissionsQuery,
  type ContactInput,
  type CustomerEditInput,
  type CustomerInput,
  type CustomersQuery,
  type EnrollInput,
  type EnrollmentsQuery,
  type FollowUpInput,
  type LeadEditInput,
  type LeadInput,
  type LeadStatus,
  type LeadsQuery,
  type OrderInput,
  type OrdersQuery,
  type PaymentMethod,
  type PayoutInput,
  type PerformanceRange,
  type ProfileUpdate,
  type SalesRange,
} from "@/api/sales";
import type {
  SalesAgentSettings,
  SalesNotificationPrefs,
  SalesPreferences,
  SettingsSection,
} from "@/services/salesAgentPortalApi";
import { useAccountPreferences, useSavePreferences } from "./useAccountSettings";
import {
  toSalesNotification,
  type NotificationCategory,
  type NotificationsResult,
  type NotificationTab,
} from "@/components/sales-agent/notifications/notificationMeta";
import {
  useNotificationActions,
  useNotificationList,
  useNotificationPreferences,
  useSaveNotificationPreferences,
} from "./useNotifications";

/** Sales Agent portal pages read and change data only through these hooks. */

function wrap<T>(q: {
  data: T | undefined;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  refetch: () => unknown;
}) {
  return {
    data: q.data,
    loading: q.isPending,
    fetching: q.isFetching,
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

/** Courses, the agent's rate, batches and limits — from the API. */
export function useSalesMeta() {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "meta"],
      queryFn: salesAgentApi.meta,
      staleTime: 5 * 60_000,
    }),
  );
}

export function useSalesDashboard(range: SalesRange) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "dashboard", range],
      queryFn: () => salesAgentApi.dashboard(range),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesLeads(query: LeadsQuery) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "leads", query],
      queryFn: () => salesAgentApi.leads(query),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesLead(id: string | null) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "lead", id],
      queryFn: () => salesAgentApi.lead(id ?? ""),
      enabled: Boolean(id),
    }),
  );
}

export function useSalesCustomers(query: CustomersQuery) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "customers", query],
      queryFn: () => salesAgentApi.customers(query),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesCustomer(id: string) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "customer", id],
      queryFn: () => salesAgentApi.customer(id),
      retry: false,
    }),
  );
}

export function useSalesOrders(query: OrdersQuery) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "orders", query],
      queryFn: () => salesAgentApi.orders(query),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesOrder(id: string | null) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "order", id],
      queryFn: () => salesAgentApi.order(id ?? ""),
      enabled: Boolean(id),
    }),
  );
}

export function useSalesOrderParties(enabled: boolean) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "order-parties"],
      queryFn: salesAgentApi.orderParties,
      enabled,
    }),
  );
}

export function useSalesEnrollments(query: EnrollmentsQuery) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "enrollments", query],
      queryFn: () => salesAgentApi.enrollments(query),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesEnrollment(id: string | null) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "enrollment", id],
      queryFn: () => salesAgentApi.enrollment(id ?? ""),
      enabled: Boolean(id),
    }),
  );
}

export function useSalesPerformance(range: PerformanceRange) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "performance", range],
      queryFn: () => salesAgentApi.performance(range),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesTargets() {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "targets"],
      queryFn: salesAgentApi.targets,
    }),
  );
}

export function useSalesCommissions(query: CommissionsQuery) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "commissions", query],
      queryFn: () => salesAgentApi.commissions(query),
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSalesCommission(id: string | null) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "commission", id],
      queryFn: () => salesAgentApi.commission(id ?? ""),
      enabled: Boolean(id),
    }),
  );
}

export function useSalesWallet() {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "wallet"],
      queryFn: salesAgentApi.wallet,
    }),
  );
}

export function useSalesPayouts() {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "payouts"],
      queryFn: salesAgentApi.payouts,
      // Finance works through requests during the day; keep an open one current.
      refetchInterval: (q) =>
        (q.state.data?.kpis.pendingCount ?? 0) + (q.state.data?.kpis.processingCount ?? 0) > 0
          ? 60_000
          : false,
    }),
  );
}

export function useSalesPayout(id: string | null) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "payout", id],
      queryFn: () => salesAgentApi.payout(id ?? ""),
      enabled: Boolean(id),
    }),
  );
}

/** The agent's own notifications (real, newest 50 of a tab) with server counts per tab. */
export function useSalesNotifications(tab: NotificationTab = "all") {
  const q = useNotificationList({ tab, pageSize: 50 });
  const data = useMemo<NotificationsResult | undefined>(() => {
    if (!q.data) return undefined;
    const keys: (NotificationCategory | "all")[] = [
      "all",
      "leads",
      "sales",
      "commissions",
      "payouts",
      "system",
    ];
    const pick = (f: "total" | "unread") =>
      Object.fromEntries(keys.map((k) => [k, q.data!.counts[k]?.[f] ?? 0])) as Record<
        NotificationCategory | "all",
        number
      >;
    return {
      items: q.data.items.map(toSalesNotification),
      unread: pick("unread"),
      total: pick("total"),
    };
  }, [q.data]);
  return { ...q, data };
}

export function useSalesProfile() {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "profile"],
      queryFn: salesAgentApi.profile,
    }),
  );
}

/** Settings: notification preferences and the sales / display preferences — all stored on the server. */
export function useSalesSettings() {
  const prefs = useNotificationPreferences<SalesNotificationPrefs>();
  const account = useAccountPreferences<SalesPreferences>();
  const data = useMemo<SalesAgentSettings | undefined>(
    () =>
      prefs.data && account.data
        ? {
            ...account.data.preferences,
            notifications: prefs.data.preferences,
            emailDelivery: prefs.data.emailDelivery,
            savedAt: {
              sales: account.data.savedAt.sales ?? null,
              display: account.data.savedAt.display ?? null,
            },
          }
        : undefined,
    [prefs.data, account.data],
  );
  return {
    data,
    loading: prefs.loading || account.loading,
    error: prefs.error || account.error,
    refetch: () => {
      prefs.refetch();
      account.refetch();
    },
  };
}
export function useSalesLeadOptions(enabled: boolean) {
  return wrap(
    useQuery({
      queryKey: ["sales-agent", "lead-options"],
      queryFn: salesAgentApi.leadOptions,
      enabled,
    }),
  );
}

export function useSalesMutations() {
  const queryClient = useQueryClient();
  const notes = useNotificationActions();
  const savePrefs = useSaveNotificationPreferences();
  const savePreferences = useSavePreferences<SalesPreferences>();
  return useMemo(() => {
    async function run<T>(request: Promise<T>) {
      const result = await request;
      await queryClient.invalidateQueries({ queryKey: ["sales-agent"], refetchType: "all" });
      return result;
    }
    return {
      addLead: (input: LeadInput) => run(salesAgentApi.addLead(input)),
      updateLead: (id: string, input: LeadEditInput) => run(salesAgentApi.updateLead(id, input)),
      moveLead: (id: string, status: LeadStatus, restore?: { stage: 0 | 1 | 2 | 3 }) =>
        run(salesAgentApi.moveLead(id, status, restore)),
      logContact: (id: string, input: ContactInput) => run(salesAgentApi.logContact(id, input)),
      convertLead: (id: string, payment?: "paid" | "partial" | "pending", method?: PaymentMethod) =>
        run(salesAgentApi.convertLead(id, payment, method)),
      markLost: (id: string, reason: string, note: string) =>
        run(salesAgentApi.markLost(id, reason, note)),
      addCustomer: (input: CustomerInput & { method?: PaymentMethod | undefined }) =>
        run(salesAgentApi.addCustomer(input)),
      updateCustomer: (leadId: string, input: CustomerEditInput) =>
        run(salesAgentApi.updateCustomer(leadId, input)),
      enroll: (leadId: string, input: EnrollInput & { method?: PaymentMethod | undefined }) =>
        run(salesAgentApi.enroll(leadId, input)),
      createOrder: (input: OrderInput) =>
        run(salesAgentApi.createOrder({ ...input, idempotencyKey: crypto.randomUUID() })),
      markPaid: (orderId: string) => run(salesAgentApi.markPaid(orderId)),
      requestPayout: (input: PayoutInput) =>
        run(salesAgentApi.requestPayout({ ...input, idempotencyKey: crypto.randomUUID() })),
      cancelPayout: (id: string) => run(salesAgentApi.cancelPayout(id)),
      updateProfile: (input: ProfileUpdate) => run(salesAgentApi.updateProfile(input)),
      updateSettings: <K extends SettingsSection>(section: K, value: SalesAgentSettings[K]) =>
        section === "notifications"
          ? savePrefs(value as SalesNotificationPrefs).then(() => true)
          : savePreferences(
              section as keyof SalesPreferences,
              value as SalesPreferences[keyof SalesPreferences],
            ).then(() => true),
      changePassword: (input: { current: string; next: string; confirm: string }) =>
        run(salesAgentApi.changePassword(input)),
      revokeSessions: (ids: string[] | "others") => run(salesAgentApi.revokeSessions(ids)),
      markNotifications: (ids: string[], read = true) =>
        notes.setRead(ids, read).then((r) => r.changed),
      markAllNotificationsRead: (category: NotificationCategory | "all") =>
        notes.markAllRead({ tab: category }).then((r) => r.changed),
      deleteNotifications: (ids: string[], restore = false) =>
        (restore ? notes.restore(ids) : notes.remove(ids)).then((r) => r.changed),
      recordFollowUp: (input: FollowUpInput) => run(salesAgentApi.recordFollowUp(input)),
      completeFollowUp: (id: string) => run(salesAgentApi.completeFollowUp(id)),
    };
  }, [queryClient, notes, savePrefs, savePreferences]);
}
