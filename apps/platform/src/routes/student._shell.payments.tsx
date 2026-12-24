import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { StudentPaymentsPage } from "@/components/student/payments/StudentPaymentsPage";
import {
  EMPTY_PAYMENT_FILTERS,
  PAYMENT_METHODS,
  PAYMENT_RECORD_STATUSES,
  type PaymentMethod,
  type PaymentRecordStatus,
  type PaymentsState,
} from "@/components/student/studentMeta";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";

interface PaymentsSearch {
  q?: string | undefined;
  status?: PaymentRecordStatus | undefined;
  method?: PaymentMethod | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Transaction open in the details drawer. */
  payment?: string | undefined;
}

export const Route = createFileRoute("/student/_shell/payments")({
  head: () => ({
    meta: [
      { title: "Payments — TST Learner Portal" },
      { name: "description", content: "View your payment history." },
    ],
  }),
  // Filters and the open payment live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): PaymentsSearch => {
    const q = search["q"];
    const payment = search["payment"];
    return {
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      status: PAYMENT_RECORD_STATUSES.find((s) => s === search["status"]),
      method: PAYMENT_METHODS.find((m) => m === search["method"]),
      ...parseDateRangeSearch(search),
      // A payment or refund transaction (PMT-… / RFD-…).
      payment:
        typeof payment === "string" && /^(PMT|RFD)-\d{1,12}$/.test(payment) ? payment : undefined,
    };
  },
  component: PaymentsRoute,
});

function toState(s: PaymentsSearch): PaymentsState {
  return {
    q: s.q ?? EMPTY_PAYMENT_FILTERS.q,
    status: s.status ?? "all",
    method: s.method ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
  };
}

function PaymentsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<PaymentsState>) =>
      void navigate({
        search: (prev) => {
          const next = { ...toState(prev), ...patch };
          const custom = next.date.preset === "custom";
          return {
            payment: prev.payment,
            q: next.q.trim() || undefined,
            status: next.status === "all" ? undefined : next.status,
            method: PAYMENT_METHODS.find((m) => m === next.method),
            date: next.date.preset === "all" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, payment: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <StudentPaymentsPage
      state={toState(search)}
      selectedId={search.payment ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
