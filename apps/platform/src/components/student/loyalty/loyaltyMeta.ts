/** Page-level tabs of Loyalty & Rewards. */
export const LOYALTY_VIEWS = ["overview", "rewards", "activity"] as const;
export type LoyaltyView = (typeof LOYALTY_VIEWS)[number];
