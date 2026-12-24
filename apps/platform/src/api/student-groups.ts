/** Student groups (/api/student-groups). Students are linked to groups, never copied. */

import { http } from "./client";

export type ApiGroupColor = "blue" | "emerald" | "amber" | "violet" | "rose" | "cyan";

export interface ApiStudentGroup {
  id: string;
  name: string;
  description: string;
  color: ApiGroupColor;
  intake: string | null;
  status: "active" | "archived";
  memberCount: number;
  /** Distinct courses the group's members are enrolled in. */
  coursesCount: number;
  createdAt: string;
}

export interface StudentGroupList {
  items: ApiStudentGroup[];
  stats: { total: number; active: number; studentsInGroups: number; unassigned: number };
}

export interface StudentGroupDetail {
  group: ApiStudentGroup;
  members: {
    id: string;
    name: string;
    email: string;
    phone: string;
    status: string;
    addedAt: string;
  }[];
  courses: { id: string; title: string; shortTitle: string; students: number }[];
  activity: { id: string; text: string; at: string }[];
}

export interface StudentGroupPayload {
  name: string;
  description?: string;
  color?: ApiGroupColor;
  intake?: string | null;
}

const path = (id: string) => `/api/student-groups/${encodeURIComponent(id)}`;

export const studentGroupsApi = {
  list: (q = "") => http.get<StudentGroupList>("/api/student-groups", q ? { q } : undefined),

  get: (id: string) => http.get<StudentGroupDetail>(path(id)),

  create: (body: StudentGroupPayload) => http.post<ApiStudentGroup>("/api/student-groups", body),

  update: (id: string, body: StudentGroupPayload) => http.put<ApiStudentGroup>(path(id), body),

  /** Archives the group; its students stay, without this group. */
  archive: (id: string) => http.delete<{ id: string; archived: true }>(path(id)),

  /** `exclusive` moves the students out of their other groups first. */
  addMembers: (id: string, studentIds: string[], exclusive = false) =>
    http.post<StudentGroupDetail>(`${path(id)}/members`, { studentIds, exclusive }),

  removeMember: (id: string, studentId: string) =>
    http.delete<StudentGroupDetail>(`${path(id)}/members/${encodeURIComponent(studentId)}`),
};
