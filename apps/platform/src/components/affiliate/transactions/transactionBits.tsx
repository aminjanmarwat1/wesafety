import { Link } from "@tanstack/react-router";

const linkClass =
  "rounded-sm font-mono text-xs text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** A transaction's reference, linked to the commission or payout it belongs to. */
export function RefLink({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  if (value.startsWith("COM-"))
    return (
      <Link to="/affiliate/commissions" search={{ c: value }} className={linkClass}>
        {value}
      </Link>
    );
  if (value.startsWith("PAY-"))
    return (
      <Link to="/affiliate/payouts" search={{ p: value }} className={linkClass}>
        {value}
      </Link>
    );
  return <span className="font-mono text-xs">{value}</span>;
}
