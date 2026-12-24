import { createContext } from "react";

export type Portal = "admin" | "sa";

/** Which portal the reports render in, so record links point at that portal's pages. */
export const ReportPortal = createContext<Portal>("admin");
