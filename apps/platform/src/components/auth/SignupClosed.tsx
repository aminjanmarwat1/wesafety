import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Shown instead of a public sign-up form while a Super Admin has switched it off
 * (Settings → Registration). Existing accounts sign in as usual.
 */
export function SignupClosed({ title, message }: { title: string; message: string }) {
  return (
    <div className="w-full max-w-md text-center" role="status">
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">
        <Lock className="size-6" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      <Button asChild size="lg" className="mt-6 h-11 w-full">
        <Link to="/login">Back to sign in</Link>
      </Button>
    </div>
  );
}
