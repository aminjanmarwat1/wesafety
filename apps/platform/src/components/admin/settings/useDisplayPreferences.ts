import { useEffect } from "react";
import type { DisplaySettings } from "@/services/adminSettingsApi";

const TEXT_SIZE: Record<DisplaySettings["textSize"], string> = {
  small: "15px",
  default: "",
  large: "17px",
};

/**
 * Applies the Admin's display preferences to the document while the Admin panel
 * is mounted, and undoes them on the way out (so sign-in pages keep the defaults).
 * Classes go on <html> so dialogs, menus and toasts (portalled to <body>) follow.
 */
export function useDisplayPreferences(display: DisplaySettings | undefined) {
  const theme = display?.theme ?? "light";
  const textSize = display?.textSize ?? "default";
  const reduceMotion = display?.reduceMotion ?? false;

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      root.classList.toggle("dark", theme === "dark" || (theme === "system" && media.matches));
    apply();
    if (theme === "system") media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      root.classList.remove("dark");
    };
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = TEXT_SIZE[textSize];
    return () => {
      root.style.fontSize = "";
    };
  }, [textSize]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("reduce-motion", reduceMotion);
    return () => root.classList.remove("reduce-motion");
  }, [reduceMotion]);
}
