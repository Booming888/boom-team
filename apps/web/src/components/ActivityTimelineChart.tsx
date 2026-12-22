"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts/core";
import { CustomChart } from "echarts/charts";
import {
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { OrgMember } from "@pulselite/protocol";
import {
  formatHm,
  parseHmToMinutes,
  parseLocalDateBounds,
  StoredInterval,
} from "@/lib/db";
import { chartTokens, chartTooltipCss } from "@/lib/designTokens";
import { useTheme } from "@/lib/theme";

echarts.use([
  CustomChart,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
]);

interface Props {
  members: OrgMember[];
  intervals: StoredInterval[];
  dateIso: string;
  timeZone?: string | null;
  workStart?: string | null;
  workEnd?: string | null;
}

const STATE_COLORS: Record<string, string> = {
  productive: "#16A36A",
  meeting: "#0EA5E9",
  manual_approved: "#8B5CF6",
  neutral: "#737373",
  idle: "#F2A900",
  unproductive: "#E5484D",
};

function resolveBucketColor(iv: StoredInterval): { color: string; label: string } {
  if (iv.state === "meeting") return { color: STATE_COLORS.meeting, label: "Meeting" };
  if (iv.state === "manual_approved") {
    return { color: STATE_COLORS.manual_approved, label: "Manual Approved" };
  }
  if (iv.state === "idle") return { color: STATE_COLORS.idle, label: "Idle" };
  if (iv.productivityScore > 0) return { color: STATE_COLORS.productive, label: "Productive" };
  if (iv.productivityScore < 0) return { color: STATE_COLORS.unproductive, label: "Unproductive" };
  return { color: STATE_COLORS.neutral, label: "Neutral" };
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const ActivityTimelineChart = React.memo(function ActivityTimelineChart({
  members,
  intervals,
  dateIso,
  timeZone,
  workStart,
  workEnd,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const { isDark } = useTheme();

  const computed = useMemo(() => {
    const bounds = parseLocalDateBounds(dateIso, timeZone);
    const now = new Date();
    const fallbackStart = Math.floor(
      new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime() / 1000
    );
    const dayStart = bounds ? bounds.startSec : fallbackStart;
    const dayEnd = bounds ? bounds.endExclusiveSec : fallbackStart + 86400;

    const empIndex = new Map<string, number>();
    members.forEach((emp, i) => empIndex.set(emp.id, i));

    const dataPoints: Array<{
      value: [number, number, number, string, string, string, string, string, number];
      itemStyle: { color: string };
    }> = [];

    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      const idx = empIndex.get(iv.employeeId);
      if (idx === undefined) continue;
      if (iv.startedAt + iv.durationSec <= dayStart || iv.startedAt >= dayEnd) continue;
      const { color, label } = resolveBucketColor(iv);
      const startMs = Math.max(dayStart, iv.startedAt) * 1000;
      const endMs = Math.min(dayEnd, iv.startedAt + iv.durationSec) * 1000;
      dataPoints.push({
        value: [
          idx,
          startMs,
          endMs,
          iv.processName || "Unknown",
          iv.domain || "",
          label,
          `${Math.max(1, Math.round(iv.durationSec / 60))}m`,
          iv.windowTitle || iv.fullUrl || "",
          iv.idleSec ?? 0,
        ],
        itemStyle: { color },
      });
    }

    const daySpanSec = Math.max(1, dayEnd - dayStart);
    const startMin = parseHmToMinutes(workStart, 540);
    const endMin = parseHmToMinutes(workEnd, 1080);
    const shiftStartMs = (dayStart + Math.round((startMin / 1440) * daySpanSec)) * 1000;
    const shiftEndMs = (dayStart + Math.round((endMin / 1440) * daySpanSec)) * 1000;
    const showShiftLines = endMin > startMin && !(startMin === 0 && endMin === 1440);

    return {
      dayStart,
      dayEnd,
      dataPoints,
      shiftStartMs,
      shiftEndMs,
      showShiftLines,
    };
  }, [members, intervals, dateIso, timeZone, workStart, workEnd]);

  const applyChartOptions = useCallback(() => {
    const el = containerRef.current;
    const chart = instanceRef.current;
    if (!el || !chart) return;

    const compact = el.clientWidth < 480;
    const tk = chartTokens(isDark);
    const primaryAxisInk = tk.labelPrimary;
    const mutedAxisInk = tk.labelSecondary;
    const splitColor = tk.gridline;
    const fmtHm = (ms: number) => formatHm(Math.floor(ms / 1000), timeZone);

    chart.setOption(
      {
        animation: false,
        tooltip: {
          trigger: "item",
          confine: true,
          backgroundColor: tk.tooltipBg,
          borderColor: tk.tooltipBorder,
          borderWidth: 0.5,
          extraCssText: chartTooltipCss(isDark),
          textStyle: { color: primaryAxisInk, fontFamily: tk.fontFamily },
          formatter: (params: unknown) => {
            const p = params as {
              value: [number, number, number, string, string, string, string, string, number];
            };
            const [, s, e, proc, dom, label, dur, title, idleS] = p.value;
            return `<div style="font-size:12px;max-width:260px;white-space:normal;">
              <strong>${escHtml(proc)}</strong>${dom ? ` · ${escHtml(dom)}` : ""}<br/>
              ${title ? `<span style="color:${mutedAxisInk};">${escHtml(title)}</span><br/>` : ""}
              <span style="font-variant-numeric:tabular-nums;">${fmtHm(s)} – ${fmtHm(e)} (${dur})</span> · <span style="font-weight:600;">${escHtml(label)}</span>
              ${idleS >= 60 ? `<br/><span style="color:#F59E0B;">Mouse Idle: ${Math.floor(idleS / 60)}m ${idleS % 60}s</span>` : ""}
            </div>`;
          },
        },
        grid: { left: compact ? 74 : 130, right: compact ? 12 : 24, top: 18, bottom: 30 },
        xAxis: {
          type: "time",
          min: computed.dayStart * 1000,
          max: computed.dayEnd * 1000,
          splitNumber: compact ? 4 : 6,
          axisLabel: {
            color: mutedAxisInk,
            fontSize: compact ? 10 : 11,
            formatter: (val: number) => fmtHm(val),
          },
          splitLine: { lineStyle: { color: splitColor } },
        },
        yAxis: {
          type: "category",
          data: members.map((emp) => emp.displayName),
          axisLabel: {
            color: primaryAxisInk,
            fontSize: compact ? 11 : 12,
            fontWeight: 600,
            width: compact ? 64 : 118,
            overflow: "truncate",
          },
          splitLine: { show: true, lineStyle: { color: splitColor } },
        },
        series: [
          {
            type: "custom",
            renderItem: (
              _params: unknown,
              api: {
                value: (idx: number) => number;
                coord: (pt: [number, number]) => [number, number];
                size: (sz: [number, number]) => [number, number];
                style: () => Record<string, unknown>;
              }
            ) => {
              const catIdx = api.value(0);
              const start = api.coord([api.value(1), catIdx]);
              const end = api.coord([api.value(2), catIdx]);
              const h = Math.min(24, api.size([0, 1])[1] * 0.62);
              return {
                type: "rect",
                shape: {
                  x: start[0],
                  y: start[1] - h / 2,
                  width: Math.max(2, end[0] - start[0]),
                  height: h,
                  r: 4,
                },
                style: api.style(),
              };
            },
            encode: { x: [1, 2], y: 0 },
            data: computed.dataPoints,
            markLine: computed.showShiftLines
              ? {
                  symbol: ["none", "none"],
                  silent: true,
                  lineStyle: { color: tk.accent, type: "dashed", width: 1.2, opacity: 0.7 },
                  label: {
                    color: tk.accentLabel,
                    fontSize: 10,
                    fontWeight: 700,
                    formatter: (p: { value?: number }) =>
                      typeof p.value === "number" ? fmtHm(p.value) : "",
                  },
                  data: [{ xAxis: computed.shiftStartMs }, { xAxis: computed.shiftEndMs }],
                }
              : undefined,
          },
        ],
      },
      { notMerge: true, lazyUpdate: true }
    );
  }, [computed, members, timeZone, isDark]);

  // Persistent ECharts instance (created once on mount, disposed only on unmount)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = instanceRef.current ?? echarts.init(el);
    instanceRef.current = chart;

    let rafId = 0;
    const handleResize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        chart.resize();
      });
    };

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(handleResize) : null;
    ro?.observe(el);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  // Lightweight option update on prop change
  useEffect(() => {
    instanceRef.current?.resize();
    applyChartOptions();
  }, [applyChartOptions]);

  return (
    <div
      ref={containerRef}
      style={{ width: "100%", height: Math.max(220, members.length * 54 + 60) }}
      data-testid="echarts-timeline"
    />
  );
});
