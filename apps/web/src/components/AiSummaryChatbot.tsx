"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellRing,
  Check,
  Clock,
  Copy,
  Download,
  Eraser,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  AiSummaryHorizon,
  buildWorkspaceAiDigest,
  detectAiPromptIntent,
  formatLocalDateIso,
  formatShortHm,
  generateDeterministicAiResponse,
} from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useLivePeers, useWorkspace } from "@/lib/workspaceContext";
import { useToast } from "./ToastProvider";

type AutoNotifyCadence = "1h" | "4h" | "8h" | "daily" | "off";

interface StoredChatMessage {
  id: string;
  role: "user" | "assistant";
  kind?: "auto_notification" | "manual_report";
  content: string;
  createdAt: number;
  horizon?: AiSummaryHorizon;
  windowRange?: string;
  engineLabel?: string;
  elapsedMs?: number;
}

interface PersistedSummaryPrefs {
  horizon: AiSummaryHorizon;
  autoCadence: AutoNotifyCadence;
}

const PREFS_STORAGE_KEY = "boomteam_interval_summary_prefs_v2";
const HISTORY_STORAGE_KEY = "boomteam_interval_summary_feed_v2";
const LAST_SLOT_STORAGE_PREFIX = "boomteam_auto_interval_slot_v2:";

/**
 * Safe pure-React inline Markdown tokenizer (**bold**, *italic*, `code`)
 * avoiding dangerouslySetInnerHTML 100%.
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  let keySeq = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    keySeq += 1;
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${keySeq}`} className="font-bold text-[#111111]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${keySeq}`}
          className="px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200 font-mono text-[11px] text-[#111111] tabular-nums"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`i-${keySeq}`} className="italic text-zinc-600">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
    match = pattern.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Safe pure-React block Markdown renderer for headings, callouts, and nested lists.
 */
const SafeMarkdownContent = React.memo(function SafeMarkdownContent({
  markdown,
}: {
  markdown: string;
}) {
  const lines = markdown.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ main: string; sublines: string[] }> = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    blockKey += 1;
    const currentItems = listItems;
    listItems = [];
    blocks.push(
      <ul key={`ul-${blockKey}`} className="space-y-1.5 pl-4 list-disc marker:text-[#FF4D00]">
        {currentItems.map((item, idx) => (
          <li key={`li-${idx}`} className="text-xs leading-relaxed text-zinc-800 tabular-nums">
            <div>{renderInlineMarkdown(item.main)}</div>
            {item.sublines.map((sub, sIdx) => (
              <div key={`sub-${sIdx}`} className="mt-0.5 text-[11px] text-zinc-600">
                {renderInlineMarkdown(sub)}
              </div>
            ))}
          </li>
        ))}
      </ul>
    );
  };

  for (const rawLine of lines) {
    const trimmedRight = rawLine.replace(/\s+$/, "");
    const trimmed = trimmedRight.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^#{1,4}\s+/.test(trimmed)) {
      flushList();
      blockKey += 1;
      const headingText = trimmed.replace(/^#{1,4}\s+/, "");
      blocks.push(
        <h4
          key={`h-${blockKey}`}
          className="text-xs font-extrabold text-[#111111] pt-1.5 pb-0.5 border-b border-zinc-100 flex items-center gap-1.5"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] shrink-0" />
          <span>{renderInlineMarkdown(headingText)}</span>
        </h4>
      );
      continue;
    }

    if (trimmed.startsWith("> ")) {
      flushList();
      blockKey += 1;
      blocks.push(
        <div
          key={`q-${blockKey}`}
          className="px-3 py-2 rounded-lg bg-[#FFF3EB] border border-[#FFD5B8] text-[11px] text-[#9A3412] leading-relaxed tabular-nums"
        >
          {renderInlineMarkdown(trimmed.slice(2))}
        </div>
      );
      continue;
    }

    const bulletMatch = /^([-*•]|\d+\.)\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      listItems.push({ main: bulletMatch[2], sublines: [] });
      continue;
    }

    if (/^\s{2,}\S/.test(trimmedRight) && listItems.length > 0) {
      listItems[listItems.length - 1].sublines.push(trimmed);
      continue;
    }

    flushList();
    blockKey += 1;
    blocks.push(
      <p key={`p-${blockKey}`} className="text-xs leading-relaxed text-zinc-800 tabular-nums">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();
  return <div className="space-y-2.5">{blocks}</div>;
});

