import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notificationsApi } from "@/api/notifications";
import {
  toStudentNotification,
  type NotificationTab,
} from "@/components/student/notifications/notificationMeta";
import {
  useNotificationList,
  useNotificationPreferences,
  useSaveNotificationPreferences,
} from "./useNotifications";
import { ApiError } from "@/api/client";
import { learnerApi, type ProfileEditable } from "@/api/learner";
import { referralsApi } from "@/api/referrals";
import { transactionsApi } from "@/api/transactions";
import type {
  StudentLearningPrefs,
  StudentNotificationPrefs,
  StudentPreferences,
  StudentSettings,
  StudentSettingsSection,
} from "@/components/student/settings/settingsMeta";
import { useAccountPreferences, useSavePreferences } from "./useAccountSettings";

function view<T>(q: {
  data: T | undefined;
  error: unknown;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  // A course that isn't the learner's (or doesn't exist) is a 404 — "not found", not an outage.
  const notFound = q.error instanceof ApiError && q.error.status === 404;
  return {
    data: q.data,
    loading: q.isPending && !notFound,
    error: q.isError && !notFound,
    errorCode: q.error instanceof ApiError ? q.error.code : null,
    notFound,
    fetching: q.isFetching,
    refetch: () => void q.refetch(),
  };
}

/** Learner portal reads (the server works out everything from the signed-in learner). */
export function useStudentDashboard() {
  return view(useQuery({ queryKey: ["student", "dashboard"], queryFn: learnerApi.dashboard }));
}

export function useStudentCourses() {
  return view(useQuery({ queryKey: ["student", "courses"], queryFn: learnerApi.courses }));
}

/**
 * Settings: notification preferences (NotificationService) and learning preferences (account
 * preferences) — both stored on the server. Security uses the shared account hooks.
 */
export function useStudentSettings() {
  const prefs = useNotificationPreferences<StudentNotificationPrefs>();
  const account = useAccountPreferences<StudentPreferences>();
  const data = useMemo<StudentSettings | undefined>(
    () =>
      prefs.data && account.data
        ? {
            notifications: prefs.data.preferences,
            learning: account.data.preferences.learning,
            emailDelivery: prefs.data.emailDelivery,
            savedAt: { learning: account.data.savedAt.learning ?? null },
          }
        : undefined,
    [prefs.data, account.data],
  );
  return {
    data,
    loading: prefs.loading || account.loading,
    error: prefs.error || account.error,
    refetch: () => {
      prefs.refetch();
      account.refetch();
    },
  };
}

export function useSettingsActions() {
  const savePrefs = useSaveNotificationPreferences();
  const savePreferences = useSavePreferences<StudentPreferences>();
  return {
    updateSettings: async <K extends StudentSettingsSection>(
      section: K,
      value: StudentSettings[K],
    ) => {
      if (section === "notifications") await savePrefs(value as StudentNotificationPrefs);
      else await savePreferences("learning", value as StudentLearningPrefs);
    },
  };
}
export function useStudentProfile() {
  return view(useQuery({ queryKey: ["student", "profile"], queryFn: learnerApi.profile }));
}

/** Contact details and photo — saved on the server (name, e-mail and student number stay with TST). */
export function useProfileActions() {
  const refresh = useRefreshStudent();
  const update = useMutation({
    mutationFn: (patch: ProfileEditable) => learnerApi.updateProfile(patch),
    onSuccess: refresh,
  });
  const photo = useMutation({
    mutationFn: async (dataUrl: string | null) => (await learnerApi.setPhoto(dataUrl)).photo,
    onSuccess: refresh,
  });
  return { update, photo };
}

/** The learner's own activity from the audit trail (learner-safe wording). */
export function useStudentActivity(page = 1, pageSize = 20) {
  return view(
    useQuery({
      queryKey: ["student", "activity", page, pageSize],
      queryFn: () => learnerApi.activity(page, pageSize),
    }),
  );
}

/** The learner's own notifications (real): the newest 50 of a tab, plus per-tab counts. */
export function useStudentNotifications(tab: NotificationTab = "all") {
  const q = useNotificationList({ tab, pageSize: 50 });
  const data = useMemo(() => q.data?.items.map(toStudentNotification), [q.data]);
  return {
    data,
    counts: q.data?.counts,
    unreadCount: q.data?.unreadCount ?? 0,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
  };
}

export function useNotificationActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"], refetchType: "all" });
  const markRead = useMutation({
    mutationFn: async (ids: string[] | "all") =>
      ids === "all"
        ? (await notificationsApi.markAllRead({})).changed
        : (await notificationsApi.setReadMany(ids, true)).changed,
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => notificationsApi.remove([id]),
    onSettled: refresh,
  });
  const restore = useMutation({
    mutationFn: (id: string) => notificationsApi.restore([id]),
    onSettled: refresh,
  });
  return { markRead, remove, restore };
}

