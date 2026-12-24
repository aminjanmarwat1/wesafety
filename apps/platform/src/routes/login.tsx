import { createFileRoute } from "@tanstack/react-router";
import { CommonLogin } from "@/components/auth/common/CommonLogin";

/** The shared sign-in for Admin / Manager, Affiliate, Sales Agent and Learner accounts. */
export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign In — TST Partner Platform" },
      {
        name: "description",
        content:
          "Sign in to your TST Partner account — learners, partners, sales agents and admins.",
      },
      { property: "og:title", content: "Sign In — TST Partner Platform" },
      { property: "og:description", content: "One sign-in for every TST workspace." },
    ],
  }),
  component: CommonLogin,
});
