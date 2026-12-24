/** The ledger types an affiliate can filter by. */
export type WalletTab =
  | "all"
  | "commission_available"
  | "commission_reversal"
  | "commission_reinstatement"
  | "manual_adjustment"
  | "payout"
  | "payout_reversal";

export interface WalletQuery {
  type: WalletTab;
  page: number;
  pageSize: number;
}

export const WALLET_TABS: { value: WalletTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "commission_available", label: "Commission" },
  { value: "commission_reversal", label: "Reversal" },
  { value: "commission_reinstatement", label: "Reinstated" },
  { value: "manual_adjustment", label: "Adjustment" },
  { value: "payout", label: "Payout" },
  { value: "payout_reversal", label: "Payout reversal" },
];
