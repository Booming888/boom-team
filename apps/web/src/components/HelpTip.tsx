"use client";

import React, { useState } from "react";
import Link from "next/link";
import { HelpCircle, X } from "lucide-react";
import { findGlossaryEntry, getGlossaryText } from "@/lib/glossary";
import { useI18n } from "@/lib/i18n";

export function HelpTip({ entryId, align = "left" }: { entryId: string; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const { lang, tx } = useI18n();
  const entry = findGlossaryEntry(entryId);
  if (!entry) return null;
  const titleText = getGlossaryText(entry.title, lang);
  const summaryText = getGlossaryText(entry.summary, lang);
  const howText = getGlossaryText(entry.howItWorks, lang);

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        data-testid={`helptip-${entryId}`}
        className="w-11 h-11 -m-3 sm:w-7 sm:h-7 sm:m-0 grid place-items-center rounded-full text-zinc-500 hover:text-[#FF6600] hover:bg-[#FFF3EB] transition-colors"
        aria-label={titleText}
        aria-expanded={open}
      >
        <HelpCircle className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 sm:bg-transparent bg-black/25"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />
          <div
            role="dialog"
            aria-label={titleText}
            onClick={(e) => e.stopPropagation()}
            className={`fixed inset-x-4 top-24 sm:inset-x-auto sm:absolute sm:top-8 z-50 sm:w-72 bg-[#09090B] text-white rounded-2xl p-4 shadow-2xl border border-zinc-700 text-left space-y-2.5 ${
              align === "right" ? "sm:right-0" : "sm:left-0"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-bold text-[#FF6600] pt-1">{titleText}</div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={tx("Close glossary explanation", "关闭说明", "關閉說明")}
                className="w-11 h-11 -mr-2 -mt-2 sm:w-7 sm:h-7 sm:m-0 grid place-items-center rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800"
              >
                <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>
            <p className="text-xs sm:text-[11px] text-zinc-200 leading-relaxed">{summaryText}</p>
            <p className="text-xs sm:text-[11px] text-zinc-300 leading-relaxed border-t border-zinc-800 pt-2">
              {howText}
            </p>
            <Link
              href="/glossary"
              onClick={() => setOpen(false)}
              className="inline-flex items-center min-h-[44px] sm:min-h-0 text-xs sm:text-[11px] font-bold text-[#FF6600] hover:underline"
            >
              {tx("Open Full Glossary & Guide →", "查看完整名词解释与图表指南 →", "查看完整名詞解釋與圖表指南 →")}
            </Link>
          </div>
        </>
      )}
    </span>
  );
}
