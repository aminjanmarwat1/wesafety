import { ArrowDownLeft, ArrowUpRight, Gift, SlidersHorizontal, Undo2, Wallet } from "lucide-react";
import type { TransactionType } from "@/lib/affiliatePortal";

export const TXN_ICON: Record<TransactionType, typeof Wallet> = {
  commission: ArrowDownLeft,
  payout: ArrowUpRight,
  reward: Gift,
  adjustment: SlidersHorizontal,
  refund: Undo2,
};
