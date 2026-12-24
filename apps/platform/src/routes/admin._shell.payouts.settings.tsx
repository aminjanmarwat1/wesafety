import { createFileRoute } from "@tanstack/react-router";
import { PayoutSettingsPage } from "@/components/admin/payouts/PayoutSettingsPage";

export const Route = createFileRoute("/admin/_shell/payouts/settings")({
  head: () => ({ meta: [{ title: "Payout settings — TST Partner Admin" }] }),
  component: PayoutSettingsPage,
});
