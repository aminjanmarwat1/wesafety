import { useCallback, useEffect, useState } from "react";

/**
 * Per-browser preferences for Admin quick actions: favorites and recent use. A UI convenience
 * only, kept in localStorage (no business data).
 */
export interface QuickActionPrefs {
  favorites: string[];
  /** Most recent first. */
  recent: { id: string; usedAt: string }[];
}

const MAX_RECENT = 4;

/** Which browser key to use and the favourites a first visit starts with (no fake history). */
export interface QuickActionPrefsOptions {
  storageKey?: string;
  defaultFavorites?: readonly string[];
}

const ADMIN_DEFAULTS = {
  storageKey: "tst.admin.quickActions",
  defaultFavorites: ["create-enrollment"],
};

function seed(defaultFavorites: readonly string[]): QuickActionPrefs {
  return { favorites: [...defaultFavorites], recent: [] };
}

function read(key: string, defaultFavorites: readonly string[]): QuickActionPrefs {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return seed(defaultFavorites);
    const parsed = JSON.parse(raw) as Partial<QuickActionPrefs>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return seed(defaultFavorites);
  }
}

function write(key: string, prefs: QuickActionPrefs) {
  try {
    window.localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Storage unavailable (private mode, blocked site data) — prefs just won't persist.
  }
}

export function useQuickActionPrefs(options: QuickActionPrefsOptions = {}) {
  const key = options.storageKey ?? ADMIN_DEFAULTS.storageKey;
  const defaults = options.defaultFavorites ?? ADMIN_DEFAULTS.defaultFavorites;
  const [prefs, setPrefs] = useState<QuickActionPrefs>({ favorites: [], recent: [] });

  // Read after mount so server and first client render agree.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- defaults only seed the first visit
  useEffect(() => setPrefs(read(key, defaults)), [key]);

  const update = useCallback(
    (next: (prev: QuickActionPrefs) => QuickActionPrefs) => {
      setPrefs((prev) => {
        const value = next(prev);
        write(key, value);
        return value;
      });
    },
    [key],
  );

  const toggleFavorite = useCallback(
    (id: string) =>
      update((prev) => ({
        ...prev,
        favorites: prev.favorites.includes(id)
          ? prev.favorites.filter((favorite) => favorite !== id)
          : [...prev.favorites, id],
      })),
    [update],
  );

  const markUsed = useCallback(
    (id: string) =>
      update((prev) => ({
        ...prev,
        recent: [
          { id, usedAt: new Date().toISOString() },
          ...prev.recent.filter((entry) => entry.id !== id),
        ].slice(0, MAX_RECENT),
      })),
    [update],
  );

  const clearRecent = useCallback(() => update((prev) => ({ ...prev, recent: [] })), [update]);

  return { prefs, toggleFavorite, markUsed, clearRecent };
}
