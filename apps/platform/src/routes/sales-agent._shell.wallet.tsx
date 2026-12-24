import { createFileRoute } from "@tanstack/react-router";
import { WalletPage } from "@/components/sales-agent/wallet/WalletPage";

export const Route = createFileRoute("/sales-agent/_shell/wallet")({
  head: () => ({
    meta: [
      { title: "Wallet — TST Sales Agent Portal" },
      { name: "description", content: "Your commission balance, rewards and payouts." },
    ],
  }),
  component: WalletPage,
});
