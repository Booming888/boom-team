"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Printer, Plus, Check, X } from "lucide-react";
import { ManualTimeRequest, Project } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { SectionTabs } from "@/components/SectionTabs";
import { ManualTimeModal } from "@/components/ManualTimeModal";
import {
  buildTimesheetRows,
  commitDeltaSync,
  db,
  exportTimesheetCsv,
  formatHm,
  formatHms,
  isInDateRange,
  StoredInterval,
} from "@/lib/db";
import { webrtcSync } from "@/lib/webrtcSync";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

export default function TimesheetsPage() {
  const { tx } = useI18n();
  const { session, scopedMembers, dateFrom, dateTo, selectedEmployeeId, refreshVault, vaultVersion } =
    useWorkspace();
  const [tab, setTab] = useState<"attendance" | "manual">("attendance");
  const [intervals, setIntervals] = useState<StoredInterval[]>([]);
  const [manualReqs, setManualReqs] = useState<ManualTimeRequest[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      const [ivs, reqs, projs] = await Promise.all([
        db.intervals.toArray(),
        db.manualRequests.toArray(),
        db.projects.toArray(),
      ]);
      setIntervals(ivs);
      setManualReqs(reqs.sort((a, b) => b.startAt - a.startAt));
      setProjects(projs);
    })();
  }, [vaultVersion]);

  const visibleMembers =
    selectedEmployeeId === "ALL"
      ? scopedMembers
      : scopedMembers.filter((m) => m.id === selectedEmployeeId);
  const dateIntervals = intervals.filter((iv) => isInDateRange(iv.startedAt, dateFrom, dateTo));
  const rows = buildTimesheetRows(visibleMembers, dateIntervals);
  const memberNames = new Map(scopedMembers.map((m) => [m.id, m.displayName]));
  const rangeLabel = dateFrom === dateTo ? dateTo : `${dateFrom}_to_${dateTo}`;

  const canApprove =
    !session || session.currentUser.role !== "employee";

  function handleExportCsv() {
    const csv = exportTimesheetCsv(rows, rangeLabel);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Timesheets_${rangeLabel}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function decideManual(req: ManualTimeRequest, status: "approved" | "rejected") {
    const reviewer = session?.currentUser.displayName ?? "Manager";
    const updated: ManualTimeRequest = {
      ...req,
      status,
      reviewedBy: reviewer,
      updatedAt: Math.floor(Date.now() / 1000),
    };
    await db.manualRequests.put(updated);

    if (status === "approved") {
      const dur = Math.max(60, req.endAt - req.startAt);
      const bucket = Math.floor(req.startAt / 60) * 60;
      await commitDeltaSync(
        req.employeeId,
        [
          {
            employeeId: req.employeeId,
            startedAt: bucket,
            durationSec: dur,
            state: "manual_approved",
            processName: "Manual Entry",
            domain: null,
            productivityScore: 1,
            projectId: req.projectId,
            taskId: null,
          },
        ],
        [],
        [updated],
        "cached"
      );
    }
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
  }

  return (
    <AppShell>
      <AnalyticsGate>
      <div className="space-y-5">
        <SectionTabs group="activity" />
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {tx("Time & Attendance", "考勤与工时报表", "考勤與工時報表")}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {tx(
                "Clock-in/out attendance matrix, manual offline time approvals, and payroll-ready exports.",
                "员工上下班打卡明细、离线工时审批与工资核算 CSV/PDF 导出。",
                "員工上下班打卡明細、離線工時審批與薪資核算 CSV/PDF 匯出。"
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap no-print">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold hover:bg-[#F1F5F9]"
            >
              <Plus className="w-3.5 h-3.5" /> {tx("Add Offline Time", "补录离线工时", "補錄離線工時")}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              data-testid="export-csv-btn"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
            >
              <Download className="w-3.5 h-3.5" /> {tx("Export CSV", "导出 CSV", "匯出 CSV")}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold hover:bg-[#F1F5F9]"
            >
              <Printer className="w-3.5 h-3.5" /> {tx("Printable PDF", "打印 PDF", "列印 PDF")}
            </button>
          </div>
        </div>

        <div className="flex gap-2 border-b border-[#E2E8F0] no-print">
          <button
            type="button"
            onClick={() => setTab("attendance")}
            className={`min-h-[44px] px-4 py-2 text-xs font-semibold border-b-2 ${
              tab === "attendance"
                ? "border-[#FF6600] text-[#FF6600]"
                : "border-transparent text-zinc-500"
            }`}
          >
            {tx("Attendance Matrix", "考勤汇总表", "考勤彙總表")} ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("manual")}
            className={`min-h-[44px] px-4 py-2 text-xs font-semibold border-b-2 ${
              tab === "manual"
                ? "border-[#FF6600] text-[#FF6600]"
                : "border-transparent text-zinc-500"
            }`}
          >
            {tx("Manual / Offline Time Queue", "离线工时审批队列", "離線工時審批佇列")} ({manualReqs.filter((r) => r.status === "pending").length} {tx("pending", "待审", "待審")})
          </button>
        </div>

        {tab === "attendance" ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
            {/* Mobile Card Stack */}
            <div className="md:hidden divide-y divide-[#E2E8F0]">
              {rows.map((r) => (
                <div key={r.employeeId} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <Link
                      href={`/employee?id=${encodeURIComponent(r.employeeId)}`}
                      className="font-bold text-sm text-slate-900 hover:text-[#FF6600]"
                    >
                      {r.displayName}
                    </Link>
                    <span className="px-2 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-mono text-xs font-bold">
                      {r.productivityPct}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs font-mono text-slate-600">
                    <div>{tx("In/Out:", "打卡：", "打卡：")} {r.clockIn}–{r.clockOut}</div>
                    <div className="text-right font-bold text-slate-900">{tx("Total:", "总计：", "總計：")} {formatHms(r.totalSec)}</div>
                    <div className="text-emerald-600">{tx("Prod:", "高效：", "高效：")} {formatHms(r.productiveSec)}</div>
                    <div className="text-right text-amber-600">{tx("Idle:", "静止：", "靜止：")} {formatHms(r.idleSec)}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F1F5F9] text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tx("Employee", "员工", "員工")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Clock In", "上线", "上線")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Clock Out", "下线", "下線")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Shift Span", "首末跨度", "首末跨度")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Computer Tracked", "实际开机追踪", "實際開機追蹤")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Away / Offline", "离线/休眠间隙", "離線/休眠間隙")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Productive", "高效", "高效")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Meeting", "会议", "會議")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Idle", "无操作", "無操作")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Manual", "补录", "補錄")}</th>
                    <th className="px-4 py-3 font-semibold">{tx("Productivity %", "效率占比", "效率佔比")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] tabular-nums font-mono text-xs">
                  {rows.map((r) => (
                    <tr key={r.employeeId} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3 font-sans font-semibold text-slate-900">
                        <Link
                          href={`/employee?id=${encodeURIComponent(r.employeeId)}`}
                          className="hover:text-[#FF6600] hover:underline"
                        >
                          {r.displayName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{r.clockIn}</td>
                      <td className="px-4 py-3 text-slate-700">{r.clockOut}</td>
                      <td className="px-4 py-3 text-slate-500">{formatHms(r.spanSec)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{formatHms(r.totalSec)}</td>
                      <td className="px-4 py-3 text-slate-500">{formatHms(r.offlineGapSec)}</td>
                      <td className="px-4 py-3 text-emerald-600">{formatHms(r.productiveSec)}</td>
                      <td className="px-4 py-3 text-sky-600">{formatHms(r.meetingSec)}</td>
                      <td className="px-4 py-3 text-amber-600">{formatHms(r.idleSec)}</td>
                      <td className="px-4 py-3 text-violet-600">{formatHms(r.manualSec)}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-semibold">
                          {r.productivityPct}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F1F5F9] text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Employee</th>
                    <th className="px-4 py-3 font-semibold">Window</th>
                    <th className="px-4 py-3 font-semibold">Duration</th>
                    <th className="px-4 py-3 font-semibold">Reason</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-xs">
                  {manualReqs.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        <Link
                          href={`/employee?id=${encodeURIComponent(r.employeeId)}`}
                          className="hover:text-[#FF6600] hover:underline"
                        >
                          {memberNames.get(r.employeeId) || r.employeeId}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {formatHm(r.startAt)} – {formatHm(r.endAt)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {Math.max(1, Math.round((r.endAt - r.startAt) / 60))}m
                      </td>
                      <td className="px-4 py-3 text-slate-700">{r.reason}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            r.status === "approved"
                              ? "bg-emerald-50 text-emerald-700"
                              : r.status === "rejected"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {r.status === "pending" && canApprove ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void decideManual(r, "approved")}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                            >
                              <Check className="w-3 h-3" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void decideManual(r, "rejected")}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700"
                            >
                              <X className="w-3 h-3" /> Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">{r.reviewedBy || "--"}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {manualReqs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No manual time requests queued.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <ManualTimeModal
          open={modalOpen}
          employeeId={
            selectedEmployeeId !== "ALL"
              ? selectedEmployeeId
              : session?.currentUser.id || scopedMembers[0]?.id || "local"
          }
          projects={projects}
          onClose={() => setModalOpen(false)}
          onSaved={refreshVault}
        />
      </div>
      </AnalyticsGate>
    </AppShell>
  );
}
