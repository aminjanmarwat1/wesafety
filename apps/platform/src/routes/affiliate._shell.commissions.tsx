import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CommissionsPage,
  type CommissionsQuery,
} from "@/components/affiliate/commissions/CommissionsPage";
import type { CommissionTab } from "@/components/affiliate/commissions/commissionMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface CommissionsSearch {
  status?: Exclude<CommissionTab, "all"> | undefined;
  q?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Commission open in the drawer. */
  c?: string | undefined;
}

const STATUSES: Exclude<CommissionTab, "all">[] = ["pending", "available", "paid", "reversed"];
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined);

export const Route = createFileRoute("/affiliate/_shell/commissions")({
  head: () => ({
    meta: [
      { title: "Commissions — TST Affiliate Partner Portal" },
      { name: "description", content: "Your pending, available, paid and reversed commissions." },
    ],
  }),
  validateSearch: (search: RawSearch): CommissionsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const c = str(search["c"]);
    return {
      status: STATUSES.find((s) => s === search["status"]),
      q: str(search["q"]),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      c: c && /^COM-\d+$/.test(c) ? c : undefined,
    };
  },
  component: CommissionsRoute,
});

function toState(s: CommissionsSearch): CommissionsQuery {
  return { status: s.status ?? "all", q: s.q ?? "", page: s.page ?? 1, pageSize: s.size ?? 20 };
}

function CommissionsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<CommissionsQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          return {
            c: prev.c,
            status: next.status === "all" ? undefined : next.status,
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
      void navigate({ search: (prev) => ({ ...prev, c: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <CommissionsPage
      state={toState(search)}
      selectedId={search.c ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
