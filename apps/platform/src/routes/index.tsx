import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/login" });
  },
  head: () => ({
    meta: [
      { title: "TST Partner — Affiliate & Commission Platform" },
      {
        name: "description",
        content:
          "TST Partner is the course partner, affiliate, referral, loyalty and sales commission platform for TST.",
      },
      { property: "og:title", content: "TST Partner — Affiliate & Commission Platform" },
      {
        property: "og:description",
        content: "Track partners, commissions, wallets, payouts and loyalty rewards in one place.",
      },
    ],
  }),
  component: () => null,
});
