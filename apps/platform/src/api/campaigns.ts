import { http } from "./client";
export interface CampaignInput {
  name: string;
  description: string;
  status: "draft" | "active" | "paused" | "ended";
  linkCodes: string[];
}
export interface Campaign extends Omit<CampaignInput, "linkCodes"> {
  id: string;
  links: { code: string; name: string; status: string }[];
  stats: {
    clicks: number;
    referrals: number;
    conversions: number;
    orders: number;
    revenue: number;
    commission: number;
  };
  updatedAt: string;
}
export interface CampaignList {
  items: Campaign[];
  page: number;
  total: number;
  totalPages: number;
  range: { from: string; to: string };
  canEdit: boolean;
}
export const campaignsApi = {
  list: (search: string, page: number, from: string, to: string) =>
    http.get<CampaignList>("/api/campaigns", { search, page, date_from: from, date_to: to }),
  create: (body: CampaignInput) => http.post<Campaign>("/api/campaigns", body),
  update: (id: string, body: CampaignInput) =>
    http.put<Campaign>(`/api/campaigns/${encodeURIComponent(id)}`, body),
};
