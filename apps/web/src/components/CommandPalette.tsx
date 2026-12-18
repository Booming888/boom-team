"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BookOpen,
  CalendarCheck,
  Camera,
  Clock,
  CreditCard,
  Download,
  FolderKanban,
  GitCompare,
  Play,
  Rocket,
  Search,
  Settings,
  Sparkles,
  User,
  Users,
  X,
} from "lucide-react";
import { useLatestAgentRelease } from "@/lib/agentRelease";
import { useI18n } from "@/lib/i18n";
import { useLivePeers, useWorkspace } from "@/lib/workspaceContext";

interface CommandEntry {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPalette() {
  const { commandPaletteOpen } = useWorkspace();
  if (!commandPaletteOpen) return null;
  return <CommandPaletteDialog />;
}

function CommandPaletteDialog() {
  const router = useRouter();
  const { tx } = useI18n();
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    scopedMembers,
    simulatorActive,
    compareEnabled,
    setCompareEnabled,
    openAiSummaryChat,
    toggleSimulator,
  } = useWorkspace();
  const agentRelease = useLatestAgentRelease(commandPaletteOpen);
  const livePeers = useLivePeers();

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const peerMap = useMemo(
    () => (commandPaletteOpen ? new Map(livePeers.map((p) => [p.employeeId, p])) : new Map()),
    [commandPaletteOpen, livePeers]
  );

