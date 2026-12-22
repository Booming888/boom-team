"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import {
  AppLang,
  LANGUAGE_OPTIONS,
  LOCALE_CATALOG_VERSION,
  LanguageOptionMeta,
  detectBrowserAppLang,
  isSupportedAppLang,
  translateAppString,
} from "./locales/catalog";

export type { AppLang, LanguageOptionMeta };
export { LANGUAGE_OPTIONS, LOCALE_CATALOG_VERSION };

const LANG_KEY = "boomteam_lang";

interface LanguageContextValue {
  lang: AppLang;
  setLang: (l: AppLang) => void;
  localeVersion: string;
  currentLangMeta: LanguageOptionMeta;
  tx: (
    en: string,
    zhCN: string,
    zhTW: string,
    overrides?: Partial<Record<AppLang, string>>
  ) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLang>("en");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (isSupportedAppLang(saved)) {
        setLangState(saved);
        document.documentElement.lang = saved;
      } else {
        const detected = detectBrowserAppLang();
        setLangState(detected);
        document.documentElement.lang = detected;
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const tx = useCallback(
    (
      en: string,
      zhCN: string,
      zhTW: string,
      overrides?: Partial<Record<AppLang, string>>
    ) => translateAppString(lang, en, zhCN, zhTW, overrides),
    [lang]
  );

  const currentLangMeta =
    LANGUAGE_OPTIONS.find((o) => o.id === lang) ?? LANGUAGE_OPTIONS[0];

  return (
    <LanguageContext.Provider
      value={{
        lang,
        setLang,
        localeVersion: LOCALE_CATALOG_VERSION,
        currentLangMeta,
        tx,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useI18n(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useI18n must be used inside LanguageProvider");
  return ctx;
}

/**
 * Compact, single-button glass-transparent dropdown language switcher.
 * Designed for minimal toolbar footprint while providing 1-click access to all 8 global languages.
 */
export function LanguageSwitcher({
  dark = false,
  align = "right",
}: {
  dark?: boolean;
  align?: "left" | "right";
}) {
  const { lang, setLang, currentLangMeta, tx } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // `dark` is kept for API compatibility; the adaptive tokens now handle both themes.
  void dark;
  const triggerTone = "bg-fill hover:bg-fill-2 text-label";

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        data-testid="lang-switcher-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={tx("Select Language", "切换显示语言", "切換顯示語言")}
        title={`${currentLangMeta.nativeName} (${currentLangMeta.englishName})`}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-2.5 py-1 rounded-control text-xs font-semibold transition-colors duration-fast ease-apple select-none ${triggerTone}`}
      >
        <Globe className="w-3.5 h-3.5 text-accent shrink-0 [stroke-width:1.75]" />
        <span className="tracking-tight whitespace-nowrap">
          {currentLangMeta.shortLabel}
        </span>
        <ChevronDown
          className={`w-3 h-3 opacity-70 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={tx("Select Language", "选择语言", "選擇語言")}
          data-testid="lang-switcher-menu"
          className={`absolute top-full mt-1.5 z-50 w-52 rounded-card p-1.5 border glass-popover anim-pop-in ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-black/5 dark:border-white/10 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider opacity-65">
              {tx("Language", "显示语言", "顯示語言")}
            </span>
            <span className="font-mono text-[10px] opacity-55">
              v{LOCALE_CATALOG_VERSION}
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-0.5">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = lang === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-testid={`lang-${opt.id}`}
                  onClick={() => {
                    setLang(opt.id);
                    setOpen(false);
                  }}
                  className={`w-full min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 rounded-control flex items-center justify-between gap-2 text-left text-xs transition-colors duration-fast ease-apple ${
                    active
                      ? "bg-accent-fill text-label-on-accent font-semibold"
                      : "hover:bg-fill-hover font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center justify-center min-w-[30px] px-1 py-0.5 rounded text-[10px] font-mono font-bold ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-black/5 dark:bg-white/10 opacity-80"
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                    <span className="truncate">{opt.nativeName}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated Setup & Settings Language Picker allowing workspace owners/employees
 * to pick their preferred language during initial setup and edit it anytime.
 */
export function SetupLanguageSelector({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, tx } = useI18n();

  return (
    <div
      data-testid="setup-language-selector"
      className="grid grid-cols-2 sm:grid-cols-4 gap-2"
      role="radiogroup"
      aria-label={tx("Select Language", "选择系统语言", "選擇系統語言")}
    >
      {LANGUAGE_OPTIONS.map((opt) => {
        const active = lang === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`setup-lang-${opt.id}`}
            onClick={() => setLang(opt.id)}
            className={`min-h-[44px] ${
              compact ? "px-2.5 py-1.5" : "px-3 py-2"
            } rounded-[10px] border text-left flex items-center justify-between gap-1.5 transition-all ${
              active
                ? "bg-[#FF4D00]/12 border-[#FF4D00] text-[#FF4D00] font-bold shadow-xs"
                : "bg-white/70 dark:bg-[#202020]/70 border-[#EAEAEA] dark:border-[#303030] hover:border-[#FF4D00]/60"
            }`}
          >
            <span className="min-w-0">
              <span className="block text-xs font-bold truncate">{opt.nativeName}</span>
              <span className="block text-[10px] opacity-65 truncate">{opt.englishName}</span>
            </span>
            {active && <Check className="w-3.5 h-3.5 text-[#FF4D00] shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}
