"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  Clock,
  GitCompare,
  Radio,
  Rocket,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import {
  computeProcrastinationAlerts,
  findUnclassifiedItems,
  formatHms,
  getTimeZoneOffsetLabel,
  isInDateRange,
} from "@/lib/db";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { ThemeToggle } from "@/lib/theme";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { webrtcSync } from "@/lib/webrtcSync";
import { DatePreset, useWorkspace } from "@/lib/workspaceContext";

export const TopFilterBar = React.memo(function TopFilterBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { tx } = useI18n();
  const onEmployeePage = pathname === "/employee";
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    if (!notifOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notifOpen]);

  const {
    session,
    realSession,
    scopedMembers,
    syncStatus,
    simulatorActive,
    analyticsUnlocked,
    dateFrom,
    dateTo,
    datePreset,
    compareEnabled,
    previousDateRange,
    selectedEmployeeId,
    calcScope,
    workSchedule,
    effectiveTimeZone,
    setDatePreset,
    setDateRange,
    setCompareEnabled,
    setSelectedEmployeeId,
    setCalcScope,
    setCommandPaletteOpen,
    openAiSummaryChat,
    exitDemoMode,
  } = useWorkspace();

  const { intervals, manualRequests, appRules } = useTelemetryData();

  const notifSummary = useMemo(() => {
    if (!analyticsUnlocked) {
      return { alerts: [], pendingManual: 0, unclassifiedCount: 0, total: 0 };
    }
    const scopedIds = new Set(scopedMembers.map((m) => m.id));
    const rangeIntervals = intervals.filter(
      (iv) =>
        scopedIds.has(iv.employeeId) &&
        isInDateRange(iv.startedAt, dateFrom, dateTo, workSchedule.timezone)
    );
    const alerts = computeProcrastinationAlerts(scopedMembers, rangeIntervals, workSchedule);
    const pendingManual = manualRequests.filter(
      (r) => scopedIds.has(r.employeeId) && r.status === "pending"
    ).length;
    const unclassifiedCount = findUnclassifiedItems(rangeIntervals, appRules).length;
    const total = alerts.length + pendingManual + (unclassifiedCount > 0 ? 1 : 0);
    return { alerts, pendingManual, unclassifiedCount, total };
  }, [analyticsUnlocked, scopedMembers, intervals, manualRequests, appRules, dateFrom, dateTo, workSchedule]);

  const statusBadge =
    syncStatus === "connected"
      ? { label: tx("Live Sync", "实时已连接", "即時已連線"), cls: "bg-[#DCFCE7] text-emerald-800 border-emerald-200" }
      : syncStatus === "simulator"
        ? { label: tx("Sample Demo", "隔离演示", "隔離展示"), cls: "bg-[#FFF3EB] text-[#FF6600] border-[#FFD5B8]" }
        : syncStatus === "connecting"
          ? { label: tx("Connecting...", "连接中...", "連線中..."), cls: "bg-[#FEF3C7] text-[#92400E] border-amber-200" }
          : session && !analyticsUnlocked
            ? { label: tx("Setup In Progress", "引导设置中", "設定進行中"), cls: "bg-[#FFF3EB] text-[#FF6600] border-[#FFD5B8]" }
            : { label: tx("Ready", "就绪", "就緒"), cls: "bg-zinc-100 text-zinc-600 border-[#E5E7EB]" };

  async function handleExitDemo() {
    await exitDemoMode();
    if (!realSession) {
      router.push("/login?mode=create");
    }
  }

  const presets: Array<{ id: DatePreset; label: string }> = [
    { id: "today", label: tx("Today", "今天", "今天") },
    { id: "week", label: tx("7 Days", "近7天", "近7天") },
    { id: "month", label: tx("30 Days", "近30天", "近30天") },
  ];

  const hasCustomMobileFilter =
    compareEnabled || (!onEmployeePage && selectedEmployeeId !== "ALL");

  return (
    <header className="min-h-16 py-2.5 bg-white border-b border-[#E5E7EB] px-3 sm:px-6 lg:sticky lg:top-0 z-20 no-print space-y-2">
      {/* Primary Row: Compact Single-Line Mobile Ergonomics + Full Desktop Toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {analyticsUnlocked ? (
            <>
              <div
                role="group"
                aria-label={tx("Date Range Presets", "快捷日期区间", "快捷日期區間")}
                className="inline-flex items-center gap-1.5 sm:gap-1 bg-[#F8F9FC] border border-[#E5E7EB] rounded-xl p-1 text-xs sm:text-[11px] font-bold"
              >
                {presets.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    data-testid={`range-${pr.id}`}
                    aria-pressed={datePreset === pr.id}
                    onClick={() => setDatePreset(pr.id)}
                    className={`min-h-[44px] min-w-[48px] sm:min-h-[32px] sm:min-w-0 px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap ${
                      datePreset === pr.id
                        ? "bg-[#09090B] text-white"
                        : "text-zinc-700 hover:text-[#09090B]"
                    }`}
                  >
                    {pr.label}
                  </button>
                ))}
              </div>

              {/* Mobile Collapsible Filter Trigger (< md) */}
              <button
                type="button"
                data-testid="mobile-filters-toggle"
                aria-expanded={mobileFiltersOpen}
                aria-label={tx("Toggle date and employee filters", "展开日期与员工筛选", "展開日期與員工篩選")}
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className={`md:hidden relative inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                  mobileFiltersOpen || hasCustomMobileFilter
                    ? "bg-[#FFF3EB] border-[#FF6600] text-[#FF6600]"
                    : "bg-[#F8F9FC] border-[#E5E7EB] text-zinc-700"
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                <span>{tx("Filters", "筛选", "篩選")}</span>
                {hasCustomMobileFilter && (
                  <span className="w-2 h-2 rounded-full bg-[#FF6600]" />
                )}
              </button>

              {/* Desktop Inline Date Range / Compare / Employee Filter (md+) */}
              <div className="hidden md:flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg px-2.5 py-1 min-h-[36px]">
                  <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span className="text-[10px] font-bold uppercase text-zinc-600">
                    {tx("From", "从", "從")}
                  </span>
                  <input
                    type="date"
                    aria-label="Start Date"
                    value={dateFrom}
                    onChange={(e) => {
                      const nextFrom = e.target.value;
                      if (nextFrom) setDateRange(nextFrom, nextFrom > dateTo ? nextFrom : dateTo);
                    }}
                    className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none tabular-nums cursor-pointer"
                  />
                  <span className="text-[10px] font-bold uppercase text-zinc-600">
                    {tx("To", "至", "至")}
                  </span>
                  <input
                    type="date"
                    aria-label="End Date"
                    value={dateTo}
                    onChange={(e) => {
                      const nextTo = e.target.value;
                      if (nextTo) setDateRange(nextTo < dateFrom ? nextTo : dateFrom, nextTo);
                    }}
                    className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none tabular-nums cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  data-testid="compare-period-toggle"
                  aria-pressed={compareEnabled}
                  aria-label={tx("Compare against previous period", "对比上一周期", "對比上一週期")}
                  onClick={() => setCompareEnabled(!compareEnabled)}
                  title={
                    previousDateRange
                      ? tx(
                          `Compare vs ${previousDateRange.from} – ${previousDateRange.to}`,
                          `对比上一周期 ${previousDateRange.from} – ${previousDateRange.to}`,
                          `對比上一週期 ${previousDateRange.from} – ${previousDateRange.to}`
                        )
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                    compareEnabled
                      ? "bg-[#FFF3EB] border-[#FF6600] text-[#FF6600]"
                      : "bg-[#F8F9FC] border-[#E5E7EB] text-zinc-700 hover:text-[#09090B]"
                  }`}
                >
                  <GitCompare className="w-3.5 h-3.5 shrink-0" />
                  <span>{tx("Compare", "环比", "環比")}</span>
                </button>

                <button
                  type="button"
                  data-testid="calc-scope-toggle"
                  aria-pressed={calcScope === "working_hours"}
                  onClick={() =>
                    setCalcScope(calcScope === "working_hours" ? "all_24h" : "working_hours")
                  }
                  title={
                    calcScope === "working_hours"
                      ? tx(
                          `Working-hours calculation active (${workSchedule.workStart}–${workSchedule.workEnd} · ${effectiveTimeZone} ${getTimeZoneOffsetLabel(effectiveTimeZone)}). 24h timeline remains recorded. Click to switch calculations to Full 24h.`,
                          `当前按工作时段计算效率（${workSchedule.workStart}–${workSchedule.workEnd} · ${effectiveTimeZone}）。24 小时轨迹持续记录，点击可切换为全天 24h 计算。`,
                          `目前按工作時段計算效率（${workSchedule.workStart}–${workSchedule.workEnd} · ${effectiveTimeZone}）。24 小時軌跡持續記錄，點擊可切換為全天 24h 計算。`
                        )
                      : tx(
                          `Full 24h calculation active (${effectiveTimeZone}). Click to scope calculations to working hours (${workSchedule.workStart}–${workSchedule.workEnd}).`,
                          `当前按全天 24 小时计算（${effectiveTimeZone}）。点击可切换为仅按工作时段（${workSchedule.workStart}–${workSchedule.workEnd}）计算。`,
                          `目前按全天 24 小時計算（${effectiveTimeZone}）。點擊可切換為僅按工作時段（${workSchedule.workStart}–${workSchedule.workEnd}）計算。`
                        )
                  }
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-mono font-bold tabular-nums transition-colors ${
                    calcScope === "working_hours"
                      ? "bg-[#FFF3EB] border-[#FF4D00] text-[#FF4D00]"
                      : "bg-[#F8F9FC] border-[#E5E7EB] text-zinc-700 hover:text-[#09090B]"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {calcScope === "working_hours"
                      ? `${workSchedule.workStart}–${workSchedule.workEnd}`
                      : tx("24h All", "全天 24h", "全天 24h")}
                  </span>
                </button>

                {!onEmployeePage && (
                  <div className="flex items-center gap-1.5 bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg px-2.5 py-1.5 min-h-[36px]">
                    <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <select
                      aria-label="Employee Filter"
                      value={selectedEmployeeId}
                      onChange={(e) => setSelectedEmployeeId(e.target.value)}
                      className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none cursor-pointer"
                    >
                      <option value="ALL">
                        {tx(`All Staff (${scopedMembers.length})`, `全部员工 (${scopedMembers.length})`, `全部員工 (${scopedMembers.length})`)}
                      </option>
                      {scopedMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.employeeCode ? `${m.employeeCode} · ` : ""}{m.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </>
          ) : session ? (
            <Link
              href="/onboarding"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FFF3EB] border border-[#FFD5B8] text-xs font-bold text-[#FF6600] hover:bg-orange-100"
            >
              <Rocket className="w-4 h-4 shrink-0" />
              {tx("Finish Setup to Unlock Analytics", "完成设置解锁监控看板", "完成設定解鎖監控看板")}
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => {
              if (!simulatorActive) void webrtcSync.syncNow();
            }}
            aria-label={statusBadge.label}
            title={
              simulatorActive
                ? tx("Isolated Demo Sandbox", "隔离演示模式", "隔離展示模式")
                : tx("Click to sync latest updates immediately", "点击立即拉取最新员工数据", "點擊立即拉取最新員工資料")
            }
            className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[32px] px-3 sm:px-2.5 py-1 rounded-full text-xs sm:text-[11px] font-semibold border transition-opacity hover:opacity-85 ${statusBadge.cls}`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>{statusBadge.label}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Automated Interval Productivity Summary Trigger */}
          {analyticsUnlocked && (
            <button
              type="button"
              data-testid="topbar-ai-summary-btn"
              aria-label={tx("Automated Interval Productivity Summary", "自动时段效率汇总通知", "自動時段效率彙總通知")}
              onClick={() => openAiSummaryChat({ autoSend: false })}
              title={tx(
                "Automated Time-Interval Productivity Notifications (Ctrl+J / ⌘J)",
                "各时段员工效率自动分析通知 (Ctrl+J / ⌘J)",
                "各時段員工效率自動分析通知 (Ctrl+J / ⌘J)"
              )}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-3 sm:px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-[#FFD5B8] bg-[#FFF3EB] text-xs font-bold text-[#FF6600] hover:bg-orange-100 transition-colors"
            >
              <Sparkles className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden md:inline">{tx("Reports", "效率通知", "效率通知")}</span>
            </button>
          )}

          {/* Global Search Cmd+K trigger */}
          <button
            type="button"
            data-testid="cmd-palette-trigger"
            aria-label={tx("Quick Search", "全局搜索", "全域搜尋")}
            onClick={() => setCommandPaletteOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-3 sm:px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] text-xs font-semibold text-zinc-700 hover:border-[#FF6600] hover:text-[#09090B]"
            title={tx("Quick Search (Ctrl+K / ⌘K)", "全局搜索 (Ctrl+K / ⌘K)", "全域搜尋 (Ctrl+K / ⌘K)")}
          >
            <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500" />
            <span className="hidden xl:inline">{tx("Search", "搜索", "搜尋")}</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-white border border-[#E5E7EB] rounded text-zinc-600">
              ⌘K
            </kbd>
          </button>

          {/* Actionable Notifications Center */}
          {analyticsUnlocked && (
            <div className="relative">
              <button
                type="button"
                data-testid="notifications-bell-btn"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={tx("Notifications", "待处理提醒", "待處理提醒")}
                aria-expanded={notifOpen}
                className="relative z-40 inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] text-zinc-700 hover:border-[#FF6600] hover:text-[#09090B]"
              >
                <Bell className="w-4 h-4" />
                {notifSummary.total > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold grid place-items-center tabular-nums">
                    {notifSummary.total}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30 bg-black/20 sm:bg-transparent"
                    onClick={() => setNotifOpen(false)}
                  />
                  <div
                    role="dialog"
                    aria-label={tx("Attention Needed", "待处理提醒", "待處理提醒")}
                    data-testid="notifications-popover"
                    className="fixed inset-x-3 top-28 sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-80 bg-white border border-[#E5E7EB] rounded-2xl shadow-2xl z-40 overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#09090B]">
                        {tx("Attention Needed", "待处理提醒", "待處理提醒")}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-600 tabular-nums">
                        {notifSummary.total}
                      </span>
                    </div>
                    <div className="divide-y divide-[#E5E7EB] max-h-72 overflow-y-auto text-xs">
                      {notifSummary.alerts.slice(0, 3).map((a) => (
                        <Link
                          key={a.employeeId}
                          href={`/employee?id=${encodeURIComponent(a.employeeId)}`}
                          onClick={() => setNotifOpen(false)}
                          className="flex items-start gap-2.5 px-4 py-3.5 min-h-[48px] hover:bg-[#F8F9FC]"
                        >
                          <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="font-bold text-[#09090B] truncate">
                              {a.displayName} · {a.sharePct}% {tx("distraction/idle", "分心/空闲", "分心/閒置")}
                            </div>
                            <div className="text-[11px] text-zinc-600 font-mono tabular-nums">
                              {formatHms(a.unproductiveSec)} {tx("off-task", "分心", "分心")} · {formatHms(a.idleSec)} {tx("idle", "空闲", "閒置")}
                            </div>
                          </div>
                        </Link>
                      ))}
                      {notifSummary.pendingManual > 0 && (
                        <Link
                          href="/timesheets"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-start gap-2.5 px-4 py-3.5 min-h-[48px] hover:bg-[#F8F9FC]"
                        >
                          <Clock className="w-4 h-4 text-[#FF6600] shrink-0 mt-0.5" />
                          <div>
                            <div className="font-bold text-[#09090B]">
                              {notifSummary.pendingManual}{" "}
                              {tx("Pending Offline Time Claim(s)", "条离线工时申请待审批", "筆離線工時申請待審批")}
                            </div>
                            <div className="text-[11px] text-zinc-600">
                              {tx("Review & approve in Timesheets →", "前往考勤与工时报表审批 →", "前往考勤與工時報表審批 →")}
                            </div>
                          </div>
                        </Link>
                      )}
                      {notifSummary.unclassifiedCount > 0 && (
                        <Link
                          href="/settings"
                          onClick={() => setNotifOpen(false)}
                          className="flex items-start gap-2.5 px-4 py-3.5 min-h-[48px] hover:bg-[#F8F9FC]"
                        >
                          <Sparkles className="w-4 h-4 text-[#FF6600] shrink-0 mt-0.5" />
                          <div>
                            <div className="font-bold text-[#09090B]">
                              {notifSummary.unclassifiedCount}{" "}
                              {tx("Unclassified App(s) / Domain(s)", "个新软件/网站待 AI 分类", "個新軟件/網站待 AI 分類")}
                            </div>
                            <div className="text-[11px] text-zinc-600">
                              {tx("Classify in 1 click in Rules & AI →", "前往效率规则一键分类 →", "前往效率規則一鍵分類 →")}
                            </div>
                          </div>
                        </Link>
                      )}
                      {notifSummary.total === 0 && (
                        <div className="px-4 py-6 text-center text-zinc-600">
                          {tx("All clear — no alerts or pending approvals.", "暂无待处理预警或审批事项。", "暫無待處理預警或審批事項。")}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Desktop Glass Theme Toggle + Single Glass Language Dropdown (hidden on < lg because AppShell mobile header already renders them) */}
          <div className="hidden lg:flex items-center gap-1.5">
            <ThemeToggle />
            <LanguageSwitcher />
          </div>

          <Link
            href="/glossary"
            aria-label={tx("Glossary & Chart Guide", "名词与图表说明", "名詞與圖表說明")}
            className="hidden sm:inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] text-xs font-semibold text-zinc-700 hover:border-[#FF6600]"
            title={tx("Glossary & Chart Guide", "名词与图表说明", "名詞與圖表說明")}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#FF6600]" />
            <span className="hidden xl:inline">{tx("Glossary", "说明", "說明")}</span>
          </Link>

          {simulatorActive ? (
            <button
              type="button"
              onClick={() => void handleExitDemo()}
              data-testid="exit-demo-create-btn"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
            >
              {realSession
                ? tx("Return to Real Workspace", "返回真实工作区", "返回真實工作區")
                : tx("Exit Demo & Create Company", "退出演示并创建公司", "退出展示並建立公司")}{" "}
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          ) : session ? (
            <Link
              href="/team"
              className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
            >
              <UserCheck className="w-3.5 h-3.5 text-[#FF6600] shrink-0" />
              <span className="hidden sm:inline">{session.orgName}</span>
              <span className="font-mono text-[#FF6600] font-bold tabular-nums">ID: {session.inviteCode}</span>
            </Link>
          ) : (
            <Link
              href="/login?mode=create"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
            >
              {tx("Create Account", "创建公司账号", "建立公司帳號")} <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
          )}
        </div>
      </div>

      {/* Expandable Mobile Date & Employee Filter Sheet (< md) */}
      {analyticsUnlocked && mobileFiltersOpen && (
        <div
          data-testid="mobile-filters-sheet"
          className="md:hidden pt-2 border-t border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 bg-[#F8F9FC] border border-[#E5E7EB] rounded-xl px-3 py-1.5 min-h-[48px]">
              <span className="text-[10px] font-bold uppercase text-zinc-600">
                {tx("From Date", "开始日期", "開始日期")}
              </span>
              <input
                type="date"
                aria-label="Mobile Start Date"
                value={dateFrom}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  if (nextFrom) setDateRange(nextFrom, nextFrom > dateTo ? nextFrom : dateTo);
                }}
                className="bg-transparent text-base font-semibold text-zinc-900 focus:outline-none tabular-nums w-full"
              />
            </label>
            <label className="flex flex-col gap-1 bg-[#F8F9FC] border border-[#E5E7EB] rounded-xl px-3 py-1.5 min-h-[48px]">
              <span className="text-[10px] font-bold uppercase text-zinc-600">
                {tx("To Date", "结束日期", "結束日期")}
              </span>
              <input
                type="date"
                aria-label="Mobile End Date"
                value={dateTo}
                onChange={(e) => {
                  const nextTo = e.target.value;
                  if (nextTo) setDateRange(nextTo < dateFrom ? nextTo : dateFrom, nextTo);
                }}
                className="bg-transparent text-base font-semibold text-zinc-900 focus:outline-none tabular-nums w-full"
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            {!onEmployeePage && (
              <div className="flex-1 min-w-0 flex items-center gap-2 bg-[#F8F9FC] border border-[#E5E7EB] rounded-xl px-3 min-h-[44px]">
                <Users className="w-4 h-4 text-zinc-500 shrink-0" />
                <select
                  aria-label="Mobile Employee Filter"
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="w-full min-w-0 bg-transparent text-base font-semibold text-zinc-900 focus:outline-none"
                >
                  <option value="ALL">
                    {tx(`All Staff (${scopedMembers.length})`, `全部员工 (${scopedMembers.length})`, `全部員工 (${scopedMembers.length})`)}
                  </option>
                  {scopedMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.employeeCode ? `${m.employeeCode} · ` : ""}{m.displayName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              aria-pressed={compareEnabled}
              onClick={() => setCompareEnabled(!compareEnabled)}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border text-xs font-bold shrink-0 ${
                compareEnabled
                  ? "bg-[#FFF3EB] border-[#FF6600] text-[#FF6600]"
                  : "bg-[#F8F9FC] border-[#E5E7EB] text-zinc-700"
              }`}
            >
              <GitCompare className="w-4 h-4 shrink-0" />
              <span>{tx("Compare", "环比", "環比")}</span>
            </button>

            <button
              type="button"
              aria-pressed={calcScope === "working_hours"}
              onClick={() =>
                setCalcScope(calcScope === "working_hours" ? "all_24h" : "working_hours")
              }
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border text-xs font-mono font-bold tabular-nums shrink-0 ${
                calcScope === "working_hours"
                  ? "bg-[#FFF3EB] border-[#FF4D00] text-[#FF4D00]"
                  : "bg-[#F8F9FC] border-[#E5E7EB] text-zinc-700"
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {calcScope === "working_hours"
                  ? `${workSchedule.workStart}–${workSchedule.workEnd}`
                  : tx("24h All", "全天 24h", "全天 24h")}
              </span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
});
