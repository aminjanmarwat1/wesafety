import { useCallback, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mail,
  PlugZap,
  RotateCcw,
  Send,
  Server,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import {
  NotAvailable,
  NumberInput,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "@/components/admin/settings/SettingsBits";
import { useSettingsForm } from "@/components/admin/settings/useSettingsForm";
import { errorMessage } from "@/api/client";
import type {
  MailDeliveryFilter,
  MailDeliveryStatus,
  MailEncryption,
  MailNotificationMode,
  MailSettings,
  MailSettingsInput,
} from "@/api/mail";
import { useMailActions, useMailDeliveries, useMailSettings } from "@/hooks/useMail";
import { cn } from "@/lib/utils";

/**
 * Super Admin → Settings → Mail. Configuration (saved on the server, password encrypted and never
 * shown again), connection and test-email checks, the on / off switch and the delivery log.
 * Configuration being valid, the connection test passing, and the server accepting a message are
 * shown separately — none of them proves an email reached an inbox.
 */

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const toInput = (s: MailSettings): MailSettingsInput => ({
  host: s.host,
  port: s.port ?? 587,
  encryption: s.encryption,
  auth: s.auth,
  username: s.username,
  password: "",
  fromEmail: s.fromEmail,
  fromName: s.fromName,
  replyTo: s.replyTo,
  notificationMode: s.notificationMode,
  enabled: s.enabled,
});

function Pill({ tone, children }: { tone: "ok" | "warn" | "off" | "bad"; children: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tone === "ok" && "bg-success-soft text-success",
        tone === "warn" && "bg-warning-soft text-warning",
        tone === "bad" && "bg-destructive/10 text-destructive",
        tone === "off" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function StatusCard({
  s,
  onToggle,
  busy,
}: {
  s: MailSettings;
  onToggle: () => void;
  busy: boolean;
}) {
  const test = s.lastTest;
  return (
    <SettingsCard
      id="mail-status"
      icon={<Mail className="size-4" />}
      title="Email Delivery"
      description="In-app notifications always work; email is an extra channel."
      action={
        s.configured ? (
          <Button
            size="sm"
            variant={s.enabled ? "outline" : "default"}
            onClick={onToggle}
            disabled={busy}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {s.enabled ? "Turn email off" : "Turn email on"}
          </Button>
        ) : undefined
      }
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Status</dt>
          <dd className="mt-1">
            {s.status === "enabled" ? (
              <Pill tone="ok">On — emails are sent</Pill>
            ) : s.status === "disabled" ? (
              <Pill tone="off">Off — configured, not sending</Pill>
            ) : (
              <Pill tone="warn">Not configured</Pill>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Configuration</dt>
          <dd className="mt-1">
            {s.configured ? <Pill tone="ok">Complete</Pill> : <Pill tone="warn">Incomplete</Pill>}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last connection test</dt>
          <dd className="mt-1" id="mail-last-test">
            {test ? (
              test.ok ? (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <CheckCircle2 className="size-4" /> Passed · {when(test.at)}
                </span>
              ) : (
                <span className="inline-flex items-start gap-1.5 text-destructive">
                  <XCircle className="mt-0.5 size-4 shrink-0" /> Failed · {when(test.at)}
                </span>
              )
            ) : (
              <span className="text-muted-foreground">Not tested with these settings</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last email accepted by the server</dt>
          <dd className="mt-1">{when(s.lastSuccessAt)}</dd>
        </div>
        {s.lastError ? (
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Last error</dt>
            <dd className="mt-1 text-destructive" id="mail-last-error">
              {s.lastError}
            </dd>
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted-foreground">Queue</dt>
          <dd className="mt-1 text-muted-foreground">
            {s.outbox ? (
              <>
                {s.outbox.sent24h} accepted in the last 24 h · {s.outbox.pending} waiting ·{" "}
                {s.outbox.failed} failed · {s.outbox.review} require delivery review
              </>
            ) : (
              <span role="alert">Queue statistics unavailable. Reload to try again.</span>
            )}
          </dd>
        </div>
      </dl>
      <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
        “Accepted” means the mail server took the message; it can still end up in spam or bounce
        later. Links in emails open {s.frontendUrl || "the address set on the server"}.
      </p>
    </SettingsCard>
  );
}

function ConfigForm({ s }: { s: MailSettings }) {
  const actions = useMailActions();
  const onDirtyChange = useCallback(() => {}, []);
  const f = useSettingsForm<MailSettingsInput>({
    saved: toInput(s),
    idPrefix: "mail",
    onSave: actions.save,
    successMessage: "Mail settings saved.",
    onDirtyChange,
  });
  const d = f.draft;
  const text = (
    key: keyof MailSettingsInput,
    label: string,
    description: string,
    opts: { type?: string; placeholder?: string } = {},
  ) => (
    <SettingRow id={`mail-${key}`} label={label} description={description} error={f.errors[key]}>
      <Input
        id={`mail-${key}`}
        type={opts.type ?? "text"}
        value={String(d[key] ?? "")}
        placeholder={opts.placeholder}
        autoComplete="off"
        onChange={(e) => f.set(key, e.target.value as never)}
        aria-invalid={Boolean(f.errors[key])}
        aria-describedby={f.errors[key] ? `mail-${key}-error` : undefined}
        className={cn("h-10", f.errors[key] && "border-destructive")}
      />
    </SettingRow>
  );
  return (
    <SettingsCard
      id="mail-config"
      icon={<Server className="size-4" />}
      title="SMTP Configuration"
      description="Your mail provider's SMTP details. Certificates are always verified."
    >
      <SettingRow
        id="mail-transport"
        label="Transport"
        description="How the platform hands emails over."
      >
        <p className="flex h-10 items-center rounded-md border border-input bg-muted/40 px-3 text-sm">
          SMTP
        </p>
      </SettingRow>
      {text(
        "host",
        "SMTP host",
        "e.g. smtp.office365.com or smtp.gmail.com — no “smtp://”, no port.",
        { placeholder: "smtp.example.com" },
      )}
      <SettingRow
        id="mail-port"
        label="Port"
        description="Usually 587 with STARTTLS, or 465 with SSL/TLS."
        error={f.errors["port"]}
      >
        <NumberInput
          id="mail-port"
          value={d.port}
          onChange={(v) => f.set("port", v)}
          error={f.errors["port"]}
        />
      </SettingRow>
      <SettingRow
        id="mail-encryption"
        label="Encryption"
        description="Use what your provider documents. “None” only works with a relay on this server."
        error={f.errors["encryption"]}
      >
        <SelectControl<MailEncryption>
          id="mail-encryption"
          value={d.encryption}
          options={[
            { value: "starttls", label: "STARTTLS (port 587)" },
            { value: "ssl", label: "SSL/TLS (port 465)" },
            { value: "none", label: "None — localhost relay only" },
          ]}
          onChange={(v) => f.set("encryption", v)}
          error={f.errors["encryption"]}
        />
      </SettingRow>
      <ToggleRow
        id="mail-auth"
        label="SMTP authentication"
        description="The server needs a username and password (almost all providers do)."
        checked={d.auth}
        onChange={(v) => f.set("auth", v)}
      />
      {d.auth ? (
        <>
          {text("username", "SMTP username", "Often the full mailbox address.", {
            placeholder: "no-reply@example.com",
          })}
          <SettingRow
            id="mail-password"
            label="SMTP password"
            description={
              !s.keyReady
                ? "The server has no MAIL_ENCRYPTION_KEY yet, so a password can't be stored."
                : s.passwordSet
                  ? s.passwordReadable === false
                    ? "A password is stored but the server key changed — enter it again."
                    : "Stored encrypted. Leave empty to keep it; it is never shown again."
                  : "Stored encrypted on the server and never shown again."
            }
            error={f.errors["password"]}
          >
            <Input
              id="mail-password"
              type="password"
              value={d.password}
              autoComplete="new-password"
              placeholder={
                s.passwordSet
                  ? `${s.passwordMasked ?? "••••••••"} (stored)`
                  : "Password or app password"
              }
              onChange={(e) => f.set("password", e.target.value)}
              aria-invalid={Boolean(f.errors["password"])}
              aria-describedby={f.errors["password"] ? "mail-password-error" : undefined}
              className={cn("h-10", f.errors["password"] && "border-destructive")}
            />
          </SettingRow>
        </>
      ) : null}
      {text(
        "fromEmail",
        "From email address",
        "Every email is sent from this address — use one your provider allows.",
        { type: "email", placeholder: "no-reply@example.com" },
      )}
      {text("fromName", "From display name", "The sender name people see.", {
        placeholder: "TST Partner",
      })}
      {text("replyTo", "Reply-to email", "Where replies go (optional).", {
        type: "email",
        placeholder: "support@example.com",
      })}
      <SettingRow
        id="mail-notificationMode"
        label="Notification emails"
        description="Security emails (password reset, password changed) and account emails are always sent while email is on."
        error={f.errors["notificationMode"]}
      >
        <SelectControl<MailNotificationMode>
          id="mail-notificationMode"
          value={d.notificationMode}
          options={[
            { value: "preferences", label: "Follow each person's email settings" },
            { value: "security_only", label: "Security & account emails only" },
          ]}
          onChange={(v) => f.set("notificationMode", v)}
        />
      </SettingRow>
      <ToggleRow
        id="mail-enabled"
        label="Email delivery"
        description="When off, nothing is emailed (in-app notifications continue) and “Forgot password” isn't offered."
        checked={d.enabled}
        onChange={(v) => f.set("enabled", v)}
      />
      {f.errors["enabled"] ? (
        <p
          id="mail-enabled-error"
          role="alert"
          className="px-5 pb-3 text-xs font-medium text-destructive"
        >
          {f.errors["enabled"]}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {f.dirty ? (
            <span className="font-medium text-foreground">You have unsaved changes.</span>
          ) : s.updatedAt ? (
            `Saved ${when(s.updatedAt)}${s.updatedBy ? ` · by ${s.updatedBy}` : ""}`
          ) : (
            "Not saved yet."
          )}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!f.dirty || f.busy}
            onClick={f.cancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!f.dirty || f.busy}
            onClick={() => void f.save()}
          >
            {f.busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save configuration
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}

function TestsCard({ s }: { s: MailSettings }) {
  const actions = useMailActions();
  const [busy, setBusy] = useState<"connect" | "send" | null>(null);
  const [to, setTo] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string; kind: string } | null>(null);
  async function run(kind: "connect" | "send") {
    setBusy(kind);
    setResult(null);
    try {
      const r =
        kind === "connect" ? await actions.testConnection() : await actions.sendTest(to.trim());
      setResult({ ok: r.ok, message: r.message, kind });
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e, "The test couldn't run."), kind });
    } finally {
      setBusy(null);
    }
  }
  return (
    <SettingsCard
      id="mail-tests"
      icon={<PlugZap className="size-4" />}
      title="Check the Setup"
      description="Tests use the saved configuration — save your changes first."
    >
      <SettingRow
        id="mail-test-connection"
        label="Test SMTP connection"
        description="Connects and signs in, without sending anything."
      >
        <Button
          id="mail-test-connection"
          variant="outline"
          className="h-10 w-full"
          disabled={!s.configured || busy !== null}
          onClick={() => void run("connect")}
        >
          {busy === "connect" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <PlugZap className="size-4" />
          )}
          Test connection
        </Button>
      </SettingRow>
      <SettingRow
        id="mail-test-to"
        label="Send test email"
        description="Sends one message to the address you enter (up to 10 an hour). Works before email is switched on."
      >
        <div className="flex gap-2">
          <Input
            id="mail-test-to"
            type="email"
            value={to}
            placeholder="you@example.com"
            onChange={(e) => setTo(e.target.value)}
            className="h-10"
          />
          <Button
            id="mail-send-test"
            className="h-10 shrink-0"
            disabled={!s.configured || busy !== null || !to.trim()}
            onClick={() => void run("send")}
          >
            {busy === "send" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            Send
          </Button>
        </div>
      </SettingRow>
      {result ? (
        <div
          role="status"
          id="mail-test-result"
          className={cn(
            "mx-5 mb-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
            result.ok
              ? "border-success/30 bg-success-soft text-success"
              : "border-destructive/30 bg-destructive/5 text-destructive",
          )}
        >
          {result.ok ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{result.message}</span>
        </div>
      ) : null}
      {!s.configured ? (
        <p className="px-5 pb-4 text-xs text-muted-foreground">
          Save a complete configuration to run the tests.
        </p>
      ) : null}
    </SettingsCard>
  );
}

const STATUS_LABEL: Record<MailDeliveryStatus, string> = {
  pending: "Waiting",
  sending: "Sending",
  sent: "Accepted",
  failed: "Failed",
  skipped: "Skipped",
};

function DeliveryLog() {
  const [status, setStatus] = useState<MailDeliveryFilter>("all");
  const [page, setPage] = useState(1);
  const q = useMailDeliveries(status, page);
  const actions = useMailActions();
  const [retrying, setRetrying] = useState<string | null>(null);
  return (
    <SettingsCard
      id="mail-log"
      icon={<Mail className="size-4" />}
      title="Delivery Log"
      description="Queued and attempted emails. Addresses are partly hidden. Payloads are retained temporarily under the server retention policy; contents and reset links are never displayed here."
      flush={false}
      action={
        <div className="w-40">
          <SelectControl<MailDeliveryFilter>
            id="mail-log-status"
            ariaLabel="Filter by status"
            value={status}
            options={[
              { value: "all", label: "All" },
              { value: "sent", label: "Accepted" },
              { value: "pending", label: "Waiting" },
              { value: "failed", label: "Failed" },
              { value: "review", label: "Needs delivery review" },
              { value: "sending", label: "Sending" },
              { value: "skipped", label: "Skipped" },
            ]}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          />
        </div>
      }
    >
      {q.isError ? (
        <ErrorState title="We couldn't load the delivery log" onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="m-5 h-32" />
      ) : q.data.items.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">No emails yet.</p>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {q.data.items.map((m) => (
              <li
                key={m.id}
                className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{m.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {m.recipient} · {m.category} · {when(m.sentAt ?? m.createdAt)}
                    {m.attempts > 1 ? ` · ${m.attempts} attempts` : ""}
                  </p>
                  {m.error ? <p className="text-xs text-destructive">{m.error}</p> : null}
                  {m.errorCategory === "delivery_unknown" ? (
                    <div className="text-xs text-muted-foreground">
                      <p>Delivery unconfirmed. Review relay logs before creating a new message.</p>
                      <p className="break-all">Outbox reference: {m.id}</p>
                      {m.messageId ? (
                        <p className="break-all">SMTP Message-ID: {m.messageId}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Pill tone={m.status === "sent" ? "ok" : m.status === "failed" ? "bad" : "off"}>
                    {m.errorCategory === "delivery_unknown"
                      ? "Needs delivery review"
                      : STATUS_LABEL[m.status]}
                  </Pill>
                  {m.canRetry ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={retrying !== null}
                      onClick={async () => {
                        setRetrying(m.id);
                        try {
                          await actions.retry(m.id);
                          toast.success("Queued for another attempt when the mail worker runs.");
                        } catch (e) {
                          toast.error(errorMessage(e, "Couldn't retry."));
                        } finally {
                          setRetrying(null);
                        }
                      }}
                    >
                      <RotateCcw className="size-3.5" />
                      Retry
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          {q.data.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-muted-foreground">
              <span>
                Page {q.data.page} of {q.data.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= q.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </SettingsCard>
  );
}

export function MailSettingsPanel() {
  const q = useMailSettings();
  const actions = useMailActions();
  const [toggling, setToggling] = useState(false);
  if (q.isError)
    return (
      <div className="rounded-xl border border-border bg-card py-10">
        <ErrorState title="We couldn't load the mail settings" onRetry={() => void q.refetch()} />
      </div>
    );
  if (!q.data) return <Skeleton className="h-96 rounded-xl" />;
  const s = q.data;
  async function toggle() {
    setToggling(true);
    try {
      await actions.save({ ...toInput(s), enabled: !s.enabled });
      toast.success(s.enabled ? "Email delivery is off." : "Email delivery is on.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't change email delivery.");
    } finally {
      setToggling(false);
    }
  }
  return (
    <div className="space-y-6">
      <StatusCard s={s} onToggle={() => void toggle()} busy={toggling} />
      {!s.keyReady ? (
        <NotAvailable>
          The server has no MAIL_ENCRYPTION_KEY, so an SMTP password can't be stored. Whoever runs
          the server adds it to api/.env (see the deployment guide).
        </NotAvailable>
      ) : null}
      <ConfigForm s={s} />
      <TestsCard s={s} />
      <DeliveryLog />
    </div>
  );
}
