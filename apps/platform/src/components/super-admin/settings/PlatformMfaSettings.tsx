import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { mfaApi } from "@/api/mfa";
import { platformSettingsApi, type EditablePlatformSettings } from "@/api/settings";
import { ApiError, errorMessage } from "@/api/client";
import { sessionCacheKey } from "@/lib/portalAuth";
import { SettingsCard, SettingRow, ToggleRow } from "@/components/admin/settings/SettingsBits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function PlatformMfaSettings({ ed }: { ed: EditablePlatformSettings }) {
  const [required, setRequired] = useState(ed.values.mfa.requiredForStaff);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const client = useQueryClient();
  const factor = useQuery({
    queryKey: ["mfa", sessionCacheKey()],
    queryFn: mfaApi.state,
    retry: false,
  });
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await platformSettingsApi.save(
        "mfa",
        { requiredForStaff: required },
        { password, code },
      );
      client.setQueryData(["account", "platform"], saved);
      await client.invalidateQueries({ queryKey: ["mfa"] });
      setNotice("Staff two-factor policy saved.");
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.firstField
          ? failure.firstField[1]
          : errorMessage(failure, "We couldn't save the staff policy. Try again."),
      );
    } finally {
      setPassword("");
      setCode("");
      setBusy(false);
    }
  };
  return (
    <SettingsCard
      id="sa-staff-mfa"
      icon={<ShieldCheck className="size-4" />}
      title="Staff two-factor authentication"
      description="A verified Super Admin controls this policy. Unenrolled staff can only change their password, enroll an authenticator or sign out. Learners and affiliates keep their own optional setup."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="space-y-4"
      >
        <ToggleRow
          id="sa-enforceMfa"
          label="Mandatory 2FA for staff accounts"
          checked={required}
          disabled={busy}
          onChange={setRequired}
        />
        {factor.isError && (
          <p role="alert" className="text-sm text-destructive">
            We couldn't check your authenticator.{" "}
            <Button type="button" variant="link" onClick={() => void factor.refetch()}>
              Try again
            </Button>
          </p>
        )}
        {factor.data && !factor.data.enabled && (
          <p className="text-sm text-muted-foreground">
            Set up your own authenticator in Security before changing this policy.
          </p>
        )}
        {factor.data && !factor.data.available && (
          <p className="text-sm text-muted-foreground">
            Authenticator encryption is unavailable. An enrolled Super Admin can use an unused
            recovery code to remove this policy.
          </p>
        )}
        <SettingRow id="sa-mfa-password" label="Current password">
          <Input
            id="sa-mfa-password"
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        </SettingRow>
        <SettingRow id="sa-mfa-code" label="Authenticator or unused recovery code">
          <Input
            id="sa-mfa-code"
            autoComplete="one-time-code"
            value={code}
            disabled={busy}
            onChange={(event) => setCode(event.target.value)}
          />
        </SettingRow>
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
        <Button
          type="submit"
          disabled={
            busy ||
            !password ||
            !code ||
            !factor.data?.enabled ||
            (required && !factor.data.available)
          }
        >
          {busy ? "Saving…" : "Save staff policy"}
        </Button>
      </form>
    </SettingsCard>
  );
}
