"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  LegendScrollComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { OrgMember, WorkScheduleOptions } from "@pulselite/protocol";
import { formatHms, StoredInterval, summarizeIntervals } from "@/lib/db";
import { chartTokens, chartTooltipCss } from "@/lib/designTokens";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";

echarts.use([
  BarChart,
  GridComponent,
  LegendComponent,
  LegendScrollComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
]);

interface Props {
  members: OrgMember[];
  intervals: StoredInterval[];
  targetHours?: number;
  schedule?: WorkScheduleOptions | null;
}

export const TeamComparisonChart = React.memo(function TeamComparisonChart({
  members,
  intervals,
  targetHours = 8,
  schedule,
}: Props) {
  const { tx } = useI18n();
  const { isDark } = useTheme();
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const orderedRef = useRef<Array<{ member: OrgMember }>>([]);

  // O(N) pre-grouped intervals by employeeId instead of O(M * N) repeated filtering
  const ordered = useMemo(() => {
    const byEmp = new Map<string, StoredInterval[]>();
    for (let i = 0; i < intervals.length; i++) {
      const iv = intervals[i];
      const bucket = byEmp.get(iv.employeeId);
      if (bucket) {
        bucket.push(iv);
      } else {
        byEmp.set(iv.employeeId, [iv]);
      }
    }

    const stats = members.map((m) => {
      const s = summarizeIntervals(byEmp.get(m.id) ?? [], schedule);
      return {
        member: m,
        prodHr: +((s.productiveSec + s.manualSec) / 3600).toFixed(2),
        meetHr: +(s.meetingSec / 3600).toFixed(2),
        neutHr: +(s.neutralSec / 3600).toFixed(2),
        idleHr: +(s.idleSec / 3600).toFixed(2),
        unprodHr: +(s.unproductiveSec / 3600).toFixed(2),
        totalSec: s.totalTrackedSec,
        productivityPct: s.productivityPct,
      };
    });
    return stats.reverse();
  }, [members, intervals, schedule]);

  orderedRef.current = ordered;

  const applyOptions = useCallback(() => {
    const el = containerRef.current;
    const chart = instanceRef.current;
    if (!el || !chart || ordered.length === 0) return;

    const compact = el.clientWidth < 480;
    const tk = chartTokens(isDark);
    const primaryAxisInk = tk.labelPrimary;
    const mutedAxisInk = tk.labelSecondary;
    const splitColor = tk.gridline;

    chart.setOption(
      {
        animation: false,
        tooltip: {
          trigger: "axis",
          confine: true,
          axisPointer: { type: "shadow", shadowStyle: { color: tk.axisPointerShade } },
          backgroundColor: tk.tooltipBg,
          borderColor: tk.tooltipBorder,
          borderWidth: 0.5,
          extraCssText: chartTooltipCss(isDark),
          textStyle: { color: primaryAxisInk, fontFamily: tk.fontFamily },
          formatter: (params: unknown) => {
            const arr = Array.isArray(params)
              ? (params as Array<{ seriesName: string; value: number; dataIndex: number; color: string }>)
              : [];
            if (!arr.length) return "";
            const row = ordered[arr[0].dataIndex];
            if (!row) return "";
            const lines = arr
              .filter((p) => p.value > 0)
              .map(
                (p) =>
                  `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${p.color};margin-right:6px;"></span>${p.seriesName}: <strong style="font-variant-numeric:tabular-nums;">${formatHms(Math.round(p.value * 3600))}</strong>`
              );
            return `<div style="font-size:12px;max-width:250px;white-space:normal;">
              <div style="font-weight:700;margin-bottom:4px;">${row.member.displayName} (${formatHms(row.totalSec)} · ${row.productivityPct}%)</div>
              ${lines.join("<br/>")}
              <div style="margin-top:4px;color:${tk.accentLabel};font-size:11px;">Tap bar to inspect details →</div>
            </div>`;
          },
        },
        legend: {
          top: 0,
          type: compact ? "scroll" : "plain",
          textStyle: { fontSize: 11, color: mutedAxisInk },
        },
        grid: { left: compact ? 74 : 112, right: compact ? 14 : 28, top: 38, bottom: 26 },
        xAxis: {
          type: "value",
          name: compact ? "" : "hrs",
          nameTextStyle: { color: mutedAxisInk, fontSize: 11 },
          axisLabel: { color: mutedAxisInk, fontSize: compact ? 10 : 11 },
          splitLine: { lineStyle: { color: splitColor } },
        },
        yAxis: {
          type: "category",
          data: ordered.map((s) => s.member.displayName),
          axisLabel: {
            color: primaryAxisInk,
            fontSize: 11,
            fontWeight: 600,
            width: compact ? 64 : 102,
            overflow: "truncate",
          },
        },
        series: [
          {
            name: tx("Productive", "高效", "高效"),
            type: "bar",
            stack: "total",
            itemStyle: { color: "#16A36A" },
            data: ordered.map((s) => s.prodHr),
            markLine:
              targetHours > 0
                ? {
                    symbol: ["none", "none"],
                    silent: true,
                    lineStyle: { color: tk.accent, type: "dashed", width: 1.5, opacity: 0.8 },
                    label: {
                      formatter: compact
                        ? `${targetHours}h`
                        : `${targetHours}h ${tx("Target", "标准工时", "標準工時")}`,
                      color: tk.accentLabel,
                      fontSize: 10,
                      fontWeight: 700,
                      position: "insideEndTop",
                    },
                    data: [{ xAxis: targetHours }],
                  }
                : undefined,
          },
          {
            name: tx("Meeting", "会议", "會議"),
            type: "bar",
            stack: "total",
            itemStyle: { color: "#0EA5E9" },
            data: ordered.map((s) => s.meetHr),
          },
          {
            name: tx("Neutral", "中性", "中性"),
            type: "bar",
            stack: "total",
            itemStyle: { color: "#737373" },
            data: ordered.map((s) => s.neutHr),
          },
          {
            name: tx("Idle", "无操作", "無操作"),
            type: "bar",
            stack: "total",
            itemStyle: { color: "#F2A900" },
            data: ordered.map((s) => s.idleHr),
          },
          {
            name: tx("Unproductive", "分心", "分心"),
            type: "bar",
            stack: "total",
            itemStyle: { color: "#E5484D" },
            data: ordered.map((s) => s.unprodHr),
          },
        ],
      },
      { notMerge: true, lazyUpdate: true }
    );
  }, [ordered, targetHours, tx, isDark]);

  // Persistent ECharts instance (created once on mount, disposed only on unmount)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || members.length === 0) return;

    const chart = instanceRef.current ?? echarts.init(el);
    instanceRef.current = chart;

    chart.off("click");
    chart.on("click", (params: { dataIndex?: number }) => {
      const list = orderedRef.current;
      if (typeof params.dataIndex === "number" && list[params.dataIndex]) {
        const empId = list[params.dataIndex].member.id;
        router.push(`/employee?id=${encodeURIComponent(empId)}`);
      }
    });

    let rafId = 0;
    const onResize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        chart.resize();
      });
    };

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    ro?.observe(el);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, [members.length > 0, router]);

  // Lightweight option update whenever data, schedule, language, or theme changes
  useEffect(() => {
    instanceRef.current?.resize();
    applyOptions();
  }, [applyOptions]);

  if (members.length === 0) return null;

  return (
    <div
      style={{ height: Math.max(220, members.length * 38 + 72) }}
      className="w-full"
      ref={containerRef}
    />
  );
});
