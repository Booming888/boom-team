"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Laptop,
  MousePointer,
  Pencil,
  Search,
  Sparkles,
  TrendingUp,
  Video,
  X,
} from "lucide-react";
import { OrgMember, ScreenshotMeta } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { AiExternalShareBar } from "@/components/AiExternalShareBar";
import { ScreenshotLightbox } from "@/components/ScreenshotLightbox";
import { KpiSkeletonGrid, TableSkeleton } from "@/components/StatePrimitives";
import { useToast } from "@/components/ToastProvider";

const ActivityTimelineChart = dynamic(
  () => import("@/components/ActivityTimelineChart").then((m) => m.ActivityTimelineChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[220px] w-full rounded-xl bg-zinc-100/80 dark:bg-zinc-900/50 animate-pulse" />
    ),
  }
);
import {
  buildAiWorkflowAnalysisPrompt,
  buildDailyBreakdown,
  db,
  escapeCsvCell,
  formatHm,
  formatHms,
  formatLocalDateIso,
  isInDateRange,
  isInSelectedDate,
  partitionIntervalsByWorkSchedule,
  summarizeIntervals,
} from "@/lib/db";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useLivePeers, useWorkspace } from "@/lib/workspaceContext";

type EvidenceFilter = "all" | "productive" | "unproductive" | "idle" | "urls" | "files";

function formatDateTime(epochSec: number, timeZone?: string | null): string {
  const ymd = formatLocalDateIso(epochSec, timeZone);
  const hm = formatHm(epochSec, timeZone);
  const sec = String(Math.floor(epochSec % 60)).padStart(2, "0");
  return `${ymd} ${hm}:${sec}`;
}

