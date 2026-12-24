import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { WalletPage } from "@/components/affiliate/wallet/WalletPage";
import {
  WALLET_TABS,
  type WalletQuery,
  type WalletTab,
} from "@/components/affiliate/wallet/walletTabs";
import type { RawSearch } from "@/lib/adminSearch";

interface WalletSearch {
  type?: Exclude<WalletTab, "all"> | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
}

const TYPES = WALLET_TABS.map((t) => t.value).filter(
  (t): t is Exclude<WalletTab, "all"> => t !== "all",
);

export const Route = createFileRoute("/affiliate/_shell/wallet")({
  head: () => ({
    meta: [
      { title: "Wallet — TST Affiliate Partner Portal" },
      {
        name: "description",
        content: "Your available balance, pending commissions and wallet transactions.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): WalletSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    return {
      type: TYPES.find((t) => t === search["type"]),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
    };
  },
  component: WalletRoute,
});

function WalletRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const state: WalletQuery = { type: s.type ?? "all", page: s.page ?? 1, pageSize: s.size ?? 20 };
  const onChange = useCallback(
    (patch: Partial<WalletQuery>) =>
      void navigate({
        search: (prev) => {
          const next: WalletQuery = {
            type: prev.type ?? "all",
            page: prev.page ?? 1,
            pageSize: prev.size ?? 20,
            ...patch,
          };
          const page = "page" in patch ? next.page : 1;
          return {
            type: next.type === "all" ? undefined : next.type,
            page: page > 1 ? page : undefined,
            size: next.pageSize === 50 || next.pageSize === 100 ? next.pageSize : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  return <WalletPage state={state} onChange={onChange} />;
}
