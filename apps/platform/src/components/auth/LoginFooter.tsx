import { usePlatformNames } from "@/hooks/useAccountSettings";

export function LoginFooter() {
  const { organizationName } = usePlatformNames();
  return (
    <div className="mt-10 flex flex-col items-center gap-2 text-center text-xs text-muted-foreground">
      <p>
        © {new Date().getFullYear()} {organizationName}
      </p>
    </div>
  );
}
