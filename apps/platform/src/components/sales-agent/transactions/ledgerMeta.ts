import {
  ArrowDownLeft,
  ArrowUpRight,
  Gift,
  SlidersHorizontal,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { WalletTxnStatus, WalletTxnType } from "@/api/sales";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const LEDGER_TYPES: WalletTxnType[] = [
  "commission",
  "payout",
  "refund",
  "adjustment",
  "reward",
];
export const LEDGER_STATUSES: WalletTxnStatus[] = [
  "completed",
  "pending",
  "processing",
  "reversed",
  "rejected",
];

export const LEDGER_TYPE: Record<WalletTxnType, { label: string; icon: LucideIcon }> = {
  commission: { label: "Commission", icon: ArrowDownLeft },
  payout: { label: "Payout", icon: ArrowUpRight },
  refund: { label: "Refund", icon: Undo2 },
  adjustment: { label: "Adjustment", icon: SlidersHorizontal },
  reward: { label: "Reward", icon: Gift },
};

export const LEDGER_STATUS: Record<WalletTxnStatus, { label: string; tone: Tone }> = {
  completed: { label: "Completed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  reversed: { label: "Reversed", tone: "neutral" },
  rejected: { label: "Rejected", tone: "danger" },
};

export const signedPkr = (v: number) =>
  `${v < 0 ? "−" : "+"} PKR ${Math.abs(v).toLocaleString("en-US")}`;

export const timestamp = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
