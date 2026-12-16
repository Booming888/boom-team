"use client";

import React, { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import * as echarts from "echarts";
import { OrgMember } from "@pulselite/protocol";
import { formatHms, StoredInterval, summarizeIntervals } from "@/lib/db";
import { useI18n } from "@/lib/i18n";

interface Props {
  members: OrgMember[];
  intervals: StoredInterval[];
  targetHours?: number;
}

export function TeamComparisonChart({ members, intervals, targetHours = 8 }: Props) {
  const { tx } = useI18n();
  const router = useRouter();
  const chartRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!chartRef.current || members.length === 0) return;
    const chart = echarts.init(chartRef.current);

    const stats = members.map((m) => {
      const s = summarizeIntervals(intervals.filter((iv) => iv.employeeId === m.id));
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

    const ordered = [...stats].reverse();

    chart.setOption({
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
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
          return `<div style="font-size:12px;">
            <div style="font-weight:700;margin-bottom:4px;">${row.member.displayName} (${formatHms(row.totalSec)} · ${row.productivityPct}%)</div>
            ${lines.join("<br/>")}
            <div style="margin-top:4px;color:#FF6600;font-size:11px;">Click bar to inspect details →</div>
          </div>`;
        },
      },
      legend: {
        top: 0,
        textStyle: { fontSize: 11, color: "#52525B" },
      },
      grid: { left: 112, right: 28, top: 36, bottom: 26 },
      xAxis: {
        type: "value",
        name: "hrs",
        nameTextStyle: { color: "#71717A", fontSize: 11 },
        axisLabel: { color: "#71717A", fontSize: 11 },
        splitLine: { lineStyle: { color: "#F3F4F6" } },
      },
      yAxis: {
        type: "category",
        data: ordered.map((s) => s.member.displayName),
        axisLabel: { color: "#09090B", fontSize: 11, fontWeight: 600 },
      },
      series: [
        {
          name: tx("Productive", "高效", "高效"),
          type: "bar",
          stack: "total",
          itemStyle: { color: "#22C55E" },
          data: ordered.map((s) => s.prodHr),
          markLine:
            targetHours > 0
              ? {
                  symbol: ["none", "none"],
                  silent: true,
                  lineStyle: { color: "#FF6600", type: "dashed", width: 1.5 },
                  label: {
                    formatter: `${targetHours}h ${tx("Target", "标准工时", "標準工時")}`,
                    color: "#FF6600",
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
          itemStyle: { color: "#818CF8" },
          data: ordered.map((s) => s.neutHr),
        },
        {
          name: tx("Idle", "无操作", "無操作"),
          type: "bar",
          stack: "total",
          itemStyle: { color: "#F59E0B" },
          data: ordered.map((s) => s.idleHr),
        },
        {
          name: tx("Unproductive", "分心", "分心"),
          type: "bar",
          stack: "total",
          itemStyle: { color: "#EF4444" },
          data: ordered.map((s) => s.unprodHr),
        },
      ],
    });

    chart.on("click", (params: { dataIndex?: number }) => {
      if (typeof params.dataIndex === "number" && ordered[params.dataIndex]) {
        const empId = ordered[params.dataIndex].member.id;
        router.push(`/employee?id=${encodeURIComponent(empId)}`);
      }
    });

    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      chart.dispose();
    };
  }, [members, intervals, targetHours, router, tx]);

  if (members.length === 0) return null;

  return (
    <div
      style={{ height: Math.max(220, members.length * 38 + 72) }}
      className="w-full"
      ref={chartRef}
    />
  );
}
