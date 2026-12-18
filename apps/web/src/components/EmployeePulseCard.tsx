"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Camera,
  Clock,
  Copy,
  FileText,
  Globe,
  Laptop,
  MousePointer,
  PauseCircle,
  Video,
} from "lucide-react";
import {
  compareSemver,
  EmployeeHolisticSnapshot,
  formatHm,
  formatHms,
  formatShortHm,
  OrgMember,
  PeerPresence,
  ScreenshotMeta,
  TimelineVisualCategory,
} from "@pulselite/protocol";
import { SyncWatermark } from "@/lib/db";
import { LATEST_AGENT_VERSION } from "@/lib/agentRelease";
import { useI18n } from "@/lib/i18n";

export type CardLiveState = "active" | "meeting" | "idle" | "offline" | "pending_setup";

export interface CardPropertiesConfig {
  showCover: boolean;
  showKpis: boolean;
  showTimeline24h: boolean;
  showSparkline: boolean;
  showTopApps: boolean;
}

export const DEFAULT_CARD_PROPERTIES: CardPropertiesConfig = {
  showCover: true,
  showKpis: true,
  showTimeline24h: true,
  showSparkline: true,
  showTopApps: true,
};

interface EmployeePulseCardProps {
  member: OrgMember;
  peer?: PeerPresence;
  watermark?: SyncWatermark;
  state: CardLiveState;
  snapshot: EmployeeHolisticSnapshot;
  latestScreenshot?: ScreenshotMeta | null;
  screenshotCount?: number;
  cardProperties?: CardPropertiesConfig;
  pairLink?: string;
  copiedEmpId?: string;
  onCopyPairLink?: (member: OrgMember, link: string) => void;
  onInspectScreenshot?: (shot: ScreenshotMeta) => void;
  onQuickPeek?: (memberId: string) => void;
}

const TIMELINE_COLORS: Record<TimelineVisualCategory, string> = {
  productive: "#16A36A",
  meeting: "#0EA5E9",
  neutral: "#818CF8",
  idle: "#F2A900",
  unproductive: "#E5484D",
};

function formatTimeHm(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return "";
  return formatHm(ts);
}

