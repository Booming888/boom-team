"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { HelpTip } from "@/components/HelpTip";
import { ActivityTimelineChart } from "@/components/ActivityTimelineChart";
import { db, formatHms, isInDateRange, StoredInterval } from "@/lib/db";
import { useWorkspace } from "@/lib/workspaceContext";

export default function TimelinePage() {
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
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#09090B]">Activities &amp; 24-Hour Timeline</h1>
              <HelpTip entryId="timeline_24h" />
            </div>
            <p className="text-xs text-zinc-500 mt-0.5">
              Chronological activity strips with Productive, Meeting, Neutral, Idle, and Unproductive breakdown.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-medium text-slate-600 flex-wrap">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Productive</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#0EA5E9]" /> Meeting</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#8B5CF6]" /> Manual</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#94A3B8]" /> Neutral</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Idle</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" /> Unproductive</span>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <ActivityTimelineChart
            members={visibleMembers}
            intervals={filteredIntervals}
            dateIso={selectedDate}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-sm text-slate-900">Top Applications</h2>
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
              {topApps.length === 0 && <div className="text-xs text-slate-400">No applications logged.</div>}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-sm text-slate-900">Top Websites (Root Domains)</h2>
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
              {topDomains.length === 0 && <div className="text-xs text-slate-400">No root domains logged.</div>}
            </div>
          </div>
        </div>
      </div>
      </AnalyticsGate>
    </AppShell>
  );
}
