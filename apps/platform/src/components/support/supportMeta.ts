import type { SupportPriority, SupportStatus } from "@/api/help";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

/** Status colours (labels come from the server, which words them for requester vs staff). */
export const STATUS_TONE: Record<SupportStatus, Tone> = {
  open: "info",
  in_progress: "warning",
  waiting: "warning",
  resolved: "success",
};

export const PRIORITY_TONE: Record<SupportPriority, Tone> = {
  low: "neutral",
  normal: "info",
  high: "warning",
  urgent: "danger",
};

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function supportDate(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
