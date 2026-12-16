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
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import {
  computeProcrastinationAlerts,
  findUnclassifiedItems,
  formatHms,
  isInDateRange,
} from "@/lib/db";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { webrtcSync } from "@/lib/webrtcSync";
import { DatePreset, useWorkspace } from "@/lib/workspaceContext";

export function TopFilterBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { tx } = useI18n();
  const onEmployeePage = pathname === "/employee";
  const [notifOpen, setNotifOpen] = useState(false);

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
    setDatePreset,
    setDateRange,
    setCompareEnabled,
    setSelectedEmployeeId,
    setCommandPaletteOpen,
    exitDemoMode,
  } = useWorkspace();

  const { intervals, manualRequests, appRules } = useTelemetryData();

  const notifSummary = useMemo(() => {
    if (!analyticsUnlocked) {
      return { alerts: [], pendingManual: 0, unclassifiedCount: 0, total: 0 };
    }
    const scopedIds = new Set(scopedMembers.map((m) => m.id));
    const rangeIntervals = intervals.filter(
      (iv) => scopedIds.has(iv.employeeId) && isInDateRange(iv.startedAt, dateFrom, dateTo)
    );
    const alerts = computeProcrastinationAlerts(scopedMembers, rangeIntervals);
    const pendingManual = manualRequests.filter(
      (r) => scopedIds.has(r.employeeId) && r.status === "pending"
    ).length;
    const unclassifiedCount = findUnclassifiedItems(rangeIntervals, appRules).length;
    const total = alerts.length + pendingManual + (unclassifiedCount > 0 ? 1 : 0);
    return { alerts, pendingManual, unclassifiedCount, total };
  }, [analyticsUnlocked, scopedMembers, intervals, manualRequests, appRules, dateFrom, dateTo]);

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

  return (
    <header className="min-h-16 py-2 bg-white border-b border-[#E5E7EB] px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20 flex-wrap no-print">
      <div className="flex items-center gap-2 flex-wrap">
        {analyticsUnlocked ? (
          <>
            <div className="inline-flex items-center bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg p-0.5 text-[11px] font-bold">
              {presets.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  data-testid={`range-${pr.id}`}
                  onClick={() => setDatePreset(pr.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-md transition-colors ${
                    datePreset === pr.id
                      ? "bg-[#09090B] text-white"
                      : "text-zinc-600 hover:text-[#09090B]"
                  }`}
                >
                  {pr.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg px-2.5 py-1 min-h-[36px]">
              <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="text-[10px] font-bold uppercase text-zinc-400 hidden sm:inline">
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
              <span className="text-[10px] font-bold uppercase text-zinc-400">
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
                  : "bg-[#F8F9FC] border-[#E5E7EB] text-zinc-600 hover:text-[#09090B]"
              }`}
            >
              <GitCompare className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">{tx("Compare", "环比", "環比")}</span>
            </button>

            {!onEmployeePage && (
              <div className="flex items-center gap-1.5 bg-[#F8F9FC] border border-[#E5E7EB] rounded-lg px-2.5 py-1.5 min-h-[36px]">
                <Users className="w-3.5 h-3.5 text-zinc-400" />
                <select
                  aria-label="Employee Filter"
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none max-w-[140px] sm:max-w-none cursor-pointer"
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
          </>
        ) : session ? (
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFF3EB] border border-[#FFD5B8] text-xs font-bold text-[#FF6600] hover:bg-orange-100"
          >
            <Rocket className="w-3.5 h-3.5" />
            {tx("Finish Setup to Unlock Analytics", "完成设置解锁监控看板", "完成設定解鎖監控看板")}
          </Link>
        ) : null}

        <button
          type="button"
          onClick={() => {
            if (!simulatorActive) void webrtcSync.syncNow();
          }}
          title={
            simulatorActive
              ? tx("Isolated Demo Sandbox", "隔离演示模式", "隔離展示模式")
              : tx("Click to sync latest updates immediately", "点击立即拉取最新员工数据", "點擊立即拉取最新員工資料")
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-opacity hover:opacity-85 ${statusBadge.cls}`}
        >
          <Radio className="w-3 h-3" />
          {statusBadge.label}
        </button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {/* Global Search Cmd+K trigger */}
        <button
          type="button"
          data-testid="cmd-palette-trigger"
          onClick={() => setCommandPaletteOpen(true)}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] text-xs font-semibold text-zinc-600 hover:border-[#FF6600] hover:text-[#09090B]"
          title={tx("Quick Search (Ctrl+K / ⌘K)", "全局搜索 (Ctrl+K / ⌘K)", "全域搜尋 (Ctrl+K / ⌘K)")}
        >
          <Search className="w-3.5 h-3.5 text-zinc-400" />
          <span className="hidden xl:inline">{tx("Search", "搜索", "搜尋")}</span>
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-white border border-[#E5E7EB] rounded text-zinc-500">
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
              aria-label="Notifications"
              className="relative z-40 inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] text-zinc-600 hover:border-[#FF6600] hover:text-[#09090B]"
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
                  className="fixed inset-0 z-30"
                  onClick={() => setNotifOpen(false)}
                />
                <div
                  data-testid="notifications-popover"
                  className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white border border-[#E5E7EB] rounded-xl shadow-xl z-40 overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
                    <span className="text-xs font-bold text-[#09090B]">
                      {tx("Attention Needed", "待处理提醒", "待處理提醒")}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                      {notifSummary.total}
                    </span>
                  </div>
                  <div className="divide-y divide-[#E5E7EB] max-h-72 overflow-y-auto text-xs">
                    {notifSummary.alerts.slice(0, 3).map((a) => (
                      <Link
                        key={a.employeeId}
                        href={`/employee?id=${encodeURIComponent(a.employeeId)}`}
                        onClick={() => setNotifOpen(false)}
                        className="flex items-start gap-2.5 px-4 py-3 hover:bg-[#F8F9FC]"
                      >
                        <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-bold text-[#09090B] truncate">
                            {a.displayName} · {a.sharePct}% {tx("distraction/idle", "分心/空闲", "分心/閒置")}
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                            {formatHms(a.unproductiveSec)} {tx("off-task", "分心", "分心")} · {formatHms(a.idleSec)} {tx("idle", "空闲", "閒置")}
                          </div>
                        </div>
                      </Link>
                    ))}
                    {notifSummary.pendingManual > 0 && (
                      <Link
                        href="/timesheets"
                        onClick={() => setNotifOpen(false)}
                        className="flex items-start gap-2.5 px-4 py-3 hover:bg-[#F8F9FC]"
                      >
                        <Clock className="w-4 h-4 text-[#FF6600] shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-[#09090B]">
                            {notifSummary.pendingManual}{" "}
                            {tx("Pending Offline Time Claim(s)", "条离线工时申请待审批", "筆離線工時申請待審批")}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {tx("Review & approve in Timesheets →", "前往考勤与工时报表审批 →", "前往考勤與工時報表審批 →")}
                          </div>
                        </div>
                      </Link>
                    )}
                    {notifSummary.unclassifiedCount > 0 && (
                      <Link
                        href="/settings"
                        onClick={() => setNotifOpen(false)}
                        className="flex items-start gap-2.5 px-4 py-3 hover:bg-[#F8F9FC]"
                      >
                        <Sparkles className="w-4 h-4 text-[#FF6600] shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-[#09090B]">
                            {notifSummary.unclassifiedCount}{" "}
                            {tx("Unclassified App(s) / Domain(s)", "个新软件/网站待 AI 分类", "個新軟件/網站待 AI 分類")}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {tx("Classify in 1 click in Rules & AI →", "前往效率规则一键分类 →", "前往效率規則一鍵分類 →")}
                          </div>
                        </div>
                      </Link>
                    )}
                    {notifSummary.total === 0 && (
                      <div className="px-4 py-6 text-center text-zinc-500">
                        {tx("All clear — no alerts or pending approvals.", "暂无待处理预警或审批事项。", "暫無待處理預警或審批事項。")}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        <LanguageSwitcher />

        <Link
          href="/glossary"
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
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            {realSession
              ? tx("Return to Real Workspace", "返回真实工作区", "返回真實工作區")
              : tx("Exit Demo & Create Company", "退出演示并创建公司", "退出展示並建立公司")}{" "}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : session ? (
          <Link
            href="/team"
            className="inline-flex items-center gap-2 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
          >
            <UserCheck className="w-3.5 h-3.5 text-[#FF6600]" />
            <span className="hidden sm:inline">{session.orgName}</span>
            <span className="font-mono text-[#FF6600] font-bold">ID: {session.inviteCode}</span>
          </Link>
        ) : (
          <Link
            href="/login?mode=create"
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            {tx("Create Account", "创建公司账号", "建立公司帳號")} <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
    </header>
  );
}
