import { useEffect, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { onMaintenance } from "@/api/client";
import { platformSettingsApi } from "@/api/settings";
import { currentRole } from "@/lib/portalAuth";
import { Button } from "@/components/ui/button";

const publicPaths = [
  "/",
  "/login",
  "/admin",
  "/customer",
  "/workspace",
  "/secure-admin-login",
  "/reset-password",
  "/change-password",
  "/student/register",
  "/affiliate/register",
];

export function MaintenanceBoundary({ children }: { children: ReactNode }) {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => onMaintenance(() => setActive(true)), []);
  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      const settings = await platformSettingsApi.public();
      if (!settings.maintenance) window.location.reload();
      else setError("Maintenance is still in progress. Please try again later.");
    } catch {
      setError("We couldn't check the service. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  if (!active || publicPaths.includes(pathname) || currentRole() === "superAdmin") return children;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <section className="max-w-md space-y-4 text-center">
        <h1 className="text-xl font-semibold">TST is undergoing maintenance</h1>
        <p className="text-sm text-muted-foreground">
          Your account remains signed in. Business workflows will be available again after
          maintenance.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-3">
          <Button disabled={busy} onClick={() => void retry()}>
            {busy ? "Checking…" : "Check again"}
          </Button>
          <Button asChild variant="outline">
            <a href="/admin">Administrator recovery</a>
          </Button>
          <Button asChild variant="outline">
            <a href="/login">Sign-in page</a>
          </Button>
        </div>
      </section>
    </main>
  );
}
