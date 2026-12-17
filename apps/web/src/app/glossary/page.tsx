"use client";

import React, { useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { GLOSSARY_ENTRIES, GlossaryEntry, getGlossaryText } from "@/lib/glossary";
import { useI18n } from "@/lib/i18n";

export default function GlossaryPage() {
  const { lang, tx } = useI18n();
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<"all" | GlossaryEntry["category"]>("all");

  const filtered = GLOSSARY_ENTRIES.filter((g) => {
    if (cat !== "all" && g.category !== cat) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      getGlossaryText(g.title, lang).toLowerCase().includes(q) ||
      getGlossaryText(g.summary, lang).toLowerCase().includes(q) ||
      getGlossaryText(g.howItWorks, lang).toLowerCase().includes(q)
    );
  });

  const catLabels: Record<"all" | GlossaryEntry["category"], string> = {
    all: tx("All Topics", "全部主题", "全部主題"),
    metrics: tx("Productivity Metrics", "效率与摸鱼指标", "效率與摸魚指標"),
    charts: tx("Reading Charts", "图表看懂指南", "圖表閱讀指南"),
    setup: tx("Setup & AI Rules", "账号与 AI 规则", "帳號與 AI 規則"),
    licensing: tx("Subscriptions", "授权与金鑰ID", "授權與金鑰ID"),
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FF6600]">
              <BookOpen className="w-4 h-4" />
              {tx("GLOSSARY & CHART GUIDE", "名词解释与图表阅读手册", "名詞解釋與圖表閱讀手冊")}
            </div>
            <h1 className="text-2xl font-black text-[#09090B] mt-1">
              {tx("How Every Metric, Alert & Chart Works", "指标定义、摸鱼预警与图表看懂说明", "指標定義、摸魚預警與圖表看懂說明")}
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              {tx(
                "Plain-language explanations of how BOOM TEAM measures computer activity accurately without invading passwords or keystrokes.",
                "用大白话讲清楚 BOOM TEAM 如何客观统计电脑工作时长、会议通话与分心预警。",
                "用白話文說明 BOOM TEAM 如何客觀統計電腦工作時長、會議通話與分心預警。"
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex gap-2 overflow-x-auto no-scrollbar sm:flex-wrap w-full sm:w-auto">
            {(["all", "metrics", "charts", "setup", "licensing"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setCat(k)}
                className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  cat === k
                    ? "bg-[#09090B] text-white"
                    : "bg-white border border-[#E4E4E7] text-zinc-700 hover:border-[#FF6600]"
                }`}
              >
                {catLabels[k]}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64 min-w-0">
            <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tx("Search definitions...", "搜索名词或指标...", "搜尋名詞或指標...")}
              className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E4E4E7] rounded-xl sm:rounded-lg text-base sm:text-xs bg-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <div key={item.id} className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-sm text-[#09090B]">{getGlossaryText(item.title, lang)}</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF3EB] text-[#FF6600] uppercase">
                  {catLabels[item.category]}
                </span>
              </div>
              <p className="text-xs text-zinc-700 leading-relaxed">{getGlossaryText(item.summary, lang)}</p>
              <div className="text-[11px] text-zinc-500 leading-relaxed bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg p-3">
                {getGlossaryText(item.howItWorks, lang)}
              </div>
            </div>
          ))}
        </div>
        {filtered.length === 0 && (
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 text-center text-xs text-zinc-500 space-y-2">
            <div>{tx("No matching glossary definitions found.", "没有找到匹配的名词说明。", "沒有找到符合的名詞說明。")}</div>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCat("all");
              }}
              className="px-3 py-1.5 rounded-lg bg-[#FF6600] text-white font-bold"
            >
              {tx("Show All Topics", "显示全部主题", "顯示全部主題")}
            </button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
