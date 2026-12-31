import { useCallback, useEffect, useState } from "react";

import type { DensityMode, SwipeAction, ThemeMode } from "#/shared/api";

const THEME_STORAGE_KEY = "walnuts-mail-theme";
const DENSITY_STORAGE_KEY = "walnuts-mail-density";
const SWIPE_RIGHT_STORAGE_KEY = "walnuts-mail-swipe-right";
const SWIPE_LEFT_STORAGE_KEY = "walnuts-mail-swipe-left";
const SHORTCUTS_ENABLED_KEY = "walnuts-mail-shortcuts-enabled";

export function readStoredThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // ignore storage errors
  }
  return "system";
}

const LIGHT_THEME_COLOR = "#e9edff";
const DARK_THEME_COLOR = "#070e1b";

export function syncThemeColorMeta(isDark: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.colorScheme = isDark ? "dark" : "light";
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
  }
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  if (mode === "light" || mode === "dark") {
    document.documentElement.dataset.theme = mode;
  } else {
    delete document.documentElement.dataset.theme;
  }
  const isDark =
    mode === "dark" ||
    (mode === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  syncThemeColorMeta(isDark);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function useResolvedDarkMode(mode: ThemeMode): boolean {
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  if (mode === "dark") return true;
  if (mode === "light") return false;
  return systemDark;
}

export function useThemeMode() {
  const [mode, setModeState] = useState<ThemeMode>(readStoredThemeMode);
  const isDark = useResolvedDarkMode(mode);

  useEffect(() => {
    syncThemeColorMeta(isDark);
  }, [isDark]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    applyThemeMode(next);
  }, []);

  return { mode, setMode, isDark };
}

export interface AppearancePrefs {
  density: DensityMode;
  swipeRight: SwipeAction;
  swipeLeft: SwipeAction;
  shortcutsEnabled: boolean;
}

function readStorage<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const match = allowed.find((item) => item === raw);
      if (match) return match;
    }
  } catch {
    // ignore
  }
  return fallback;
}

export function useAppearancePrefs() {
  const [density, setDensityState] = useState<DensityMode>(() =>
    readStorage(DENSITY_STORAGE_KEY, ["comfortable", "compact"] as const, "comfortable"),
  );
  const [swipeRight, setSwipeRightState] = useState<SwipeAction>(() =>
    readStorage(
      SWIPE_RIGHT_STORAGE_KEY,
      ["archive", "trash", "toggleRead", "toggleStar", "none"] as const,
      "archive",
    ),
  );
  const [swipeLeft, setSwipeLeftState] = useState<SwipeAction>(() =>
    readStorage(
      SWIPE_LEFT_STORAGE_KEY,
      ["archive", "trash", "toggleRead", "toggleStar", "none"] as const,
      "trash",
    ),
  );
  const [shortcutsEnabled, setShortcutsEnabledState] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(SHORTCUTS_ENABLED_KEY) !== "false";
    } catch {
      return true;
    }
  });

  const setDensity = useCallback((next: DensityMode) => {
    setDensityState(next);
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, next);
      document.documentElement.dataset.density = next;
    } catch {
      // ignore
    }
  }, []);

  const setSwipeRight = useCallback((next: SwipeAction) => {
    setSwipeRightState(next);
    try {
      window.localStorage.setItem(SWIPE_RIGHT_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setSwipeLeft = useCallback((next: SwipeAction) => {
    setSwipeLeftState(next);
    try {
      window.localStorage.setItem(SWIPE_LEFT_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setShortcutsEnabled = useCallback((next: boolean) => {
    setShortcutsEnabledState(next);
    try {
      window.localStorage.setItem(SHORTCUTS_ENABLED_KEY, String(next));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.density = density;
    }
  }, [density]);

  return {
    density,
    setDensity,
    swipeRight,
    setSwipeRight,
    swipeLeft,
    setSwipeLeft,
    shortcutsEnabled,
    setShortcutsEnabled,
  };
}
