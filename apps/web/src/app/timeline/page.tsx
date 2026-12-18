"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Clock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { HelpTip } from "@/components/HelpTip";
import { SectionTabs } from "@/components/SectionTabs";
import { EmptyStateCard, TableSkeleton } from "@/components/StatePrimitives";

const ActivityTimelineChart = dynamic(
  () => import("@/components/ActivityTimelineChart").then((m) => m.ActivityTimelineChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[240px] w-full rounded-xl bg-zinc-100/80 dark:bg-zinc-900/50 animate-pulse" />
    ),
  }
);
import {
  formatHms,
  formatLocalDateIso,
  isInDateRange,
  isInSelectedDate,
  normalizeEmployeeTimeline,
  partitionIntervalsByWorkSchedule,
} from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useWorkspace } from "@/lib/workspaceContext";

export default function TimelinePage() {
  const { tx } = useI18n();
  const { scopedMembers, dateFrom, dateTo, selectedEmployeeId, workSchedule } = useWorkspace();
  const { loading, intervals } = useTelemetryData();
  const [stripDay, setStripDay] = useState<string>(dateTo);

  useEffect(() => {
    setStripDay(dateTo);
  }, [dateFrom, dateTo]);

  const visibleMembers = useMemo(
    () =>
      selectedEmployeeId === "ALL"
        ? scopedMembers
        : scopedMembers.filter((m) => m.id === selectedEmployeeId),
    [scopedMembers, selectedEmployeeId]
  );
  const visibleIds = useMemo(() => new Set(visibleMembers.map((m) => m.id)), [visibleMembers]);

  const filteredIntervalsAll24h = useMemo(
    () =>
      normalizeEmployeeTimeline(
        intervals.filter(
          (iv) =>
            visibleIds.has(iv.employeeId) &&
            isInDateRange(iv.startedAt, dateFrom, dateTo, workSchedule.timezone)
        )
      ),
    [intervals, visibleIds, dateFrom, dateTo, workSchedule.timezone]
  );

  const filteredIntervals = useMemo(
    () =>
      workSchedule.scope === "working_hours"
        ? partitionIntervalsByWorkSchedule(filteredIntervalsAll24h, workSchedule).withinShift
        : filteredIntervalsAll24h,
    [filteredIntervalsAll24h, workSchedule]
  );

  // Distinct active days within selected range so multi-day range + 24h strip stay clearly aligned
  const activeDays = useMemo(() => {
    const set = new Set<string>();
    for (const iv of filteredIntervalsAll24h) {
      const d = formatLocalDateIso(iv.startedAt, workSchedule.timezone);
      if (d) set.add(d);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [filteredIntervalsAll24h, workSchedule.timezone]);

  useEffect(() => {
    if (activeDays.length > 0 && !activeDays.includes(stripDay)) {
      setStripDay(activeDays[0]);
    }
  }, [activeDays, stripDay]);

  const dayStripIntervals = useMemo(
    () =>
      filteredIntervalsAll24h.filter((iv) =>
        isInSelectedDate(iv.startedAt, stripDay, workSchedule.timezone)
      ),
    [filteredIntervalsAll24h, stripDay, workSchedule.timezone]
  );

  const { topApps, topDomains } = useMemo(() => {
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

    return {
      topApps: Array.from(appTotals.entries())
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 10),
      topDomains: Array.from(domTotals.entries())
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 10),
    };
  }, [filteredIntervals]);

  const maxAppSec = Math.max(1, topApps[0]?.sec ?? 1);
  const maxDomSec = Math.max(1, topDomains[0]?.sec ?? 1);

  const barColor = (score: number) =>
    score > 0 ? "bg-[#22C55E]" : score < 0 ? "bg-[#EF4444]" : "bg-[#818CF8]";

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
            <div className="flex items-center gap-3 text-xs font-medium text-zinc-600 flex-wrap">
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#22C55E]" /> {tx("Productive", "高效", "高效")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#0EA5E9]" /> {tx("Meeting", "会议", "會議")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]" /> {tx("Manual", "补录", "補錄")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#818CF8]" /> {tx("Neutral", "中性", "中性")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> {tx("Idle", "无操作", "無操作")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#EF4444]" /> {tx("Unproductive", "分心", "分心")}</span>
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={4} cols={4} />
          ) : (
            <>
              <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="text-xs font-bold text-[#09090B]">
                    {tx("24-Hour Chronological Strip", "24 小时连续活动时间轴", "24 小時連續活動時間軸")} —{" "}
                    <span className="font-mono text-[#FF6600]">{stripDay}</span>
                  </div>
                  {activeDays.length > 1 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {activeDays.slice(0, 7).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setStripDay(d)}
                          className={`min-h-[44px] min-w-[48px] sm:min-h-[32px] sm:min-w-0 px-3 sm:px-2.5 py-1 rounded-xl sm:rounded-md text-xs sm:text-[11px] font-mono font-bold transition-colors ${
                            stripDay === d
                              ? "bg-[#09090B] text-white"
                              : "bg-[#F8F9FC] text-zinc-700 border border-[#E5E7EB] hover:border-[#FF6600]"
                          }`}
                        >
                          {d.slice(5)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {visibleMembers.length > 0 && dayStripIntervals.length > 0 ? (
                  <ActivityTimelineChart
                    members={visibleMembers}
                    intervals={dayStripIntervals}
                    dateIso={stripDay}
                    timeZone={workSchedule.timezone}
                    workStart={workSchedule.workStart}
                    workEnd={workSchedule.workEnd}
                  />
                ) : (
                  <EmptyStateCard
                    icon={Clock}
                    title={tx("No timeline blocks recorded for this date", "该日期暂无活动时间轴记录", "該日期暫無活動時間軸紀錄")}
                    description={tx(
                      "Select another date range in the top filter bar or pair an employee computer to begin live collection.",
                      "请在顶部切换其他日期范围，或先安装并配对员工电脑客户端。",
                      "請在頂部切換其他日期範圍，或先安裝並配對員工電腦客戶端。"
                    )}
                    actionLabel={tx("Open Setup & Pairing", "前往安装配对", "前往安裝配對")}
                    actionHref="/onboarding"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-4">
                  <h2 className="font-bold text-sm text-[#09090B]">
                    {tx("Top Applications", "高频使用软件排行", "高頻使用軟體排行")}
                  </h2>
                  <div className="space-y-3">
                    {topApps.map((a) => (
                      <div key={a.name} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-[#09090B] truncate">{a.name}</span>
                          <span className="font-mono text-zinc-600 tabular-nums shrink-0">{formatHms(a.sec)}</span>
                        </div>
                        <div className="h-2 bg-[#F3F4F6] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barColor(a.score)}`}
                            style={{ width: `${Math.round((a.sec / maxAppSec) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {topApps.length === 0 && (
                      <div className="text-xs text-zinc-400">
                        {tx("No applications logged in this period.", "该时间段暂无软件使用记录。", "該時間段暫無軟體使用紀錄。")}
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-4">
                  <h2 className="font-bold text-sm text-[#09090B]">
                    {tx("Top Websites (Root Domains)", "高频访问网站排行", "高頻造訪網站排行")}
                  </h2>
                  <div className="space-y-3">
                    {topDomains.map((d) => (
                      <div key={d.name} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-mono font-medium text-[#09090B] truncate">{d.name}</span>
                          <span className="font-mono text-zinc-600 tabular-nums shrink-0">{formatHms(d.sec)}</span>
                        </div>
                        <div className="h-2 bg-[#F3F4F6] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barColor(d.score)}`}
                            style={{ width: `${Math.round((d.sec / maxDomSec) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {topDomains.length === 0 && (
                      <div className="text-xs text-zinc-400">
                        {tx("No root domains logged in this period.", "该时间段暂无网站访问记录。", "該時間段暫無網站造訪紀錄。")}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