export const EmployeePulseCard = React.memo(function EmployeePulseCard({
  member,
  peer,
  watermark,
  state,
  snapshot,
  latestScreenshot,
  screenshotCount = 0,
  cardProperties = DEFAULT_CARD_PROPERTIES,
  pairLink,
  copiedEmpId,
  onCopyPairLink,
  onInspectScreenshot,
  onQuickPeek,
}: EmployeePulseCardProps) {
  const router = useRouter();
  const { tx } = useI18n();
  const [hoveredSegment, setHoveredSegment] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [hoveredBlockIdx, setHoveredBlockIdx] = useState<number | null>(null);

  const profileHref = `/employee?id=${encodeURIComponent(member.id)}`;

  const initials =
    member.displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || member.displayName.slice(0, 2).toUpperCase();

  const liveBadge = (() => {
    switch (state) {
      case "active":
        return {
          label: tx("Active", "工作中", "工作中"),
          pill: "bg-[#DCFCE7] text-[#15803D] border-emerald-200",
          dot: "bg-[#22C55E]",
          rail: "bg-[#22C55E]",
          pulse: true,
        };
      case "meeting":
        return {
          label: tx("In Meeting", "会议中", "會議中"),
          pill: "bg-[#E0F2FE] text-[#0369A1] border-sky-200",
          dot: "bg-[#0EA5E9]",
          rail: "bg-[#0EA5E9]",
          pulse: true,
        };
      case "idle":
        return {
          label: tx("Idle", "空闲", "閒置"),
          pill: "bg-[#FEF3C7] text-[#92400E] border-amber-200",
          dot: "bg-[#F59E0B]",
          rail: "bg-[#F59E0B]",
          pulse: false,
        };
      case "pending_setup":
        return {
          label: tx("Pending Setup", "待安装", "待安裝"),
          pill: "bg-[#FFF3EB] text-[#C2410C] border-orange-200",
          dot: "bg-[#FF6600]",
          rail: "bg-[#FF6600]",
          pulse: false,
        };
      default:
        return {
          label: tx("Offline", "离线", "離線"),
          pill: "bg-zinc-100 dark:bg-[#252525] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-[#383838]",
          dot: "bg-zinc-400",
          rail: "bg-zinc-300 dark:bg-zinc-600",
          pulse: false,
        };
    }
  })();

  const utilBadgeCls =
    snapshot.utilizationPct >= 75
      ? "bg-[#DCFCE7] text-[#15803D] border-emerald-200"
      : snapshot.utilizationPct >= 50
        ? "bg-[#FEF3C7] text-[#92400E] border-amber-200"
        : snapshot.rangeTotalSec === 0 && snapshot.weeklySec === 0
          ? "bg-zinc-100 text-zinc-500 border-zinc-200"
          : "bg-[#FEE2E2] text-[#B91C1C] border-rose-200";

  const maxSparkSec = Math.max(8 * 3600, ...snapshot.sparkline.map((pt) => pt.sec));
  const totalBarSec = snapshot.rangeTotalSec;

  const segments = [
    {
      key: "productive",
      label: tx("Focus", "高效", "高效"),
      color: "#22C55E",
      pct: Math.max(0, snapshot.productivePct - snapshot.meetingPct),
      sec: snapshot.focusedOnlySec,
    },
    {
      key: "meeting",
      label: tx("Meeting", "会议", "會議"),
      color: "#0EA5E9",
      pct: snapshot.meetingPct,
      sec: snapshot.meetingSec,
    },
    {
      key: "neutral",
      label: tx("Neutral", "中立", "中立"),
      color: "#818CF8",
      pct: snapshot.neutralPct,
      sec: snapshot.neutralSec,
    },
    {
      key: "idle",
      label: tx("Idle", "空闲", "閒置"),
      color: "#F59E0B",
      pct: snapshot.idlePct,
      sec: snapshot.idleSec,
    },
    {
      key: "unproductive",
      label: tx("Alert", "分心", "分心"),
      color: "#EF4444",
      pct: snapshot.unproductivePct,
      sec: snapshot.unproductiveSec,
    },
  ];

  const activeSegInfo = segments.find((s) => s.key === hoveredSegment) ?? null;
  const activeDayInfo = hoveredDay !== null ? snapshot.sparkline[hoveredDay] ?? null : null;
  const activeBlockInfo =
    hoveredBlockIdx !== null ? snapshot.timelineBlocks[hoveredBlockIdx] ?? null : null;

  const lastSeenTs = peer?.lastSeenAt || watermark?.lastSeenOnlineAt || snapshot.lastSeenTs || 0;
  const hasLiveContext = Boolean(
    peer && (state === "active" || state === "meeting" || state === "idle")
  );
  const hasThumb = Boolean(cardProperties.showCover && latestScreenshot?.thumbBase64);

  const syncLabel =
    watermark?.syncSource === "webrtc" || watermark?.syncSource === "edge"
      ? tx("Live Sync", "实时同步", "即時同步")
      : watermark?.syncSource === "drive"
        ? tx("Drive Synced", "云盘同步", "雲端同步")
        : watermark?.syncSource === "simulator"
          ? tx("Sample Demo", "演示数据", "展示資料")
          : tx("Saved Locally", "本地缓存", "本地快取");

  function warmProfileRoute() {
    router.prefetch(profileHref);
  }

  function handleCardSurfaceClick(e: React.MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-card-action], a, button")) return;
    if (onQuickPeek) {
      onQuickPeek(member.id);
      return;
    }
    router.push(profileHref);
  }

  return (
    <article
      data-testid={`employee-card-${member.id}`}
      onMouseEnter={warmProfileRoute}
      onTouchStart={warmProfileRoute}
      onClick={handleCardSurfaceClick}
      className="cv-card group cursor-pointer bg-white dark:bg-[#181818] border border-[#E4E4E2] dark:border-[#2C2C2C] rounded-2xl overflow-hidden flex flex-col justify-between transition-colors hover:border-[#FF4D00] hover:shadow-lg focus-within:ring-2 focus-within:ring-[#FF4D00]"
    >
      <div>
        {/* 0. Notion-Style Card Cover (Latest Screen Capture Preview OR Semantic Top Accent Rail) */}
        {hasThumb && latestScreenshot ? (
          <div className="relative h-32 w-full bg-[#09090B] overflow-hidden border-b border-[#E5E7EB]">
            <img
              src={`data:image/webp;base64,${latestScreenshot.thumbBase64}`}
              alt={`${member.displayName} latest capture`}
              className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
            <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur text-white text-[10px] font-mono font-bold tabular-nums">
                <Camera className="w-3 h-3 text-[#FF6600]" />
                {formatTimeHm(latestScreenshot.capturedAt)}
                {screenshotCount > 1 && ` · ${screenshotCount}`}
              </span>
              {onInspectScreenshot && (
                <button
                  type="button"
                  data-card-action="inspect-shot"
                  data-testid={`employee-card-cover-btn-${member.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectScreenshot(latestScreenshot);
                  }}
                  className="min-h-[44px] sm:min-h-[28px] inline-flex items-center px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-lg bg-white/95 hover:bg-[#FF6600] hover:text-white text-[#09090B] text-xs sm:text-[10px] font-bold shadow-xs transition-colors"
                >
                  {tx("Inspect Screen", "查看清晰大图", "檢視清晰大圖")}
                </button>
              )}
            </div>
            <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between gap-2 text-[11px] text-white/90">
              <span className="truncate font-medium">
                {latestScreenshot.activeApp || "--"}
                {latestScreenshot.activeDomain ? ` · ${latestScreenshot.activeDomain}` : ""}
              </span>
              <span className="text-[10px] font-mono text-white/70 shrink-0">
                {tx("Latest Proof", "最新屏幕凭证", "最新螢幕憑證")}
              </span>
            </div>
          </div>
        ) : (
          <div className={`h-1.5 w-full ${liveBadge.rail}`} />
        )}

        {/* Main Card Body */}
        <div className="p-5 space-y-4">
          {/* 1. Header Row: Avatar + Identity + Live State + Risk Pill + Focus % */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#09090B] text-[#FF6600] font-black text-xs grid place-items-center shrink-0 border border-zinc-800 shadow-xs">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Link
                    href={profileHref}
                    className="font-black text-[15px] sm:text-base text-[#111111] dark:text-white group-hover:text-[#FF4D00] hover:underline truncate"
                  >
                    {member.displayName}
                  </Link>
                  {member.employeeCode && (
                    <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-[#252525] text-zinc-800 dark:text-zinc-200 font-mono text-[10px] font-bold shrink-0">
                      {member.employeeCode}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                  <span className="text-[11px] text-zinc-500 capitalize">
                    {member.teamId} · {member.role.replace("_", " ")}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${liveBadge.pill}`}
                  >
                    <span className="relative flex h-1.5 w-1.5">
                      {liveBadge.pulse && (
                        <span
                          className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${liveBadge.dot}`}
                        />
                      )}
                      <span
                        className={`relative inline-flex rounded-full h-1.5 w-1.5 ${liveBadge.dot}`}
                      />
                    </span>
                    {liveBadge.label}
                  </span>
                  {snapshot.riskLevel !== "none" && (
                    <span
                      data-testid={`employee-card-risk-${member.id}`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        snapshot.riskLevel === "high"
                          ? "bg-[#EF4444] text-white"
                          : "bg-[#F59E0B] text-white"
                      }`}
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {snapshot.riskLevel === "high"
                        ? tx("High Distraction", "高风险分心", "高風險分心")
                        : tx("Watch", "需关注", "需關注")}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span
                data-testid={`employee-card-util-${member.id}`}
                className={`inline-flex items-center px-2.5 py-1 rounded-xl border font-mono text-sm font-black tabular-nums ${utilBadgeCls}`}
                title={tx("Focused Productivity %", "高效专注比例", "高效專注比例")}
              >
                {snapshot.utilizationPct}%
              </span>
              <div className="text-[10px] text-zinc-600 font-bold mt-0.5 uppercase tracking-wide">
                {tx("Focus Score", "高效分", "高效分")}
              </div>
            </div>
          </div>

          {/* 2. Live Current Screen Context Bar */}
          <div className="rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#E5E7EB] dark:border-[#2E2E2E] px-3 py-2 flex items-center justify-between gap-2 min-h-[42px]">
            {hasLiveContext ? (
              <>
                <div className="flex items-center gap-2 min-w-0 text-xs">
                  {state === "meeting" ? (
                    <Video className="w-3.5 h-3.5 text-[#0EA5E9] shrink-0" />
                  ) : state === "idle" ? (
                    <PauseCircle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                  ) : (
                    <Laptop className="w-3.5 h-3.5 text-[#FF6600] shrink-0" />
                  )}
                  <span className="font-bold text-[#09090B] shrink-0">
                    {peer?.currentApp || tx("Active Window", "活动窗口", "使用中視窗")}
                  </span>
                  {(peer?.currentTitle || peer?.currentDomain) && (
                    <span
                      className="text-zinc-600 truncate"
                      title={peer?.currentTitle || peer?.currentDomain || ""}
                    >
                      — {peer?.currentTitle || peer?.currentDomain}
                    </span>
                  )}
                </div>
                {peer?.currentDomain && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-[#E5E7EB] font-mono text-[10px] text-zinc-600 shrink-0 max-w-[130px] truncate">
                    <Globe className="w-2.5 h-2.5 shrink-0" />
                    {peer.currentDomain}
                  </span>
                )}
              </>
            ) : state === "pending_setup" ? (
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-[11px] text-zinc-600 truncate">
                  {tx(
                    "Waiting for BOOM TEAM desktop install",
                    "等待安装 BOOM TEAM 桌面端",
                    "等待安裝 BOOM TEAM 桌面端"
                  )}
                </span>
                {pairLink && onCopyPairLink && (
                  <button
                    type="button"
                    data-card-action="copy-pair"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopyPairLink(member, pairLink);
                    }}
                    className="min-h-[44px] sm:min-h-[30px] inline-flex items-center gap-1 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-lg bg-[#FFF3EB] border border-orange-200 text-[#FF6600] text-xs sm:text-[10px] font-bold hover:bg-orange-100 shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedEmpId === member.id
                      ? tx("Copied", "已复制", "已複製")
                      : tx("Copy Pair Link", "复制配对链接", "複製配對連結")}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 w-full text-[11px] text-zinc-600">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  {lastSeenTs
                    ? tx(
                        `Offline · Last active ${formatTimeHm(lastSeenTs)}`,
                        `已离线 · 最近活跃 ${formatTimeHm(lastSeenTs)}`,
                        `已離線 · 最近活躍 ${formatTimeHm(lastSeenTs)}`
                      )
                    : tx(
                        "Offline · No intervals synced yet",
                        "已离线 · 暂无同步记录",
                        "已離線 · 尚無同步紀錄"
                      )}
                </span>
              </div>
            )}
          </div>

          {/* 3. Holistic 4-Metric KPI Strip (Direct from Employee Deep Analytics) */}
          {cardProperties.showKpis && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#E5E7EB] dark:border-[#2E2E2E] px-3 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  {tx("Tracked", "累计工时", "累計工時")}
                </div>
                <div
                  data-testid={`employee-card-daily-${member.id}`}
                  className="text-[15px] font-black font-mono text-[#111111] dark:text-white tabular-nums mt-0.5"
                >
                  {snapshot.rangeFormatted}
                </div>
                <div className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums truncate">
                  {snapshot.clockIn !== "--:--"
                    ? `${snapshot.clockIn}–${snapshot.clockOut}${
                        snapshot.outsideShiftSec > 60
                          ? ` (+${formatShortHm(snapshot.outsideShiftSec)})`
                          : ""
                      }`
                    : tx("No shift", "无班次", "無班次")}
                </div>
              </div>

              <div className="rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#E5E7EB] dark:border-[#2E2E2E] px-3 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  {tx("Focus + Meet", "高效与会议", "高效與會議")}
                </div>
                <div className="text-[15px] font-black font-mono text-[#15803D] dark:text-emerald-400 tabular-nums mt-0.5">
                  {formatShortHm(snapshot.focusedOnlySec + snapshot.meetingSec)}
                </div>
                <div className="text-[10px] font-mono text-[#0369A1] dark:text-sky-400 tabular-nums truncate">
                  {tx("Calls:", "会议:", "會議:")} {formatShortHm(snapshot.meetingSec)}
                </div>
              </div>

              <div className="rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#E5E7EB] dark:border-[#2E2E2E] px-3 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  {tx("Idle / HID", "空闲与输入", "閒置與輸入")}
                </div>
                <div className="text-[15px] font-black font-mono text-[#B45309] dark:text-amber-400 tabular-nums mt-0.5">
                  {formatShortHm(snapshot.idleSec)}
                </div>
                <div className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums inline-flex items-center gap-0.5">
                  <MousePointer className="w-2.5 h-2.5 text-[#FF4D00]" />
                  {snapshot.activeInputPct}% {tx("input", "活跃", "活躍")}
                </div>
              </div>

              <div className="rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#E5E7EB] dark:border-[#2E2E2E] px-3 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  {tx("Alert / Week", "分心 / 本周", "分心 / 本週")}
                </div>
                <div
                  className={`text-[15px] font-black font-mono tabular-nums mt-0.5 ${
                    snapshot.unproductiveSec > 0
                      ? "text-[#B91C1C] dark:text-rose-400"
                      : "text-zinc-700 dark:text-zinc-300"
                  }`}
                >
                  {formatShortHm(snapshot.unproductiveSec)}
                </div>
                <div
                  data-testid={`employee-card-weekly-${member.id}`}
                  className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums truncate"
                >
                  {tx("Wk:", "周:", "週:")} {snapshot.weeklyFormatted}
                </div>
              </div>
            </div>
          )}

          {/* 4. Embedded 24-Hour Chronological Activity Strip (00:00 -> 24:00) */}
          {cardProperties.showTimeline24h && (
            <div
              className="space-y-1.5"
              onMouseLeave={() => setHoveredBlockIdx(null)}
            >
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-bold uppercase tracking-wider text-zinc-600">
                  {tx("24h Activity Strip", "24 小时工作轨迹条", "24 小時工作軌跡條")} ·{" "}
                  <span className="font-mono text-zinc-600">{snapshot.anchorDateIso}</span>
                </span>
                <span className="font-mono font-semibold text-[#09090B] tabular-nums truncate max-w-[58%]">
                  {activeBlockInfo
                    ? `${activeBlockInfo.startHm}–${activeBlockInfo.endHm} · ${activeBlockInfo.label} (${formatShortHm(activeBlockInfo.durationSec)})`
                    : snapshot.timelineBlocks.length > 0
                      ? `${snapshot.clockIn} → ${snapshot.clockOut}`
                      : tx("No blocks today", "当日无记录", "當日無紀錄")}
                </span>
              </div>
              <div
                data-testid={`employee-card-24h-${member.id}`}
                data-card-action="timeline-inspect"
                onClick={(e) => e.stopPropagation()}
                className="relative h-6 sm:h-5 w-full rounded-lg bg-[#EFEFEC] dark:bg-[#121212] border border-[#E2E4E9] dark:border-[#2E2E2E] overflow-hidden"
              >
                {/* Working-hours window band + lunch break cutout + workday guide lines */}
                {snapshot.workEndPct > snapshot.workStartPct && (
                  <div
                    style={{
                      left: `${snapshot.workStartPct}%`,
                      width: `${snapshot.workEndPct - snapshot.workStartPct}%`,
                    }}
                    className="absolute inset-y-0 bg-[#FF4D00]/[0.08] border-x border-dashed border-[#FF4D00]/55 pointer-events-none"
                  />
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
                <div className="absolute inset-y-0 left-1/4 w-px bg-zinc-300/60 dark:bg-zinc-700/50 pointer-events-none" />
                <div className="absolute inset-y-0 left-1/2 w-px bg-zinc-300/60 dark:bg-zinc-700/50 pointer-events-none" />
                <div className="absolute inset-y-0 left-3/4 w-px bg-zinc-300/60 dark:bg-zinc-700/50 pointer-events-none" />

                {snapshot.timelineBlocks.map((blk, idx) => (
                  <div
                    key={`${blk.startSec}-${idx}`}
                    style={{
                      left: `${blk.startPct}%`,
                      width: `${blk.widthPct}%`,
                      backgroundColor: TIMELINE_COLORS[blk.category],
                    }}
                    onMouseEnter={() => setHoveredBlockIdx(idx)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredBlockIdx((prev) => (prev === idx ? null : idx));
                    }}
                    title={`${blk.startHm}–${blk.endHm} · ${blk.label} (${formatHms(blk.durationSec)})`}
                    className={`absolute top-0.5 bottom-0.5 rounded-[2px] transition-opacity ${
                      hoveredBlockIdx === idx ? "opacity-100 ring-1 ring-black/60 z-10" : "opacity-90"
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-[10px] sm:text-[9px] font-mono text-zinc-600 tabular-nums px-0.5">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>24:00</span>
              </div>
            </div>
          )}

          {/* 5. Dual Visual Charts: Stacked Productivity Mix + Mon-Sun 7-Day Sparkline */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end pt-1 border-t border-[#E5E7EB]/80">
            <div
              className={`${cardProperties.showSparkline ? "sm:col-span-7" : "sm:col-span-12"} space-y-1.5`}
              onMouseLeave={() => setHoveredSegment(null)}
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-wider text-zinc-600">
                  {tx("Productivity Mix", "效率结构分布", "效率結構分佈")}
                </span>
                <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                  {activeSegInfo
                    ? `${activeSegInfo.label}: ${activeSegInfo.pct}% (${formatShortHm(activeSegInfo.sec)})`
                    : totalBarSec > 0
                      ? `${snapshot.utilizationPct}% ${tx("Focus", "高效", "高效")}`
                      : "--"}
                </span>
              </div>
              <div
                className="h-3 sm:h-2.5 w-full rounded-full bg-zinc-100 overflow-hidden flex"
                data-testid={`employee-card-stacked-bar-${member.id}`}
                data-card-action="mix-inspect"
                onClick={(e) => e.stopPropagation()}
              >
                {totalBarSec > 0 ? (
                  segments.map((seg) =>
                    seg.pct > 0 ? (
                      <div
                        key={seg.key}
                        style={{ width: `${seg.pct}%`, backgroundColor: seg.color }}
                        onMouseEnter={() => setHoveredSegment(seg.key)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredSegment((prev) => (prev === seg.key ? null : seg.key));
                        }}
                        title={`${seg.label}: ${seg.pct}% (${formatHms(seg.sec)})`}
                        className="h-full transition-opacity hover:opacity-85"
                      />
                    ) : null
                  )
                ) : (
                  <div className="w-full h-full bg-zinc-200/70" />
                )}
              </div>
              <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[10px] text-zinc-600 font-mono tabular-nums">
                {segments.map((seg) => (
                  <span
                    key={seg.key}
                    data-card-action="mix-legend"
                    onMouseEnter={() => setHoveredSegment(seg.key)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredSegment((prev) => (prev === seg.key ? null : seg.key));
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span>{seg.label}</span>
                    <strong className="text-[#09090B]">{seg.pct}%</strong>
                  </span>
                ))}
              </div>
            </div>

            {cardProperties.showSparkline && (
              <div
                className="sm:col-span-5 space-y-1"
                onMouseLeave={() => setHoveredDay(null)}
              >
                <div className="flex items-center justify-between text-[10px] text-zinc-600 font-semibold">
                  <span>{tx("Mon–Sun", "本周趋势", "本週趨勢")}</span>
                  <span className="font-mono tabular-nums text-[#09090B]">
                    {activeDayInfo
                      ? `${activeDayInfo.dayLabel} ${activeDayInfo.hours}h`
                      : `${(snapshot.weeklySec / 3600).toFixed(1)}h`}
                  </span>
                </div>
                <div
                  className="flex items-end gap-1 h-11 sm:h-10 px-1.5 pt-1 rounded-lg bg-[#F7F7F5] dark:bg-[#202020] border border-[#E5E7EB] dark:border-[#2E2E2E]"
                  data-testid={`employee-card-sparkline-${member.id}`}
                  data-card-action="spark-inspect"
                  onClick={(e) => e.stopPropagation()}
                >
                  {snapshot.sparkline.map((pt, idx) => {
                    const heightPct =
                      pt.sec > 0
                        ? Math.max(14, Math.min(100, Math.round((pt.sec / maxSparkSec) * 100)))
                        : 8;
                    return (
                      <div
                        key={pt.dateIso}
                        className="flex-1 h-full flex flex-col justify-end items-center"
                        onMouseEnter={() => setHoveredDay(idx)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredDay((prev) => (prev === idx ? null : idx));
                        }}
                        title={`${pt.dayLabel} (${pt.dateIso}): ${formatHms(pt.sec)}`}
                      >
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full rounded-t-[2px] transition-all ${
                            pt.sec === 0
                              ? "bg-zinc-200 dark:bg-[#2E2E2E]"
                              : pt.isAnchorDay
                                ? "bg-[#FF4D00]"
                                : hoveredDay === idx
                                  ? "bg-[#111111] dark:bg-white"
                                  : "bg-zinc-700 dark:bg-zinc-400"
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-7 text-center text-[10px] sm:text-[9px] font-mono text-zinc-600">
                  {snapshot.sparkline.map((pt) => (
                    <span
                      key={pt.dateIso}
                      className={pt.isAnchorDay ? "font-bold text-[#FF6600]" : ""}
                    >
                      {pt.dayLabel[0]}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 6. Notion-Style Top Apps, Files & Websites Breakdown */}
          {cardProperties.showTopApps && (
            <div
              data-testid={`employee-card-top-apps-${member.id}`}
              className="space-y-1.5 pt-1 border-t border-[#E5E7EB]/80"
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-wider text-zinc-600 inline-flex items-center gap-1">
                  <FileText className="w-3 h-3" />
                  {tx("Top Apps, Files & Websites", "主要软件、文档与网站", "主要軟件、文件與網站")}
                </span>
                <span className="font-mono text-zinc-600 tabular-nums">
                  {snapshot.topActivities.length > 0
                    ? tx("Top 3", "前 3 项", "前 3 項")
                    : tx("No active apps", "暂无软件记录", "尚無軟件紀錄")}
                </span>
              </div>
              {snapshot.topActivities.length > 0 ? (
                <div className="space-y-1.5">
                  {snapshot.topActivities.map((act, idx) => {
                    const dotColor = act.isMeeting
                      ? "#0EA5E9"
                      : act.score > 0
                        ? "#22C55E"
                        : act.score < 0
                          ? "#EF4444"
                          : "#818CF8";
                    return (
                      <div key={`${act.label}-${idx}`} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className="inline-flex items-center gap-1.5 min-w-0 text-zinc-800 font-medium"
                            title={`${act.label} (${act.app})`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                            />
                            <span className="truncate">{act.label}</span>
                          </span>
                          <span className="font-mono text-[10px] font-bold text-[#09090B] tabular-nums shrink-0">
                            {formatShortHm(act.durationSec)}{" "}
                            <span className="font-normal text-zinc-400">({act.sharePct}%)</span>
                          </span>
                        </div>
                        <div className="h-1 w-full rounded-full bg-zinc-100 overflow-hidden">
                          <div
                            style={{ width: `${Math.max(4, act.sharePct)}%`, backgroundColor: dotColor }}
                            className="h-full rounded-full"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11px] text-zinc-400 italic py-0.5">
                  {tx(
                    "Activity evidence appears here once the desktop agent syncs intervals.",
                    "电脑客户端开始同步后，此处将自动展示员工打开的具体文档与网站。",
                    "電腦客戶端開始同步後，此處將自動展示員工開啟的具體文件與網站。"
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 7. Notion Card Footer: Sync Metadata + Deep Analytics CTA */}
      <div className="px-4 sm:px-5 py-2.5 bg-[#F7F7F5] dark:bg-[#141414] border-t border-[#E5E7EB] dark:border-[#2A2A2A] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="px-2 py-0.5 rounded-md bg-white border border-[#E5E7EB] text-zinc-700 font-semibold">
            {syncLabel}
          </span>
          {peer?.agentVersion && (
            <span
              className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                compareSemver(peer.agentVersion, LATEST_AGENT_VERSION) >= 0
                  ? "bg-[#DCFCE7] text-[#15803D]"
                  : "bg-[#FEF3C7] text-[#92400E]"
              }`}
            >
              v{peer.agentVersion}
            </span>
          )}
          {screenshotCount > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-zinc-600 tabular-nums">
              <Camera className="w-3 h-3 text-zinc-500" /> {screenshotCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onQuickPeek && (
            <button
              type="button"
              data-card-action="quick-peek"
              data-testid={`employee-card-quick-peek-${member.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onQuickPeek(member.id);
              }}
              className="min-h-[44px] sm:min-h-[30px] inline-flex items-center px-2.5 py-1 rounded-lg bg-white border border-[#E5E7EB] font-bold text-[#111111] hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors"
            >
              {tx("Quick View", "秒开预览", "秒開預覽")}
            </button>
          )}
          <Link
            href={profileHref}
            prefetch
            className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1 px-2 -mr-2 font-bold text-[#FF6600] hover:underline shrink-0"
          >
            {tx("Full Analytics", "深度分析", "深度分析")}
            <ArrowUpRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
});
