"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Clock,
  Copy,
  Globe,
  Laptop,
  PauseCircle,
  Video,
} from "lucide-react";
import {
  compareSemver,
  EmployeeCardMetrics,
  formatHms,
  OrgMember,
  PeerPresence,
} from "@pulselite/protocol";
import { SyncWatermark } from "@/lib/db";
import { useI18n } from "@/lib/i18n";

export type CardLiveState = "active" | "meeting" | "idle" | "offline" | "pending_setup";

interface EmployeePulseCardProps {
  member: OrgMember;
  peer?: PeerPresence;
  watermark?: SyncWatermark;
  state: CardLiveState;
  metrics: EmployeeCardMetrics;
  pairLink?: string;
  copiedEmpId?: string;
  onCopyPairLink?: (member: OrgMember, link: string) => void;
}

function formatLastSeen(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return "";
  const d = new Date(ts * 1000);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function EmployeePulseCard({
  member,
  peer,
  watermark,
  state,
  metrics,
  pairLink,
  copiedEmpId,
  onCopyPairLink,
}: EmployeePulseCardProps) {
  const { tx } = useI18n();
  const [hoveredSegment, setHoveredSegment] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);

  const initials = member.displayName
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
          pulse: true,
        };
      case "meeting":
        return {
          label: tx("In Meeting", "会议中", "會議中"),
          pill: "bg-[#E0F2FE] text-[#0369A1] border-sky-200",
          dot: "bg-[#0EA5E9]",
          pulse: true,
        };
      case "idle":
        return {
          label: tx("Idle", "空闲", "閒置"),
          pill: "bg-[#FEF3C7] text-[#92400E] border-amber-200",
          dot: "bg-[#F59E0B]",
          pulse: false,
        };
      case "pending_setup":
        return {
          label: tx("Pending Setup", "待安装", "待安裝"),
          pill: "bg-[#FFF3EB] text-[#C2410C] border-orange-200",
          dot: "bg-[#FF6600]",
          pulse: false,
        };
      default:
        return {
          label: tx("Offline", "离线", "離線"),
          pill: "bg-zinc-100 text-zinc-600 border-zinc-200",
          dot: "bg-zinc-400",
          pulse: false,
        };
    }
  })();

  const utilBadgeCls =
    metrics.utilizationPct >= 75
      ? "bg-[#DCFCE7] text-[#15803D] border-emerald-200"
      : metrics.utilizationPct >= 50
        ? "bg-[#FEF3C7] text-[#92400E] border-amber-200"
        : metrics.dailySec === 0 && metrics.weeklySec === 0
          ? "bg-zinc-100 text-zinc-500 border-zinc-200"
          : "bg-[#FEE2E2] text-[#B91C1C] border-rose-200";

  const maxSparkSec = Math.max(
    8 * 3600,
    ...metrics.sparkline.map((pt) => pt.sec)
  );

  const totalBarSec =
    metrics.productiveSec + metrics.neutralSec + metrics.unproductiveSec + metrics.idleSec;

  const segments = [
    {
      key: "productive",
      label: tx("Productive", "高效", "高效"),
      color: "#22C55E",
      pct: metrics.productivePct,
      sec: metrics.productiveSec,
    },
    {
      key: "neutral",
      label: tx("Neutral", "中立", "中立"),
      color: "#818CF8",
      pct: metrics.neutralPct,
      sec: metrics.neutralSec,
    },
    {
      key: "unproductive",
      label: tx("Unproductive", "分心", "分心"),
      color: "#EF4444",
      pct: metrics.unproductivePct,
      sec: metrics.unproductiveSec,
    },
    {
      key: "idle",
      label: tx("Idle", "空闲", "閒置"),
      color: "#D1D5DB",
      pct: metrics.idlePct,
      sec: metrics.idleSec,
    },
  ];

  const activeSegInfo = segments.find((s) => s.key === hoveredSegment) ?? null;
  const activeDayInfo = hoveredDay !== null ? metrics.sparkline[hoveredDay] ?? null : null;

  const lastSeenTs = peer?.lastSeenAt || watermark?.lastSeenOnlineAt || metrics.lastSeenTs || 0;
  const hasLiveContext = Boolean(peer && (state === "active" || state === "meeting" || state === "idle"));

  return (
    <Link
      href={`/employee?id=${encodeURIComponent(member.id)}`}
      data-testid={`employee-card-${member.id}`}
      className="group block bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3.5 transition-all hover:border-[#FF6600] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6600]"
    >
      {/* 1. Header Row: Avatar + Name + Role/Team + Live State Pill + Utilization % */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#09090B] text-[#FF6600] font-black text-xs grid place-items-center shrink-0 border border-zinc-800">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-sm text-[#09090B] group-hover:text-[#FF6600] truncate">
                {member.displayName}
              </span>
              {member.employeeCode && (
                <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 font-mono text-[10px] font-semibold shrink-0">
                  {member.employeeCode}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className="text-[11px] text-zinc-500 capitalize truncate">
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
                  <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${liveBadge.dot}`} />
                </span>
                {liveBadge.label}
              </span>
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <span
            data-testid={`employee-card-util-${member.id}`}
            className={`inline-flex items-center px-2 py-0.5 rounded-lg border font-mono text-xs font-black tabular-nums ${utilBadgeCls}`}
            title={tx("Focused Utilization %", "高效专注利用率", "高效專注利用率")}
          >
            {metrics.utilizationPct}%
          </span>
          <div className="text-[10px] text-zinc-400 font-semibold mt-0.5 uppercase tracking-wide">
            {tx("Focus", "专注度", "專注度")}
          </div>
        </div>
      </div>

      {/* 2. Live Current Activity Strip */}
      <div className="rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] px-3 py-2 flex items-center justify-between gap-2 min-h-[38px]">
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
              <span className="font-semibold text-[#09090B] shrink-0">
                {peer?.currentApp || tx("Active Window", "活动窗口", "使用中視窗")}
              </span>
              {(peer?.currentTitle || peer?.currentDomain) && (
                <span
                  className="text-zinc-500 truncate"
                  title={peer?.currentTitle || peer?.currentDomain || ""}
                >
                  — {peer?.currentTitle || peer?.currentDomain}
                </span>
              )}
            </div>
            {peer?.currentDomain && (
              <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-[#E5E7EB] font-mono text-[10px] text-zinc-600 shrink-0 max-w-[120px] truncate">
                <Globe className="w-2.5 h-2.5 shrink-0" />
                {peer.currentDomain}
              </span>
            )}
          </>
        ) : state === "pending_setup" ? (
          <div className="flex items-center justify-between gap-2 w-full">
            <span className="text-[11px] text-zinc-500 truncate">
              {tx("Waiting for BOOM TEAM desktop install", "等待安装 BOOM TEAM 桌面端", "等待安裝 BOOM TEAM 桌面端")}
            </span>
            {pairLink && onCopyPairLink && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onCopyPairLink(member, pairLink);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFF3EB] border border-orange-200 text-[#FF6600] text-[10px] font-bold hover:bg-orange-100 shrink-0"
              >
                <Copy className="w-2.5 h-2.5" />
                {copiedEmpId === member.id
                  ? tx("Copied", "已复制", "已複製")
                  : tx("Copy Pair Link", "复制配对链接", "複製配對連結")}
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 w-full text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              {lastSeenTs
                ? tx(
                    `Offline · Last seen ${formatLastSeen(lastSeenTs)}`,
                    `已离线 · 最近活跃 ${formatLastSeen(lastSeenTs)}`,
                    `已離線 · 最近活躍 ${formatLastSeen(lastSeenTs)}`
                  )
                : tx("Offline · No activity recorded yet", "已离线 · 暂无记录", "已離線 · 尚無紀錄")}
            </span>
            {peer?.agentVersion && (
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                  compareSemver(peer.agentVersion, "1.1.4") >= 0
                    ? "bg-[#DCFCE7] text-emerald-800"
                    : "bg-[#FEF3C7] text-amber-800"
                }`}
              >
                v{peer.agentVersion}
              </span>
            )}
          </div>
        )}
      </div>

      {/* 3. Daily vs. Weekly Visual Analytics + Mon-Sun Sparkline Mini Bar Chart */}
      <div className="grid grid-cols-12 gap-3 items-end pt-0.5">
        <div className="col-span-6 grid grid-cols-2 gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              {tx("Daily", "今日工时", "今日工時")}
            </div>
            <div
              data-testid={`employee-card-daily-${member.id}`}
              className="text-base font-black text-[#09090B] font-mono tabular-nums leading-tight mt-0.5"
            >
              {metrics.dailyFormatted}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              {tx("Weekly", "本周累计", "本週累計")}
            </div>
            <div
              data-testid={`employee-card-weekly-${member.id}`}
              className="text-base font-black text-zinc-700 font-mono tabular-nums leading-tight mt-0.5"
            >
              {metrics.weeklyFormatted}
            </div>
          </div>
        </div>

        {/* Mon-Sun 7-Day Activity Sparkline */}
        <div
          className="col-span-6 space-y-1"
          onMouseLeave={() => setHoveredDay(null)}
        >
          <div className="flex items-center justify-between text-[10px] text-zinc-400 font-semibold">
            <span>{tx("Mon–Sun", "周一至周日", "週一至週日")}</span>
            <span className="font-mono tabular-nums text-[#09090B]">
              {activeDayInfo
                ? `${activeDayInfo.dayLabel} ${activeDayInfo.hours}h`
                : `${(metrics.weeklySec / 3600).toFixed(1)}h`}
            </span>
          </div>
          <div
            className="flex items-end gap-1 h-10 px-1 pt-1 rounded-md bg-[#F8F9FC] border border-[#E5E7EB]/70"
            data-testid={`employee-card-sparkline-${member.id}`}
          >
            {metrics.sparkline.map((pt, idx) => {
              const heightPct =
                pt.sec > 0 ? Math.max(14, Math.min(100, Math.round((pt.sec / maxSparkSec) * 100))) : 8;
              return (
                <div
                  key={pt.dateIso}
                  className="flex-1 h-full flex flex-col justify-end items-center gap-0.5"
                  onMouseEnter={() => setHoveredDay(idx)}
                  title={`${pt.dayLabel} (${pt.dateIso}): ${formatHms(pt.sec)}`}
                >
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full rounded-t-[2px] transition-all ${
                      pt.sec === 0
                        ? "bg-zinc-200"
                        : pt.isAnchorDay
                          ? "bg-[#FF6600]"
                          : hoveredDay === idx
                            ? "bg-[#09090B]"
                            : "bg-zinc-700/80"
                    }`}
                  />
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-7 text-center text-[9px] font-mono text-zinc-400">
            {metrics.sparkline.map((pt) => (
              <span key={pt.dateIso} className={pt.isAnchorDay ? "font-bold text-[#FF6600]" : ""}>
                {pt.dayLabel[0]}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Proportional Stacked Productivity Bar + Interactive Hover Breakdown */}
      <div
        className="space-y-1.5 pt-1 border-t border-[#E5E7EB]/80"
        onMouseLeave={() => setHoveredSegment(null)}
      >
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-bold uppercase tracking-wider text-zinc-400">
            {tx("Productivity Mix", "效率结构分布", "效率結構分佈")}
          </span>
          <span className="font-mono font-semibold text-[#09090B] tabular-nums">
            {activeSegInfo
              ? `${activeSegInfo.label}: ${activeSegInfo.pct}% (${formatHms(activeSegInfo.sec)})`
              : totalBarSec > 0
                ? `${metrics.productivePct}% ${tx("Prod", "高效", "高效")} · ${metrics.unproductivePct}% ${tx("Alert", "分心", "分心")}`
                : tx("No tracked blocks", "暂无时段数据", "尚無時段資料")}
          </span>
        </div>

        <div
          className="h-2.5 w-full rounded-full bg-zinc-100 overflow-hidden flex"
          data-testid={`employee-card-stacked-bar-${member.id}`}
        >
          {totalBarSec > 0 ? (
            segments.map((seg) =>
              seg.pct > 0 ? (
                <div
                  key={seg.key}
                  style={{ width: `${seg.pct}%`, backgroundColor: seg.color }}
                  onMouseEnter={() => setHoveredSegment(seg.key)}
                  title={`${seg.label}: ${seg.pct}% (${formatHms(seg.sec)})`}
                  className="h-full transition-opacity hover:opacity-85"
                />
              ) : null
            )
          ) : (
            <div className="w-full h-full bg-zinc-200/70" />
          )}
        </div>

        <div className="flex items-center justify-between flex-wrap gap-x-2.5 gap-y-1 text-[10px] text-zinc-500 font-mono tabular-nums">
          {segments.map((seg) => (
            <span
              key={seg.key}
              onMouseEnter={() => setHoveredSegment(seg.key)}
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
    </Link>
  );
}
