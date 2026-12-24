import { createFileRoute } from "@tanstack/react-router";
import { WalletDetailPage } from "@/components/admin/wallets/WalletDetailPage";

export const Route = createFileRoute("/admin/_shell/wallets/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} · Wallet — TST Partner Admin` }] }),
  component: WalletRoute,
});

function WalletRoute() {
  const { id } = Route.useParams();
  return <WalletDetailPage id={id} />;
}
