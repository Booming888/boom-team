"use client";

import React, { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import * as echarts from "echarts";
import { OrgMember } from "@pulselite/protocol";
import { formatHms, StoredInterval } from "@/lib/db";
import { useI18n } from "@/lib/i18n";

interface Props {
  members: OrgMember[];
  intervals: StoredInterval[];
}

export function TeamComparisonChart({ members, intervals }: Props) {
  const { tx } = useI18n();
  const router = useRouter();
  const chartRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!chartRef.current || members.length === 0) return;
    const chart = echarts.init(chartRef.current);

    const stats = members.map((m) => {
      let prod = 0;
      let meet = 0;
      let neut = 0;
      let idle = 0;
      let unprod = 0;
      for (const iv of intervals) {
        if (iv.employeeId !== m.id) continue;
        if (iv.state === "idle") idle += iv.durationSec;
        else if (iv.state === "meeting") meet += iv.durationSec;
        else if (iv.productivityScore > 0 || iv.state === "manual_approved") prod += iv.durationSec;
        else if (iv.productivityScore < 0) unprod += iv.durationSec;
        else neut += iv.durationSec;
      }
      return {
        member: m,
        prodHr: +(prod / 3600).toFixed(2),
        meetHr: +(meet / 3600).toFixed(2),
        neutHr: +(neut / 3600).toFixed(2),
        idleHr: +(idle / 3600).toFixed(2),
        unprodHr: +(unprod / 3600).toFixed(2),
        totalSec: prod + meet + neut + idle + unprod,
      };
    });

    // Reverse so first employee appears at top of horizontal bar chart
    const ordered = [...stats].reverse();

    chart.setOption({
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const arr = Array.isArray(params) ? (params as Array<{ seriesName: string; value: number; dataIndex: number; color: string }>) : [];
          if (!arr.length) return "";
          const row = ordered[arr[0].dataIndex];
          const lines = arr
            .filter((p) => p.value > 0)
            .map(
              (p) =>
                `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${p.color};margin-right:6px;"></span>${p.seriesName}: <strong>${formatHms(Math.round(p.value * 3600))}</strong>`
            );
          return `<div style="font-size:12px;">
            <div style="font-weight:700;margin-bottom:4px;">${row.member.displayName} (${formatHms(row.totalSec)})</div>
            ${lines.join("<br/>")}
            <div style="margin-top:4px;color:#FF6600;font-size:11px;">Click bar to inspect details →</div>
          </div>`;
        },
      },
      legend: {
        top: 0,
        textStyle: { fontSize: 11, color: "#52525B" },
      },
      grid: { left: 110, right: 20, top: 34, bottom: 24 },
      xAxis: {
        type: "value",
        name: "hrs",
        nameTextStyle: { color: "#71717A", fontSize: 11 },
        axisLabel: { color: "#71717A", fontSize: 11 },
        splitLine: { lineStyle: { color: "#F4F4F5" } },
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
          itemStyle: { color: "#10B981" },
          data: ordered.map((s) => s.prodHr),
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
          itemStyle: { color: "#94A3B8" },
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
          itemStyle: { color: "#F43F5E" },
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
  }, [members, intervals, router, tx]);

  if (members.length === 0) return null;

  return (
    <div
      style={{ height: Math.max(220, members.length * 36 + 70) }}
      className="w-full"
      ref={chartRef}
    />
  );
}
