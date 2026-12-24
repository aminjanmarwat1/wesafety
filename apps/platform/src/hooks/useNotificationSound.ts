import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { NotificationSummary } from "@/api/notifications";
import { createNotificationAudio, type NotificationAudio } from "@/lib/notificationAudio";
import { sessionCacheKey } from "@/lib/portalAuth";
import { notificationSummaryQuery, useNotificationPreferences } from "./useNotifications";

/** What this tab has already seen for one signed-in session. */
export interface SoundState {
  session: string;
  /** Polls that finished before this time may belong to an earlier session or opt-in. */
  since: number;
  ready: boolean;
  /** Server time of the newest stored notification seen so far (null: none yet). */
  baseline: number | null;
}

export interface SoundInput {
  session: string;
  enabled: boolean;
  now: number;
  error: boolean;
  dataUpdatedAt: number;
  data: Pick<NotificationSummary, "newestAt" | "newestUnreadAt"> | undefined;
}

const time = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : null;
};

/**
 * The first fresh poll after opt-in or a session change sets the baseline and never plays, so
 * existing rows stay silent. Later polls play once when an unread notification is newer than
 * anything seen; marking an old row unread or restoring it does not. Errors keep the baseline.
 */
export function nextSoundState(
  state: SoundState | null,
  input: SoundInput,
): { state: SoundState | null; play: boolean } {
  if (!input.enabled) return { state: null, play: false };
  const current =
    state && state.session === input.session
      ? state
      : { session: input.session, since: input.now, ready: false, baseline: null };
  if (input.error || !input.data || input.dataUpdatedAt < current.since)
    return { state: current, play: false };
  const newest = time(input.data.newestAt);
  if (!current.ready) return { state: { ...current, ready: true, baseline: newest }, play: false };
  const unread = time(input.data.newestUnreadAt);
  const play = unread !== null && (current.baseline === null || unread > current.baseline);
  const baseline =
    newest === null ? current.baseline : Math.max(current.baseline ?? newest, newest);
  return { state: { ...current, baseline }, play };
}

/** Staff shells: one short tone per poll that brings a new unread notification, when opted in. */
export function useNotificationSound() {
  const prefs = useNotificationPreferences<{ sound?: boolean }>();
  const enabled = prefs.data?.preferences.sound === true;
  // Same cache entry as the staff bells; this observer adds no polling unless sound is on.
  const summary = useQuery({ ...notificationSummaryQuery(6), enabled });
  const audio = useRef<NotificationAudio | null>(null);
  const state = useRef<SoundState | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const engine = createNotificationAudio(window);
    if (!engine) return;
    audio.current = engine;
    const unlock = () => engine.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      engine.close();
      audio.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const next = nextSoundState(state.current, {
      session: sessionCacheKey(),
      enabled,
      now: Date.now(),
      error: summary.isError,
      dataUpdatedAt: summary.dataUpdatedAt,
      data: summary.data,
    });
    state.current = next.state;
    if (next.play) audio.current?.play();
  }, [enabled, summary.isError, summary.dataUpdatedAt, summary.data]);
}
