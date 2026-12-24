import { createFileRoute } from "@tanstack/react-router";
import { ChangePasswordPage } from "@/components/auth/ChangePasswordPage";

/** Change password for any signed-in role; the forced step after an administrator reset. */
export const Route = createFileRoute("/change-password")({
  head: () => ({
    meta: [
      { title: "Change Password — TST Partner Platform" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ChangePasswordPage,
});
