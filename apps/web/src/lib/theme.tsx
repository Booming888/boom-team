"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useI18n } from "./i18n";

export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "boomteam_theme";

interface ThemeContextValue {
  theme: AppTheme;
  isDark: boolean;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyDomTheme(next: AppTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (next === "dark") {
    root.classList.add("dark");
    root.dataset.theme = "dark";
  } else {
    root.classList.remove("dark");
    root.dataset.theme = "light";
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "dark" || saved === "light") {
        setThemeState(saved);
        applyDomTheme(saved);
        return;
      }
      applyDomTheme("light");
    } catch {
      applyDomTheme("light");
    }
  }, []);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    applyDomTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AppTheme = prev === "dark" ? "light" : "dark";
      applyDomTheme(next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === "dark",
        setTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: "light",
      isDark: false,
      setTheme: () => undefined,
      toggleTheme: () => undefined,
    };
  }
  return ctx;
}

/**
 * Compact glass-transparent Light / Dark mode toggle pill.
 */
export function ThemeToggle({ darkSurface = false }: { darkSurface?: boolean }) {
  const { isDark, toggleTheme } = useTheme();
  const { tx } = useI18n();

  const label = isDark
    ? tx("Light Mode", "切换亮色模式", "切換淺色模式")
    : tx("Dark Mode", "切换暗黑模式", "切換深色模式");

  // `darkSurface` is kept for API compatibility; the adaptive tokens now handle both themes.
  void darkSurface;
  const surfaceCls = "bg-fill hover:bg-fill-2 text-label";

  return (
    <button
      type="button"
      data-testid="theme-toggle-btn"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={`inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-control transition-colors duration-fast ease-apple shrink-0 ${surfaceCls}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-accent [stroke-width:1.75]" />
      ) : (
        <Moon className="w-4 h-4 text-label-2 [stroke-width:1.75]" />
      )}
    </button>
  );
}

/**
 * Setup & Settings Dual Light/Dark Card Picker.
 */
export function SetupThemeSelector() {
  const { theme, setTheme } = useTheme();
  const { tx } = useI18n();

  const opts: Array<{ id: AppTheme; label: string; icon: typeof Sun }> = [
    { id: "light", label: tx("Light Mode", "亮色模式", "淺色模式"), icon: Sun },
    { id: "dark", label: tx("Dark Mode", "暗黑模式", "深色模式"), icon: Moon },
  ];

  return (
    <div
      data-testid="setup-theme-selector"
      className="inline-flex items-center gap-2"
      role="radiogroup"
      aria-label={tx("Language & Appearance", "外观模式", "外觀模式")}
    >
      {opts.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`setup-theme-${opt.id}`}
            onClick={() => setTheme(opt.id)}
            className={`min-h-[42px] px-3.5 py-2 rounded-control text-xs font-semibold inline-flex items-center gap-2 transition-all duration-fast ease-apple ${
              active
                ? "btn-primary"
                : "bg-fill text-label hover:bg-fill-2"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
