import { useCallback } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { NotificationLink } from "./notificationMeta";

/** Opens the page a notification is about. */
export function useNotificationLink() {
  const navigate = useNavigate();
  return useCallback(
    (link: NotificationLink) => {
      switch (link.page) {
        case "lead":
          return void navigate({
            to: "/sales-agent/leads",
            search: { lead: link.id, date: "all" },
          });
        case "customer":
          return void navigate({ to: "/sales-agent/customers/$id", params: { id: link.id } });
        case "order":
          return void navigate({
            to: "/sales-agent/orders",
            search: { order: link.id, date: "all" },
          });
        case "commissions":
          return void navigate({ to: "/sales-agent/commissions", search: { status: link.status } });
        case "payout":
          return void navigate({ to: "/sales-agent/payouts", search: { payout: link.id } });
        case "targets":
          return void navigate({ to: "/sales-agent/targets" });
        case "wallet":
          return void navigate({ to: "/sales-agent/wallet" });
        case "enrollments":
          return void navigate({ to: "/sales-agent/enrollments" });
        case "url":
          return void navigate({ href: link.url });
      }
    },
    [navigate],
  );
}
