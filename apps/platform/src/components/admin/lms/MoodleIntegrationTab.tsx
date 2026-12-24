import { useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Info,
  KeyRound,
  Loader2,
  MinusCircle,
  Plug,
  ShieldAlert,
  ShieldOff,
  Trash2,
  User,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type {
  MoodleAccount,
  MoodleCapability,
  MoodleCheck,
  MoodleConnectionStatus,
  MoodleIntegration,
  MoodleTestResponse,
  MoodleTokenState,
} from "@/api/moodle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useMoodleActions, useMoodleIntegration } from "@/hooks/useMoodle";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { formatDateTime } from "../orders/orderMeta";
import { SettingRow, SettingsCard, ToggleRow } from "../settings/SettingsBits";
import { MoodleReportingCard } from "./MoodleReportingCard";

/**
 * Moodle integration (Stages L1–L2) — Super Admin only. Connection to the TST LMS (Moodle web services), write-only
 * tokens, and one switch per capability. Every switch starts off; a capability can be switched on only after its
 * OWN test passed and while the server allows LMS traffic. Tokens are never shown or kept in the page.
 * L2: the named checks of each test, the token's state, the Moodle service account it belongs to, the version's
 * support status, the functions in the token's service, and clear messages for authentication and permission
 * failures.
 */

const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso) : "—");

const STATUS: Record<
  MoodleConnectionStatus,
  { tone: "success" | "warning" | "danger" | "neutral"; label: string }
> = {
  connected: { tone: "success", label: "Connected" },
  auth_failed: { tone: "danger", label: "Authentication failed" },
  failed: { tone: "danger", label: "Last test failed" },
  not_tested: { tone: "warning", label: "Set up · not tested" },
  token_unreadable: { tone: "danger", label: "Token can't be decrypted" },
  not_configured: { tone: "neutral", label: "Not set up" },
};

function TestLine({ test }: { test: MoodleIntegration["connection"]["lastTest"] }) {
  if (!test) return <span>Not tested yet.</span>;
  return (
    <span className="inline-flex items-start gap-1.5">
      {test.ok ? (
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
      ) : (
        <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
      )}
      <span>
        Last test {when(test.at)} — {test.message}
      </span>
    </span>
  );
}

const TOKEN_STATE: Record<
  MoodleTokenState,
  { tone: "success" | "warning" | "danger" | "neutral"; label: string }
> = {
  none: { tone: "neutral", label: "No token" },
  unreadable: { tone: "danger", label: "Can't be decrypted" },
  untested: { tone: "warning", label: "Stored · not tested" },
  valid: { tone: "success", label: "Accepted by Moodle" },
  invalid: { tone: "danger", label: "Not recognised (invalid or revoked)" },
  refused: { tone: "danger", label: "Refused (expired or restricted)" },
  account_blocked: { tone: "danger", label: "Service account blocked" },
  unverified: { tone: "warning", label: "Not verified (Moodle unreachable)" },
};

const CHECK_ICON: Record<MoodleCheck["status"], ReactNode> = {
  pass: <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-label="passed" />,
  warn: <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning-foreground" aria-label="warning" />,
  fail: <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-label="failed" />,
  skip: <MinusCircle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="not checked" />,
  info: <Info className="mt-0.5 size-3.5 shrink-0 text-info" aria-label="note" />,
};