function computeSlotKey(
  cadence: Exclude<AutoNotifyCadence, "off">,
  maxEndSec: number,
  timeZone?: string | null
): string {
  if (cadence === "daily") {
    return `daily:${formatLocalDateIso(maxEndSec, timeZone)}`;
  }
  const bucketSec = cadence === "1h" ? 3600 : cadence === "4h" ? 4 * 3600 : 8 * 3600;
  return `${cadence}:${Math.floor(maxEndSec / bucketSec)}`;
}

export function AiSummaryChatbot() {
  const { analyticsUnlocked } = useWorkspace();
  if (!analyticsUnlocked) return null;
  return <AiSummaryChatbotInner />;
}

function AiSummaryChatbotInner() {
  const { lang, tx } = useI18n();
  const { pushToast } = useToast();
  const {
    session,
    scopedMembers,
    simulatorActive,
    analyticsUnlocked,
    selectedDate,
    dateFrom,
    dateTo,
    workSchedule,
    aiChatOpen,
    aiQuickRequest,
    setAiChatOpen,
    openAiSummaryChat,
  } = useWorkspace();
  const livePeers = useLivePeers();
  const livePeersRef = useRef(livePeers);
  livePeersRef.current = livePeers;
  const { intervals, projects, tasks, manualRequests, appRules } = useTelemetryData();

  const [horizon, setHorizon] = useState<AiSummaryHorizon>("4h");
  const [autoCadence, setAutoCadence] = useState<AutoNotifyCadence>("4h");
  const [focusEmpId, setFocusEmpId] = useState<string>("ALL");
  const [messages, setMessages] = useState<StoredChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [inputPrompt, setInputPrompt] = useState<string>("");
  const [copiedMsgId, setCopiedMsgId] = useState<string>("");

  const handledRequestIdRef = useRef<number>(0);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const hydratedPrefsRef = useRef<boolean>(false);

  // Hydrate saved preferences & local notification feed once
  useEffect(() => {
    try {
      const savedPrefs = localStorage.getItem(PREFS_STORAGE_KEY);
      if (savedPrefs) {
        const p = JSON.parse(savedPrefs) as Partial<PersistedSummaryPrefs>;
        if (p.horizon) setHorizon(p.horizon);
        if (p.autoCadence) setAutoCadence(p.autoCadence);
      }
      const savedHist = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (savedHist) {
        const parsed = JSON.parse(savedHist) as StoredChatMessage[];
        if (Array.isArray(parsed)) {
          setMessages(parsed.slice(-24));
        }
      }
    } catch {
      // Ignore storage access errors
    } finally {
      hydratedPrefsRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!hydratedPrefsRef.current) return;
    try {
      const prefs: PersistedSummaryPrefs = { horizon, autoCadence };
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }, [horizon, autoCadence]);

  useEffect(() => {
    if (!hydratedPrefsRef.current) return;
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-24)));
    } catch {
      // Ignore storage errors
    }
  }, [messages]);

  // Clear unread counter whenever drawer opens & support Escape key close
  useEffect(() => {
    if (!aiChatOpen) return;
    setUnreadCount(0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAiChatOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aiChatOpen, setAiChatOpen]);

  useEffect(() => {
    if (!aiChatOpen) return;
    scrollEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [aiChatOpen, messages.length]);

  const defaultPromptForHorizon = useCallback(
    (h: AiSummaryHorizon): string => {
      if (h === "1h") {
        return tx(
          "Automated 1-hour interval productivity report across all employees.",
          "全员最近 1 小时时间段效率与工作内容自动汇总通知。",
          "全員最近 1 小時時間段效率與工作內容自動彙總通知。"
        );
      }
      if (h === "4h") {
        return tx(
          "Automated 4-hour interval productivity report across all employees.",
          "全员最近 4 小时时间段效率与工作内容自动汇总通知。",
          "全員最近 4 小時時間段效率與工作內容自動彙總通知。"
        );
      }
      if (h === "8h") {
        return tx(
          "Automated 8-hour shift productivity report across all employees.",
          "全员最近 8 小时班次工时产出与活动自动汇总通知。",
          "全員最近 8 小時班次工時產出與活動自動彙總通知。"
        );
      }
      if (h === "weekly") {
        return tx(
          "Automated weekly (7-day) productivity report, projects, and daily trend.",
          "本周（近 7 天）全员效率周报、项目工时与每日趋势自动分析。",
          "本週（近 7 天）全員效率週報、專案工時與每日趨勢自動分析。"
        );
      }
      if (h === "yesterday") {
        return tx(
          "Automated yesterday full-day productivity report across all employees.",
          "昨天全员工作效率与工作明细自动汇总通知。",
          "昨天全員工作效率與工作明細自動彙總通知。"
        );
      }
      if (h === "monthly") {
        return tx(
          "Automated 30-day productivity report across employees, projects, and focus risks.",
          "近 30 天团队整体效率、项目投入与专注风险自动月报。",
          "近 30 天團隊整體效率、專案投入與專注風險自動月報。"
        );
      }
      if (h === "custom") {
        return tx(
          `Automated productivity report for active filter range (${dateFrom} to ${dateTo}).`,
          `当前筛选区间（${dateFrom} 至 ${dateTo}）全员效率自动分析报告。`,
          `目前篩選區間（${dateFrom} 至 ${dateTo}）全員效率自動分析報告。`
        );
      }
      return tx(
        "Automated daily productivity report across all employees.",
        "今日全员生产力表现与具体工作内容自动汇总通知。",
        "今日全員生產力表現與具體工作內容自動彙總通知。"
      );
    },
    [tx, dateFrom, dateTo]
  );

  // Lightweight O(N) watermark scan (runs ONLY when `intervals` reference changes, NEVER on peer ticks!)
  const maxIntervalEndSec = useMemo(() => {
    let maxEnd = 0;
    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      const endTs = iv.startedAt + iv.durationSec;
      if (endTs > maxEnd) maxEnd = endTs;
    }
    return maxEnd;
  }, [intervals]);

  // Compute live header preview ONLY while the drawer is open (0 ms background CPU when closed!)
  const openLivePeers = aiChatOpen ? livePeers : null;
  const activeDigest = useMemo(() => {
    if (!aiChatOpen || !analyticsUnlocked) return null;
    return buildWorkspaceAiDigest({
      orgName: session?.orgName || "BOOM TEAM",
      horizon,
      anchorDateIso: selectedDate,
      customFromIso: dateFrom,
      customToIso: dateTo,
      isDemoMode: simulatorActive,
      focusEmployeeId: focusEmpId,
      members: scopedMembers,
      teams: session?.teams,
      livePeers: openLivePeers ?? [],
      intervals,
      projects,
      tasks,
      manualRequests,
      appRules,
      schedule: workSchedule,
    });
  }, [
    aiChatOpen,
    analyticsUnlocked,
    session?.orgName,
    session?.teams,
    horizon,
    selectedDate,
    dateFrom,
    dateTo,
    simulatorActive,
    focusEmpId,
    scopedMembers,
    openLivePeers,
    intervals,
    projects,
    tasks,
    manualRequests,
    appRules,
    workSchedule,
  ]);

  // Automated Time-Interval Notification Generator: posts an automated interval summary notification
  // whenever a new time-interval bucket arrives (or on initial telemetry load if feed is empty).
  useEffect(() => {
    if (!analyticsUnlocked || autoCadence === "off" || maxIntervalEndSec <= 0 || scopedMembers.length === 0) {
      return;
    }
    const orgKey = simulatorActive ? "demo" : session?.orgId || "local";
    const slotKey = computeSlotKey(autoCadence, maxIntervalEndSec, workSchedule.timezone);
    const storageKey = `${LAST_SLOT_STORAGE_PREFIX}${orgKey}:${autoCadence}`;

    let prevSlot = "";
    try {
      prevSlot = localStorage.getItem(storageKey) || "";
    } catch {
      // Ignore storage read errors
    }

    if (prevSlot === slotKey && messages.length > 0) {
      return;
    }

    const t0 = performance.now();
    const autoHorizon: AiSummaryHorizon = autoCadence;
    const digest = buildWorkspaceAiDigest({
      orgName: session?.orgName || "BOOM TEAM",
      horizon: autoHorizon,
      anchorDateIso: selectedDate,
      customFromIso: dateFrom,
      customToIso: dateTo,
      isDemoMode: simulatorActive,
      focusEmployeeId: "ALL",
      members: scopedMembers,
      teams: session?.teams,
      livePeers: livePeersRef.current,
      intervals,
      projects,
      tasks,
      manualRequests,
      appRules,
      schedule: workSchedule,
    });

    if (digest.teamSummary.totalTrackedSec <= 0) {
      return;
    }

    const reportMarkdown = generateDeterministicAiResponse(
      digest,
      defaultPromptForHorizon(autoHorizon),
      lang,
      scopedMembers
    );
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));

    try {
      localStorage.setItem(storageKey, slotKey);
    } catch {
      // Ignore storage errors
    }

    const autoMsg: StoredChatMessage = {
      id: `auto_${slotKey}_${Date.now()}`,
      role: "assistant",
      kind: "auto_notification",
      content: reportMarkdown,
      createdAt: Date.now(),
      horizon: autoHorizon,
      windowRange: digest.window.rangeText,
      engineLabel: tx(
        `Automated ${autoCadence.toUpperCase()} Interval Notification`,
        `每 ${autoCadence.toUpperCase()} 自动工时分析通知`,
        `每 ${autoCadence.toUpperCase()} 自動工時分析通知`
      ),
      elapsedMs,
    };

    setMessages((prev) => [...prev.slice(-23), autoMsg]);
    if (!aiChatOpen) {
      setUnreadCount((c) => c + 1);
    }
  }, [
    analyticsUnlocked,
    autoCadence,
    maxIntervalEndSec,
    scopedMembers,
    simulatorActive,
    session?.orgId,
    session?.orgName,
    session?.teams,
    workSchedule,
    selectedDate,
    dateFrom,
    dateTo,
    intervals,
    projects,
    tasks,
    manualRequests,
    appRules,
    defaultPromptForHorizon,
    lang,
    tx,
    aiChatOpen,
    messages.length,
  ]);

  const postIntervalAnalysis = useCallback(
    (
      rawPrompt: string,
      opts?: {
        explicitHorizon?: AiSummaryHorizon;
        explicitEmployeeId?: string;
        asNotificationOnly?: boolean;
      }
    ) => {
      const promptText = rawPrompt.trim();
      if (!promptText) return;

      const t0 = performance.now();
      const intent = detectAiPromptIntent(promptText, scopedMembers);
      const effectiveHorizon = opts?.explicitHorizon ?? intent.horizonOverride ?? horizon;
      const effectiveEmpId =
        opts?.explicitEmployeeId ??
        (intent.matchedEmployeeId && focusEmpId === "ALL"
          ? intent.matchedEmployeeId
          : focusEmpId);

      if (opts?.explicitHorizon || intent.horizonOverride) {
        setHorizon(effectiveHorizon);
      }

      const turnDigest = buildWorkspaceAiDigest({
        orgName: session?.orgName || "BOOM TEAM",
        horizon: effectiveHorizon,
        anchorDateIso: selectedDate,
        customFromIso: dateFrom,
        customToIso: dateTo,
        isDemoMode: simulatorActive,
        focusEmployeeId: effectiveEmpId,
        members: scopedMembers,
        teams: session?.teams,
        livePeers: livePeersRef.current,
        intervals,
        projects,
        tasks,
        manualRequests,
        appRules,
        schedule: workSchedule,
      });

      const content = generateDeterministicAiResponse(
        turnDigest,
        promptText,
        lang,
        scopedMembers
      );
      const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
      const nowMs = Date.now();

      const nextEntries: StoredChatMessage[] = [];
      if (!opts?.asNotificationOnly) {
        nextEntries.push({
          id: `u_${nowMs}`,
          role: "user",
          content: promptText,
          createdAt: nowMs,
          horizon: effectiveHorizon,
          windowRange: turnDigest.window.rangeText,
        });
      }
      nextEntries.push({
        id: `a_${nowMs + 1}`,
        role: "assistant",
        kind: opts?.asNotificationOnly ? "auto_notification" : "manual_report",
        content,
        createdAt: nowMs + 1,
        horizon: effectiveHorizon,
        windowRange: turnDigest.window.rangeText,
        engineLabel: tx(
          "Automated Productivity Analysis · Mobile & Desktop",
          "自动工时效率分析 · 手机与电脑极速同步",
          "自動工時效率分析 · 手機與電腦極速同步"
        ),
        elapsedMs,
      });

      setMessages((prev) => [...prev.slice(-22), ...nextEntries]);
      setInputPrompt("");
    },
    [
      scopedMembers,
      horizon,
      focusEmpId,
      session?.orgName,
      session?.teams,
      selectedDate,
      dateFrom,
      dateTo,
      simulatorActive,
      intervals,
      projects,
      tasks,
      manualRequests,
      appRules,
      workSchedule,
      lang,
      tx,
    ]
  );

  // Handle external 1-click triggers from Dashboard / TopFilterBar / CommandPalette
  useEffect(() => {
    if (!aiChatOpen || !aiQuickRequest) return;
    if (handledRequestIdRef.current === aiQuickRequest.id) return;
    handledRequestIdRef.current = aiQuickRequest.id;

    const targetHorizon = aiQuickRequest.horizon ?? horizon;
    if (aiQuickRequest.horizon) {
      setHorizon(aiQuickRequest.horizon);
    }
    if (aiQuickRequest.employeeId) {
      setFocusEmpId(aiQuickRequest.employeeId);
    }

    if (aiQuickRequest.autoSend !== false) {
      const promptToUse =
        aiQuickRequest.prompt?.trim() || defaultPromptForHorizon(targetHorizon);
      postIntervalAnalysis(promptToUse, {
        explicitHorizon: targetHorizon,
        explicitEmployeeId: aiQuickRequest.employeeId,
        asNotificationOnly: !aiQuickRequest.prompt,
      });
    }
  }, [aiChatOpen, aiQuickRequest, horizon, defaultPromptForHorizon, postIntervalAnalysis]);

  function handleCopyMessage(msg: StoredChatMessage) {
    void navigator.clipboard.writeText(msg.content);
    setCopiedMsgId(msg.id);
    pushToast(
      tx("Copied productivity report to clipboard.", "已复制效率分析报告。", "已複製效率分析報告。"),
      "success"
    );
    setTimeout(() => setCopiedMsgId(""), 2000);
  }

  function handleExportMarkdown() {
    const assistantMsgs = messages.filter((m) => m.role === "assistant");
    const body =
      assistantMsgs.length > 0
        ? assistantMsgs
            .map(
              (m) =>
                `## ${m.windowRange ?? ""} (${m.engineLabel ?? "Automated Interval Analysis"})\n\n${m.content}`
            )
            .join("\n\n---\n\n")
        : "";
    if (!body) {
      pushToast(
        tx("Select an interval first before exporting.", "请先生成一条时段分析通知再导出。", "請先生成一則時段分析通知再匯出。"),
        "warning"
      );
      return;
    }
    const blob = new Blob([`# BOOM TEAM — Automated Interval Productivity Report\n\n${body}\n`], {
      type: "text/markdown;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Productivity_Summary_${selectedDate}.md`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx("Downloaded Markdown productivity report.", "已导出 Markdown 效率分析报告。", "已匯出 Markdown 效率分析報告。"),
      "success"
    );
  }

  if (!analyticsUnlocked) return null;

  const horizonOptions: Array<{ id: AiSummaryHorizon; label: string }> = [
    { id: "1h", label: tx("Last 1h", "最近1小时", "最近1小時") },
    { id: "4h", label: tx("Last 4h", "最近4小时", "最近4小時") },
    { id: "8h", label: tx("Last 8h", "最近8小时", "最近8小時") },
    { id: "daily", label: tx("Daily", "今日日报", "今日日報") },
    { id: "yesterday", label: tx("Yesterday", "昨天", "昨天") },
    { id: "weekly", label: tx("Weekly (7d)", "本周周报", "本週週報") },
    { id: "monthly", label: tx("30 Days", "近30天", "近30天") },
    { id: "custom", label: tx("Active Filter", "当前筛选", "目前篩選") },
  ];

  const cadenceOptions: Array<{ id: AutoNotifyCadence; label: string }> = [
    { id: "1h", label: tx("Every 1h", "每 1 小时", "每 1 小時") },
    { id: "4h", label: tx("Every 4h", "每 4 小时", "每 4 小時") },
    { id: "8h", label: tx("Every 8h", "每 8 小时", "每 8 小時") },
    { id: "daily", label: tx("Daily", "每日", "每日") },
    { id: "off", label: tx("Manual Only", "仅手动", "僅手動") },
  ];

  const quickPrompts: Array<{ label: string; horizon: AiSummaryHorizon; prompt: string; notifyOnly?: boolean }> = [
    {
      label: tx("🔔 Last 1h Interval", "🔔 最近 1 小时通知", "🔔 最近 1 小時通知"),
      horizon: "1h",
      prompt: defaultPromptForHorizon("1h"),
      notifyOnly: true,
    },
    {
      label: tx("⚡ Last 4h Interval", "⚡ 最近 4 小时通知", "⚡ 最近 4 小時通知"),
      horizon: "4h",
      prompt: defaultPromptForHorizon("4h"),
      notifyOnly: true,
    },
    {
      label: tx("📅 Today Summary", "📅 今日全员汇总", "📅 今日全員彙總"),
      horizon: "daily",
      prompt: defaultPromptForHorizon("daily"),
      notifyOnly: true,
    },
    {
      label: tx("📊 7-Day Weekly", "📊 近 7 天周报", "📊 近 7 天週報"),
      horizon: "weekly",
      prompt: defaultPromptForHorizon("weekly"),
      notifyOnly: true,
    },
    {
      label: tx("🔍 What Staff Worked On", "🔍 员工具体工作明细", "🔍 員工具體工作明細"),
      horizon,
      prompt: tx(
        "Detail concretely what apps, documents, websites, and projects every employee has been working on.",
        "详细列出每位员工具体在使用的软件、文档标题、网站域名以及对应项目。",
        "詳細列出每位員工具體在使用的軟體、文件標題、網站網域以及對應專案。"
      ),
    },
    {
      label: tx("⚠️ Idle & Distractions", "⚠️ 空闲与分心排查", "⚠️ 閒置與分心排查"),
      horizon,
      prompt: tx(
        "Audit idle time, unproductive websites/apps, and procrastination risks across all employees.",
        "排查所有员工的空闲时间、分心娱乐网站/软件以及高风险摸鱼预警。",
        "排查所有員工的閒置時間、分心娛樂網站/軟體以及高風險摸魚預警。"
      ),
    },
  ];

  return (
    <>
      {/* Lightweight Floating Notification Launcher Pill (0 ms background cost) */}
      {!aiChatOpen && (
        <button
          type="button"
          data-testid="ai-chatbot-floating-btn"
          onClick={() => openAiSummaryChat({ autoSend: false })}
          aria-label={tx(
            "Open Automated Interval Productivity Notifications",
            "打开自动工时效率分析通知",
            "開啟自動工時效率分析通知"
          )}
          className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#111111] text-white border border-[#303030] shadow-xl hover:border-[#FF4D00] transition-colors flex items-center gap-2.5 no-print"
        >
          <span className="relative w-7 h-7 rounded-xl bg-[#FF4D00] text-white grid place-items-center shrink-0">
            <BellRing className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-[#111111] text-[10px] font-mono font-black grid place-items-center tabular-nums">
                {unreadCount}
              </span>
            )}
          </span>
          <div className="text-left">
            <div className="text-xs font-extrabold tracking-tight flex items-center gap-1.5">
              <span>{tx("Interval Reports", "工时效率通知", "工時效率通知")}</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-mono">
                {tx("AUTO", "自动", "自動")}
              </span>
            </div>
            <div className="text-[10px] text-zinc-400 font-medium hidden sm:block">
              {tx("1h · 4h · Daily · Mobile Ready", "1h · 4h · 日报 · 手机极速", "1h · 4h · 日報 · 手機極速")}
            </div>
          </div>
        </button>
      )}

      {/* Slide-Over Automated Interval Productivity Notification Chat Box */}
      {aiChatOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 no-print"
          data-testid="ai-chatbot-backdrop"
          onClick={() => setAiChatOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={tx(
              "Automated Interval Productivity Notifications",
              "自动工时效率分析通知中心",
              "自動工時效率分析通知中心"
            )}
            data-testid="ai-chatbot-drawer"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:w-[500px] lg:w-[560px] max-w-full h-dvh-safe bg-[#F7F7F5] border-l border-[#EAEAEA] shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Top Drawer Header */}
            <div className="px-4 py-3 bg-[#111111] text-white border-b border-[#262626] shrink-0 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#FF4D00] text-white grid place-items-center shrink-0">
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold tracking-tight truncate flex items-center gap-1.5">
                      <span>
                        {tx(
                          "Automated Productivity Feed",
                          "自动工时效率分析通知",
                          "自動工時效率分析通知"
                        )}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono">
                        INSTANT
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>
                        {tx(
                          "Fast automated interval summaries · Works on mobile & desktop",
                          "零模型延迟 · 手机端与电脑端实时自动播报各时段效率",
                          "零模型延遲 · 手機端與電腦端即時自動播報各時段效率"
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    title={tx("Download Markdown Report", "导出 Markdown 报告", "匯出 Markdown 報告")}
                    aria-label="Export Productivity Summary Markdown"
                    className="w-9 h-9 rounded-lg bg-[#181818] border border-[#303030] grid place-items-center text-zinc-300 hover:text-white hover:border-zinc-600"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      pushToast(
                        tx("Cleared interval notification history.", "已清空效率通知记录。", "已清空效率通知記錄。"),
                        "info"
                      );
                    }}
                    title={tx("Clear Feed", "清空记录", "清空記錄")}
                    aria-label="Clear notification history"
                    className="w-9 h-9 rounded-lg bg-[#181818] border border-[#303030] grid place-items-center text-zinc-300 hover:text-white hover:border-zinc-600"
                  >
                    <Eraser className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="ai-chatbot-close-btn"
                    onClick={() => setAiChatOpen(false)}
                    aria-label="Close Interval Summary Feed"
                    className="w-9 h-9 rounded-lg bg-[#181818] border border-[#303030] grid place-items-center text-zinc-300 hover:text-white hover:border-[#FF4D00]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Automated Notification Cadence Bar */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5 text-[11px]">
                <span className="text-zinc-400 font-semibold">
                  {tx("Auto-Notify Cadence:", "自动播报周期:", "自動播報週期:")}
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  {cadenceOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`auto-cadence-${opt.id}`}
                      onClick={() => setAutoCadence(opt.id)}
                      className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] transition-colors ${
                        autoCadence === opt.id
                          ? "bg-[#FF4D00] text-white"
                          : "bg-[#181818] text-zinc-300 border border-[#303030] hover:border-[#FF4D00]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Time Interval Selector + Employee Scope + Instant Post Button */}
            <div className="px-4 py-2.5 bg-white border-b border-[#EAEAEA] space-y-2 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                <Clock className="w-3.5 h-3.5 text-[#FF4D00] shrink-0" />
                {horizonOptions.map((h) => {
                  const active = horizon === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      data-testid={`ai-horizon-${h.id}`}
                      onClick={() => {
                        setHorizon(h.id);
                        postIntervalAnalysis(defaultPromptForHorizon(h.id), {
                          explicitHorizon: h.id,
                          asNotificationOnly: true,
                        });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                        active
                          ? "bg-[#FF4D00] text-white"
                          : "bg-[#F7F7F5] border border-[#EAEAEA] text-zinc-700 hover:border-[#FF4D00]"
                      }`}
                    >
                      {h.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                <div className="flex items-center gap-1.5 bg-[#F7F7F5] border border-[#EAEAEA] rounded-lg px-2 py-1 min-w-0">
                  <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <select
                    aria-label="Interval Summary Employee Scope"
                    data-testid="ai-employee-scope-select"
                    value={focusEmpId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setFocusEmpId(nextId);
                      postIntervalAnalysis(defaultPromptForHorizon(horizon), {
                        explicitHorizon: horizon,
                        explicitEmployeeId: nextId,
                        asNotificationOnly: true,
                      });
                    }}
                    className="bg-transparent font-semibold text-zinc-800 focus:outline-none truncate max-w-[175px]"
                  >
                    <option value="ALL">
                      {tx(
                        `All Employees (${scopedMembers.length})`,
                        `全部员工 (${scopedMembers.length}人)`,
                        `全部員工 (${scopedMembers.length}人)`
                      )}
                    </option>
                    {scopedMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.employeeCode || m.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-600 tabular-nums">
                  {activeDigest && (
                    <span>
                      {formatShortHm(activeDigest.teamSummary.totalTrackedSec)} ·{" "}
                      <strong className="text-[#111111]">
                        {activeDigest.teamSummary.productivityPct}%
                      </strong>
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid="ai-summarize-horizon-btn"
                    onClick={() =>
                      postIntervalAnalysis(defaultPromptForHorizon(horizon), {
                        explicitHorizon: horizon,
                        asNotificationOnly: true,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111111] text-white font-sans font-bold text-[11px] hover:bg-zinc-800"
                  >
                    <Zap className="w-3 h-3 text-[#FF4D00]" />
                    <span>{tx("Post Report", "生成通知", "生成通知")}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Notification Messages Feed */}
            <div
              data-testid="ai-chat-messages"
              className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5"
            >
              {messages.length === 0 && (
                <div className="bg-white border border-[#EAEAEA] rounded-2xl p-4 space-y-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#FFF3EB] border border-[#FFD5B8] text-[#FF4D00] grid place-items-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-extrabold text-[#111111]">
                        {tx(
                          "Automated Time-Interval Productivity Notifications",
                          "各时间段员工效率与工作内容自动通知框",
                          "各時間段員工效率與工作內容自動通知框"
                        )}
                      </h3>
                      <p className="text-[11px] text-zinc-600 leading-relaxed">
                        {tx(
                          "Instant automated productivity analysis across every 1h, 4h, 8h shift, daily, or weekly interval — optimized for instant speed on both mobile and desktop web without heavy AI model downloads.",
                          "自动按 1 小时、4 小时、8 小时班次、日报或周报汇总每位员工的效率占比、使用的软件与网页及分心预警；免下载大模型，在手机与电脑端均毫秒级流畅响应。",
                          "自動按 1 小時、4 小時、8 小時班次、日報或週報彙總每位員工的效率佔比、使用的軟體與網頁及分心預警；免下載大模型，在手機與電腦端均毫秒級流暢回應。"
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="pt-1 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      {tx("Tap Any Time Interval to Post Notification", "点击任意时段立即播报分析", "點擊任意時段立即播報分析")}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {quickPrompts.map((qp, idx) => (
                        <button
                          key={idx}
                          type="button"
                          data-testid={`ai-preset-${qp.horizon}-${idx}`}
                          onClick={() =>
                            postIntervalAnalysis(qp.prompt, {
                              explicitHorizon: qp.horizon,
                              asNotificationOnly: qp.notifyOnly,
                            })
                          }
                          className="px-3 py-2 rounded-xl bg-[#F7F7F5] border border-[#EAEAEA] text-xs font-semibold text-[#111111] hover:border-[#FF4D00] hover:bg-[#FFF3EB]/60 transition-colors text-left"
                        >
                          {qp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[96%] rounded-2xl px-4 py-3 ${
                      msg.role === "user"
                        ? "bg-[#111111] text-white"
                        : "bg-white border border-[#EAEAEA] text-[#111111] shadow-sm"
                    }`}
                  >
                    {msg.role === "user" ? (
                      <p className="text-xs leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="space-y-2.5">
                        {msg.kind === "auto_notification" && (
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-100 text-[10px] font-mono font-bold text-[#FF4D00]">
                            <span className="inline-flex items-center gap-1">
                              <BellRing className="w-3 h-3 shrink-0" />
                              {tx("INTERVAL NOTIFICATION", "自动时段效率通知", "自動時段效率通知")}
                              {msg.horizon ? ` · ${msg.horizon.toUpperCase()}` : ""}
                            </span>
                            <span className="text-zinc-400 tabular-nums">
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        )}
                        <SafeMarkdownContent markdown={msg.content} />
                        <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-2 flex-wrap text-[10px] text-zinc-500 font-mono tabular-nums">
                          <span className="truncate">
                            {msg.engineLabel || tx("Automated Interval Analysis", "自动时段效率分析", "自動時段效率分析")}
                            {msg.elapsedMs ? ` · ${msg.elapsedMs}ms` : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 text-zinc-700 font-sans font-semibold"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>{tx("Copied", "已复制", "已複製")}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{tx("Copy", "复制", "複製")}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              <div ref={scrollEndRef} />
            </div>

            {/* Quick Interval Strip Above Input */}
            {messages.length > 0 && (
              <div className="px-4 py-1.5 bg-[#F7F7F5] border-t border-[#EAEAEA] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                {quickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      postIntervalAnalysis(qp.prompt, {
                        explicitHorizon: qp.horizon,
                        asNotificationOnly: qp.notifyOnly,
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-[#EAEAEA] text-[11px] font-semibold text-zinc-700 hover:border-[#FF4D00] whitespace-nowrap"
                  >
                    {qp.label}
                  </button>
                ))}
              </div>
            )}

            {/* Instant Filter / Employee Query Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postIntervalAnalysis(inputPrompt);
              }}
              className="p-3 bg-white border-t border-[#EAEAEA] pb-safe shrink-0"
            >
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={inputPrompt}
                  data-testid="ai-chat-input"
                  onChange={(e) => setInputPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      postIntervalAnalysis(inputPrompt);
                    }
                  }}
                  placeholder={tx(
                    "Filter or inspect e.g. 'Last 4 hours', 'Weekly report', 'Idle alerts', or an employee name...",
                    "输入筛选或查询，如：“最近4小时”、“本周周报”、“分心排查”或员工姓名...",
                    "輸入篩選或查詢，如：「最近4小時」、「本週週報」、「分心排查」或員工姓名..."
                  )}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#F7F7F5] border border-[#EAEAEA] text-xs text-[#111111] placeholder:text-zinc-500 focus:outline-none focus:border-[#FF4D00] resize-none"
                />
                <button
                  type="submit"
                  data-testid="ai-chat-send-btn"
                  disabled={!inputPrompt.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#FF4D00] text-white text-xs font-bold hover:bg-[#E04400] disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{tx("Report", "查询", "查詢")}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
