"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, CalendarCheck, Check, Download, FileJson, Plus, Printer, Search, X } from "lucide-react";
import { ManualTimeRequest } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { SectionTabs } from "@/components/SectionTabs";
import { ManualTimeModal } from "@/components/ManualTimeModal";
import { EmptyStateCard, TableSkeleton } from "@/components/StatePrimitives";
import { useToast } from "@/components/ToastProvider";
import {
  buildTimesheetRows,
  commitDeltaSync,
  db,
  exportTimesheetCsv,
  exportTimesheetJson,
  formatHm,
  formatHms,
  formatShortHm,
  isInDateRange,
} from "@/lib/db";
import { webrtcSync } from "@/lib/webrtcSync";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useWorkspace } from "@/lib/workspaceContext";

type SortCol = "name" | "total" | "productive" | "idle" | "pct";

export default function TimesheetsPage() {
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const {
    session,
    scopedMembers,
    dateFrom,
    dateTo,
    selectedEmployeeId,
    workSchedule,
    simulatorActive,
    demoSandbox,
    refreshVault,
    bumpDemoVersion,
  } = useWorkspace();
  const { loading, intervals, manualRequests, projects } = useTelemetryData();

  const [tab, setTab] = useState<"attendance" | "manual">("attendance");
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState<SortCol>("total");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const visibleMembers = useMemo(
    () =>
      selectedEmployeeId === "ALL"
        ? scopedMembers
        : scopedMembers.filter((m) => m.id === selectedEmployeeId),
    [scopedMembers, selectedEmployeeId]
  );
  const visibleIds = useMemo(() => new Set(visibleMembers.map((m) => m.id)), [visibleMembers]);

  const dateIntervals = useMemo(
    () =>
      intervals.filter(
        (iv) =>
          visibleIds.has(iv.employeeId) &&
          isInDateRange(iv.startedAt, dateFrom, dateTo, workSchedule.timezone)
      ),
    [intervals, visibleIds, dateFrom, dateTo, workSchedule.timezone]
  );

  // Strictly RBAC-scoped manual time requests
  const scopedManualReqs = useMemo(
    () =>
      manualRequests
        .filter((r) => visibleIds.has(r.employeeId))
        .sort((a, b) => b.startAt - a.startAt),
    [manualRequests, visibleIds]
  );

  const rawRows = useMemo(
    () => buildTimesheetRows(visibleMembers, dateIntervals, workSchedule),
    [visibleMembers, dateIntervals, workSchedule]
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? rawRows.filter(
          (r) =>
            r.displayName.toLowerCase().includes(q) ||
            r.employeeCode.toLowerCase().includes(q) ||
            r.teamId.toLowerCase().includes(q)
        )
      : rawRows;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortCol === "name") return a.displayName.localeCompare(b.displayName) * dir;
      if (sortCol === "productive") return (a.productiveSec - b.productiveSec) * dir;
      if (sortCol === "idle") return (a.idleSec - b.idleSec) * dir;
      if (sortCol === "pct") return (a.productivityPct - b.productivityPct) * dir;
      return (a.totalSec - b.totalSec) * dir;
    });
  }, [rawRows, search, sortCol, sortDir]);

  const memberNames = useMemo(
    () => new Map(scopedMembers.map((m) => [m.id, m.displayName])),
    [scopedMembers]
  );
  const rangeLabel = dateFrom === dateTo ? dateTo : `${dateFrom}_to_${dateTo}`;
  const canApprove = !session || session.currentUser.role !== "employee";

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  }

  function handleExport(format: "csv" | "json") {
    const content =
      format === "csv"
        ? exportTimesheetCsv(rows, rangeLabel)
        : exportTimesheetJson(rows, rangeLabel);
    const mime = format === "csv" ? "text/csv;charset=utf-8;" : "application/json;charset=utf-8;";
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Timesheets_${rangeLabel}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx(
        `Exported ${rows.length} attendance rows (${format.toUpperCase()}).`,
        `已导出 ${rows.length} 条考勤记录（${format.toUpperCase()}）。`,
        `已匯出 ${rows.length} 筆考勤紀錄（${format.toUpperCase()}）。`
      ),
      "success"
    );
  }

  async function decideManual(req: ManualTimeRequest, status: "approved" | "rejected") {
    const reviewer = session?.currentUser.displayName ?? "Manager";
    const updated: ManualTimeRequest = {
      ...req,
      status,
      reviewedBy: reviewer,
      updatedAt: Math.floor(Date.now() / 1000),
    };

    if (simulatorActive && demoSandbox) {
      const idx = demoSandbox.manualRequests.findIndex((r) => r.id === req.id);
      if (idx >= 0) demoSandbox.manualRequests[idx] = updated;
      if (status === "approved") {
        const dur = Math.max(60, req.endAt - req.startAt);
        const bucket = Math.floor(req.startAt / 60) * 60;
        demoSandbox.intervals.push({
          pk: Date.now(),
          employeeId: req.employeeId,
          startedAt: bucket,
          durationSec: dur,
          state: "manual_approved",
          processName: "Manual Entry",
          domain: null,
          productivityScore: 1,
          projectId: req.projectId,
          taskId: null,
          idleSec: 0,
        });
      }
      bumpDemoVersion();
      pushToast(
        status === "approved"
          ? tx("Offline time approved (Demo Sandbox).", "已批准离线工时（演示模式）。", "已核准離線工時（展示模式）。")
          : tx("Offline time rejected (Demo Sandbox).", "已驳回离线工时（演示模式）。", "已駁回離線工時（展示模式）。"),
        status === "approved" ? "success" : "info"
      );
      return;
    }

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
    pushToast(
      status === "approved"
        ? tx("Approved offline time claim and added to timesheet.", "已批准离线工时并计入考勤表。", "已核准離線工時並計入考勤表。")
        : tx("Rejected offline time claim.", "已驳回该离线工时申请。", "已駁回該離線工時申請。"),
      status === "approved" ? "success" : "info"
    );
  }

  return (
    <AppShell>
      <AnalyticsGate>
        <div className="space-y-5">
          <SectionTabs group="activity" />
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Time & Attendance", "考勤与工时报表", "考勤與工時報表")}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {tx(
                  "Clock-in/out attendance matrix, manual offline time approvals, and payroll-ready exports.",
                  "员工上下班打卡明细、离线工时审批与工资核算 CSV/JSON/PDF 导出。",
                  "員工上下班打卡明細、離線工時審批與薪資核算 CSV/JSON/PDF 匯出。"
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap no-print">
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                data-testid="add-offline-time-btn"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:border-[#FF6600]"
              >
                <Plus className="w-3.5 h-3.5 text-[#FF6600]" /> {tx("Add Offline Time", "补录离线工时", "補錄離線工時")}
              </button>
              <button
                type="button"
                onClick={() => handleExport("csv")}
                data-testid="export-csv-btn"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
              >
                <Download className="w-3.5 h-3.5" /> {tx("Export CSV", "导出 CSV", "匯出 CSV")}
              </button>
              <button
                type="button"
                onClick={() => handleExport("json")}
                data-testid="export-json-btn"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:border-[#FF6600]"
              >
                <FileJson className="w-3.5 h-3.5" /> JSON
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:bg-[#F3F4F6]"
              >
                <Printer className="w-3.5 h-3.5" /> {tx("Printable PDF", "打印 PDF", "列印 PDF")}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap border-b border-[#E5E7EB] no-print">
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setTab("attendance")}
                className={`min-h-[44px] px-4 py-2 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                  tab === "attendance"
                    ? "border-[#FF6600] text-[#FF6600]"
                    : "border-transparent text-zinc-600 hover:text-[#09090B]"
                }`}
              >
                {tx("Attendance Matrix", "考勤汇总表", "考勤彙總表")} ({rows.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("manual")}
                data-testid="manual-queue-tab"
                className={`min-h-[44px] px-4 py-2 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                  tab === "manual"
                    ? "border-[#FF6600] text-[#FF6600]"
                    : "border-transparent text-zinc-600 hover:text-[#09090B]"
                }`}
              >
                {tx("Manual / Offline Time Queue", "离线工时审批队列", "離線工時審批佇列")} ({scopedManualReqs.filter((r) => r.status === "pending").length} {tx("pending", "待审", "待審")})
              </button>
            </div>

            {tab === "attendance" && (
              <div className="relative w-full sm:w-60 pb-2 min-w-0">
                <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 -mt-1" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tx("Search employee or team...", "搜索员工或部门...", "搜尋員工或部門...")}
                  className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-white"
                />
              </div>
            )}
          </div>

          {loading ? (
            <TableSkeleton rows={5} cols={7} />
          ) : tab === "attendance" ? (
            rows.length === 0 ? (
              <EmptyStateCard
                icon={CalendarCheck}
                title={tx("No attendance rows match your filter", "暂无符合条件的考勤记录", "暫無符合條件的考勤紀錄")}
                description={tx(
                  "Clear your search or adjust the date range above to inspect employee hours.",
                  "请清空搜索框或切换上方日期范围查看员工工时。",
                  "請清空搜尋框或切換上方日期範圍檢視員工工時。"
                )}
                actionLabel={search ? tx("Clear Search", "清除搜索", "清除搜尋") : undefined}
                onAction={search ? () => setSearch("") : undefined}
              />
            ) : (
              <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
                {/* Mobile Card Stack */}
                <div className="md:hidden divide-y divide-[#E5E7EB]">
                  {rows.map((r) => (
                    <div key={r.employeeId} className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <Link
                          href={`/employee?id=${encodeURIComponent(r.employeeId)}`}
                          className="font-bold text-sm text-[#09090B] hover:text-[#FF6600]"
                        >
                          {r.displayName}
                        </Link>
                        <span className="px-2 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-mono tabular-nums text-xs font-bold">
                          {r.productivityPct}%
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-xs font-mono tabular-nums text-zinc-600">
                        <div>{tx("In/Out:", "打卡：", "打卡：")} {r.clockIn}–{r.clockOut}</div>
                        <div className="text-right font-bold text-[#09090B]">{tx("Tracked:", "总计：", "總計：")} {formatHms(r.totalSec)}</div>
                        <div className="text-emerald-600">{tx("Prod:", "高效：", "高效：")} {formatHms(r.productiveSec)}</div>
                        <div className="text-right text-amber-600">{tx("Idle:", "静止：", "靜止：")} {formatHms(r.idleSec)}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F8F9FC] text-[11px] uppercase tracking-wider text-zinc-500 border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          <button type="button" onClick={() => toggleSort("name")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Employee", "员工", "員工")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-4 py-3 font-semibold">{tx("Clock In", "上线", "上線")}</th>
                        <th className="px-4 py-3 font-semibold">{tx("Clock Out", "下线", "下線")}</th>
                        <th className="px-4 py-3 font-semibold">{tx("Shift Span", "首末跨度", "首末跨度")}</th>
                        <th className="px-4 py-3 font-semibold">
                          <button type="button" onClick={() => toggleSort("total")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Total Tracked", "实际开机追踪", "實際開機追蹤")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-4 py-3 font-semibold">{tx("Away / Offline", "离线/休眠间隙", "離線/休眠間隙")}</th>
                        <th className="px-4 py-3 font-semibold">
                          <button type="button" onClick={() => toggleSort("productive")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Productive", "高效", "高效")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-4 py-3 font-semibold">{tx("Meeting", "会议", "會議")}</th>
                        <th className="px-4 py-3 font-semibold">
                          <button type="button" onClick={() => toggleSort("idle")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Idle", "无操作", "無操作")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-4 py-3 font-semibold">{tx("Manual", "补录", "補錄")}</th>
                        <th className="px-4 py-3 font-semibold">
                          <button type="button" onClick={() => toggleSort("pct")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Productivity %", "效率占比", "效率佔比")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB] tabular-nums font-mono text-xs">
                      {rows.map((r) => (
                        <tr key={r.employeeId} className="hover:bg-[#F3F4F6]/60 transition-colors">
                          <td className="px-4 py-3 font-sans font-semibold text-[#09090B]">
                            <Link
                              href={`/employee?id=${encodeURIComponent(r.employeeId)}`}
                              className="hover:text-[#FF6600] hover:underline"
                            >
                              {r.displayName}
                            </Link>
                          </td>
                          <td className="px-4 py-3 text-zinc-700">{r.clockIn}</td>
                          <td className="px-4 py-3 text-zinc-700">{r.clockOut}</td>
                          <td className="px-4 py-3 text-zinc-500">{formatHms(r.spanSec)}</td>
                          <td className="px-4 py-3 font-bold text-[#09090B]">
                            <div>{formatHms(r.totalSec)}</div>
                            {(r.outsideShiftSec ?? 0) > 60 && (
                              <div className="text-[10px] font-normal text-zinc-500">
                                +{formatShortHm(r.outsideShiftSec ?? 0)} {tx("after-hours", "班外", "班外")}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-zinc-500">{formatHms(r.offlineGapSec)}</td>
                          <td className="px-4 py-3 text-emerald-600">{formatHms(r.productiveSec)}</td>
                          <td className="px-4 py-3 text-sky-600">{formatHms(r.meetingSec)}</td>
                          <td className="px-4 py-3 text-amber-600">{formatHms(r.idleSec)}</td>
                          <td className="px-4 py-3 text-violet-600">{formatHms(r.manualSec)}</td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-bold">
                              {r.productivityPct}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F8F9FC] text-[11px] uppercase tracking-wider text-zinc-500 border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">{tx("Employee", "员工", "員工")}</th>
                      <th className="px-4 py-3 font-semibold">{tx("Window", "时段", "時段")}</th>
                      <th className="px-4 py-3 font-semibold">{tx("Duration", "时长", "時長")}</th>
                      <th className="px-4 py-3 font-semibold">{tx("Reason", "离线事由", "離線事由")}</th>
                      <th className="px-4 py-3 font-semibold">{tx("Status", "状态", "狀態")}</th>
                      <th className="px-4 py-3 font-semibold">{tx("Actions", "审批操作", "審批操作")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-xs">
                    {scopedManualReqs.map((r) => (
                      <tr key={r.id} className="hover:bg-[#F3F4F6]/60">
                        <td className="px-4 py-3 font-semibold text-[#09090B]">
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
                        <td className="px-4 py-3 text-zinc-700">{r.reason}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full font-semibold ${
                              r.status === "approved"
                                ? "bg-[#DCFCE7] text-emerald-800"
                                : r.status === "rejected"
                                  ? "bg-[#FEE2E2] text-rose-800"
                                  : "bg-[#FEF3C7] text-amber-800"
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {r.status === "pending" && canApprove ? (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => void decideManual(r, "approved")}
                                className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl sm:rounded bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                              >
                                <Check className="w-3.5 h-3.5" /> {tx("Approve", "批准", "核准")}
                              </button>
                              <button
                                type="button"
                                onClick={() => void decideManual(r, "rejected")}
                                className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl sm:rounded bg-rose-600 text-white font-semibold hover:bg-rose-700"
                              >
                                <X className="w-3.5 h-3.5" /> {tx("Reject", "驳回", "駁回")}
                              </button>
                            </div>
                          ) : (
                            <span className="text-zinc-400">{r.reviewedBy || "--"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {scopedManualReqs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                          {tx("No manual time requests queued.", "暂无离线工时审批记录。", "暫無離線工時審批紀錄。")}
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
            onSaved={async () => {
              await refreshVault();
              pushToast(tx("Offline time claim submitted for review.", "离线工时申请已提交等待审批。", "離線工時申請已提交等待審批。"), "success");
            }}
          />
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
