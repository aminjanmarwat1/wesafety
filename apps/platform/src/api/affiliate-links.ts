/**
 * Referral links (/api/affiliate-links). A link is identified by its public code
 * (AFF-7K2M9Q or a custom code). Affiliates see and change only their own links; staff need
 * the affiliate_links.* permissions. A code never changes once created, and links are turned
 * off rather than deleted so shared URLs and history keep working.
 */

import { http } from "./client";
import type { PerformanceSeriesPoint } from "./affiliates";

export type ApiLinkStatus = "active" | "disabled";
export type ApiLinkLanding = "register" | "login";

export interface ApiLinkStats {
  clicks: number;
  uniqueVisitors: number;
  /** Referred learners who registered through the link. */
  referrals: number;
  conversions: number;
  orders: number;
  revenue: number;
  commission: number;
}

export interface ApiAffiliateLink {
  id: string;
  code: string;
  name: string;
  affiliate: { id: string; name: string; code: string };
  course: { id: number; code: string; title: string } | null;
  landing: ApiLinkLanding;
  landingLabel: string;
  /** Relative path with ?ref= — prefix with the app's own origin (see referralUrl). */
  path: string;
  status: ApiLinkStatus;
  /** Used when someone enters the partner code; can't be turned off. */
  isDefault: boolean;
  stats: ApiLinkStats;
  createdAt: string;
  updatedAt: string;
}

export interface LinkList {
  items: ApiAffiliateLink[];
  kpis: {
    total: number;
    active: number;
    disabled: number;
    createdThisMonth: number;
    clicks: number;
    referrals: number;
    conversions: number;
    revenue: number;
    commission: number;
  };
  landings: { value: ApiLinkLanding; label: string; path: string }[];
  courses: { id: number; code: string; title: string }[];
}

export interface LinkDetail {
  link: ApiAffiliateLink;
  range: { from: string; to: string };
  series: (Omit<PerformanceSeriesPoint, "leads" | "signups"> & { referrals: number })[];
}

export interface LinkListParams {
  /** Stats window (business days). */
  date_from?: string | undefined;
  date_to?: string | undefined;
  status?: ApiLinkStatus | undefined;
  search?: string | undefined;
  /** Staff only: AFF-0001 or partner code. */
  affiliate?: string | undefined;
}

export interface LinkInput {
  name: string;
  courseId?: number | null;
  landing?: ApiLinkLanding;
  /** Create only: a custom code (4–24 letters, numbers, dashes). Generated if empty. */
  code?: string;
  /** Staff creating a link for an affiliate. */
  affiliateId?: string;
}

const path = (code: string) => `/api/affiliate-links/${encodeURIComponent(code)}`;
const clean = (params: object) => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query[key] = String(value);
  }
  return query;
};

export const affiliateLinksApi = {
  list: (params: LinkListParams = {}) => http.get<LinkList>("/api/affiliate-links", clean(params)),
  get: (code: string, params: Pick<LinkListParams, "date_from" | "date_to"> = {}) => http.get<LinkDetail>(path(code), clean(params)),
  create: (body: LinkInput) => http.post<ApiAffiliateLink>("/api/affiliate-links", body),
  update: (code: string, body: Omit<LinkInput, "code" | "affiliateId">) => http.put<ApiAffiliateLink>(path(code), body),
  activate: (code: string) => http.post<ApiAffiliateLink>(`${path(code)}/activate`),
  deactivate: (code: string) => http.post<ApiAffiliateLink>(`${path(code)}/deactivate`),
};
