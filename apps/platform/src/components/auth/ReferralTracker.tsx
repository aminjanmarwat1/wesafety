import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { referralsApi } from "@/api/referrals";

const CODE = /^[A-Z0-9][A-Z0-9-]{2,39}$/;
const tracked = new Set<string>();

/**
 * Records a referral click when a page opens with `?ref=CODE`. The server checks the code,
 * sets the HttpOnly visitor cookie and decides attribution — the browser never sends an
 * affiliate id. Repeat visits are de-duplicated on the server; this only avoids sending
 * the same click twice from one page load.
 */
export function ReferralTracker() {
  const href = useRouterState({ select: (s) => s.location.href });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const code = (new URLSearchParams(window.location.search).get("ref") ?? "")
      .trim()
      .toUpperCase();
    if (!CODE.test(code)) return;
    const landing = window.location.pathname + window.location.search;
    const key = `${code}|${landing}`;
    if (tracked.has(key)) return;
    tracked.add(key);
    // Tracking must never get in the way of the page.
    referralsApi.track(code, landing, document.referrer || undefined).catch(() => undefined);
  }, [href]);

  return null;
}
