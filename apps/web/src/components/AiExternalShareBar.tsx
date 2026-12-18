"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink, Eye, Sparkles, X } from "lucide-react";
import { useToast } from "./ToastProvider";
import { useI18n } from "@/lib/i18n";

export interface ExternalAiTarget {
  id: "chatgpt" | "claude" | "gemini" | "doubao";
  name: string;
  url: string;
  accentCls: string;
}

export const EXTERNAL_AI_TARGETS: ReadonlyArray<ExternalAiTarget> = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    url: "https://chatgpt.com/",
    accentCls: "hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400",
  },
  {
    id: "claude",
    name: "Claude",
    url: "https://claude.ai/new",
    accentCls: "hover:border-[#D97757] hover:text-[#D97757]",
  },
  {
    id: "gemini",
    name: "Gemini",
    url: "https://gemini.google.com/app",
    accentCls: "hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400",
  },
  {
    id: "doubao",
    name: "Doubao 豆包",
    url: "https://www.doubao.com/chat/",
    accentCls: "hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400",
  },
];

interface AiExternalShareBarProps {
  buildPrompt: () => string;
  subjectLabel?: string;
  compact?: boolean;
}

export const AiExternalShareBar = React.memo(function AiExternalShareBar({
  buildPrompt,
  subjectLabel,
  compact = false,
}: AiExternalShareBarProps) {
  const { tx, currentLangMeta } = useI18n();
  const { pushToast } = useToast();
  const [copiedId, setCopiedId] = useState<string>("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewText, setPreviewText] = useState("");

  function copyAndNotify(sourceId: string, openTarget?: ExternalAiTarget) {
    const script = buildPrompt();
    void navigator.clipboard.writeText(script);
    setCopiedId(sourceId);
    window.setTimeout(() => setCopiedId(""), 2600);

    if (openTarget) {
      window.open(openTarget.url, "_blank", "noopener,noreferrer");
      pushToast(
        tx(
          `AI workflow script copied (${currentLangMeta.nativeName})! Paste (Ctrl+V / ⌘V) into ${openTarget.name}.`,
          `已复制 ${currentLangMeta.nativeName} AI 深度分析脚本！请在打开的 ${openTarget.name} 页面直接粘贴 (Ctrl+V / ⌘V)。`,
          `已複製 ${currentLangMeta.nativeName} AI 深度分析腳本！請在開啟的 ${openTarget.name} 頁面直接貼上 (Ctrl+V / ⌘V)。`
        ),
        "success"
      );
    } else {
      pushToast(
        tx(
          `Copied ${currentLangMeta.nativeName} AI Workflow & Strategic Effectiveness Script to clipboard.`,
          `已复制 ${currentLangMeta.nativeName} AI 工作流与效能战略分析脚本，可直接粘贴至任意 AI 工具。`,
          `已複製 ${currentLangMeta.nativeName} AI 工作流與效能戰略分析腳本，可直接貼至任意 AI 工具。`
        ),
        "success"
      );
    }
  }

  function handleOpenPreview() {
    setPreviewText(buildPrompt());
    setPreviewOpen(true);
  }

  return (
    <>
      <div
        data-testid="ai-external-share-bar"
        className={`rounded-xl border border-[#EAEAEA] dark:border-[#2E2E2E] bg-white dark:bg-[#181818] ${
          compact ? "p-3 space-y-2.5" : "p-3.5 sm:px-5 space-y-3"
        }`}
      >
        <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#FFF1EB] dark:bg-[#FF4D00]/15 border border-[#FFD5B8] dark:border-[#FF4D00]/30 text-[#FF4D00] grid place-items-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-[#111111] dark:text-white">
                  {subjectLabel ||
                    tx(
                      "1-Click AI Workflow, Routine & Automation Prompt",
                      "一键复制 AI 员工工作流、日常规律与自动化提效分析脚本",
                      "一鍵複製 AI 員工工作流、日常規律與自動化提效分析腳本"
                    )}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#F7F7F5] dark:bg-[#242424] border border-[#EAEAEA] dark:border-[#333333] font-mono text-[10px] font-bold text-[#FF4D00]">
                  {currentLangMeta.nativeName}
                </span>
              </div>
              {!compact && (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  {tx(
                    "Packages roles, net working hours & lunch break, tools -> deliverables, visited sites, and repetitive tasks into a structured prompt for ChatGPT, Claude, Gemini, or Doubao.",
                    "自动汇总岗位职责、标准工时与午休、软件→交付物矩阵、访问网址及重复性机械操作，一键发给 ChatGPT / Claude / Gemini / 豆包获取深度管理与 AI 自动化建议。",
                    "自動彙總職位角色、標準工時與午休、軟體→交付物矩陣、造訪網址及重複性作業，一鍵發給 ChatGPT / Claude / Gemini / 豆包取得深度管理與 AI 自動化建議。"
                  )}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              data-testid="copy-ai-workflow-script-btn"
              onClick={() => copyAndNotify("copy")}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#FF4D00] text-white text-xs font-bold hover:bg-[#E04400] inline-flex items-center gap-1.5 transition-colors shadow-xs"
            >
              {copiedId === "copy" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {copiedId === "copy"
                  ? tx("Copied Script!", "已复制脚本！", "已複製腳本！")
                  : tx("Copy AI Script", "复制 AI 脚本", "複製 AI 腳本")}
              </span>
            </button>

            <button
              type="button"
              data-testid="preview-ai-workflow-script-btn"
              onClick={handleOpenPreview}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#303030] bg-[#F7F7F5] dark:bg-[#222222] text-xs font-semibold text-[#111111] dark:text-zinc-200 hover:border-[#FF4D00] inline-flex items-center gap-1 transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-[#FF4D00]" />
              <span>{tx("View Script", "预览脚本", "預覽腳本")}</span>
            </button>

            {EXTERNAL_AI_TARGETS.map((target) => (
              <button
                key={target.id}
                type="button"
                data-testid={`share-ai-${target.id}-btn`}
                onClick={() => copyAndNotify(target.id, target)}
                title={tx(
                  `Copy prompt & open ${target.name}`,
                  `复制分析脚本并打开 ${target.name}`,
                  `複製分析腳本並開啟 ${target.name}`
                )}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#303030] bg-white dark:bg-[#202020] text-xs font-bold text-[#111111] dark:text-zinc-100 inline-flex items-center gap-1 transition-colors ${target.accentCls}`}
              >
                <span>{target.name}</span>
                <ExternalLink className="w-3 h-3 opacity-70" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="ai-script-preview-modal"
          onClick={() => setPreviewOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] no-print"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[86dvh] rounded-2xl bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#111111] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#FF4D00] shrink-0" />
                <span className="font-bold text-sm truncate">
                  {tx(
                    "Structured AI Workflow & Effectiveness Prompt",
                    "AI 员工工作流、日常规律与效能战略提示词脚本",
                    "AI 員工工作流、日常規律與效能戰略提示詞腳本"
                  )}{" "}
                  ({currentLangMeta.nativeName})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="w-8 h-8 rounded-lg bg-[#222222] border border-[#333333] grid place-items-center text-zinc-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex-1 overflow-y-auto">
              <textarea
                readOnly
                value={previewText}
                rows={18}
                className="w-full h-full min-h-[340px] p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-[#121212] border border-[#EAEAEA] dark:border-[#2E2E2E] font-mono text-xs leading-relaxed text-[#111111] dark:text-zinc-200 focus:outline-none"
              />
            </div>

            <div className="px-5 py-3 bg-[#F7F7F5] dark:bg-[#141414] border-t border-[#EAEAEA] dark:border-[#2E2E2E] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {EXTERNAL_AI_TARGETS.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => copyAndNotify(`modal-${target.id}`, target)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#303030] bg-white dark:bg-[#202020] text-xs font-bold text-[#111111] dark:text-white hover:border-[#FF4D00] inline-flex items-center gap-1"
                  >
                    <span>{target.name}</span>
                    <ExternalLink className="w-3 h-3 text-[#FF4D00]" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => copyAndNotify("modal-copy")}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FF4D00] text-white text-xs font-bold hover:bg-[#E04400] inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{tx("Copy Full Script", "复制完整脚本", "複製完整腳本")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
