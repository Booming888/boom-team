"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Clock, Coffee, Globe, LocateFixed, ShieldCheck, User } from "lucide-react";
import {
  COMMON_COMPANY_TIMEZONES,
  CompanyTimeZoneOption,
  computeScheduledShiftSeconds,
  detectLocalTimeZone,
  formatHm,
  formatLocalDateIso,
  formatShortHm,
  getTimeZoneOffsetLabel,
  isValidIanaTimeZone,
  minutesToHm,
  parseHmToMinutes,
} from "@/lib/db";
import { useI18n } from "@/lib/i18n";

export interface WorkingHoursScheduleValue {
  timezone: string;
  workStart: string;
  workEnd: string;
  workDays: number[];
  applyWorkingHoursToCalculations: boolean;
  breakEnabled?: boolean;
  breakStart?: string;
  breakEnd?: string;
}

interface WorkingHoursControlProps {
  value: WorkingHoursScheduleValue;
  onChange: (next: WorkingHoursScheduleValue) => void;
  compact?: boolean;
}

const STEP_MIN = 15;
const MIN_GAP_MIN = 30;
const DAY_TOTAL_MIN = 1440;

const SHIFT_PRESETS: ReadonlyArray<{ label: string; start: string; end: string }> = [
  { label: "09:00 – 18:00", start: "09:00", end: "18:00" },
  { label: "08:30 – 17:30", start: "08:30", end: "17:30" },
  { label: "09:00 – 17:00", start: "09:00", end: "17:00" },
  { label: "08:00 – 17:00", start: "08:00", end: "17:00" },
  { label: "10:00 – 19:00", start: "10:00", end: "19:00" },
];

const BREAK_PRESETS: ReadonlyArray<{ label: string; start: string; end: string }> = [
  { label: "12:00 – 13:00", start: "12:00", end: "13:00" },
  { label: "12:00 – 13:30", start: "12:00", end: "13:30" },
  { label: "12:30 – 13:30", start: "12:30", end: "13:30" },
  { label: "13:00 – 14:00", start: "13:00", end: "14:00" },
];

const HOUR_MARKS = [0, 3, 6, 9, 12, 15, 18, 21, 24] as const;

const TIME_STEP_OPTIONS: ReadonlyArray<string> = Array.from(
  { length: DAY_TOTAL_MIN / STEP_MIN + 1 },
  (_, idx) => minutesToHm(idx * STEP_MIN)
);

type DragMode = "start" | "end" | "range" | null;

function snapMinutes(rawMin: number): number {
  const clamped = Math.max(0, Math.min(DAY_TOTAL_MIN, rawMin));
  return Math.round(clamped / STEP_MIN) * STEP_MIN;
}

