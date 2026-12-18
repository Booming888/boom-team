"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Globe,
  Laptop,
  MousePointer,
  Sparkles,
  X,
} from "lucide-react";
import {
  EmployeeHolisticSnapshot,
  formatHm,
  formatHms,
  formatShortHm,
  OrgMember,
  PeerPresence,
  ScreenshotMeta,
  TimelineVisualCategory,
} from "@pulselite/protocol";
import { CardLiveState } from "./EmployeePulseCard";
import { SyncWatermark } from "@/lib/db";
import { useI18n } from "@/lib/i18n";

export interface QuickPeekEmployeeItem {
  member: OrgMember;
  peer?: PeerPresence;
  wm?: SyncWatermark;
  state: CardLiveState;
  empSec: number;
  productivityPct: number;
  holisticSnapshot: EmployeeHolisticSnapshot;
  latestScreenshot: ScreenshotMeta | null;
  recentScreenshots?: ScreenshotMeta[];
  screenshotCount: number;
}

interface EmployeeQuickPeekDrawerProps {
  item: QuickPeekEmployeeItem | null;
  currentIndex: number;
  totalCount: number;
  timeZone?: string | null;
  workStart?: string | null;
  workEnd?: string | null;
  breakEnabled?: boolean;
  breakStart?: string | null;
  breakEnd?: string | null;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onInspectScreenshot: (shot: ScreenshotMeta) => void;
  onOpenIntervalReport: (memberId: string) => void;
}

const TIMELINE_COLORS: Record<TimelineVisualCategory, string> = {
  productive: "#16A36A",
  meeting: "#0EA5E9",
  neutral: "#737373",
  idle: "#F2A900",
  unproductive: "#E5484D",
};

