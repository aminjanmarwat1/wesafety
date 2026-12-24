import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import type { PayoutMethod, PayoutStatus } from "@/api/payouts";
import { PAYOUT_STATUSES, type PayoutsQuery } from "@/components/affiliate/payouts/payoutMeta";
import { PayoutsPage } from "@/components/affiliate/payouts/PayoutsPage";
import type { RawSearch } from "@/lib/adminSearch";

interface PayoutsSearch {
  status?: PayoutStatus | undefined;
  method?: PayoutMethod | undefined;
  from?: string | undefined;
  to?: string | undefined;
  min?: string | undefined;
  max?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Payout open in the drawer. */
  p?: string | undefined;
}

const METHODS: PayoutMethod[] = ["bank_transfer", "jazzcash", "easypaisa"];
const day = (v: unknown) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
const amount = (v: unknown) =>
  (typeof v === "string" || typeof v === "number") && /^\d{1,10}(\.\d{0,2})?$/.test(String(v))
    ? String(v)
    : undefined;

export const Route = createFileRoute("/affiliate/_shell/payouts")({
  head: () => ({
    meta: [
      { title: "Payouts — TST Affiliate Partner Portal" },
      { name: "description", content: "Request payouts and follow them until they're paid." },
    ],
  }),
  validateSearch: (search: RawSearch): PayoutsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const p = search["p"];
    return {
      status: PAYOUT_STATUSES.find((s) => s === search["status"]),
      method: METHODS.find((m) => m === search["method"]),
      from: day(search["from"]),
      to: day(search["to"]),
      min: amount(search["min"]),
      max: amount(search["max"]),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      p: typeof p === "string" && /^PAY-\d+$/.test(p) ? p : undefined,
    };
  },
  component: PayoutsRoute,
});

function toState(s: PayoutsSearch): PayoutsQuery {
  return {
    status: s.status ?? "all",
    method: s.method ?? "all",
    from: s.from ?? "",
    to: s.to ?? "",
    min: s.min ?? "",
    max: s.max ?? "",
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function PayoutsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<PayoutsQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          return {
            p: prev.p,
            status: next.status === "all" ? undefined : next.status,
            method: next.method === "all" ? undefined : next.method,
            from: day(next.from),
            to: day(next.to),
            min: amount(next.min),
            max: amount(next.max),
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
      void navigate({ search: (prev) => ({ ...prev, p: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <PayoutsPage
      state={toState(search)}
      selectedId={search.p ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