export function WorkingHoursControl({
  value,
  onChange,
  compact = false,
}: WorkingHoursControlProps) {
  const { tx } = useI18n();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragMode, setDragMode] = useState<DragMode>(null);
  const dragOriginRef = useRef<{
    pointerStartX: number;
    initialStartMin: number;
    initialEndMin: number;
  }>({
    pointerStartX: 0,
    initialStartMin: 540,
    initialEndMin: 1080,
  });

  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const detectedTz = useMemo(() => detectLocalTimeZone(), []);
  const effectiveTz = useMemo(() => {
    const candidate = value.timezone?.trim();
    if (candidate && isValidIanaTimeZone(candidate)) return candidate;
    return detectedTz;
  }, [value.timezone, detectedTz]);

  const groupedTimezones = useMemo(() => {
    const list: CompanyTimeZoneOption[] = [...COMMON_COMPANY_TIMEZONES];
    const known = new Set(list.map((z) => z.id));
    for (const extra of [effectiveTz, detectedTz]) {
      if (extra && isValidIanaTimeZone(extra) && !known.has(extra)) {
        known.add(extra);
        list.unshift({
          id: extra,
          region: "UTC",
          label: `${extra.replace(/_/g, " ")} (Detected)`,
        });
      }
    }
    const groups = new Map<string, Array<{ id: string; text: string }>>();
    for (const item of list) {
      const arr = groups.get(item.region) ?? [];
      arr.push({
        id: item.id,
        text: `(${getTimeZoneOffsetLabel(item.id, nowSec)}) ${item.label} — ${item.id}`,
      });
      groups.set(item.region, arr);
    }
    return Array.from(groups.entries());
  }, [effectiveTz, detectedTz, nowSec]);

  const rawStartMin = parseHmToMinutes(value.workStart, 540);
  const rawEndMin = parseHmToMinutes(value.workEnd, 1080);
  const startMin = Math.max(0, Math.min(DAY_TOTAL_MIN - MIN_GAP_MIN, rawStartMin));
  const endMin = Math.max(startMin + MIN_GAP_MIN, Math.min(DAY_TOTAL_MIN, rawEndMin));

  const startPct = (startMin / DAY_TOTAL_MIN) * 100;
  const endPct = (endMin / DAY_TOTAL_MIN) * 100;
  const widthPct = Math.max(1, endPct - startPct);

  const breakEnabled = Boolean(value.breakEnabled);
  const rawBreakStartMin = parseHmToMinutes(value.breakStart ?? "12:00", 720);
  const rawBreakEndMin = parseHmToMinutes(value.breakEnd ?? "13:00", 780);
  const breakStartMin = Math.max(0, Math.min(DAY_TOTAL_MIN - STEP_MIN, rawBreakStartMin));
  const breakEndMin = Math.max(breakStartMin + STEP_MIN, Math.min(DAY_TOTAL_MIN, rawBreakEndMin));
  const breakStartPct = (breakStartMin / DAY_TOTAL_MIN) * 100;
  const breakEndPct = (breakEndMin / DAY_TOTAL_MIN) * 100;
  const breakWidthPct = Math.max(0.8, breakEndPct - breakStartPct);

  const shiftSec = value.applyWorkingHoursToCalculations
    ? computeScheduledShiftSeconds(
        minutesToHm(startMin),
        minutesToHm(endMin),
        breakEnabled,
        minutesToHm(breakStartMin),
        minutesToHm(breakEndMin)
      )
    : 86400;
  const shiftFormatted = formatShortHm(shiftSec);
  const scheduleMode: "team_break" | "continuous_shift" | "solo_24h" =
    !value.applyWorkingHoursToCalculations
      ? "solo_24h"
      : breakEnabled
        ? "team_break"
        : "continuous_shift";
  const tzOffsetLabel = getTimeZoneOffsetLabel(effectiveTz, nowSec);
  const liveClockHm = formatHm(nowSec, effectiveTz);
  const liveDateIso = formatLocalDateIso(nowSec, effectiveTz);

  const emitPatch = useCallback(
    (patch: Partial<WorkingHoursScheduleValue>) => {
      onChange({
        ...value,
        timezone: patch.timezone !== undefined ? patch.timezone : effectiveTz,
        ...patch,
      });
    },
    [onChange, value, effectiveTz]
  );

  const updateRangeMinutes = useCallback(
    (nextStart: number, nextEnd: number) => {
      const cleanStart = Math.max(0, Math.min(DAY_TOTAL_MIN - MIN_GAP_MIN, snapMinutes(nextStart)));
      const cleanEnd = Math.max(cleanStart + MIN_GAP_MIN, Math.min(DAY_TOTAL_MIN, snapMinutes(nextEnd)));
      const nextStartHm = minutesToHm(cleanStart);
      const nextEndHm = minutesToHm(cleanEnd);
      if (nextStartHm !== value.workStart || nextEndHm !== value.workEnd || !value.timezone) {
        emitPatch({
          workStart: nextStartHm,
          workEnd: nextEndHm,
        });
      }
    },
    [emitPatch, value.workStart, value.workEnd, value.timezone]
  );

  const clientXToMinutes = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 540;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 540;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return snapMinutes(ratio * DAY_TOTAL_MIN);
  }, []);

  const beginDrag = (e: React.PointerEvent<HTMLElement>, mode: Exclude<DragMode, null>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      pointerStartX: e.clientX,
      initialStartMin: startMin,
      initialEndMin: endMin,
    };
    setDragMode(mode);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragMode) return;
    e.preventDefault();
    if (dragMode === "start") {
      const targetMin = clientXToMinutes(e.clientX);
      const clampedStart = Math.min(targetMin, endMin - MIN_GAP_MIN);
      updateRangeMinutes(clampedStart, endMin);
    } else if (dragMode === "end") {
      const targetMin = clientXToMinutes(e.clientX);
      const clampedEnd = Math.max(targetMin, startMin + MIN_GAP_MIN);
      updateRangeMinutes(startMin, clampedEnd);
    } else if (dragMode === "range") {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const deltaPx = e.clientX - dragOriginRef.current.pointerStartX;
      const deltaMin = Math.round(((deltaPx / rect.width) * DAY_TOTAL_MIN) / STEP_MIN) * STEP_MIN;
      const span = dragOriginRef.current.initialEndMin - dragOriginRef.current.initialStartMin;
      const nextStart = Math.max(
        0,
        Math.min(DAY_TOTAL_MIN - span, dragOriginRef.current.initialStartMin + deltaMin)
      );
      updateRangeMinutes(nextStart, nextStart + span);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragMode) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragMode(null);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const clickedMin = clientXToMinutes(e.clientX);
    const distStart = Math.abs(clickedMin - startMin);
    const distEnd = Math.abs(clickedMin - endMin);
    if (distStart <= distEnd) {
      const clampedStart = Math.min(clickedMin, endMin - MIN_GAP_MIN);
      updateRangeMinutes(clampedStart, endMin);
      beginDrag(e, "start");
    } else {
      const clampedEnd = Math.max(clickedMin, startMin + MIN_GAP_MIN);
      updateRangeMinutes(startMin, clampedEnd);
      beginDrag(e, "end");
    }
  };

  const handleThumbKeyDown = (which: "start" | "end", e: React.KeyboardEvent<HTMLButtonElement>) => {
    let delta = 0;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      delta = e.shiftKey ? -60 : -STEP_MIN;
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      delta = e.shiftKey ? 60 : STEP_MIN;
    } else if (e.key === "PageDown") {
      delta = -60;
    } else if (e.key === "PageUp") {
      delta = 60;
    }
    if (delta === 0) return;
    e.preventDefault();
    if (which === "start") {
      updateRangeMinutes(Math.min(endMin - MIN_GAP_MIN, startMin + delta), endMin);
    } else {
      updateRangeMinutes(startMin, Math.max(startMin + MIN_GAP_MIN, endMin + delta));
    }
  };

  const workdayItems: ReadonlyArray<{ dow: number; label: string }> = [
    { dow: 1, label: tx("Mon", "周一", "週一") },
    { dow: 2, label: tx("Tue", "周二", "週二") },
    { dow: 3, label: tx("Wed", "周三", "週三") },
    { dow: 4, label: tx("Thu", "周四", "週四") },
    { dow: 5, label: tx("Fri", "周五", "週五") },
    { dow: 6, label: tx("Sat", "周六", "週六") },
    { dow: 0, label: tx("Sun", "周日", "週日") },
  ];

  const activeWorkDays =
    Array.isArray(value.workDays) && value.workDays.length > 0
      ? value.workDays
      : [1, 2, 3, 4, 5];

  const toggleWorkDay = (dow: number) => {
    const exists = activeWorkDays.includes(dow);
    if (exists && activeWorkDays.length <= 1) return;
    const next = exists
      ? activeWorkDays.filter((d) => d !== dow)
      : [...activeWorkDays, dow].sort((a, b) => a - b);
    emitPatch({ workDays: next });
  };

  return (
    <div
      data-testid="working-hours-control"
      className={`rounded-xl border border-[#EAEAEA] bg-[#F7F7F5] ${
        compact ? "p-4 space-y-4" : "p-5 space-y-5"
      }`}
    >
      {/* 1. Company Timezone Header & Selector */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#FF4D00] shrink-0" />
            <span className="text-xs font-bold text-[#111111]">
              {tx(
                "Company Timezone & Working Hours Window",
                "公司标准时区与工作时间段设置",
                "公司標準時區與工作時間段設定"
              )}
            </span>
          </div>
          <span
            data-testid="company-tz-live-clock"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#EAEAEA] text-[11px] font-mono font-semibold text-zinc-700 tabular-nums"
          >
            <Clock className="w-3 h-3 text-[#FF4D00]" />
            {tzOffsetLabel} · {liveDateIso} {liveClockHm}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <select
            aria-label={tx("Company Timezone", "公司时区", "公司時區")}
            data-testid="company-timezone-select"
            value={effectiveTz}
            onChange={(e) => emitPatch({ timezone: e.target.value })}
            className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-[#EAEAEA] bg-white text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FF4D00]"
          >
            {groupedTimezones.map(([region, items]) => (
              <optgroup key={region} label={region}>
                {items.map((tzOpt) => (
                  <option key={tzOpt.id} value={tzOpt.id}>
                    {tzOpt.text}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <button
            type="button"
            data-testid="detect-local-timezone-btn"
            onClick={() => emitPatch({ timezone: detectedTz })}
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border border-[#EAEAEA] bg-white text-xs font-bold text-zinc-700 hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors shrink-0"
          >
            <LocateFixed className="w-3.5 h-3.5 text-[#FF4D00]" />
            {tx("Detect Local", "自动匹配当前时区", "自動匹配目前時區")}
          </button>
        </div>
      </div>

      {/* 1.5 MECE Company Schedule Mode Selector (Team Shift + Lunch | Continuous Shift | Solo 24h) */}
      <div className="space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
          {tx(
            "Choose Tracking & Productivity Mode",
            "选择适合您企业的工时核算模式",
            "選擇適合您企業的工時核算模式"
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <button
            type="button"
            data-testid="schedule-mode-team-break"
            onClick={() =>
              emitPatch({
                applyWorkingHoursToCalculations: true,
                breakEnabled: true,
                breakStart: value.breakStart || "12:00",
                breakEnd: value.breakEnd || "13:00",
              })
            }
            className={`p-3 rounded-xl border text-left transition-all ${
              scheduleMode === "team_break"
                ? "bg-white dark:bg-[#202020] border-[#FF4D00] ring-1 ring-[#FF4D00]"
                : "bg-white/80 dark:bg-[#181818] border-[#EAEAEA] dark:border-[#303030] hover:border-[#FF4D00]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#111111] dark:text-white">
                <Building2 className="w-3.5 h-3.5 text-[#FF4D00]" />
                {tx("Standard Shift + Lunch", "标准班次 + 午休豁免", "標準班次 + 午休豁免")}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#FFF1EB] dark:bg-[#FF4D00]/20 text-[#FF4D00] font-mono text-[10px] font-bold">
                {tx("Best for Teams", "团队推荐", "團隊推薦")}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
              {tx(
                "Accurate work hours (e.g. 09:00–18:00) with 12:00–13:00 lunch break excluded from idle/distraction penalties.",
                "按上下班（如 09:00–18:00）精准算效率，12:00–13:00 午休离开或浏览不扣效率分、不误报摸鱼。",
                "按上下班（如 09:00–18:00）精準算效率，12:00–13:00 午休離開或瀏覽不扣效率分、不誤報分心。"
              )}
            </p>
          </button>

          <button
            type="button"
            data-testid="schedule-mode-continuous"
            onClick={() =>
              emitPatch({
                applyWorkingHoursToCalculations: true,
                breakEnabled: false,
              })
            }
            className={`p-3 rounded-xl border text-left transition-all ${
              scheduleMode === "continuous_shift"
                ? "bg-white dark:bg-[#202020] border-[#FF4D00] ring-1 ring-[#FF4D00]"
                : "bg-white/80 dark:bg-[#181818] border-[#EAEAEA] dark:border-[#303030] hover:border-[#FF4D00]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#111111] dark:text-white">
                <Clock className="w-3.5 h-3.5 text-[#FF4D00]" />
                {tx("Continuous Shift", "连续固定班次（无午休）", "連續固定班次（無午休）")}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
              {tx(
                "Counts the entire shift window continuously without a fixed lunch cutout, while preserving 24h raw logs.",
                "在设定上下班时段内连续计算生产力，不单独扣除固定午休窗口，保留 24h 原始轨迹。",
                "於設定上下班時段內連續計算生產力，不單獨扣除固定午休時段，保留 24h 原始軌跡。"
              )}
            </p>
          </button>

          <button
            type="button"
            data-testid="schedule-mode-solo-24h"
            onClick={() =>
              emitPatch({
                applyWorkingHoursToCalculations: false,
                breakEnabled: false,
              })
            }
            className={`p-3 rounded-xl border text-left transition-all ${
              scheduleMode === "solo_24h"
                ? "bg-white dark:bg-[#202020] border-[#FF4D00] ring-1 ring-[#FF4D00]"
                : "bg-white/80 dark:bg-[#181818] border-[#EAEAEA] dark:border-[#303030] hover:border-[#FF4D00]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#111111] dark:text-white">
                <User className="w-3.5 h-3.5 text-[#FF4D00]" />
                {tx("Solo / 24h Flexible", "一人公司 / 24h 弹性工时", "一人公司 / 24h 彈性工時")}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-[#2A2A2A] text-zinc-700 dark:text-zinc-300 font-mono text-[10px] font-bold">
                24/7
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
              {tx(
                "Ideal for 1-person companies, founders, or flexible schedules — every hour worked across all 24h counts 100%.",
                "专为一人公司、创始人或自由工时团队设计：全天 24 小时任意时段的真实产出均 100% 计入。",
                "專為一人公司、創辦人或自由工時團隊設計：全天 24 小時任意時段的真實產出均 100% 計入。"
              )}
            </p>
          </button>
        </div>
      </div>

      {/* 2. Dual-Point Draggable Working Hours Bar (00:00 -> 24:00) + Lunch Break Exclusion */}
      {value.applyWorkingHoursToCalculations ? (
        <div className="p-4 rounded-xl bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-[#111111] dark:text-white">
                {tx(
                  "Drag Start & End Handles to Set Working Hours",
                  "拖动左右双滑块设定每日标准工作时段",
                  "拖動左右雙滑塊設定每日標準工作時段"
                )}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {tx(
                  "24-hour tracking stays active continuously; drag either point or slide the orange bar.",
                  "桌面端继续保持 24 小时全天记录；可拖动两端圆点或按住橙色条整体平移班次。",
                  "桌面端繼續保持 24 小時全天記錄；可拖動兩端圓點或按住橙色條整體平移班次。"
                )}
              </div>
            </div>

            <div
              data-testid="working-hours-summary-badge"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FFF3EB] dark:bg-[#FF4D00]/15 border border-[#FFD5B8] dark:border-[#FF4D00]/35 text-xs font-mono font-bold text-[#FF4D00] tabular-nums"
            >
              <span>
                {minutesToHm(startMin)} – {minutesToHm(endMin)}
              </span>
              {breakEnabled && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300">
                  ☕ {minutesToHm(breakStartMin)}–{minutesToHm(breakEndMin)}
                </span>
              )}
              <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-white/90 dark:bg-[#111111] text-[#111111] dark:text-white">
                {tx("Net", "净工时", "淨工時")} {shiftFormatted}
              </span>
            </div>
          </div>

          {/* Interactive Dual-Thumb 24h Range Track */}
          <div className="pt-5 pb-1 px-2 select-none">
            <div
              ref={trackRef}
              data-testid="working-hours-range-track"
              onPointerDown={handleTrackPointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="relative h-10 flex items-center cursor-pointer touch-none"
            >
              {/* Base 24h Continuous Tracking Rail */}
              <div className="relative w-full h-3.5 rounded-full bg-zinc-100 dark:bg-[#262626] border border-[#EAEAEA] dark:border-[#383838] overflow-hidden">
                {HOUR_MARKS.slice(1, -1).map((hr) => (
                  <div
                    key={hr}
                    style={{ left: `${(hr / 24) * 100}%` }}
                    className="absolute inset-y-0 w-px bg-zinc-300/60 dark:bg-zinc-600/50 pointer-events-none"
                  />
                ))}
              </div>

              {/* Active Working Hours Segment (Draggable Middle Bar) */}
              <div
                data-testid="working-hours-active-bar"
                style={{
                  left: `${startPct}%`,
                  width: `${widthPct}%`,
                }}
                onPointerDown={(e) => beginDrag(e, "range")}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                title={tx(
                  "Drag to shift the entire working-hours window",
                  "按住左右拖动可整体平移工作时间段",
                  "按住左右拖動可整體平移工作時間段"
                )}
                className={`absolute h-3.5 rounded-full bg-[#FF4D00] shadow-sm transition-shadow ${
                  dragMode === "range"
                    ? "cursor-grabbing ring-2 ring-[#FF4D00]/30"
                    : "cursor-grab hover:brightness-105"
                }`}
              />

              {/* Visual Lunch / Break Cutout Overlay on the 24h Rail */}
              {breakEnabled && (
                <div
                  data-testid="working-hours-break-bar"
                  style={{
                    left: `${breakStartPct}%`,
                    width: `${breakWidthPct}%`,
                  }}
                  title={`${tx("Lunch / Break Excluded", "午休豁免时段", "午休豁免時段")}: ${minutesToHm(breakStartMin)}–${minutesToHm(breakEndMin)}`}
                  className="pointer-events-none absolute h-3.5 rounded-sm bg-amber-100 dark:bg-amber-950 border-x-2 border-amber-500 z-[5] flex items-center justify-center overflow-hidden"
                >
                  <span className="text-[8px] font-mono font-bold text-amber-900 dark:text-amber-300 leading-none">
                    ☕
                  </span>
                </div>
              )}

              {/* Left Handle: Shift Start */}
              <button
                type="button"
                role="slider"
                aria-label={tx("Work Shift Start Time", "上班开始时间", "上班開始時間")}
                aria-valuemin={0}
                aria-valuemax={endMin - MIN_GAP_MIN}
                aria-valuenow={startMin}
                aria-valuetext={minutesToHm(startMin)}
                data-testid="working-hours-thumb-start"
                style={{ left: `${startPct}%` }}
                onPointerDown={(e) => beginDrag(e, "start")}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(e) => handleThumbKeyDown("start", e)}
                className="group absolute -translate-x-1/2 w-10 h-10 grid place-items-center focus:outline-none touch-none z-10"
              >
                <span className="pointer-events-none absolute -top-5 px-1.5 py-0.5 rounded bg-[#111111] text-white text-[10px] font-mono font-bold tabular-nums whitespace-nowrap shadow-sm">
                  {minutesToHm(startMin)}
                </span>
                <span
                  className={`w-6 h-6 rounded-full bg-white border-[2.5px] border-[#FF4D00] shadow-md grid place-items-center transition-transform ${
                    dragMode === "start" ? "scale-110 ring-4 ring-[#FF4D00]/20" : "group-hover:scale-105 group-focus-visible:ring-4 group-focus-visible:ring-[#FF4D00]/25"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-[#FF4D00]" />
                </span>
              </button>

              {/* Right Handle: Shift End */}
              <button
                type="button"
                role="slider"
                aria-label={tx("Work Shift End Time", "下班结束时间", "下班結束時間")}
                aria-valuemin={startMin + MIN_GAP_MIN}
                aria-valuemax={DAY_TOTAL_MIN}
                aria-valuenow={endMin}
                aria-valuetext={minutesToHm(endMin)}
                data-testid="working-hours-thumb-end"
                style={{ left: `${endPct}%` }}
                onPointerDown={(e) => beginDrag(e, "end")}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(e) => handleThumbKeyDown("end", e)}
                className="group absolute -translate-x-1/2 w-10 h-10 grid place-items-center focus:outline-none touch-none z-10"
              >
                <span className="pointer-events-none absolute -top-5 px-1.5 py-0.5 rounded bg-[#111111] text-white text-[10px] font-mono font-bold tabular-nums whitespace-nowrap shadow-sm">
                  {minutesToHm(endMin)}
                </span>
                <span
                  className={`w-6 h-6 rounded-full bg-white border-[2.5px] border-[#FF4D00] shadow-md grid place-items-center transition-transform ${
                    dragMode === "end" ? "scale-110 ring-4 ring-[#FF4D00]/20" : "group-hover:scale-105 group-focus-visible:ring-4 group-focus-visible:ring-[#FF4D00]/25"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-[#FF4D00]" />
                </span>
              </button>
            </div>

            {/* 24-Hour Scale Labels */}
            <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 tabular-nums mt-1">
              {HOUR_MARKS.map((hr) => (
                <span key={hr}>{String(hr).padStart(2, "0")}:00</span>
              ))}
            </div>
          </div>

          {/* Precision Start/End Dropdowns + Quick Shift Presets */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1 border-t border-[#EAEAEA] dark:border-[#303030]">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <span>{tx("Start", "上班", "上班")}</span>
                <select
                  aria-label={tx("Start Time Select", "选择上班时间", "選擇上班時間")}
                  data-testid="working-hours-start-select"
                  value={minutesToHm(startMin)}
                  onChange={(e) => {
                    const nextS = parseHmToMinutes(e.target.value, 540);
                    updateRangeMinutes(nextS, Math.max(nextS + MIN_GAP_MIN, endMin));
                  }}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[#EAEAEA] bg-[#F7F7F5] font-mono font-bold text-xs text-[#111111] tabular-nums"
                >
                  {TIME_STEP_OPTIONS.filter((hm) => parseHmToMinutes(hm, 0) <= DAY_TOTAL_MIN - MIN_GAP_MIN).map(
                    (hm) => (
                      <option key={hm} value={hm}>
                        {hm}
                      </option>
                    )
                  )}
                </select>
              </label>

              <span className="text-zinc-400 font-bold">→</span>

              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <span>{tx("End", "下班", "下班")}</span>
                <select
                  aria-label={tx("End Time Select", "选择下班时间", "選擇下班時間")}
                  data-testid="working-hours-end-select"
                  value={minutesToHm(endMin)}
                  onChange={(e) => {
                    const nextE = parseHmToMinutes(e.target.value, 1080);
                    updateRangeMinutes(Math.min(startMin, nextE - MIN_GAP_MIN), nextE);
                  }}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[#EAEAEA] bg-[#F7F7F5] font-mono font-bold text-xs text-[#111111] tabular-nums"
                >
                  {TIME_STEP_OPTIONS.filter((hm) => parseHmToMinutes(hm, 1440) >= MIN_GAP_MIN).map((hm) => (
                    <option key={hm} value={hm}>
                      {hm}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {SHIFT_PRESETS.map((preset) => {
                const isSelected =
                  minutesToHm(startMin) === preset.start && minutesToHm(endMin) === preset.end;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      updateRangeMinutes(
                        parseHmToMinutes(preset.start, 540),
                        parseHmToMinutes(preset.end, 1080)
                      )
                    }
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold tabular-nums transition-colors ${
                      isSelected
                        ? "bg-[#111111] text-white border-[#111111]"
                        : "bg-[#F7F7F5] text-zinc-700 border-[#EAEAEA] hover:border-[#FF4D00]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lunch / Break Window Configuration */}
          <div className="p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[#111111] dark:text-white">
                <input
                  type="checkbox"
                  data-testid="lunch-break-enabled-checkbox"
                  checked={breakEnabled}
                  onChange={(e) =>
                    emitPatch({
                      breakEnabled: e.target.checked,
                      breakStart: value.breakStart || "12:00",
                      breakEnd: value.breakEnd || "13:00",
                    })
                  }
                  className="w-4 h-4 accent-[#FF4D00] rounded"
                />
                <Coffee className="w-3.5 h-3.5 text-[#FF4D00] shrink-0" />
                <span>
                  {tx(
                    "Exclude Daily Lunch / Rest Break (e.g. 12:00 – 13:00)",
                    "开启每日午休 / 休息时段豁免（默认 12:00 – 13:00）",
                    "開啟每日午休 / 休息時段豁免（預設 12:00 – 13:00）"
                  )}
                </span>
              </label>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {tx(
                  "Break idle or personal browsing will not lower Focus % or trigger alerts.",
                  "午休期间离开电脑或个人浏览不扣专注分、不触发分心预警。",
                  "午休期間離開電腦或個人瀏覽不扣專注分、不觸發分心預警。"
                )}
              </span>
            </div>

            {breakEnabled && (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    <span>{tx("Break Start", "午休开始", "午休開始")}</span>
                    <select
                      aria-label={tx("Lunch Break Start", "午休开始时间", "午休開始時間")}
                      data-testid="lunch-break-start-select"
                      value={minutesToHm(breakStartMin)}
                      onChange={(e) => {
                        const nextBs = parseHmToMinutes(e.target.value, 720);
                        const nextBe = Math.max(nextBs + STEP_MIN, breakEndMin);
                        emitPatch({
                          breakStart: minutesToHm(nextBs),
                          breakEnd: minutesToHm(Math.min(DAY_TOTAL_MIN, nextBe)),
                        });
                      }}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#EAEAEA] bg-white font-mono font-bold text-xs text-[#111111] tabular-nums"
                    >
                      {TIME_STEP_OPTIONS.filter((hm) => parseHmToMinutes(hm, 0) <= DAY_TOTAL_MIN - STEP_MIN).map(
                        (hm) => (
                          <option key={hm} value={hm}>
                            {hm}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                  <span className="text-zinc-400 font-bold">→</span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    <span>{tx("Break End", "午休结束", "午休結束")}</span>
                    <select
                      aria-label={tx("Lunch Break End", "午休结束时间", "午休結束時間")}
                      data-testid="lunch-break-end-select"
                      value={minutesToHm(breakEndMin)}
                      onChange={(e) => {
                        const nextBe = parseHmToMinutes(e.target.value, 780);
                        const nextBs = Math.min(breakStartMin, nextBe - STEP_MIN);
                        emitPatch({
                          breakStart: minutesToHm(Math.max(0, nextBs)),
                          breakEnd: minutesToHm(nextBe),
                        });
                      }}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#EAEAEA] bg-white font-mono font-bold text-xs text-[#111111] tabular-nums"
                    >
                      {TIME_STEP_OPTIONS.filter((hm) => parseHmToMinutes(hm, 1440) >= STEP_MIN).map((hm) => (
                        <option key={hm} value={hm}>
                          {hm}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {BREAK_PRESETS.map((bp) => {
                    const active =
                      minutesToHm(breakStartMin) === bp.start && minutesToHm(breakEndMin) === bp.end;
                    return (
                      <button
                        key={bp.label}
                        type="button"
                        onClick={() => emitPatch({ breakStart: bp.start, breakEnd: bp.end })}
                        className={`min-h-[30px] px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold tabular-nums transition-colors ${
                          active
                            ? "bg-[#111111] text-white border-[#111111]"
                            : "bg-white text-zinc-700 border-[#EAEAEA] hover:border-[#FF4D00]"
                        }`}
                      >
                        {bp.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          data-testid="solo-24h-active-banner"
          className="p-4 rounded-xl bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] flex items-center justify-between gap-3 flex-wrap"
        >
          <div className="space-y-1">
            <div className="text-xs font-extrabold text-[#111111] dark:text-white inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#16A36A]" />
              {tx(
                "24-Hour Flexible / Solo Mode Active — All 24 Hours Count",
                "已启用 24 小时全天弹性核算模式（适合一人公司 / 自由工作制）",
                "已啟用 24 小時全天彈性核算模式（適合一人公司 / 自由工作制）"
              )}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {tx(
                "Morning, afternoon, and late-night sessions are all included in productivity KPIs without fixed shift clipping.",
                "全天任意时段的深度工作均 100% 计入效率指标，不受固定上下班时段裁剪。",
                "全天任意時段的深度工作均 100% 計入效率指標，不受固定上下班時段裁剪。"
              )}
            </p>
          </div>
          <span className="px-3 py-1.5 rounded-xl bg-[#DCFCE7] text-emerald-800 font-mono text-xs font-bold">
            00:00 – 24:00 (24h)
          </span>
        </div>
      )}

      {/* 3. Workdays & 24h Tracking + Working-Hours Calculation Rule */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-zinc-600 mr-1">
            {tx("Workdays:", "工作日:", "工作日:")}
          </span>
          {workdayItems.map((wd) => {
            const active = activeWorkDays.includes(wd.dow);
            return (
              <button
                key={wd.dow}
                type="button"
                aria-pressed={active}
                onClick={() => toggleWorkDay(wd.dow)}
                className={`min-h-[32px] min-w-[38px] px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                  active
                    ? "bg-[#111111] text-white border-[#111111]"
                    : "bg-white text-zinc-500 border-[#EAEAEA] hover:border-[#FF4D00]"
                }`}
              >
                {wd.label}
              </button>
            );
          })}
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#111111]">
          <input
            type="checkbox"
            data-testid="apply-working-hours-calc-checkbox"
            checked={value.applyWorkingHoursToCalculations}
            onChange={(e) =>
              emitPatch({ applyWorkingHoursToCalculations: e.target.checked })
            }
            className="w-4 h-4 accent-[#FF4D00] rounded"
          />
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FF4D00] shrink-0" />
            {tx(
              "Scope productivity & alerts to working hours (24h timeline kept)",
              "按工作时段计算效率与分心预警（同时保留 24 小时完整时间轴）",
              "按工作時段計算效率與分心預警（同時保留 24 小時完整時間軸）"
            )}
          </span>
        </label>
      </div>
    </div>
  );
}