/** How the learner joined: the affiliate partner they were referred by, if any (their own only). */
export function useStudentReferral() {
  return view(useQuery({ queryKey: ["student", "referral"], queryFn: referralsApi.mine }));
}

/**
 * The learner's payments and refunds — the Transactions API in its learner scope (own payments
 * only; commissions, wallets and payouts are never part of it). One page of up to 100, newest first.
 */
/** Largest page the transactions API serves, and how many pages the learner history may span. */
const PAYMENTS_PAGE_SIZE = 100;
const PAYMENTS_MAX_PAGES = 50;

/**
 * The learner's whole payment and refund history (own records only — scoped by the server), read
 * page by page so the summary and filters cover every record, not just the newest 100. Beyond
 * PAYMENTS_MAX_PAGES × 100 records the result stops and `total > items.length` tells the page.
 */
export function useStudentPayments() {
  return view(
    useQuery({
      queryKey: ["student", "payments"],
      queryFn: async () => {
        const page = (n: number) =>
          transactionsApi.list({
            search: "",
            view: "course",
            type: "all",
            status: "all",
            role: "all",
            userId: "all",
            direction: "all",
            date: { preset: "all" },
            sort: "date",
            dir: "desc",
            page: n,
            pageSize: PAYMENTS_PAGE_SIZE,
          });
        const first = await page(1);
        const items = [...first.items];
        for (let n = 2; n <= Math.min(first.totalPages, PAYMENTS_MAX_PAGES); n++) {
          items.push(...(await page(n)).items);
        }
        return { ...first, items };
      },
    }),
  );
}

export function useStudentOrders() {
  return view(useQuery({ queryKey: ["student", "orders"], queryFn: learnerApi.orders }));
}

export function useStudentCertificates() {
  return view(
    useQuery({ queryKey: ["student", "certificates"], queryFn: learnerApi.certificates }),
  );
}

export function useStudentEnrollments() {
  return view(useQuery({ queryKey: ["student", "enrollments"], queryFn: learnerApi.enrollments }));
}

export function useCoursePlayer(courseId: string) {
  return view(
    useQuery({
      queryKey: ["student", "player", courseId],
      queryFn: () => learnerApi.player(courseId),
      retry: false,
    }),
  );
}

/** Changes elsewhere feed the dashboard and My Courses too, so every learner query refreshes. */
function useRefreshStudent() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["student"], refetchType: "all" });
}

/**
 * Start Course: asks the server for the external LMS link (only when the learner's LMS access is
 * ready) and opens it in a new tab. The LMS URL never comes from the browser.
 */
export function useLaunchCourse(courseId: string) {
  return useMutation({
    mutationFn: async () => {
      // Open the tab first (in the click) so pop-up blockers allow it, then point it at the LMS.
      const tab = typeof window === "undefined" ? null : window.open("", "_blank");
      try {
        const { url } = await learnerApi.launch(courseId);
        if (tab) {
          tab.opener = null;
          tab.location.href = url;
        } else window.location.assign(url);
        return url;
      } catch (e) {
        tab?.close();
        throw e;
      }
    },
  });
}
