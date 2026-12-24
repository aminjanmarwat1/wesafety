/**
 * Commission rules (/api/commission-rules). Custom rules scope by affiliate, course, category
 * and partner type; the most specific active rule wins, then the higher priority. Without a
 * custom rule the affiliate's own rate applies, then the course rate, then the programme
 * default. Rules can't be backdated, and commissions keep the rule they were earned under.
 */

import { http } from "./client";
import type { ApiRateType, ApiRuleSource } from "./commissions";
import type { ApiPartnerType } from "./affiliates";

export type RuleState = "active" | "scheduled" | "expired" | "inactive";

export interface ApiCommissionRule {
  /** RULE-0001 */
  id: string;
  name: string;
  affiliate: { id: string; name: string; code: string } | null;
  course: { id: number; code: string; title: string } | null;
  category: { id: number; name: string } | null;
  partnerType: ApiPartnerType | null;
  /** Human-readable scope, e.g. "Safety First Academy · IOSH Managing Safely". */
  scope: string;
  /** affiliate 8 + course 4 + category 2 + partner type 1. */
  specificity: number;
  rateType: ApiRateType;
  rate: number;
  summary: string;
  priority: number;
  validFrom: string | null;
  validTo: string | null;
  status: "active" | "inactive";
  state: RuleState;
  notes: string;
  usage: { count: number; amount: number };
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RuleList {
  items: ApiCommissionRule[];
  stats: { custom: number; active: number; scheduled: number; inactive: number };
  base: {
    defaultRate: number;
    courses: { id: number; code: string; title: string; rate: number | null }[];
    affiliates: { id: string; name: string; code: string; rate: number; status: string }[];
  };
  options: {
    affiliates: { id: string; name: string; code: string; status: string }[];
    courses: { id: number; code: string; title: string; price: number }[];
    categories: { id: number; name: string }[];
    partnerTypes: { id: ApiPartnerType; label: string }[];
  };
  /** maxFixed null = no cap (Super Admin). */
  limits: { maxPercent: number; maxFixed: number | null; superAdmin: boolean };
  can: { create: boolean; edit: boolean; delete: boolean };
}

export interface RuleInput {
  name: string;
  affiliateId: string | null;
  courseId: number | null;
  categoryId: number | null;
  partnerType: ApiPartnerType | null;
  rateType: ApiRateType;
  rate: number;
  priority: number;
  /** YYYY-MM-DD (business days). */
  validFrom: string;
  validTo: string | null;
  status: "active" | "inactive";
  notes: string;
}

export interface RulePreview {
  base: number;
  day: string;
  winner: PreviewCandidate | null;
  candidates: PreviewCandidate[];
  conflict: { rules: string[]; message: string } | null;
}

export interface PreviewCandidate {
  id: string | null;
  source: ApiRuleSource;
  sourceLabel: string;
  name: string;
  rateType: ApiRateType;
  rate: number;
  summary: string;
  amount: number;
  priority: number;
}

const path = (id: string) => `/api/commission-rules/${encodeURIComponent(id)}`;

export const commissionRulesApi = {
  list: (params: { search?: string; state?: RuleState | "all" } = {}) => {
    const query: Record<string, string> = {};
    if (params.search) query["search"] = params.search;
    if (params.state && params.state !== "all") query["state"] = params.state;
    return http.get<RuleList>("/api/commission-rules", query);
  },
  get: (id: string) => http.get<ApiCommissionRule>(path(id)),
  create: (body: RuleInput) => http.post<ApiCommissionRule>("/api/commission-rules", body),
  update: (id: string, body: Partial<RuleInput>) => http.put<ApiCommissionRule>(path(id), body),
  activate: (id: string) => http.post<ApiCommissionRule>(`${path(id)}/activate`),
  deactivate: (id: string) => http.post<ApiCommissionRule>(`${path(id)}/deactivate`),
  remove: (id: string) => http.delete<null>(path(id)),
  /** Which rule a sale made today would use, and what it would earn. */
  preview: (affiliate: string, course: number, amount?: number) =>
    http.get<RulePreview>("/api/commission-rules/preview", {
      affiliate,
      course: String(course),
      ...(amount ? { amount: String(amount) } : {}),
    }),
};
