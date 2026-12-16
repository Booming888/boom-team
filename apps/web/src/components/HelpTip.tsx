"use client";

import React, { useState } from "react";
import Link from "next/link";
import { HelpCircle, X } from "lucide-react";
import { findGlossaryEntry } from "@/lib/glossary";
import { useI18n } from "@/lib/i18n";

export function HelpTip({ entryId, align = "left" }: { entryId: string; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const { lang, tx } = useI18n();
  const entry = findGlossaryEntry(entryId);
  if (!entry) return null;

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        data-testid={`helptip-${entryId}`}
        className="p-0.5 rounded-full text-zinc-400 hover:text-[#FF6600] hover:bg-[#FFF3EB] transition-colors"
        aria-label={entry.title[lang]}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`fixed inset-x-4 top-20 sm:inset-x-auto sm:absolute sm:top-6 z-40 sm:w-72 bg-[#09090B] text-white rounded-xl p-3.5 shadow-xl border border-zinc-700 text-left space-y-2 ${
            align === "right" ? "sm:right-0" : "sm:left-0"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-bold text-[#FF6600]">{entry.title[lang]}</div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-zinc-200 leading-relaxed">{entry.summary[lang]}</p>
          <p className="text-[11px] text-zinc-400 leading-relaxed border-t border-zinc-800 pt-1.5">
            {entry.howItWorks[lang]}
          </p>
          <Link
            href="/glossary"
            onClick={() => setOpen(false)}
            className="inline-block text-[11px] font-bold text-[#FF6600] hover:underline"
          >
            {tx("Open Full Glossary & Guide ->", "查看完整名词解释与图表指南 ->", "查看完整名詞解釋與圖表指南 ->")}
          </Link>
        </div>
      )}
    </span>
  );
}