function EmployeeProfileContent() {
  const { tx, lang } = useI18n();
  const { pushToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    session,
    scopedMembers,
    dateFrom,
    dateTo,
    workSchedule,
    simulatorActive,
    demoSandbox,
    openAiSummaryChat,
    refreshVault,
    bumpDemoVersion,
  } = useWorkspace();
  const livePeers = useLivePeers();
  const {
    loading,
    intervalsByEmployee,
    screenshotsByEmployee,
    appRules,
    projects,
    tasks,
  } = useTelemetryData();

  const requestedId = searchParams.get("id") || "";
  const member =
    scopedMembers.find((m) => m.id === requestedId) ||
    scopedMembers.find((m) => m.employeeCode === requestedId) ||
    scopedMembers[0] ||
    null;

  const [timelineDay, setTimelineDay] = useState<string>(dateTo);
  const [searchQuery, setSearchQuery] = useState("");
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceFilter>("all");
  const [evidenceLimit, setEvidenceLimit] = useState<number>(80);
  const [shotLimit, setShotLimit] = useState<number>(32);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [activeShot, setActiveShot] = useState<ScreenshotMeta | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editTeamId, setEditTeamId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const canManage =
    !session || session.currentUser.role === "owner" || session.currentUser.role === "admin";
  const teams = session?.teams ?? [{ id: "default", name: "Core Team" }];

  function openEditProfile() {
    if (!member) return;
    setEditName(member.displayName);
    setEditEmail(member.email ?? "");
    setEditCode(member.employeeCode ?? "");
    setEditTeamId(member.teamId || teams[0]?.id || "default");
    setEditOpen(true);
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!member || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const updated: OrgMember = {
        ...member,
        displayName: editName.trim(),
        email: editEmail.trim(),
        employeeCode: editCode.trim() ? editCode.trim().toUpperCase() : member.employeeCode,
        teamId: editTeamId || member.teamId,
      };
      if (simulatorActive && demoSandbox) {
        const idx = demoSandbox.members.findIndex((m) => m.id === updated.id);
        if (idx >= 0) demoSandbox.members[idx] = updated;
        bumpDemoVersion();
        setEditOpen(false);
        pushToast(tx("Updated employee profile (Demo Sandbox).", "已更新员工资料（演示模式）。", "已更新員工資料（展示模式）。"), "success");
        return;
      }
      await db.members.put(updated);
      if (session && updated.id === session.currentUser.id) {
        await db.sessions.update("active", { currentUser: updated });
      }
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      setEditOpen(false);
      pushToast(tx(`Saved changes for ${updated.displayName}.`, `已保存 ${updated.displayName} 的资料修改。`, `已儲存 ${updated.displayName} 的資料變更。`), "success");
    } finally {
      setSavingEdit(false);
    }
  }

  useEffect(() => {
    setTimelineDay(dateTo);
  }, [dateFrom, dateTo]);

  const livePeer = useMemo(
    () => (member ? livePeers.find((p) => p.employeeId === member.id) : undefined),
    [livePeers, member]
  );

  const empIntervalsAll24h = useMemo(() => {
    if (!member) return [];
    const memberIntervals = intervalsByEmployee.get(member.id) ?? [];
    return memberIntervals
      .filter((iv) => isInDateRange(iv.startedAt, dateFrom, dateTo, workSchedule.timezone))
      .sort((a, b) => b.startedAt - a.startedAt);
  }, [intervalsByEmployee, member, dateFrom, dateTo, workSchedule.timezone]);

  const empIntervals = useMemo(() => {
    if (workSchedule.scope === "working_hours") {
      return partitionIntervalsByWorkSchedule(empIntervalsAll24h, workSchedule)
        .withinShift.slice()
        .sort((a, b) => b.startedAt - a.startedAt);
    }
    return empIntervalsAll24h;
  }, [empIntervalsAll24h, workSchedule]);

  const empShots = useMemo(() => {
    if (!member) return [];
    const memberShots = screenshotsByEmployee.get(member.id) ?? [];
    return memberShots
      .filter((s) => isInDateRange(s.capturedAt, dateFrom, dateTo, workSchedule.timezone))
      .sort((a, b) => b.capturedAt - a.capturedAt);
  }, [screenshotsByEmployee, member, dateFrom, dateTo, workSchedule.timezone]);

  // Aggregate KPI metrics across selected range via centralized exact analytics engine
  const metrics = useMemo(() => {
    const s = summarizeIntervals(empIntervals, { timezone: workSchedule.timezone, scope: "all_24h" });
    return {
      totalSec: s.totalTrackedSec,
      activeWorkedSec: s.activeWorkedSec,
      productiveSec: s.productiveSec + s.manualSec,
      meetingSec: s.meetingSec,
      idleStateSec: s.idleSec,
      unproductiveSec: s.unproductiveSec,
      neutralSec: s.neutralSec,
      productivePct: s.productivityPct,
      activeInputPct: s.activeInputPct,
      maxIdleSecObserved: s.maxIdleSecObserved,
    };
  }, [empIntervals, workSchedule.timezone]);

  // Daily breakdown across date range via centralized exact analytics engine
  const dailyBreakdown = useMemo(
    () => buildDailyBreakdown(empIntervals, { timezone: workSchedule.timezone, scope: "all_24h" }),
    [empIntervals, workSchedule.timezone]
  );

  // Top Specific Window Titles / Files / Video Titles
  const topTitles = useMemo(() => {
    const map = new Map<
      string,
      { title: string; app: string; domain: string | null; sec: number; score: number }
    >();
    for (const iv of empIntervals) {
      if (iv.state === "idle") continue;
      const label =
        iv.windowTitle?.trim() ||
        iv.fullUrl?.trim() ||
        (iv.domain ? `${iv.processName || "Browser"} · ${iv.domain}` : iv.processName || "");
      if (!label) continue;
      const cur = map.get(label) ?? {
        title: label,
        app: iv.processName || "System",
        domain: iv.domain,
        sec: 0,
        score: iv.productivityScore,
      };
      cur.sec += iv.durationSec;
      map.set(label, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 12);
  }, [empIntervals]);

  // Top Websites & Full URLs
  const topUrls = useMemo(() => {
    const map = new Map<
      string,
      { key: string; domain: string; sampleUrl: string | null; sampleTitle: string | null; sec: number; score: number }
    >();
    for (const iv of empIntervals) {
      if (!iv.domain && !iv.fullUrl) continue;
      const key = iv.fullUrl?.trim() || iv.domain || "";
      if (!key) continue;
      const cur = map.get(key) ?? {
        key,
        domain: iv.domain || key,
        sampleUrl: iv.fullUrl ?? null,
        sampleTitle: iv.windowTitle ?? null,
        sec: 0,
        score: iv.productivityScore,
      };
      cur.sec += iv.durationSec;
      if (!cur.sampleTitle && iv.windowTitle) cur.sampleTitle = iv.windowTitle;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 12);
  }, [empIntervals]);

  // Filtered raw evidence table rows
  const filteredEvidence = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return empIntervals.filter((iv) => {
      if (evidenceFilter === "productive" && !(iv.productivityScore > 0 && iv.state !== "idle")) {
        return false;
      }
      if (evidenceFilter === "unproductive" && !(iv.productivityScore < 0 && iv.state !== "idle")) {
        return false;
      }
      if (evidenceFilter === "idle" && iv.state !== "idle" && (iv.idleSec ?? 0) < 120) {
        return false;
      }
      if (evidenceFilter === "urls" && !iv.domain && !iv.fullUrl) {
        return false;
      }
      if (
        evidenceFilter === "files" &&
        !iv.windowTitle &&
        !(iv.processName && /excel|word|powerpnt|wps|acrobat|code|cursor|notion/i.test(iv.processName))
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        iv.processName,
        iv.windowTitle,
        iv.domain,
        iv.fullUrl,
        iv.state,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [empIntervals, evidenceFilter, searchQuery]);

  const timelineIntervals = useMemo(
    () =>
      empIntervalsAll24h.filter((iv) =>
        isInSelectedDate(iv.startedAt, timelineDay, workSchedule.timezone)
      ),
    [empIntervalsAll24h, timelineDay, workSchedule.timezone]
  );

  function handleExportEvidenceCsv() {
    if (!member) return;
    const headers = [
      "Epoch_Timestamp",
      "Local_DateTime",
      "Employee_ID",
      "Employee_Name",
      "State",
      "Mouse_Idle_Seconds",
      "Application",
      "Window_Title_Or_Document",
      "Domain",
      "Full_URL",
      "Duration_Seconds",
      "Productivity_Score",
    ];
    const lines = [headers.join(",")];
    for (const iv of filteredEvidence) {
      lines.push(
        [
          iv.startedAt,
          formatDateTime(iv.startedAt, workSchedule.timezone),
          member.employeeCode || member.id,
          member.displayName,
          iv.state,
          iv.idleSec ?? (iv.state === "idle" ? iv.durationSec : 0),
          iv.processName ?? "",
          iv.windowTitle ?? "",
          iv.domain ?? "",
          iv.fullUrl ?? "",
          iv.durationSec,
          iv.productivityScore,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }
    const rangeTag = dateFrom === dateTo ? dateTo : `${dateFrom}_to_${dateTo}`;
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Evidence_${member.employeeCode || member.id}_${rangeTag}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx(
        `Exported ${filteredEvidence.length} evidence rows to CSV.`,
        `已导出 ${filteredEvidence.length} 条电脑活动证据 CSV。`,
        `已匯出 ${filteredEvidence.length} 筆電腦活動證據 CSV。`
      ),
      "success"
    );
  }

  function handleExportEvidenceJson() {
    if (!member) return;
    const rangeTag = dateFrom === dateTo ? dateTo : `${dateFrom}_to_${dateTo}`;
    const payload = {
      schema: "boomteam-employee-evidence-v2",
      employee: {
        id: member.id,
        employeeCode: member.employeeCode || member.id,
        displayName: member.displayName,
        teamId: member.teamId,
      },
      dateRange: { from: dateFrom, to: dateTo },
      summary: metrics,
      rowCount: filteredEvidence.length,
      evidence: filteredEvidence,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Evidence_${member.employeeCode || member.id}_${rangeTag}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx(
        `Exported ${filteredEvidence.length} evidence rows to JSON.`,
        `已导出 ${filteredEvidence.length} 条活动证据 JSON。`,
        `已匯出 ${filteredEvidence.length} 筆活動證據 JSON。`
      ),
      "success"
    );
  }

  const buildEmployeeAiScript = useCallback(() => {
    if (!member) return "";
    return buildAiWorkflowAnalysisPrompt({
      lang,
      orgName: session?.orgName || "BOOM TEAM Workspace",
      dateFrom,
      dateTo,
      schedule: workSchedule,
      members: [member],
      teams: session?.teams,
      intervals: empIntervalsAll24h,
      projects,
      tasks,
      appRules,
      targetEmployeeId: member.id,
    });
  }, [
    member,
    lang,
    session?.orgName,
    session?.teams,
    dateFrom,
    dateTo,
    workSchedule,
    empIntervalsAll24h,
    projects,
    tasks,
    appRules,
  ]);

  function handleCopyAiAudit() {
    if (!member) return;
    const promptText = buildEmployeeAiScript();
    void navigator.clipboard.writeText(promptText);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2500);
  }

  if (loading && !member) {
    return (
      <div className="space-y-5">
        <KpiSkeletonGrid count={4} />
        <TableSkeleton rows={5} cols={6} />
      </div>
    );
  }

  if (!member) {
    return (
      <div className="bg-white border border-[#E4E4E7] rounded-xl p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-[#09090B]">
          {tx("No employee found in roster.", "未找到该员工。", "未找到該員工。")}
        </p>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {tx("Back to Dashboard", "返回监控面板", "返回監控面板")}
        </Link>
      </div>
    );
  }

  const liveState = livePeer?.state ?? "offline";
  const maxTitleSec = Math.max(1, topTitles[0]?.sec ?? 1);
  const maxUrlSec = Math.max(1, topUrls[0]?.sec ?? 1);

  return (
    <div className="space-y-6" data-testid="employee-profile-page">
      {/* Top Breadcrumb & Quick Employee Switcher */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/dashboard"
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-white border border-[#E4E4E7] text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            {tx("Dashboard", "总览面板", "總覽面板")}
          </Link>
          <span className="text-xs text-zinc-400">/</span>
          <span className="text-xs font-bold uppercase tracking-wider text-[#FF6600]">
            {tx("Employee Deep Analytics & Evidence", "员工深度分析与电脑活动证据", "員工深度分析與電腦活動證據")}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <select
            aria-label="Switch Employee"
            value={member.id}
            onChange={(e) =>
              router.push(`/employee?id=${encodeURIComponent(e.target.value)}`)
            }
            className="flex-1 sm:flex-initial min-w-0 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-[#E4E4E7] bg-white text-base sm:text-xs font-semibold text-[#09090B]"
          >
            {scopedMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName} ({m.employeeCode || m.id})
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="open-emp-local-ai-summary"
            onClick={() =>
              openAiSummaryChat({
                horizon: dateFrom === dateTo ? "daily" : "custom",
                employeeId: member.id,
                prompt: tx(
                  `Summarize ${member.displayName}'s productivity and concretely what they have been working on.`,
                  `总结 ${member.displayName} 的工作效率，以及具体都在做什么事项与软件。`,
                  `總結 ${member.displayName} 的工作效率，以及具體都在做什麼事項與軟體。`
                ),
                autoSend: true,
              })
            }
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {tx("Free Local AI Summary", "免费本地 AI 总结", "免費本地 AI 總結")}
          </button>

          <button
            type="button"
            data-testid="copy-emp-ai-audit"
            onClick={handleCopyAiAudit}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#FFF3EB] border border-[#FF6600]/30 text-[#FF6600] text-xs font-bold hover:bg-orange-100"
          >
            {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            {copiedPrompt
              ? tx("Copied AI Audit!", "已复制 AI 审计指令！", "已複製 AI 審計指令！")
              : tx("Copy AI Deep Audit", "复制 AI 深度审计报告", "複製 AI 深度審計報告")}
          </button>

          <button
            type="button"
            data-testid="export-evidence-csv"
            onClick={handleExportEvidenceCsv}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
          >
            <Download className="w-3.5 h-3.5 text-[#FF6600]" />
            {tx("Export CSV", "导出 CSV", "匯出 CSV")}
          </button>

          <button
            type="button"
            data-testid="export-evidence-json"
            onClick={handleExportEvidenceJson}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-[#09090B] text-xs font-bold hover:border-[#FF6600]"
          >
            <Download className="w-3.5 h-3.5 text-zinc-600" />
            JSON
          </button>
        </div>
      </div>

      {/* Employee Header & Live Computer Context Card */}
      <div className="bg-white border border-[#E4E4E7] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#09090B] text-[#FF6600] font-extrabold text-base grid place-items-center shrink-0">
              {member.displayName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-extrabold text-[#09090B]">
                  {member.displayName}
                </h1>
                <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-800 font-mono text-xs font-bold">
                  {member.employeeCode || member.id}
                </span>
                {canManage && (
                  <button
                    type="button"
                    data-testid="edit-profile-btn"
                    onClick={openEditProfile}
                    className="min-h-[44px] sm:min-h-[30px] inline-flex items-center gap-1 px-3 sm:px-2.5 py-1 rounded-xl sm:rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold text-zinc-700 hover:border-[#09090B]"
                  >
                    <Pencil className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                    {tx("Edit Details", "编辑资料", "編輯資料")}
                  </button>
                )}
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    liveState === "active"
                      ? "bg-emerald-50 text-emerald-700"
                      : liveState === "meeting"
                        ? "bg-sky-50 text-sky-700"
                        : liveState === "idle"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveState === "active"
                        ? "bg-emerald-500 animate-pulse"
                        : liveState === "meeting"
                          ? "bg-sky-500"
                          : liveState === "idle"
                            ? "bg-amber-500"
                            : "bg-zinc-400"
                    }`}
                  />
                  {liveState.toUpperCase()}
                </span>
              </div>
              <div className="text-xs text-zinc-600 mt-1 break-words">
                {member.email && (
                  <>
                    <strong className="font-mono text-zinc-700">{member.email}</strong> ·{" "}
                  </>
                )}
                {tx("Department:", "部门：", "部門：")} <strong className="text-zinc-700">{member.teamId}</strong> ·{" "}
                {tx("Role:", "角色：", "角色：")} <strong className="text-zinc-700">{member.role}</strong> ·{" "}
                {tx("Period:", "统计区间：", "統計區間：")}{" "}
                <strong className="font-mono text-[#09090B]">
                  {dateFrom === dateTo ? dateTo : `${dateFrom} → ${dateTo}`}
                </strong>{" "}
                ({empIntervals.length} {tx("recorded intervals", "条采集记录", "筆採集紀錄")})
              </div>
            </div>
          </div>

          {/* Real-Time Active Window / File / URL / Mouse Status */}
          <div className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-4 py-3 w-full lg:w-auto lg:min-w-[280px] max-w-full lg:max-w-xl min-w-0">
            <div className="flex items-center justify-between gap-3 text-[11px] font-bold uppercase tracking-wider text-zinc-600 mb-1">
              <span>{tx("Live Computer Screen Context", "当前电脑实时窗口与鼠标状态", "目前電腦即時視窗與滑鼠狀態")}</span>
              {typeof livePeer?.idleSec === "number" && (
                <span
                  className={`inline-flex items-center gap-1 font-mono ${
                    livePeer.idleSec >= 120 ? "text-amber-600" : "text-emerald-600"
                  }`}
                >
                  <MousePointer className="w-3 h-3" />
                  {livePeer.idleSec < 15
                    ? tx("Mouse Active", "鼠标活跃", "滑鼠活躍")
                    : `${tx("Idle", "无操作", "無操作")} ${livePeer.idleSec}s`}
                </span>
              )}
            </div>
            <div className="text-xs font-bold text-[#09090B] truncate">
              {livePeer?.currentApp || tx("No live heartbeat right now", "当前离线（展示已同步历史记录）", "目前離線（顯示已同步歷史紀錄）")}
              {livePeer?.currentTitle ? ` — ${livePeer.currentTitle}` : ""}
            </div>
            {(livePeer?.currentUrl || livePeer?.currentDomain) && (
              <div className="text-[11px] font-mono text-[#FF6600] truncate mt-0.5">
                {livePeer.currentUrl || livePeer.currentDomain}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1-Click AI Workflow, Routine, Repetitive-Task & Effectiveness Analysis Share Bar */}
      <AiExternalShareBar
        compact
        buildPrompt={buildEmployeeAiScript}
        subjectLabel={tx(
          `AI Workflow, Routine & Automation Script for ${member.displayName}`,
          `${member.displayName} 的 AI 工作流、日常规律与自动化提效分析脚本`,
          `${member.displayName} 的 AI 工作流、日常規律與自動化提效分析腳本`
        )}
      />

      {/* 6 Deep KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase text-zinc-500 flex items-center justify-between">
            <span>{tx("Total Tracked", "累计记录时长", "累計記錄時長")}</span>
            <Clock className="w-3.5 h-3.5 text-[#09090B]" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#09090B] mt-1.5">
            {formatHms(metrics.totalSec)}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {dailyBreakdown.length} {tx("active day(s)", "个活跃工作日", "個活躍工作日")}
          </div>
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase text-zinc-500 flex items-center justify-between">
            <span>{tx("Productive Focus", "高效工作时长", "高效工作時長")}</span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-600 mt-1.5">
            {formatHms(metrics.productiveSec)}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {metrics.productivePct}% {tx("efficiency score", "生产力占比", "生產力佔比")}
          </div>
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase text-zinc-500 flex items-center justify-between">
            <span>{tx("Meetings & Calls", "会议与通话", "會議與通話")}</span>
            <Video className="w-3.5 h-3.5 text-sky-600" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-sky-600 mt-1.5">
            {formatHms(metrics.meetingSec)}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {tx("Audio/mic verified", "音频/会议应用识别", "音訊/會議應用識別")}
          </div>
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase text-zinc-500 flex items-center justify-between">
            <span>{tx("Mouse / Input Idle", "鼠标键盘无操作", "滑鼠鍵盤無操作")}</span>
            <MousePointer className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-amber-600 mt-1.5">
            {formatHms(metrics.idleStateSec)}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {tx("Max idle:", "最长静止：", "最長靜止：")} {Math.round(metrics.maxIdleSecObserved / 60)}m
          </div>
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase text-zinc-500 flex items-center justify-between">
            <span>{tx("Unproductive", "摸鱼 / 分心时长", "摸魚 / 分心時長")}</span>
            <Activity className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-rose-600 mt-1.5">
            {formatHms(metrics.unproductiveSec)}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {tx("Neutral:", "中性未分类：", "中性未分類：")} {formatHms(metrics.neutralSec)}
          </div>
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <div className="text-[11px] font-bold uppercase text-zinc-500 flex items-center justify-between">
            <span>{tx("Active Input Rate", "键鼠活跃参与率", "鍵鼠活躍參與率")}</span>
            <MousePointer className="w-3.5 h-3.5 text-[#FF6600]" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#FF6600] mt-1.5">
            {metrics.activeInputPct}%
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {tx("Physical HID input ratio", "真实键鼠交互占比", "真實鍵鼠互動佔比")}
          </div>
        </div>
      </div>

      {/* Multi-Day Historical Breakdown */}
      {dailyBreakdown.length > 0 && (
        <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-bold text-sm text-[#09090B]">
              {tx(
                "Daily Breakdown Across Selected Period (Click any day to inspect its 24h timeline)",
                "所选时间段每日明细（点击任意日期切换 24 小时时间轴）",
                "所選時間段每日明細（點擊任意日期切換 24 小時時間軸）"
              )}
            </h2>
            <span className="text-xs font-mono text-zinc-500">
              {dailyBreakdown.length} {tx("days", "天", "天")}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFAFA] text-[11px] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                <tr>
                  <th className="px-4 py-2.5">{tx("Date", "日期", "日期")}</th>
                  <th className="px-4 py-2.5">{tx("Shift Span (First → Last)", "首末跨度 (上班→下班)", "首末跨度 (上班→下班)")}</th>
                  <th className="px-4 py-2.5">{tx("Computer Tracked", "实际开机追踪", "實際開機追蹤")}</th>
                  <th className="px-4 py-2.5">{tx("Offline / Sleep / Pre-Install", "关机 / 离开 / 安装前间隙", "關機 / 離開 / 安裝前間隙")}</th>
                  <th className="px-4 py-2.5">{tx("Productive", "高效", "高效")}</th>
                  <th className="px-4 py-2.5">{tx("Idle", "无操作", "無操作")}</th>
                  <th className="px-4 py-2.5">{tx("Distraction", "分心", "分心")}</th>
                  <th className="px-4 py-2.5 w-44">{tx("Activity Mix", "活动分布", "活動分佈")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] font-mono tabular-nums">
                {dailyBreakdown.map((d) => {
                  const tot = Math.max(1, d.totalSec);
                  const shiftSpanSec = Math.max(d.totalSec, d.lastTs - d.firstTs);
                  const offlineGapSec = Math.max(0, shiftSpanSec - d.totalSec);
                  const isSelected = timelineDay === d.date;
                  return (
                    <tr
                      key={d.date}
                      onClick={() => setTimelineDay(d.date)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-[#FFF3EB]/70" : "hover:bg-[#FAFAFA]"
                      }`}
                    >
                      <td className="px-4 py-2.5 font-bold text-[#09090B]">
                        {d.date}{" "}
                        {isSelected && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-[#FF6600] text-white text-[10px] font-sans">
                            24h
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-600">
                        {formatHm(d.firstTs, workSchedule.timezone)} – {formatHm(d.lastTs, workSchedule.timezone)}{" "}
                        <span className="text-[10px] text-zinc-400">({formatHms(shiftSpanSec)})</span>
                      </td>
                      <td className="px-4 py-2.5 font-bold text-[#09090B]">{formatHms(d.totalSec)}</td>
                      <td
                        className="px-4 py-2.5 text-zinc-500"
                        title={tx(
                          "Time between first and last event where computer was asleep, locked, off, or before desktop agent was installed.",
                          "首末时间跨度内电脑锁屏、休眠、离开或安装客户端前未持续采集的间隙时间。",
                          "首末時間跨度內電腦鎖屏、休眠、離開或安裝客戶端前未持續採集的間隙時間。"
                        )}
                      >
                        {formatHms(offlineGapSec)}
                      </td>
                      <td className="px-4 py-2.5 text-emerald-600">{formatHms(d.productiveSec + d.meetingSec)}</td>
                      <td className="px-4 py-2.5 text-amber-600">{formatHms(d.idleSec)}</td>
                      <td className="px-4 py-2.5 text-rose-600">{formatHms(d.unproductiveSec)}</td>
                      <td className="px-4 py-2.5">
                        <div className="h-2.5 w-full rounded-full bg-zinc-100 overflow-hidden flex">
                          <div
                            className="bg-emerald-500 h-full"
                            style={{ width: `${((d.productiveSec + d.meetingSec) / tot) * 100}%` }}
                          />
                          <div
                            className="bg-slate-400 h-full"
                            style={{ width: `${(d.neutralSec / tot) * 100}%` }}
                          />
                          <div
                            className="bg-amber-500 h-full"
                            style={{ width: `${(d.idleSec / tot) * 100}%` }}
                          />
                          <div
                            className="bg-rose-500 h-full"
                            style={{ width: `${(d.unproductiveSec / tot) * 100}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 24-Hour Chronological Strip for Selected Day */}
      <div className="bg-white border border-[#E4E4E7] rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="font-bold text-sm text-[#09090B]">
              {tx("24-Hour Chronological Activity Strip", "24 小时连续活动时间轴", "24 小時連續活動時間軸")} —{" "}
              <span className="font-mono text-[#FF6600]">{timelineDay}</span>
            </h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {tx(
                "Note: Colored bars show exact recorded minutes. White spaces show PC sleep, locked screen, or pre-install intervals.",
                "说明：彩色块为电脑实际开机追踪时段；空白处表示休眠、锁屏离开，或安装本软件前仅采集网页/文件打开时间点的间隙。",
                "說明：彩色塊為電腦實際開機追蹤時段；空白處表示休眠、鎖屏離開，或安裝本軟體前僅採集網頁/檔案開啟時間點的間隙。"
              )}
            </p>
          </div>
          {dailyBreakdown.length > 1 && (
            <div className="flex items-center gap-2 flex-wrap">
              {dailyBreakdown.slice(0, 7).map((d) => (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => setTimelineDay(d.date)}
                  className={`min-h-[44px] min-w-[48px] sm:min-h-[30px] sm:min-w-0 px-3 sm:px-2 py-1 rounded-lg sm:rounded text-xs sm:text-[11px] font-mono font-semibold ${
                    timelineDay === d.date
                      ? "bg-[#09090B] text-white"
                      : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                  }`}
                >
                  {d.date.slice(5)}
                </button>
              ))}
            </div>
          )}
        </div>
        <ActivityTimelineChart
          members={[member]}
          intervals={timelineIntervals}
          dateIso={timelineDay}
          timeZone={workSchedule.timezone}
          workStart={workSchedule.workStart}
          workEnd={workSchedule.workEnd}
        />
      </div>

      {/* Top Specific Files / Window Titles & Top Full URLs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <FileSpreadsheet className="w-4 h-4 text-[#FF6600]" />
            <h2 className="font-bold text-sm text-[#09090B]">
              {tx(
                "Top Specific Documents, Excel Files, Video Titles & Windows",
                "最常打开的具体文档 / Excel 文件名 / 视频标题",
                "最常開啟的具體文件 / Excel 檔名 / 影片標題"
              )}
            </h2>
          </div>
          <div className="space-y-3">
            {topTitles.map((item) => (
              <div key={item.title} className="space-y-1">
                <div className="flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#09090B] truncate" title={item.title}>
                      {item.title}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {item.app} {item.domain ? `· ${item.domain}` : ""}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-zinc-700 tabular-nums shrink-0">
                    {formatHms(item.sec)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      item.score > 0
                        ? "bg-emerald-500"
                        : item.score < 0
                          ? "bg-rose-500"
                          : "bg-slate-400"
                    }`}
                    style={{ width: `${Math.round((item.sec / maxTitleSec) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
            {topTitles.length === 0 && (
              <p className="text-xs text-zinc-400 py-4 text-center">
                {tx("No window titles recorded in this period.", "该时间段暂无窗口标题记录。", "該時間段暫無視窗標題紀錄。")}
              </p>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Globe className="w-4 h-4 text-[#FF6600]" />
            <h2 className="font-bold text-sm text-[#09090B]">
              {tx(
                "Top Websites, Domains & Visited URLs ( incl. Historical DNS / Browser )",
                "最常访问的网站域名与完整 URL（含历史浏览与 DNS 记录）",
                "最常造訪的網站網域與完整 URL（含歷史瀏覽與 DNS 紀錄）"
              )}
            </h2>
          </div>
          <div className="space-y-3">
            {topUrls.map((u) => (
              <div key={u.key} className="space-y-1">
                <div className="flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-[#09090B] truncate flex items-center gap-1.5">
                      <span className="truncate" title={u.sampleUrl || u.domain}>
                        {u.sampleUrl || u.domain}
                      </span>
                      {u.sampleUrl && /^https?:\/\//i.test(u.sampleUrl) && (
                        <a
                          href={u.sampleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${u.sampleUrl}`}
                          className="w-11 h-11 -m-3 sm:w-6 sm:h-6 sm:m-0 grid place-items-center text-[#FF6600] hover:underline shrink-0"
                          title={u.sampleUrl}
                        >
                          <ExternalLink className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </a>
                      )}
                    </div>
                    {u.sampleTitle && (
                      <div className="text-[11px] text-zinc-500 truncate" title={u.sampleTitle}>
                        {u.sampleTitle}
                      </div>
                    )}
                  </div>
                  <span className="font-mono font-bold text-zinc-700 tabular-nums shrink-0">
                    {formatHms(u.sec)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      u.score > 0
                        ? "bg-emerald-500"
                        : u.score < 0
                          ? "bg-rose-500"
                          : "bg-slate-400"
                    }`}
                    style={{ width: `${Math.round((u.sec / maxUrlSec) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
            {topUrls.length === 0 && (
              <p className="text-xs text-zinc-400 py-4 text-center">
                {tx("No browser URLs or DNS domains in this period.", "该时间段暂无网页或域名记录。", "該時間段暫無網頁或網域紀錄。")}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Raw Computer Activity Evidence Log */}
      <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden" data-testid="raw-evidence-log">
        <div className="px-5 py-4 border-b border-[#E4E4E7] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-sm text-[#09090B]">
              {tx(
                "Complete Computer Activity Evidence Log",
                "员工电脑完整活动证据明细表",
                "員工電腦完整活動證據明細表"
              )}{" "}
              <span className="text-xs font-mono text-zinc-500">
                ({filteredEvidence.length})
              </span>
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tx(
                "Every recorded minute with exact application, Excel/document filename, YouTube/page title, full URL, and mouse/keyboard idle seconds.",
                "按时间倒序展示每一条软件、Excel/文档名、YouTube/网页标题、完整 URL 及键鼠静止秒数。",
                "按時間倒序顯示每一筆軟體、Excel/文件名、YouTube/網頁標題、完整 URL 及鍵鼠靜止秒數。"
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
            <div className="relative w-full sm:w-56 min-w-0">
              <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                data-testid="evidence-search-input"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setEvidenceLimit(80);
                }}
                placeholder={tx("Search Excel, YouTube, URL, app...", "搜索文件名、标题、网址、软件...", "搜尋檔名、標題、網址、軟體...")}
                className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E4E4E7] rounded-xl sm:rounded-lg text-base sm:text-xs bg-[#FAFAFA] focus:outline-none focus:border-[#09090B]"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap w-full sm:w-auto">
              {(
                [
                  ["all", tx("All", "全部", "全部")],
                  ["files", tx("Files & Titles", "文档/窗口", "文件/視窗")],
                  ["urls", tx("Web & URLs", "网页/URL", "網頁/URL")],
                  ["productive", tx("Productive", "高效", "高效")],
                  ["unproductive", tx("Unproductive", "摸鱼/分心", "摸魚/分心")],
                  ["idle", tx("Mouse Idle", "鼠标静止", "滑鼠靜止")],
                ] as [EvidenceFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setEvidenceFilter(key);
                    setEvidenceLimit(80);
                  }}
                  className={`min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-0 px-3 py-1 rounded-xl sm:rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                    evidenceFilter === key
                      ? "bg-[#09090B] text-white"
                      : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAFAFA] text-[11px] uppercase text-zinc-500 border-b border-[#E4E4E7] sticky top-0 z-10">
              <tr>
                <th className="px-4 py-3">{tx("Date & Time", "日期与时间", "日期與時間")}</th>
                <th className="px-4 py-3">{tx("State", "状态", "狀態")}</th>
                <th className="px-4 py-3">{tx("Mouse Idle", "鼠标无操作", "滑鼠無操作")}</th>
                <th className="px-4 py-3">{tx("Application", "应用程序", "應用程式")}</th>
                <th className="px-4 py-3">{tx("Window Title / Specific File / Video", "具体窗口标题 / 文件名 / 视频标题", "具體視窗標題 / 檔名 / 影片標題")}</th>
                <th className="px-4 py-3">{tx("Domain & Full URL", "域名与完整网址", "網域與完整網址")}</th>
                <th className="px-4 py-3 text-right">{tx("Duration", "时长", "時長")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {filteredEvidence.slice(0, evidenceLimit).map((iv) => {
                const idleVal = iv.idleSec ?? (iv.state === "idle" ? iv.durationSec : 0);
                const stateBadge =
                  iv.state === "idle"
                    ? "bg-amber-50 text-amber-700"
                    : iv.state === "meeting"
                      ? "bg-sky-50 text-sky-700"
                      : iv.productivityScore > 0
                        ? "bg-emerald-50 text-emerald-700"
                        : iv.productivityScore < 0
                          ? "bg-rose-50 text-rose-700"
                          : "bg-zinc-100 text-zinc-700";
                const stateText =
                  iv.state === "idle"
                    ? tx("Idle", "静止无操作", "靜止無操作")
                    : iv.state === "meeting"
                      ? tx("Meeting", "会议中", "會議中")
                      : iv.productivityScore > 0
                        ? tx("Productive", "高效", "高效")
                        : iv.productivityScore < 0
                          ? tx("Unproductive", "分心", "分心")
                          : tx("Neutral", "中性", "中性");

                return (
                  <tr key={`${iv.employeeId}-${iv.startedAt}`} className="hover:bg-[#FAFAFA]">
                    <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-700 whitespace-nowrap tabular-nums">
                      {formatDateTime(iv.startedAt)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${stateBadge}`}>
                        {stateText}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums">
                      {idleVal >= 60 ? (
                        <span className="text-amber-600 font-bold">
                          {Math.floor(idleVal / 60)}m {idleVal % 60}s
                        </span>
                      ) : (
                        <span className="text-emerald-600">
                          {idleVal}s ({tx("Active", "活跃", "活躍")})
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#09090B] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <Laptop className="w-3.5 h-3.5 text-zinc-400" />
                        {iv.processName || "--"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 max-w-[300px]">
                      <div
                        className="font-medium text-[#09090B] truncate"
                        title={iv.windowTitle || ""}
                      >
                        {iv.windowTitle || <span className="text-zinc-400">--</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 max-w-[300px] font-mono text-[11px]">
                      {iv.fullUrl ? (
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-zinc-700" title={iv.fullUrl}>
                            {iv.fullUrl}
                          </span>
                          {/^https?:\/\//i.test(iv.fullUrl) && (
                            <a
                              href={iv.fullUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${iv.fullUrl}`}
                              className="w-7 h-7 grid place-items-center text-[#FF6600] hover:underline shrink-0"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      ) : iv.domain ? (
                        <span className="text-zinc-600">{iv.domain}</span>
                      ) : (
                        <span className="text-zinc-400">--</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#09090B] tabular-nums whitespace-nowrap">
                      {iv.durationSec}s
                    </td>
                  </tr>
                );
              })}
              {filteredEvidence.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-zinc-400">
                    {tx(
                      "No activity records match this date range or search filter.",
                      "当前日期范围或筛选条件下暂无活动记录。",
                      "目前日期範圍或篩選條件下暫無活動紀錄。"
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filteredEvidence.length > evidenceLimit && (
          <div className="px-4 py-2.5 bg-[#FAFAFA] border-t border-[#E4E4E7] flex items-center justify-between text-xs">
            <span className="text-zinc-500 font-mono tabular-nums">
              {tx(
                `Showing ${evidenceLimit} of ${filteredEvidence.length} records (CSV export includes all ${filteredEvidence.length})`,
                `当前显示前 ${evidenceLimit} / ${filteredEvidence.length} 条记录（CSV 导出包含全部 ${filteredEvidence.length} 条）`,
                `目前顯示前 ${evidenceLimit} / ${filteredEvidence.length} 筆紀錄（CSV 匯出包含全部 ${filteredEvidence.length} 筆）`
              )}
            </span>
            <button
              type="button"
              onClick={() => setEvidenceLimit((prev) => prev + 150)}
              className="px-3 py-1 rounded-lg bg-white border border-[#E4E4E7] font-bold text-[#FF4D00] hover:border-[#FF4D00]"
            >
              {tx("Show More (+150)", "加载更多 (+150)", "載入更多 (+150)")}
            </button>
          </div>
        )}
      </div>

      {/* Employee Visual Proof Screenshots */}
      <div className="bg-white dark:bg-[#181818] border border-[#E4E4E7] dark:border-[#2D2D2D] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#FF6600]" />
            <h2 className="font-bold text-sm text-[#09090B] dark:text-white">
              {tx("Employee Screen Captures", "该员工屏幕截图证据", "該員工螢幕截圖證據")} ({empShots.length})
            </h2>
          </div>
          <Link
            href="/screenshots"
            className="text-xs font-bold text-[#FF4D00] hover:underline"
          >
            {tx("Open Full Gallery →", "打开完整截图库 →", "開啟完整截圖庫 →")}
          </Link>
        </div>

        {empShots.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {empShots.slice(0, shotLimit).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveShot(s)}
                  className="group text-left bg-[#FAFAFA] dark:bg-[#202020] border border-[#E4E4E7] dark:border-[#303030] rounded-xl overflow-hidden hover:border-[#FF6600] transition-all"
                >
                  <div className="aspect-video bg-slate-900 relative overflow-hidden">
                    {s.thumbBase64 ? (
                      <img
                        src={`data:image/webp;base64,${s.thumbBase64}`}
                        alt={s.activeApp || "Capture"}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full grid place-items-center text-slate-500">
                        <Camera className="w-6 h-6" />
                      </div>
                    )}
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-slate-950/75 text-[10px] font-mono text-white tabular-nums">
                      {formatDateTime(s.capturedAt, workSchedule.timezone)}
                    </span>
                  </div>
                  <div className="p-2.5 text-[11px] text-zinc-600 dark:text-zinc-300 truncate">
                    {s.activeApp || "Desktop"} {s.activeDomain ? `· ${s.activeDomain}` : ""}
                  </div>
                </button>
              ))}
            </div>
            {empShots.length > shotLimit && (
              <div className="pt-2 flex items-center justify-between flex-wrap gap-2 border-t border-[#E4E4E7] dark:border-[#2D2D2D]">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  {tx(
                    `Showing ${Math.min(shotLimit, empShots.length)} of ${empShots.length} saved screenshots`,
                    `当前显示 ${Math.min(shotLimit, empShots.length)} / 共 ${empShots.length} 张已保存截图`,
                    `目前顯示 ${Math.min(shotLimit, empShots.length)} / 共 ${empShots.length} 張已儲存截圖`
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShotLimit((prev) => prev + 48)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#242424] border border-[#E4E4E7] dark:border-[#333333] text-xs font-bold text-[#FF4D00] hover:border-[#FF4D00]"
                  >
                    {tx("Show More (+48)", "加载更多 (+48)", "載入更多 (+48)")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShotLimit(empShots.length)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-bold hover:bg-zinc-800"
                  >
                    {tx(`Show All (${empShots.length})`, `显示全部 (${empShots.length})`, `顯示全部 (${empShots.length})`)}
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-zinc-400 text-center py-4">
            {tx("No screenshots captured for this employee in the selected date range.", "所选时间段暂无该员工的屏幕截图。", "所選時間段暫無該員工的螢幕截圖。")}
          </p>
        )}
      </div>

      <ScreenshotLightbox
        screenshot={activeShot}
        screenshots={empShots}
        peerId={livePeer?.peerId}
        timeZone={workSchedule.timezone}
        employeeName={member.displayName}
        onSelectScreenshot={setActiveShot}
        onClose={() => setActiveShot(null)}
      />

      {editOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tx("Edit Employee Details", "编辑员工资料", "編輯員工資料")}
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-modal-safe overflow-y-auto overscroll-contain bg-white rounded-t-2xl sm:rounded-2xl border border-[#E4E4E7] shadow-2xl p-5 sm:p-6 pb-safe-sheet sm:pb-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#09090B]">
                {tx("Edit Employee Details", "编辑员工资料", "編輯員工資料")}
              </h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label={tx("Close modal", "关闭弹窗", "關閉視窗")}
                className="w-11 h-11 -mr-2 grid place-items-center rounded-xl text-zinc-500 hover:text-[#09090B] hover:bg-zinc-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tx("Display Name", "员工姓名", "員工姓名")}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl bg-white text-base sm:text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tx("Email (Optional)", "邮箱（可选）", "電子郵件（選填）")}
                </label>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl bg-white text-base sm:text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Employee ID", "员工编号", "員工編號")}
                  </label>
                  <input
                    type="text"
                    autoCapitalize="characters"
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl bg-white text-base sm:text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Department", "所属部门", "所屬部門")}
                  </label>
                  <select
                    value={editTeamId}
                    onChange={(e) => setEditTeamId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl bg-white text-base sm:text-sm"
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E4E4E7] text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                {tx("Cancel", "取消", "取消")}
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FF6600] text-white text-xs sm:text-sm font-bold hover:bg-[#e55b00] disabled:opacity-60"
              >
                {savingEdit ? "..." : tx("Save Changes", "保存修改", "儲存變更")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function EmployeeProfilePage() {
  return (
    <AppShell>
      <AnalyticsGate>
        <Suspense
          fallback={
            <div className="p-8 text-center text-xs text-zinc-500">
              Loading employee deep analytics...
            </div>
          }
        >
          <EmployeeProfileContent />
        </Suspense>
      </AnalyticsGate>
    </AppShell>
  );
}