function CheckList({ checks, label }: { checks: MoodleCheck[]; label: string }) {
  if (!checks.length) return null;
  return (
    <ul aria-label={label} className="space-y-1.5 text-xs">
      {checks.map((c) => (
        <li key={`${c.scope}-${c.id}`} data-check={c.id} data-status={c.status} className="flex items-start gap-1.5">
          {CHECK_ICON[c.status]}
          <span>
            <span className="font-medium text-foreground">{c.label}</span>
            <span className="text-muted-foreground"> — {c.message}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function AccountLine({ account }: { account: MoodleAccount | null }) {
  if (!account) return <span className="text-muted-foreground">not known yet (run a test)</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <User className="size-3.5 text-muted-foreground" />
      <span className="font-medium">{account.username}</span>
      {account.userId !== null ? <span className="text-muted-foreground">(Moodle user id {account.userId})</span> : null}
      {account.isSiteAdmin ? <ToneBadge tone="danger" label="Site administrator — use a dedicated service account" /> : null}
    </span>
  );
}

/** A clear message for failed authentication or insufficient permissions. */
function ProblemCallout({ title, message }: { title: string; message: string | null }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive-soft/60 px-3 py-2 text-xs">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div>
        <p className="font-semibold text-destructive">{title}</p>
        {message ? <p className="text-foreground">{message}</p> : null}
      </div>
    </div>
  );
}

const AUTH_CHECKS = new Set(["token", "account", "identity"]);

function report(r: MoodleTestResponse) {
  if (r.ok) toast.success(r.message);
  else toast.error(r.message);
}

function ConnectionCard({ m }: { m: MoodleIntegration }) {
  const { saveConnection, test } = useMoodleActions();
  const c = m.connection;
  const [baseUrl, setBaseUrl] = useState(c.baseUrl ?? "");
  const [token, setToken] = useState("");
  const [expectedVersion, setExpectedVersion] = useState(c.expectedVersion ?? "");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const status = STATUS[c.status];

  async function save(removeToken = false) {
    setBusy(removeToken ? "remove" : "save");
    setErrors({});
    try {
      await saveConnection({
        baseUrl,
        expectedVersion,
        ...(token && !removeToken ? { token } : {}),
        ...(removeToken ? { removeToken: true } : {}),
      });
      toast.success(removeToken ? "Moodle token removed." : "Moodle connection saved.");
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.errors).length) setErrors(e.errors);
      toast.error(errorMessage(e, "Couldn't save the Moodle connection."));
    } finally {
      // The token is sent once and never kept in the page.
      setToken("");
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("test");
    try {
      report(await test());
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't test the Moodle connection."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsCard
      id="moodle-connection"
      icon={<Plug className="size-4" />}
      title="Moodle connection"
      description="The TST LMS (Moodle web services). Only TST's server talks to Moodle; the browser never sees a token."
    >
      <div className="flex flex-wrap items-center gap-2 px-5 py-4 text-sm">
        <ToneBadge tone={status.tone} label={status.label} />
        <span className="text-muted-foreground">
          Last successful connection: {when(c.lastSuccessAt)}
          {c.siteRelease ? ` · Moodle ${c.siteRelease}` : ""}
          {c.functionsAvailable ? ` · ${c.functionsAvailable} functions allowed for this token` : ""}
        </span>
      </div>
      <div className="space-y-3 border-t border-border px-5 py-4 text-sm" aria-label="Verification">
        {c.status === "auth_failed" || (c.status === "failed" && c.failedCheck && AUTH_CHECKS.has(c.failedCheck)) ? (
          <ProblemCallout title="Authentication failed" message={c.lastTest?.message ?? null} />
        ) : c.status === "failed" ? (
          <ProblemCallout title="Connection test failed" message={c.lastTest?.message ?? null} />
        ) : null}
        <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-[11rem_1fr]">
          <dt className="font-medium">Token status</dt>
          <dd>
            <ToneBadge tone={TOKEN_STATE[c.tokenState].tone} label={TOKEN_STATE[c.tokenState].label} />
            {c.hasToken ? <span className="ml-2 text-muted-foreground">{c.maskedToken}</span> : null}
          </dd>
          <dt className="font-medium">Service account</dt>
          <dd>
            <AccountLine account={c.account} />
          </dd>
          <dt className="font-medium">Moodle version</dt>
          <dd className="text-muted-foreground">
            {c.siteRelease ? `${c.siteRelease} — ${c.versionSupport?.message ?? ""}` : "not known yet"}
          </dd>
          <dt className="font-medium">Site</dt>
          <dd className="text-muted-foreground">
            {c.siteName || c.siteUrlReported ? `${c.siteName ?? ""}${c.siteUrlReported ? ` (${c.siteUrlReported})` : ""}` : "not known yet"}
          </dd>
          <dt className="font-medium">Available functions</dt>
          <dd className="text-muted-foreground">
            {c.functions.length ? (
              <details>
                <summary className="cursor-pointer">
                  {c.functions.length} in this token's external service
                </summary>
                <ul className="mt-1 columns-1 font-mono text-[11px] sm:columns-2">
                  {c.functions.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </details>
            ) : (
              "not known yet"
            )}
          </dd>
        </dl>
        <CheckList checks={c.checks} label="Connection checks" />
      </div>
      <SettingRow id="moodle-baseUrl" label="Moodle site address" error={errors["baseUrl"]}>
        <Input
          id="moodle-baseUrl"
          className="h-10"
          value={baseUrl}
          placeholder="https://tst.edu.vn"
          onChange={(e) => setBaseUrl(e.target.value)}
        />
      </SettingRow>
      <SettingRow
        id="moodle-token"
        label="Web-service token"
        error={errors["token"]}
        description={
          c.hasToken
            ? `Stored (encrypted): ${c.maskedToken}. Leave blank to keep it.${c.tokenReadable === false ? " It can't be decrypted with the current server key — enter it again." : ""}`
            : "Stored encrypted on the server and never shown again."
        }
      >
        <Input
          id="moodle-token"
          className="h-10"
          type="password"
          autoComplete="off"
          value={token}
          placeholder={c.hasToken ? "••••••••" : "Paste the Moodle token"}
          onChange={(e) => setToken(e.target.value)}
        />
      </SettingRow>
      <SettingRow
        id="moodle-expectedVersion"
        label="Moodle version"
        error={errors["expectedVersion"]}
        description={
          c.siteRelease
            ? `The site reported Moodle ${c.siteRelease}${c.versionMatches === false ? " — this does not match the version entered here." : c.versionMatches ? " — matches." : "."}`
            : "The version the TST LMS administrator confirmed (e.g. 5.0). The connection test reports the real one."
        }
      >
        <Input
          id="moodle-expectedVersion"
          className="h-10"
          value={expectedVersion}
          placeholder="5.0"
          onChange={(e) => setExpectedVersion(e.target.value)}
        />
      </SettingRow>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          <TestLine test={c.lastTest} />
        </p>
        <div className="flex flex-wrap gap-2">
          {c.hasToken ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void save(true)}
              disabled={busy !== null}
            >
              {busy === "remove" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Remove token
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void runTest()}
            disabled={busy !== null || c.status === "not_configured" || !m.integrationAllowed}
            title={
              m.integrationAllowed ? undefined : "LMS traffic is not allowed on this server."
            }
          >
            {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
            Test connection
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={busy !== null}>
            {busy === "save" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <KeyRound className="size-4" />
            )}
            Save
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}

function CapabilityRow({ cap, allowed }: { cap: MoodleCapability; allowed: boolean }) {
  const { saveCapability, testCapability } = useMoodleActions();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState<"toggle" | "token" | "remove" | "test" | null>(null);
  const locked = !cap.enabled && !cap.canEnable;

  async function toggle(next: boolean) {
    setBusy("toggle");
    setError(undefined);
    try {
      await saveCapability(cap.key, { enabled: next });
      toast.success(next ? `${cap.label} switched on.` : `${cap.label} switched off.`);
    } catch (e) {
      if (e instanceof ApiError && e.errors["enabled"]) setError(e.errors["enabled"]);
      toast.error(errorMessage(e, "Couldn't change the capability."));
    } finally {
      setBusy(null);
    }
  }

  async function saveToken(remove = false) {
    setBusy(remove ? "remove" : "token");
    setError(undefined);
    try {
      await saveCapability(cap.key, remove ? { removeToken: true } : { token });
      toast.success(remove ? "Capability token removed." : "Capability token saved. Test it before switching on.");
    } catch (e) {
      if (e instanceof ApiError && e.errors["token"]) setError(e.errors["token"]);
      toast.error(errorMessage(e, "Couldn't save the token."));
    } finally {
      setToken("");
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("test");
    try {
      report(await testCapability(cap.key));
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't test the capability."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="border-t border-border first:border-t-0">
      <ToggleRow
        id={`moodle-cap-${cap.key}`}
        label={cap.label}
        description={cap.description}
        checked={cap.enabled}
        onChange={(v) => void toggle(v)}
        disabled={busy !== null || locked}
        {...(locked && cap.cannotEnableReason ? { lockedNote: cap.cannotEnableReason } : {})}
      />
      <div className="space-y-2 px-5 pb-4 text-xs text-muted-foreground">
        {cap.testable ? (
          <>
            <p aria-live="polite">
              <TestLine test={cap.lastTest} />
            </p>
            {cap.lastTest && !cap.lastTest.ok && cap.problem ? (
              <ProblemCallout
                title={
                  cap.problem === "connection"
                    ? "Connection or authentication failed"
                    : cap.problem === "too_privileged"
                      ? "Token has more access than this capability needs"
                      : cap.problem === "probe_failed"
                        ? "Permission check failed"
                        : "Insufficient permissions"
                }
                message={cap.lastTest.message}
              />
            ) : null}
            {!cap.lastTest && cap.missingFunctions.length ? (
              <p className="text-destructive">
                Missing from the connection token's service: {cap.missingFunctions.join(", ")}.
              </p>
            ) : null}
            <CheckList
              label={`${cap.label} checks`}
              checks={cap.checks.filter((k) => k.scope === "capability" || k.status === "fail" || k.status === "warn")}
            />
            {cap.hasOwnToken ? (
              <p className="flex flex-wrap items-center gap-2">
                Own token:
                {cap.tokenState ? (
                  <ToneBadge tone={TOKEN_STATE[cap.tokenState].tone} label={TOKEN_STATE[cap.tokenState].label} />
                ) : null}
                <AccountLine account={cap.account} />
              </p>
            ) : null}
            {cap.probe && !cap.checks.length ? (
              <p>
                Its test also runs a read-only permission check ({cap.probe.function}). {cap.probe.limits}
              </p>
            ) : null}
            {cap.enabled && !cap.inUse ? (
              <p>Switched on {when(cap.enabledAt)}. Nothing in the platform uses it yet (later stage).</p>
            ) : null}
            {cap.enabled && cap.inUse ? (
              <p>
                Switched on {when(cap.enabledAt)}.{" "}
                {cap.key === "course_enrolment"
                  ? "Used read-only by LMS → Moodle courses (catalogue, course mapping checks, enrolment inspection). Sending enrolments is blocked until an atomic TST LMS enrol function is verified (decision D7), and needs the server's enrolment execution switch (off by default)."
                  : cap.key === "progress_tracking"
                    ? "Used by Analytics → Moodle Progress (read-only learner progress, manual sync), with its own read-only token."
                    : "Used by Analytics → Moodle LMS (read-only totals, manual “Sync Now”)."}
              </p>
            ) : null}
            <p>
              Token:{" "}
              {cap.hasOwnToken
                ? `own token ${cap.maskedToken}${cap.ownTokenReadable === false ? " (can't be decrypted — enter it again)" : ""}`
                : cap.ownTokenRequired
                  ? "none — this capability needs its own read-only token (no enrolment or account function); it never uses the connection token"
                  : "uses the connection token"}
              . Needs: {cap.requiredFunctions.join(", ")}.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={`${cap.label} token`}
                className="h-8 max-w-xs"
                type="password"
                autoComplete="off"
                value={token}
                placeholder={
                  cap.hasOwnToken
                    ? "Replace own token"
                    : cap.ownTokenRequired
                      ? "Own read-only token (required)"
                      : "Own token (optional)"
                }
                onChange={(e) => setToken(e.target.value)}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null || token === ""}
                onClick={() => void saveToken()}
              >
                {busy === "token" ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
                Save token
              </Button>
              {cap.hasOwnToken ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void saveToken(true)}
                >
                  {busy === "remove" ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                  Remove
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null || !allowed}
                onClick={() => void runTest()}
              >
                {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
                Test
              </Button>
            </div>
          </>
        ) : (
          <p className="inline-flex items-start gap-1.5">
            <ShieldOff className="mt-0.5 size-3.5 shrink-0" />
            {cap.blockedReason}
          </p>
        )}
        {error ? <p className="font-medium text-destructive">{error}</p> : null}
      </div>
    </div>
  );
}

function ActivityCard({ m }: { m: MoodleIntegration }) {
  return (
    <SettingsCard
      id="moodle-activity"
      icon={<Activity className="size-4" />}
      title="Sync status and errors"
      description={`Sync log kept ${m.retention.syncLogDays} days, health checks ${m.retention.healthDays} days. Full history in the Sync log tab.`}
    >
      <div className="space-y-3 px-5 py-4 text-sm">
        <p>
          <span className="font-medium">Last sync: </span>
          {m.lastSync ? (
            <span className="text-muted-foreground">
              {when(m.lastSync.at)} · {m.lastSync.capability} · {m.lastSync.operation} ·{" "}
              {m.lastSync.status} — {m.lastSync.message}
            </span>
          ) : (
            <span className="text-muted-foreground">nothing yet.</span>
          )}
        </p>
        <p>
          <span className="font-medium">Errors: </span>
          <span className="text-muted-foreground">
            {m.errors.last24h} in the last 24 hours · {m.errors.last7d} in the last 7 days
          </span>
        </p>
        {m.errors.recent.length ? (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {m.errors.recent.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                {when(e.at)} · {e.capability} · {e.operation}
                {e.errorcode ? ` · ${e.errorcode}` : ""} — {e.message}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </SettingsCard>
  );
}

export function MoodleIntegrationTab() {
  const q = useMoodleIntegration();
  if (q.error) return <ErrorState title="We couldn't load the Moodle integration" onRetry={q.refetch} />;
  const m = q.data;
  if (!m) return <Skeleton className="h-96 rounded-xl" />;
  return (
    <div className="space-y-5">
      {!m.integrationAllowed ? (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft/60 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
          LMS traffic is not allowed on this server (LMS_INTEGRATION_ALLOWED is off). Nothing is
          sent to Moodle — not even a connection test — and no capability can be switched on.
          Settings and tokens can still be stored.
        </p>
      ) : null}
      {!m.encryptionReady ? (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft/60 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
          The server has no LMS_ENCRYPTION_KEY yet, so a Moodle token can't be stored. Ask whoever
          runs the server to set it.
        </p>
      ) : null}
      <ConnectionCard key={m.connection.updatedAt ?? "new"} m={m} />
      <SettingsCard
        id="moodle-capabilities"
        icon={<KeyRound className="size-4" />}
        title="Capabilities"
        description="Each one is switched on separately, only after its own test passes (the general connection test never switches anything on). All start off."
      >
        {m.capabilities.map((cap) => (
          <CapabilityRow key={cap.key} cap={cap} allowed={m.integrationAllowed} />
        ))}
      </SettingsCard>
      <MoodleReportingCard />
      <ActivityCard m={m} />
    </div>
  );
}
