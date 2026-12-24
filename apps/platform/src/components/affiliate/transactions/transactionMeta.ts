import { formatCurrency } from "@/lib/format";

/** +PKR 2,730 / −PKR 40,000 */
export const signedAmount = (amount: number) =>
  `${amount > 0 ? "+" : "−"}${formatCurrency(Math.abs(amount))}`;