  const entries = useMemo<CommandEntry[]>(() => {
    if (!commandPaletteOpen) return [];
    const go = (href: string) => {
      setCommandPaletteOpen(false);
      router.push(href);
    };

    const navGroup = tx("Navigation", "页面导航", "頁面導覽");
    const empGroup = tx("Employees", "员工档案", "員工檔案");
    const actGroup = tx("Quick Actions", "快捷操作", "快捷操作");

    const navEntries: CommandEntry[] = [
      { id: "nav-dash", group: navGroup, label: tx("Team Overview Dashboard", "团队总览看板", "團隊總覽看板"), sublabel: "/dashboard", keywords: "dashboard overview home kpi pulse", icon: Activity, onSelect: () => go("/dashboard") },
      { id: "nav-time", group: navGroup, label: tx("24-Hour Timeline & Top Apps", "24小时时间轴与软件排行", "24小時時間軸與軟體排行"), sublabel: "/timeline", keywords: "timeline activity apps domains", icon: Clock, onSelect: () => go("/timeline") },
      { id: "nav-sheets", group: navGroup, label: tx("Attendance & Timesheets", "考勤与工时报表", "考勤與工時報表"), sublabel: "/timesheets", keywords: "timesheets attendance clock csv payroll", icon: CalendarCheck, onSelect: () => go("/timesheets") },
      { id: "nav-shots", group: navGroup, label: tx("Visual Proof Screenshots", "屏幕截图凭据库", "螢幕截圖憑證庫"), sublabel: "/screenshots", keywords: "screenshots proof captures gallery", icon: Camera, onSelect: () => go("/screenshots") },
      { id: "nav-team", group: navGroup, label: tx("Team, Employees & Pairing", "员工与设备列表", "員工與裝置列表"), sublabel: "/team", keywords: "team employees roster id pair", icon: Users, onSelect: () => go("/team") },
      { id: "nav-proj", group: navGroup, label: tx("Projects & Auto-Tagging", "项目与任务归类", "專案與任務歸類"), sublabel: "/projects", keywords: "projects tasks billable auto-tag", icon: FolderKanban, onSelect: () => go("/projects") },
      { id: "nav-onb", group: navGroup, label: tx("Guided Company Setup", "引导式公司设置", "引導式公司設定"), sublabel: "/onboarding", keywords: "onboarding setup wizard checklist", icon: Rocket, onSelect: () => go("/onboarding") },
      { id: "nav-dl", group: navGroup, label: tx(`Download Desktop Agent (v${agentRelease.version})`, `下载电脑客户端 (v${agentRelease.version})`, `下載電腦客戶端 (v${agentRelease.version})`), sublabel: "/download", keywords: "download installer exe dmg mac windows", icon: Download, onSelect: () => go("/download") },
      { id: "nav-set", group: navGroup, label: tx("Settings, AI Rules & Backup", "效率规则、AI 分类与备份", "效率規則、AI 分類與備份"), sublabel: "/settings", keywords: "settings rules ai policy backup drive", icon: Settings, onSelect: () => go("/settings") },
      { id: "nav-bill", group: navGroup, label: tx("Plan, 7-Day Trial & Billing", "订阅方案与 7 天试用", "訂閱方案與 7 天試用"), sublabel: "/billing", keywords: "billing pricing trial gumroad license key seats", icon: CreditCard, onSelect: () => go("/billing") },
      { id: "nav-gloss", group: navGroup, label: tx("Glossary & Chart Guide", "名词与图表说明", "名詞與圖表說明"), sublabel: "/glossary", keywords: "glossary help docs metrics guide", icon: BookOpen, onSelect: () => go("/glossary") },
    ];

    const empEntries: CommandEntry[] = scopedMembers.map((m) => {
      const p = peerMap.get(m.id);
      return {
        id: `emp-${m.id}`,
        group: empGroup,
        label: m.displayName,
        sublabel: `${m.employeeCode || m.id} · ${m.teamId}${p ? ` · ${p.state.toUpperCase()}` : ""}`,
        keywords: `${m.displayName} ${m.employeeCode || ""} ${m.email || ""} ${m.teamId} ${p?.currentApp || ""}`,
        icon: User,
        onSelect: () => go(`/employee?id=${encodeURIComponent(m.id)}`),
      };
    });

    const quickEntries: CommandEntry[] = [
      {
        id: "act-ai-4h",
        group: actGroup,
        label: tx("Interval Report: Last 4 Hours (Instant)", "时段通知：最近 4 小时全员工作报告", "時段通知：最近 4 小時全員工作報告"),
        sublabel: tx("Instant automated analysis · Mobile & desktop ready", "毫秒级自动统计 · 手机与电脑端同步", "毫秒級自動統計 · 手機與電腦端同步"),
        keywords: "interval summary report 4 hours four notification",
        icon: Sparkles,
        onSelect: () => {
          openAiSummaryChat({ horizon: "4h", autoSend: true });
        },
      },
      {
        id: "act-ai-daily",
        group: actGroup,
        label: tx("Interval Report: Daily Team Productivity & Activities", "时段通知：今日全员效率日报与工作内容", "時段通知：今日全員效率日報與工作內容"),
        sublabel: tx("Summarizes what every employee has been doing today", "自动汇总每位员工今天的生产力与具体事项", "自動彙總每位員工今天的生產力與具體事項"),
        keywords: "interval summary daily today standup report notification",
        icon: Sparkles,
        onSelect: () => {
          openAiSummaryChat({ horizon: "daily", autoSend: true });
        },
      },
      {
        id: "act-ai-weekly",
        group: actGroup,
        label: tx("Interval Report: Weekly (7-Day) Executive Rollup", "时段通知：本周（近7天）全员效率周报", "時段通知：本週（近7天）全員效率週報"),
        sublabel: tx("7-day output, projects, and daily trends", "近 7 天团队产出、项目归属与每日趋势", "近 7 天團隊產出、專案歸屬與每日趨勢"),
        keywords: "interval summary weekly 7 days report notification",
        icon: Sparkles,
        onSelect: () => {
          openAiSummaryChat({ horizon: "weekly", autoSend: true });
        },
      },
      {
        id: "act-compare",
        group: actGroup,
        label: compareEnabled
          ? tx("Disable Period Comparison", "关闭环比周期对比", "關閉環比週期對比")
          : tx("Compare Against Previous Period", "开启上一周期环比对比", "開啟上一週期環比對比"),
        sublabel: tx("Shows delta badges on Dashboard KPIs", "在看板 KPI 上显示环比增减", "在看板 KPI 上顯示環比增減"),
        keywords: "compare period delta previous benchmark",
        icon: GitCompare,
        onSelect: () => {
          setCompareEnabled(!compareEnabled);
          setCommandPaletteOpen(false);
        },
      },
      {
        id: "act-demo",
        group: actGroup,
        label: simulatorActive
          ? tx("Exit Isolated Sales Demo Mode", "退出隔离演示模式（恢复真实数据）", "退出隔離展示模式（恢復真實資料）")
          : tx("Launch Isolated Sales Demo Mode", "启动隔离演示模式（不污染真实数据）", "啟動隔離展示模式（不污染真實資料）"),
        sublabel: tx("Safe in-memory sample workspace", "纯内存沙盒数据，不修改公司数据", "純記憶體沙盒資料，不修改公司資料"),
        keywords: "demo sample simulator sales preview",
        icon: Play,
        onSelect: () => {
          setCommandPaletteOpen(false);
          void toggleSimulator().then(() => {
            if (!simulatorActive) router.push("/dashboard");
          });
        },
      },
    ];

    return [...quickEntries, ...empEntries, ...navEntries];
  }, [
    commandPaletteOpen,
    tx,
    router,
    scopedMembers,
    peerMap,
    compareEnabled,
    simulatorActive,
    setCompareEnabled,
    setCommandPaletteOpen,
    openAiSummaryChat,
    toggleSimulator,
    agentRelease.version,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 12);
    return entries
      .filter(
        (e) =>
          e.label.toLowerCase().includes(q) ||
          (e.sublabel && e.sublabel.toLowerCase().includes(q)) ||
          e.keywords.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [entries, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && filtered[selectedIdx]) {
      e.preventDefault();
      filtered[selectedIdx].onSelect();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#09090B]/60 backdrop-blur-[2px] flex items-start justify-center pt-4 sm:pt-[12vh] px-3 sm:px-4 no-print"
      onClick={() => setCommandPaletteOpen(false)}
      data-testid="command-palette-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Search"
        data-testid="command-palette-modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="w-full max-w-lg max-h-modal-safe flex flex-col bg-white border border-[#E5E7EB] rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 pl-4 pr-2 py-2 border-b border-[#E5E7EB]">
          <Search className="w-4 h-4 text-[#FF6600] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="go"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="command-palette-input"
            placeholder={tx(
              "Jump to employee, report, setting, or action...",
              "快速搜索员工、报表页面、设置或快捷操作...",
              "快速搜尋員工、報表頁面、設定或快捷操作..."
            )}
            className="flex-1 min-w-0 min-h-[44px] bg-transparent text-base sm:text-sm text-[#09090B] placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            className="w-11 h-11 grid place-items-center rounded-xl text-zinc-500 hover:text-[#09090B] hover:bg-zinc-100 shrink-0"
            aria-label="Close search"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 max-h-[52dvh] sm:max-h-[360px] overflow-y-auto overscroll-contain p-2 space-y-1">
          {filtered.map((item, idx) => {
            const Icon = item.icon;
            const active = idx === selectedIdx;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={item.onSelect}
                className={`w-full min-h-[48px] flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                  active ? "bg-[#FFF3EB] text-[#09090B]" : "hover:bg-[#F3F4F6] text-zinc-700"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? "text-[#FF6600]" : "text-zinc-500"}`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#09090B] truncate">{item.label}</div>
                    {item.sublabel && (
                      <div className="text-[11px] text-zinc-600 font-mono truncate">
                        {item.sublabel}
                      </div>
                    )}
                  </div>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 shrink-0">
                  {item.group}
                </span>
              </button>
            );
          })}

          {filtered.length === 0 && (
            <div className="py-8 text-center text-xs text-zinc-500">
              {tx("No matching pages or employees.", "没有找到匹配的页面或员工。", "沒有找到符合的頁面或員工。")}
            </div>
          )}
        </div>

        <div className="px-4 py-2 bg-[#F8F9FC] border-t border-[#E5E7EB] flex items-center justify-between text-[11px] text-zinc-500">
          <span>↑↓ {tx("Navigate", "选择", "選擇")} · Enter {tx("Open", "打开", "開啟")}</span>
          <span>Esc {tx("Close", "关闭", "關閉")}</span>
        </div>
      </div>
    </div>
  );
}
