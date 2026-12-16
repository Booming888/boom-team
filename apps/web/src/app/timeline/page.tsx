"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { HelpTip } from "@/components/HelpTip";
import { SectionTabs } from "@/components/SectionTabs";
import { ActivityTimelineChart } from "@/components/ActivityTimelineChart";
import { db, formatHms, isInDateRange, StoredInterval } from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

export default function TimelinePage() {
  const { tx } = useI18n();
  const { scopedMembers, selectedDate, dateFrom, dateTo, selectedEmployeeId, vaultVersion } = useWorkspace();
  const [intervals, setIntervals] = useState<StoredInterval[]>([]);

  useEffect(() => {
    void db.intervals.toArray().then(setIntervals);
  }, [vaultVersion]);

  const visibleMembers =
    selectedEmployeeId === "ALL"
      ? scopedMembers
      : scopedMembers.filter((m) => m.id === selectedEmployeeId);
  const visibleIds = new Set(visibleMembers.map((m) => m.id));
  const filteredIntervals = intervals.filter(
    (iv) => visibleIds.has(iv.employeeId) && isInDateRange(iv.startedAt, dateFrom, dateTo)
  );

  const appTotals = new Map<string, { sec: number; score: number }>();
  const domTotals = new Map<string, { sec: number; score: number }>();

  for (const iv of filteredIntervals) {
    if (iv.processName) {
      const cur = appTotals.get(iv.processName) ?? { sec: 0, score: iv.productivityScore };
      cur.sec += iv.durationSec;
      appTotals.set(iv.processName, cur);
    }
    if (iv.domain) {
      const cur = domTotals.get(iv.domain) ?? { sec: 0, score: iv.productivityScore };
      cur.sec += iv.durationSec;
      domTotals.set(iv.domain, cur);
    }
  }

  const topApps = Array.from(appTotals.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.sec - a.sec)
    .slice(0, 10);
  const topDomains = Array.from(domTotals.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.sec - a.sec)
    .slice(0, 10);

  const maxAppSec = Math.max(1, topApps[0]?.sec ?? 1);
  const maxDomSec = Math.max(1, topDomains[0]?.sec ?? 1);

  const barColor = (score: number) =>
    score > 0 ? "bg-emerald-500" : score < 0 ? "bg-rose-500" : "bg-slate-400";

  return (
    <AppShell>
      <AnalyticsGate>
      <div className="space-y-5">
        <SectionTabs group="activity" />
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Activities & 24-Hour Timeline", "活动明细与 24 小时时间轴", "活動明細與 24 小時時間軸")}
              </h1>
              <HelpTip entryId="timeline_24h" />
            </div>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
              {tx(
                "Chronological activity strips with Productive, Meeting, Neutral, Idle, and Unproductive breakdown.",
                "按时间展示高效工作、会议、中性、键鼠静止与分心活动的连续轨迹。",
                "按時間展示高效工作、會議、中性、鍵鼠靜止與分心活動的連續軌跡。"
              )}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-medium text-slate-600 flex-wrap">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> {tx("Productive", "高效", "高效")}</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#0EA5E9]" /> {tx("Meeting", "会议", "會議")}</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]" /> {tx("Manual", "补录", "補錄")}</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#94A3B8]" /> {tx("Neutral", "中性", "中性")}</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> {tx("Idle", "无操作", "無操作")}</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" /> {tx("Unproductive", "分心", "分心")}</span>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 sm:p-5">
          <ActivityTimelineChart
            members={visibleMembers}
            intervals={filteredIntervals}
            dateIso={selectedDate}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-sm text-slate-900">
              {tx("Top Applications", "高频使用软件排行", "高頻使用軟體排行")}
            </h2>
            <div className="space-y-3">
              {topApps.map((a) => (
                <div key={a.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-800">{a.name}</span>
                    <span className="font-mono text-slate-600 tabular-nums">{formatHms(a.sec)}</span>
                  </div>
                  <div className="h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barColor(a.score)}`}
                      style={{ width: `${Math.round((a.sec / maxAppSec) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
              {topApps.length === 0 && (
                <div className="text-xs text-slate-400">
                  {tx("No applications logged.", "暂无软件使用记录。", "暫無軟體使用紀錄。")}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-sm text-slate-900">
              {tx("Top Websites (Root Domains)", "高频访问网站排行", "高頻造訪網站排行")}
            </h2>
            <div className="space-y-3">
              {topDomains.map((d) => (
                <div key={d.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono font-medium text-slate-800">{d.name}</span>
                    <span className="font-mono text-slate-600 tabular-nums">{formatHms(d.sec)}</span>
                  </div>
                  <div className="h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barColor(d.score)}`}
                      style={{ width: `${Math.round((d.sec / maxDomSec) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
              {topDomains.length === 0 && (
                <div className="text-xs text-slate-400">
                  {tx("No root domains logged.", "暂无网站访问记录。", "暫無網站造訪紀錄。")}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </AnalyticsGate>
    </AppShell>
  );
}
