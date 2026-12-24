import { createContext } from "react";

/** Which portal the ledger is shown in — decides where references link to. */
export type LedgerPortal = "admin" | "sa";
export const LedgerPortalContext = createContext<LedgerPortal>("admin");
