import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { mfaApi, type MfaEnrollment } from "@/api/mfa";
import { errorMessage } from "@/api/client";
import { sessionCacheKey } from "@/lib/portalAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState } from "@/components/common/states";

export function MfaSettings({ onRecoverySaved }: { onRecoverySaved?: () => void } = {}) {
  const query = useQuery({
    queryKey: ["mfa", sessionCacheKey()],
    queryFn: mfaApi.state,
    retry: false,
  });
  const client = useQueryClient();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<MfaEnrollment | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = async (action: "begin" | "confirm" | "cancel" | "disable" | "recovery") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setCodes(null);
    try {
      if (action === "begin") setPending(await mfaApi.begin(password));
      else if (action === "confirm") {
        const result = await mfaApi.confirm(password, code);
        setCodes(result.recoveryCodes);
        setPending(null);
        setNotice("Two-factor authentication enabled. Other sessions were signed out.");
      } else if (action === "cancel") {
        await mfaApi.cancel(password);
        setPending(null);
        setNotice("Pending setup cancelled.");
      } else if (action === "disable") {
        await mfaApi.disable(password, code);
        setPending(null);
        setNotice("Two-factor authentication disabled. Other sessions were signed out.");
      } else {
        const result = await mfaApi.recovery(password, code);
        setCodes(result.recoveryCodes);
        setNotice(
          "Recovery codes replaced. Old codes no longer work, and other sessions were signed out.",
        );
      }
      if (action !== "begin") {
        setPassword("");
        setCode("");
      }
      await client.invalidateQueries({ queryKey: ["mfa"] });
      await client.invalidateQueries({ queryKey: ["account"] });
      await client.invalidateQueries({ queryKey: ["admin-profile"] });
    } catch (failure) {
      setError(errorMessage(failure, "We couldn't update two-factor authentication. Try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-labelledby="mfa-settings-title"
      className="space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <h2 id="mfa-settings-title" className="text-sm font-semibold">
        Two-factor authentication
      </h2>
      {query.isError ? (
        <ErrorState
          title="Two-factor status unavailable"
          description="We couldn't verify the account's authenticator status."
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending ? (
        <LoadingState />
      ) : (
        <>
          <p className="text-sm">
            {query.data.enabled
              ? `Enabled · ${query.data.recoveryRemaining} unused recovery codes`
              : "Not enabled"}
          </p>
          <p className="text-xs text-muted-foreground">
            An authenticator code is required at each new sign-in after setup. Codes last 30
            seconds, with one step of clock tolerance. Each accepted code and recovery code can be
            used once. Setup and security changes sign out your other sessions.
          </p>
          {!query.data.available && (
            <p role="alert" className="text-sm text-destructive">
              Authenticator setup and verification are unavailable on this server. If already
              enabled, an unused recovery code can still sign in or remove the factor.
            </p>
          )}
          {codes && (
            <div className="space-y-3 rounded-lg border border-border p-4">
              <p className="text-sm font-semibold">Save these recovery codes now</p>
              <p className="text-xs text-muted-foreground">
                They are shown once and cannot be retrieved later. Store them securely away from
                this device. Each replaces one authenticator verification and is used once.
              </p>
              <ul
                aria-label="New recovery codes"
                className="grid gap-2 font-mono text-xs sm:grid-cols-2"
              >
                {codes.map((value) => (
                  <li key={value} className="break-all">
                    {value}
                  </li>
                ))}
              </ul>
              <Button
                variant="outline"
                onClick={() => {
                  setCodes(null);
                  onRecoverySaved?.();
                }}
              >
                I saved my recovery codes
              </Button>
            </div>
          )}
          {pending && (
            <div className="space-y-2 rounded-lg border border-border p-4">
              <p className="text-sm font-semibold">Add this account to your authenticator</p>
              <p className="text-xs text-muted-foreground">
                Use manual setup: TST Education, time-based, six digits, 30-second period. Enter the
                secret below, then verify a current code.
              </p>
              <code className="block break-all text-sm" aria-label="Authenticator setup secret">
                {pending.secret}
              </code>
              <p className="text-xs text-muted-foreground">
                Setup expires at{" "}
                {new Date(pending.expiresAt).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })}{" "}
                PKT.
              </p>
            </div>
          )}
          {!pending && !query.data.enabled && query.data.pendingExpiresAt && (
            <p className="text-xs text-muted-foreground">
              An earlier setup is pending. Start again to replace it; the old secret will no longer
              activate enrollment.
            </p>
          )}
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (pending) void run("confirm");
              else if (!query.data.enabled && query.data.available) void run("begin");
            }}
          >
            <fieldset disabled={busy || codes !== null} className="space-y-3">
              <label className="block text-sm">
                Current password
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  disabled={busy}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {(pending || query.data.enabled) && (
                <label className="block text-sm">
                  {pending ? "Authenticator code" : "Authenticator or unused recovery code"}
                  <Input
                    autoComplete="one-time-code"
                    maxLength={64}
                    value={code}
                    disabled={busy}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </label>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              {notice && (
                <p role="status" className="text-sm">
                  {notice}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {pending ? (
                  <>
                    <Button type="submit" disabled={busy || !password || !code}>
                      Verify and enable
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || !password}
                      onClick={() => void run("cancel")}
                    >
                      Cancel setup
                    </Button>
                  </>
                ) : query.data.enabled ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || !password || !code}
                      onClick={() => void run("recovery")}
                    >
                      Replace recovery codes
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || !password || !code || query.data.requiredForStaff}
                      onClick={() => void run("disable")}
                    >
                      Disable two-factor authentication
                    </Button>
                    {query.data.requiredForStaff && (
                      <p className="text-sm text-muted-foreground">
                        Your platform requires staff two-factor authentication. A verified Super
                        Admin must remove that policy before you can remove your factor.
                      </p>
                    )}
                  </>
                ) : (
                  <Button type="submit" disabled={busy || !password || !query.data.available}>
                    Set up authenticator
                  </Button>
                )}
              </div>
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}