export const EmployeeQuickPeekDrawer = React.memo(function EmployeeQuickPeekDrawer({
  item,
  currentIndex,
  totalCount,
  timeZone,
  workStart = "09:00",
  workEnd = "18:00",
  breakEnabled = false,
  breakStart = "12:00",
  breakEnd = "13:00",
  onClose,
  onPrev,
  onNext,
  onInspectScreenshot,
  onOpenIntervalReport,
}: EmployeeQuickPeekDrawerProps) {
  const { tx } = useI18n();

  useEffect(() => {
    if (!item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && totalCount > 1) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && totalCount > 1) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [item, totalCount, onClose, onPrev, onNext]);

  if (!item) return null;

  const {
    member,
    peer,
    state,
    empSec,
    productivityPct,
    holisticSnapshot: snapshot,
    latestScreenshot,
    recentScreenshots = [],
    screenshotCount,
  } = item;

  const profileHref = `/employee?id=${encodeURIComponent(member.id)}`;
  const initials =
    member.displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || member.displayName.slice(0, 2).toUpperCase();

  const statusMeta =
    state === "active"
      ? {
          label: tx("Active Now", "正在工作", "正在工作"),
          cls: "bg-[#DCFCE7] text-[#15803D] border-emerald-200",
          dot: "bg-[#16A36A]",
        }
      : state === "meeting"
        ? {
            label: tx("In Meeting", "会议中", "會議中"),
            cls: "bg-[#E0F2FE] text-[#0369A1] border-sky-200",
            dot: "bg-[#0EA5E9]",
          }
        : state === "idle"
          ? {
              label: tx("Idle", "空闲", "閒置"),
              cls: "bg-[#FEF3C7] text-[#92400E] border-amber-200",
              dot: "bg-[#F2A900]",
            }
          : state === "pending_setup"
            ? {
                label: tx("Pending Setup", "待安装", "待安裝"),
                cls: "bg-[#FFF1EB] text-[#C2410C] border-orange-200",
                dot: "bg-[#FF4D00]",
              }
            : {
                label: tx("Offline", "离线", "離線"),
                cls: "bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
                dot: "bg-zinc-400",
              };

  const maxSparkSec = Math.max(8 * 3600, ...snapshot.sparkline.map((pt) => pt.sec));
  const shotsToDisplay =
    recentScreenshots.length > 0
      ? recentScreenshots
      : latestScreenshot
        ? [latestScreenshot]
        : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${member.displayName} Quick Monitor`}
      data-testid="employee-quick-peek-drawer"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/55 backdrop-blur-[2px] no-print"
    >
      <section
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[490px] max-h-[90dvh] sm:max-h-none sm:h-dvh bg-white dark:bg-[#181818] text-[#111111] dark:text-white rounded-t-2xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-[#EAEAEA] dark:border-[#303030] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Instant-Switch Header */}
        <header className="px-4 sm:px-5 py-3.5 bg-[#111111] text-white border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#202020] text-[#FF4D00] font-extrabold text-xs grid place-items-center border border-[#303030] shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="font-bold text-sm sm:text-base text-white truncate">
                  {member.displayName}
                </h2>
                {member.employeeCode && (
                  <span className="px-1.5 py-0.5 rounded bg-[#262626] text-zinc-300 font-mono text-[10px] font-bold">
                    {member.employeeCode}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-zinc-400">
                <span className="capitalize">{member.teamId}</span>
                <span>·</span>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${statusMeta.cls}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                  {statusMeta.label}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {totalCount > 1 && (
              <div className="inline-flex items-center rounded-xl bg-[#1C1C1C] border border-[#303030] p-0.5">
                <button
                  type="button"
                  onClick={onPrev}
                  data-testid="quick-peek-prev-btn"
                  aria-label={tx("Previous employee", "上一位员工", "上一位員工")}
                  className="w-9 h-9 rounded-lg grid place-items-center text-zinc-300 hover:text-white hover:bg-[#2A2A2A]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-1.5 font-mono text-[10px] text-zinc-400 tabular-nums">
                  {currentIndex + 1}/{totalCount}
                </span>
                <button
                  type="button"
                  onClick={onNext}
                  data-testid="quick-peek-next-btn"
                  aria-label={tx("Next employee", "下一位员工", "下一位員工")}
                  className="w-9 h-9 rounded-lg grid place-items-center text-zinc-300 hover:text-white hover:bg-[#2A2A2A]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              data-testid="quick-peek-close-btn"
              aria-label={tx("Close quick monitor", "关闭快速预览", "關閉快速預覽")}
              className="w-10 h-10 rounded-xl bg-[#1C1C1C] border border-[#303030] grid place-items-center text-zinc-300 hover:text-white hover:border-[#FF4D00]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Instant Telemetry Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {/* Live Foreground Workstation Context */}
          <div className="p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Laptop className="w-3.5 h-3.5 text-[#FF4D00]" />
                {tx("Live Workstation Activity", "当前实时电脑窗口", "目前即時電腦視窗")}
              </span>
              {typeof peer?.idleSec === "number" && peer.idleSec >= 60 && (
                <span className="text-amber-600 font-mono tabular-nums">
                  {tx("Mouse Idle", "键鼠静止", "鍵鼠靜止")} {Math.floor(peer.idleSec / 60)}m
                </span>
              )}
            </div>
            {peer && (state === "active" || state === "meeting" || state === "idle") ? (
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap text-xs font-bold text-[#111111] dark:text-white">
                  <span>{peer.currentApp || tx("Active Desktop", "桌面活动中", "桌面活動中")}</span>
                  {peer.currentDomain && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] font-mono text-[11px] font-semibold text-[#FF4D00]">
                      <Globe className="w-3 h-3" />
                      {peer.currentDomain}
                    </span>
                  )}
                </div>
                {(peer.currentTitle || peer.currentUrl) && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 break-words line-clamp-2">
                    {peer.currentTitle || peer.currentUrl}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {snapshot.topActivities[0]
                  ? `${tx("Last active in", "最近活动于", "最近活動於")}: ${snapshot.topActivities[0].label}`
                  : tx("No live foreground window right now.", "当前暂无实时前台活动窗口。", "目前暫無即時前台活動視窗。")}
              </p>
            )}
          </div>

          {/* 4 Instant KPI Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030]">
              <div className="text-[10px] font-bold uppercase text-zinc-500 dark:text-zinc-400">
                {tx("Tracked Time", "记录工时", "記錄工時")}
              </div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-[#111111] dark:text-white mt-0.5">
                {formatHms(empSec)}
              </div>
              <div className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                {snapshot.outsideShiftSec > 60
                  ? `+${formatShortHm(snapshot.outsideShiftSec)} ${tx("after-hours", "班外加班", "班外加班")}`
                  : `${workStart}–${workEnd}`}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030]">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-zinc-500 dark:text-zinc-400">
                <span>{tx("Focus Score", "专注效率", "專注效率")}</span>
                {snapshot.riskLevel !== "none" && (
                  <AlertTriangle className="w-3.5 h-3.5 text-[#E5484D]" />
                )}
              </div>
              <div
                className={`text-lg font-extrabold font-mono tabular-nums mt-0.5 ${
                  productivityPct >= 75
                    ? "text-[#16A36A]"
                    : productivityPct >= 50
                      ? "text-[#F2A900]"
                      : "text-[#E5484D]"
                }`}
              >
                {productivityPct}%
              </div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                {tx("Productive:", "高效：", "高效：")} {formatShortHm(snapshot.productiveSec)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030]">
              <div className="text-[10px] font-bold uppercase text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#FF4D00]" />
                {tx("Clock In → Out", "首末打卡", "首末打卡")}
              </div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-[#111111] dark:text-white mt-1">
                {snapshot.clockIn} → {snapshot.clockOut}
              </div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                {tx("Active days:", "活跃天数：", "活躍天數：")} {snapshot.activeDays}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030]">
              <div className="text-[10px] font-bold uppercase text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                <MousePointer className="w-3 h-3 text-[#FF4D00]" />
                {tx("Input & Alerts", "键鼠与分心", "鍵鼠與分心")}
              </div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-[#111111] dark:text-white mt-1">
                {snapshot.activeInputPct}% {tx("input", "活跃", "活躍")}
              </div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                {tx("Idle:", "空闲：", "閒置：")} {formatShortHm(snapshot.idleSec)} ·{" "}
                {tx("Alert:", "分心：", "分心：")} {formatShortHm(snapshot.unproductiveSec)}
              </div>
            </div>
          </div>

          {/* Visual Screen Proofs Strip (Tap any shot to zoom in full-res Lightbox) */}
          {shotsToDisplay.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 inline-flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#FF4D00]" />
                  {tx("Recent Screen Proofs", "最新屏幕截图凭据", "最新螢幕截圖憑證")}
                </span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {screenshotCount} {tx("captures", "张", "張")}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {shotsToDisplay.slice(0, 4).map((shot) => (
                  <button
                    key={shot.id}
                    type="button"
                    onClick={() => onInspectScreenshot(shot)}
                    className="group relative aspect-video rounded-xl overflow-hidden bg-[#111111] border border-[#EAEAEA] dark:border-[#303030] hover:border-[#FF4D00] text-left"
                  >
                    {shot.thumbBase64 ? (
                      <img
                        src={`data:image/webp;base64,${shot.thumbBase64}`}
                        alt={shot.activeApp || "Screen capture"}
                        className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full grid place-items-center text-zinc-500">
                        <Camera className="w-5 h-5" />
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between gap-1 text-[10px] text-white">
                      <span className="truncate font-medium">
                        {shot.activeApp || shot.activeDomain || "Screen"}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatHm(shot.capturedAt, timeZone)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 24-Hour Continuous Activity Strip */}
          <div className="p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#111111] dark:text-white">
                {tx("24-Hour Activity Strip", "24 小时工作轨迹", "24 小時工作軌跡")}
              </span>
              <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                {snapshot.anchorDateIso}
              </span>
            </div>
            <div className="relative h-5 w-full rounded-md bg-white dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#303030] overflow-hidden">
              {snapshot.workEndPct > snapshot.workStartPct && (
                <>
                  <div
                    style={{ left: `${snapshot.workStartPct}%` }}
                    className="absolute inset-y-0 w-px border-l border-dashed border-[#FF4D00]/80 z-10 pointer-events-none"
                  />
                  <div
                    style={{ left: `${snapshot.workEndPct}%` }}
                    className="absolute inset-y-0 w-px border-l border-dashed border-[#FF4D00]/80 z-10 pointer-events-none"
                  />
                </>
              )}
              {snapshot.breakEnabled && snapshot.breakEndPct > snapshot.breakStartPct && (
                <div
                  style={{
                    left: `${snapshot.breakStartPct}%`,
                    width: `${snapshot.breakEndPct - snapshot.breakStartPct}%`,
                  }}
                  title={tx("Lunch / Break Excluded", "午休豁免时段", "午休豁免時段")}
                  className="absolute inset-y-0 bg-amber-400/20 dark:bg-amber-500/15 border-x border-dashed border-amber-500/60 pointer-events-none"
                />
              )}
              {snapshot.timelineBlocks.map((blk, idx) => (
                <div
                  key={`${blk.startSec}-${idx}`}
                  title={`${blk.startHm}–${blk.endHm} · ${blk.label}`}
                  style={{
                    left: `${blk.startPct}%`,
                    width: `${Math.max(0.6, blk.widthPct)}%`,
                    backgroundColor: TIMELINE_COLORS[blk.category],
                  }}
                  className="absolute inset-y-0.5 rounded-[2px]"
                />
              ))}
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 tabular-nums">
              <span>00:00</span>
              <span className="text-[#FF4D00] font-semibold">
                {workStart}–{workEnd}
                {breakEnabled ? ` (☕ ${breakStart}–${breakEnd})` : ""}
              </span>
              <span>24:00</span>
            </div>
          </div>

          {/* 7-Day Output Sparkline */}
          <div className="p-3.5 rounded-xl bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#111111] dark:text-white">
                {tx("7-Day Weekly Output", "本周 7 天工时趋势", "本週 7 天工時趨勢")}
              </span>
              <span className="font-mono text-xs font-bold text-[#FF4D00] tabular-nums">
                {snapshot.weeklyFormatted}
              </span>
            </div>
            <div className="h-12 flex items-end gap-1.5 pt-1">
              {snapshot.sparkline.map((pt) => {
                const hPct =
                  pt.sec > 0
                    ? Math.max(14, Math.min(100, Math.round((pt.sec / maxSparkSec) * 100)))
                    : 8;
                return (
                  <div
                    key={pt.dateIso}
                    title={`${pt.dayLabel} (${pt.dateIso}): ${formatHms(pt.sec)}`}
                    className="flex-1 h-full flex flex-col justify-end items-center gap-1"
                  >
                    <div
                      style={{ height: `${hPct}%` }}
                      className={`w-full rounded-t-[3px] ${
                        pt.sec === 0
                          ? "bg-zinc-200 dark:bg-zinc-800"
                          : pt.isAnchorDay
                            ? "bg-[#FF4D00]"
                            : "bg-[#111111] dark:bg-zinc-400"
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-7 text-center text-[10px] font-mono text-zinc-500">
              {snapshot.sparkline.map((pt) => (
                <span
                  key={pt.dateIso}
                  className={pt.isAnchorDay ? "font-bold text-[#FF4D00]" : ""}
                >
                  {pt.dayLabel}
                </span>
              ))}
            </div>
          </div>

          {/* Top Apps, Files & Websites */}
          <div className="p-3.5 rounded-xl bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[#111111] dark:text-white inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#FF4D00]" />
                {tx("Top Apps, Files & Websites", "主要软件、文档与网站", "主要軟體、文件與網站")}
              </span>
            </div>
            {snapshot.topActivities.length > 0 ? (
              <div className="space-y-2">
                {snapshot.topActivities.map((act, idx) => {
                  const barColor = act.isMeeting
                    ? "#0EA5E9"
                    : act.score > 0
                      ? "#16A36A"
                      : act.score < 0
                        ? "#E5484D"
                        : "#737373";
                  return (
                    <div key={`${act.label}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-[#111111] dark:text-zinc-200">
                          {act.label}
                        </span>
                        <span className="font-mono text-[11px] font-bold tabular-nums shrink-0">
                          {formatShortHm(act.durationSec)} ({act.sharePct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                        <div
                          style={{ width: `${Math.max(4, act.sharePct)}%`, backgroundColor: barColor }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                {tx("No recorded app sessions in this range yet.", "该时段暂无软件或网站活动记录。", "該時段暫無軟體或網站活動紀錄。")}
              </p>
            )}
          </div>
        </div>

        {/* Sticky Bottom Instant Actions */}
        <footer className="p-3.5 sm:px-5 bg-[#F7F7F5] dark:bg-[#141414] border-t border-[#EAEAEA] dark:border-[#303030] pb-safe flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenIntervalReport(member.id);
            }}
            data-testid="quick-peek-interval-report-btn"
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#EAEAEA] dark:border-[#303030] bg-white dark:bg-[#202020] text-xs font-bold text-[#111111] dark:text-white hover:border-[#FF4D00] inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#FF4D00]" />
            <span>{tx("Interval Summary", "时段效率汇总", "時段效率彙總")}</span>
          </button>

          <Link
            href={profileHref}
            prefetch
            data-testid="quick-peek-full-profile-link"
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#FF4D00] text-white text-xs font-bold hover:bg-[#E04400] inline-flex items-center justify-center gap-1.5 shadow-xs"
          >
            <span>{tx("Full Audit & Evidence Log", "查看完整时间轴与证据", "查看完整時間軸與證據")}</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </footer>
      </section>
    </div>
  );
});
