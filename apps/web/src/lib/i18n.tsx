"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export type AppLang = "en" | "zh-CN" | "zh-TW";

const LANG_KEY = "boomteam_lang";

interface LanguageContextValue {
  lang: AppLang;
  setLang: (l: AppLang) => void;
  tx: (en: string, zhCN: string, zhTW: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLang>("en");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved === "en" || saved === "zh-CN" || saved === "zh-TW") {
        setLangState(saved);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const tx = useCallback(
    (en: string, zhCN: string, zhTW: string) => {
      if (lang === "zh-CN") return zhCN;
      if (lang === "zh-TW") return zhTW;
      return en;
    },
    [lang]
  );

  return (
    <LanguageContext.Provider value={{ lang, setLang, tx }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useI18n(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useI18n must be used inside LanguageProvider");
  return ctx;
}

export function LanguageSwitcher({ dark = false }: { dark?: boolean }) {
  const { lang, setLang } = useI18n();
  const opts: Array<{ id: AppLang; label: string; aria: string }> = [
    { id: "en", label: "EN", aria: "Switch language to English" },
    { id: "zh-CN", label: "简中", aria: "切换语言为简体中文" },
    { id: "zh-TW", label: "繁中", aria: "切換語言為繁體中文" },
  ];

  return (
    <div
      className={`inline-flex items-center gap-2 sm:gap-1 rounded-xl p-1 text-[11px] font-bold border ${
        dark
          ? "bg-zinc-900 border-zinc-700 text-zinc-200"
          : "bg-[#FAFAFA] border-[#E4E4E7] text-zinc-700"
      }`}
      role="group"
      aria-label="Language Switcher"
    >
      {opts.map((o) => {
        const active = lang === o.id;
        return (
          <button
            key={o.id}
            type="button"
            data-testid={`lang-${o.id}`}
            aria-label={o.aria}
            aria-pressed={active}
            onClick={() => setLang(o.id)}
            className={`min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-0 px-2.5 sm:px-2 py-1 rounded-lg transition-colors whitespace-nowrap ${
              active
                ? "bg-[#FF6600] text-white"
                : dark
                  ? "hover:text-white"
                  : "hover:text-[#09090B]"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
