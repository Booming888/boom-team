"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns2,
  Columns3,
  Copy,
  Download,
  FileJson,
  Globe,
  Laptop,
  LayoutGrid,
  PauseCircle,
  Search,
  SlidersHorizontal,
  Sparkles,
  Table2,
  TrendingUp,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import { OrgMember, ScreenshotMeta } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { AddEmployeeModal } from "@/components/AddEmployeeModal";
import { AiExternalShareBar } from "@/components/AiExternalShareBar";
import {
  CardLiveState,
  CardPropertiesConfig,
  DEFAULT_CARD_PROPERTIES,
  EmployeePulseCard,
} from "@/components/EmployeePulseCard";
import { EmployeeQuickPeekDrawer } from "@/components/EmployeeQuickPeekDrawer";
import { HelpTip } from "@/components/HelpTip";
import { ScreenshotLightbox } from "@/components/ScreenshotLightbox";
import { EmptyStateCard, KpiSkeletonGrid, TableSkeleton } from "@/components/StatePrimitives";
import { useToast } from "@/components/ToastProvider";

const TeamComparisonChart = dynamic(
  () => import("@/components/TeamComparisonChart").then((m) => m.TeamComparisonChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[220px] w-full rounded-xl bg-zinc-100/80 dark:bg-zinc-900/50 animate-pulse" />
    ),
  }
);
import {
  buildAiWorkflowAnalysisPrompt,
  buildEmployeeHolisticSnapshot,
  buildTimesheetRows,
  compareSemver,
  computePeriodDelta,
  computeProcrastinationAlerts,
  exportTimesheetCsv,
  exportTimesheetJson,
  findUnclassifiedItems,
  formatHms,
  formatLocalDateIso,
  formatShortHm,
  getTimeZoneOffsetLabel,
  isInDateRange,
  partitionIntervalsByWorkSchedule,
  safePct,
  summarizeIntervals,
} from "@/lib/db";
import { LATEST_AGENT_VERSION } from "@/lib/agentRelease";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useLivePeers, useWorkspace } from "@/lib/workspaceContext";

type WidgetId = "kpis" | "alerts" | "breakdown" | "roster";
type StatusFilter = "all" | "active" | "meeting" | "idle" | "offline" | "pending_setup";
type SortCol = "name" | "state" | "tracked" | "productivePct" | "unproductive";
type RosterViewMode = "cards" | "table";
type CardDensity = "wide" | "compact";

interface WidgetPref {
  id: WidgetId;
  visible: boolean;
}

const DEFAULT_LAYOUT: WidgetPref[] = [
  { id: "kpis", visible: true },
  { id: "roster", visible: true },
  { id: "alerts", visible: true },
  { id: "breakdown", visible: true },
];
const LAYOUT_STORAGE_KEY = "boomteam_dash_layout_v2";
const ROSTER_VIEW_STORAGE_KEY = "boomteam_roster_view_v1";
const CARD_PROPS_STORAGE_KEY = "boomteam_card_props_v1";
const CARD_DENSITY_STORAGE_KEY = "boomteam_card_density_v1";
const DASH_KPI_CACHE_PREFIX = "boomteam_dash_kpi_v1:";

interface CachedDashboardKpis {
  prodSec: number;
  meetSec: number;
  idleSec: number;
  unprodSec: number;
  neutralSec: number;
  totalSec: number;
  teamProductivePct: number;
  afterHoursSec: number;
}

export default function DashboardPage() {
  const router = useRouter();
  const { tx, lang } = useI18n();
  const { pushToast } = useToast();
  const {
    session,
    scopedMembers,
    dateFrom,
    dateTo,
    compareEnabled,
    previousDateRange,
    selectedEmployeeId,
    calcScope,
    workSchedule,
    effectiveTimeZone,
    scheduledShiftHours,
    simulatorActive,
    openAiSummaryChat,
    refreshVault,
  } = useWorkspace();
  const livePeers = useLivePeers();

  const {
    loading,
    intervals,
    intervalsByEmployee,
    screenshotsByEmployee,
    appRules,
    projects,
    tasks,
    watermarks: watermarkList,
  } = useTelemetryData();

  const [addEmpOpen, setAddEmpOpen] = useState(false);
  const [copiedEmpId, setCopiedEmpId] = useState("");
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [layout, setLayout] = useState<WidgetPref[]>(DEFAULT_LAYOUT);
  const [previewShot, setPreviewShot] = useState<ScreenshotMeta | null>(null);
  const [quickPeekEmpId, setQuickPeekEmpId] = useState<string | null>(null);

  // Roster interactive search, status filter, sort, Notion-style Card Properties, density, and persistent Cards [Default] / Table view
  const [rosterView, setRosterView] = useState<RosterViewMode>("cards");
  const [cardDensity, setCardDensity] = useState<CardDensity>("wide");
  const [cardPropsOpen, setCardPropsOpen] = useState(false);
  const [cardProperties, setCardProperties] = useState<CardPropertiesConfig>(DEFAULT_CARD_PROPERTIES);
  const [rosterSearch, setRosterSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortCol, setSortCol] = useState<SortCol>("tracked");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as WidgetPref[];
        if (Array.isArray(parsed) && parsed.length === DEFAULT_LAYOUT.length) {
          setLayout(parsed);
        }
      }
      const savedView = localStorage.getItem(ROSTER_VIEW_STORAGE_KEY);
      if (savedView === "cards" || savedView === "table") {
        setRosterView(savedView);
      }
      const savedDensity = localStorage.getItem(CARD_DENSITY_STORAGE_KEY);
      if (savedDensity === "wide" || savedDensity === "compact") {
        setCardDensity(savedDensity);
      }
      const savedProps = localStorage.getItem(CARD_PROPS_STORAGE_KEY);
      if (savedProps) {
        const parsedProps = JSON.parse(savedProps) as Partial<CardPropertiesConfig>;
        setCardProperties({ ...DEFAULT_CARD_PROPERTIES, ...parsedProps });
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  // Pre-warm core monitoring routes during browser idle time so tapping any employee or report opens in 0 ms
  useEffect(() => {
    const timer = window.setTimeout(() => {
      router.prefetch("/employee");
      router.prefetch("/timeline");
      router.prefetch("/timesheets");
      router.prefetch("/screenshots");
      router.prefetch("/team");
      router.prefetch("/settings");
    }, 120);
    return () => window.clearTimeout(timer);
  }, [router]);

  useEffect(() => {
    if (!cardPropsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCardPropsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cardPropsOpen]);

  function updateRosterView(nextView: RosterViewMode) {
    setRosterView(nextView);
    try {
      localStorage.setItem(ROSTER_VIEW_STORAGE_KEY, nextView);
    } catch {
      // Ignore storage error
    }
  }

  function updateCardDensity(nextDensity: CardDensity) {
    setCardDensity(nextDensity);
    try {
      localStorage.setItem(CARD_DENSITY_STORAGE_KEY, nextDensity);
    } catch {
      // Ignore storage error
    }
  }

  function toggleCardProperty(key: keyof CardPropertiesConfig) {
    setCardProperties((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(CARD_PROPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }

  function updateLayout(next: WidgetPref[]) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }

  function moveWidget(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= layout.length) return;
    const copy = [...layout];
    const tmp = copy[index];
    copy[index] = copy[target];
    copy[target] = tmp;
    updateLayout(copy);
  }

  function toggleWidget(id: WidgetId) {
    updateLayout(layout.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  }

  const watermarks = useMemo(
    () => new Map(watermarkList.map((w) => [w.employeeId, w])),
    [watermarkList]
  );
  const projectNames = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  const visibleMembers = useMemo(
    () =>
      selectedEmployeeId === "ALL"
        ? scopedMembers
        : scopedMembers.filter((m) => m.id === selectedEmployeeId),
    [scopedMembers, selectedEmployeeId]
  );
  const visibleIds = useMemo(() => new Set(visibleMembers.map((m) => m.id)), [visibleMembers]);

  const filteredIntervals = useMemo(
    () =>
      intervals.filter(
        (iv) =>
          visibleIds.has(iv.employeeId) &&
          isInDateRange(iv.startedAt, dateFrom, dateTo, workSchedule.timezone)
      ),
    [intervals, visibleIds, dateFrom, dateTo, workSchedule.timezone]
  );

  const prevIntervals = useMemo(() => {
    if (!compareEnabled || !previousDateRange) return [];
    return intervals.filter(
      (iv) =>
        visibleIds.has(iv.employeeId) &&
        isInDateRange(
          iv.startedAt,
          previousDateRange.from,
          previousDateRange.to,
          workSchedule.timezone
        )
    );
  }, [compareEnabled, previousDateRange, intervals, visibleIds, workSchedule.timezone]);

  const todayIsoStr = formatLocalDateIso(Math.floor(Date.now() / 1000), workSchedule.timezone);
  const viewingToday = dateFrom === todayIsoStr && dateTo === todayIsoStr;
  const peerMap = useMemo(() => new Map(livePeers.map((p) => [p.employeeId, p])), [livePeers]);

  const activeNow = visibleMembers.filter((m) => peerMap.get(m.id)?.state === "active").length;
  const inMeeting = visibleMembers.filter((m) => peerMap.get(m.id)?.state === "meeting").length;
  const idleNow = visibleMembers.filter((m) => peerMap.get(m.id)?.state === "idle").length;

  const partitionedSchedule = useMemo(
    () => partitionIntervalsByWorkSchedule(filteredIntervals, workSchedule),
    [filteredIntervals, workSchedule]
  );
  const afterHoursSec = useMemo(
    () => partitionedSchedule.outsideShift.reduce((acc, iv) => acc + iv.durationSec, 0),
    [partitionedSchedule]
  );
  const duringBreakSec = useMemo(
    () => partitionedSchedule.duringBreak.reduce((acc, iv) => acc + iv.durationSec, 0),
    [partitionedSchedule]
  );

  const buildTeamAiWorkflowScript = useCallback(
    () =>
      buildAiWorkflowAnalysisPrompt({
        lang,
        orgName: session?.orgName || "BOOM TEAM Workspace",
        dateFrom,
        dateTo,
        schedule: workSchedule,
        members: visibleMembers,
        teams: session?.teams,
        intervals: filteredIntervals,
        projects,
        tasks,
        appRules,
        targetEmployeeId: selectedEmployeeId,
      }),
    [
      lang,
      session?.orgName,
      session?.teams,
      dateFrom,
      dateTo,
      workSchedule,
      visibleMembers,
      filteredIntervals,
      projects,
      tasks,
      appRules,
      selectedEmployeeId,
    ]
  );

  const summary = useMemo(
    () => summarizeIntervals(filteredIntervals, workSchedule),
    [filteredIntervals, workSchedule]
  );
  const prevSummary = useMemo(
    () => (compareEnabled ? summarizeIntervals(prevIntervals, workSchedule) : null),
    [compareEnabled, prevIntervals, workSchedule]
  );

  const prodPctDelta = prevSummary
    ? computePeriodDelta(summary.productivityPct, prevSummary.productivityPct)
    : null;
  const totalTrackedDelta = prevSummary
    ? computePeriodDelta(summary.totalTrackedSec, prevSummary.totalTrackedSec)
    : null;

  const kpiCacheKey = `${DASH_KPI_CACHE_PREFIX}${simulatorActive ? "demo" : session?.orgId || "local"}:${selectedEmployeeId}:${dateFrom}:${dateTo}:${calcScope}`;
  const cachedKpis = useMemo<CachedDashboardKpis | null>(() => {
    if (!loading || typeof sessionStorage === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(kpiCacheKey);
      return raw ? (JSON.parse(raw) as CachedDashboardKpis) : null;
    } catch {
      return null;
    }
  }, [loading, kpiCacheKey]);

  useEffect(() => {
    if (loading || typeof sessionStorage === "undefined") return;
    try {
      const snap: CachedDashboardKpis = {
        prodSec: summary.productiveSec + summary.manualSec,
        meetSec: summary.meetingSec,
        idleSec: summary.idleSec,
        unprodSec: summary.unproductiveSec,
        neutralSec: summary.neutralSec,
        totalSec: summary.totalTrackedSec,
        teamProductivePct: summary.productivityPct,
        afterHoursSec,
      };
      sessionStorage.setItem(kpiCacheKey, JSON.stringify(snap));
    } catch {
      // Ignore storage quota errors
    }
  }, [loading, kpiCacheKey, summary, afterHoursSec]);

  const useCachedWhileLoading = Boolean(loading && cachedKpis && summary.totalTrackedSec === 0);
  const prodSec = useCachedWhileLoading ? cachedKpis!.prodSec : summary.productiveSec + summary.manualSec;
  const meetSec = useCachedWhileLoading ? cachedKpis!.meetSec : summary.meetingSec;
  const idleSec = useCachedWhileLoading ? cachedKpis!.idleSec : summary.idleSec;
  const unprodSec = useCachedWhileLoading ? cachedKpis!.unprodSec : summary.unproductiveSec;
  const neutralSec = useCachedWhileLoading ? cachedKpis!.neutralSec : summary.neutralSec;
  const totalSec = useCachedWhileLoading ? cachedKpis!.totalSec : summary.totalTrackedSec;
  const teamProductivePct = useCachedWhileLoading
    ? cachedKpis!.teamProductivePct
    : summary.productivityPct;

  const alerts = useMemo(
    () => computeProcrastinationAlerts(visibleMembers, filteredIntervals, workSchedule),
    [visibleMembers, filteredIntervals, workSchedule]
  );
  const unclassifiedItems = useMemo(
    () => findUnclassifiedItems(filteredIntervals, appRules),
    [filteredIntervals, appRules]
  );

  // Pre-compute historical per-employee analytics in O(1) per-employee Map lookups (decoupled from livePeers/search/filter/sort)
  const historicalByMemberId = useMemo(() => {
    const map = new Map<
      string,
      {
        empTotalTrackedSec: number;
        productivityPct: number;
        holisticSnapshot: ReturnType<typeof buildEmployeeHolisticSnapshot>;
        latestScreenshot: ScreenshotMeta | null;
        recentScreenshots: ScreenshotMeta[];
        screenshotCount: number;
      }
    >();

    for (const m of visibleMembers) {
      const empAllIntervals = intervalsByEmployee.get(m.id) ?? [];
      const holisticSnapshot = buildEmployeeHolisticSnapshot(
        empAllIntervals,
        dateTo,
        dateFrom,
        dateTo,
        workSchedule
      );
      const rawEmpShots = screenshotsByEmployee.get(m.id) ?? [];
      const empShots: ScreenshotMeta[] = [];
      let latestScreenshot: ScreenshotMeta | null = null;
      for (let i = 0; i < rawEmpShots.length; i++) {
        const s = rawEmpShots[i]!;
        if (!isInDateRange(s.capturedAt, dateFrom, dateTo, workSchedule.timezone)) continue;
        empShots.push(s);
        if (!latestScreenshot || s.capturedAt > latestScreenshot.capturedAt) {
          latestScreenshot = s;
        }
      }
      empShots.sort((a, b) => b.capturedAt - a.capturedAt);
      map.set(m.id, {
        empTotalTrackedSec: holisticSnapshot.rangeTotalSec,
        productivityPct: holisticSnapshot.utilizationPct,
        holisticSnapshot,
        latestScreenshot,
        recentScreenshots: empShots.slice(0, 6),
        screenshotCount: empShots.length,
      });
    }
    return map;
  }, [
    intervalsByEmployee,
    screenshotsByEmployee,
    visibleMembers,
    dateFrom,
    dateTo,
    workSchedule,
  ]);

  const handleInspectScreenshot = useCallback((shot: ScreenshotMeta) => {
    setPreviewShot(shot);
  }, []);

  const handleQuickPeek = useCallback((memberId: string) => {
    setQuickPeekEmpId(memberId);
  }, []);

  const handleCopyPairLink = useCallback(
    (memberObj: OrgMember, link: string) => {
      void navigator.clipboard.writeText(link);
      setCopiedEmpId(memberObj.id);
      pushToast(
        tx(
          `Copied pairing link for ${memberObj.displayName}.`,
          `已复制 ${memberObj.displayName} 的配对链接。`,
          `已複製 ${memberObj.displayName} 的配對連結。`
        ),
        "success"
      );
      setTimeout(() => setCopiedEmpId(""), 2000);
    },
    [pushToast, tx]
  );

  const rosterRows = useMemo(() => {
    const rows = visibleMembers.map((m) => {
      const p = peerMap.get(m.id);
      const wm = watermarks.get(m.id);
      const hist = historicalByMemberId.get(m.id)!;
      const isPendingSetup = !p && !m.deviceId && !wm;
      const state: CardLiveState =
        p?.state === "active" || p?.state === "meeting" || p?.state === "idle"
          ? p.state
          : isPendingSetup
            ? "pending_setup"
            : "offline";
      const empSec =
        hist.empTotalTrackedSec > 0
          ? hist.empTotalTrackedSec
          : viewingToday
            ? (p?.todayActiveSec ?? 0)
            : 0;

      return {
        member: m,
        peer: p,
        wm,
        isPendingSetup,
        state,
        empSec,
        holisticSnapshot: hist.holisticSnapshot,
        latestScreenshot: hist.latestScreenshot,
        recentScreenshots: hist.recentScreenshots,
        screenshotCount: hist.screenshotCount,
        productivityPct: hist.productivityPct,
      };
    });

    const q = rosterSearch.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (statusFilter !== "all" && r.state !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        r.member.displayName,
        r.member.employeeCode,
        r.member.teamId,
        r.peer?.currentApp,
        r.peer?.currentDomain,
        r.peer?.currentTitle,
        ...r.holisticSnapshot.topActivities.map((a) => a.label),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return filtered.sort((a, b) => {
      if (sortCol === "name") return a.member.displayName.localeCompare(b.member.displayName) * dir;
      if (sortCol === "state") return a.state.localeCompare(b.state) * dir;
      if (sortCol === "productivePct") return (a.productivityPct - b.productivityPct) * dir;
      if (sortCol === "unproductive") {
        return (a.holisticSnapshot.unproductiveSec - b.holisticSnapshot.unproductiveSec) * dir;
      }
      return (a.empSec - b.empSec) * dir;
    });
  }, [
    visibleMembers,
    peerMap,
    watermarks,
    historicalByMemberId,
    viewingToday,
    rosterSearch,
    statusFilter,
    sortCol,
    sortDir,
  ]);

  const quickPeekIdx = useMemo(
    () => (quickPeekEmpId ? rosterRows.findIndex((r) => r.member.id === quickPeekEmpId) : -1),
    [quickPeekEmpId, rosterRows]
  );
  const quickPeekItem = useMemo(() => {
    if (quickPeekIdx < 0) return null;
    const row = rosterRows[quickPeekIdx];
    if (!row) return null;
    const hist = historicalByMemberId.get(row.member.id);
    return {
      ...row,
      recentScreenshots: hist?.recentScreenshots ?? [],
    };
  }, [quickPeekIdx, rosterRows, historicalByMemberId]);

  const handleQuickPeekPrev = useCallback(() => {
    if (rosterRows.length < 2 || quickPeekIdx < 0) return;
    const prevIdx = (quickPeekIdx - 1 + rosterRows.length) % rosterRows.length;
    setQuickPeekEmpId(rosterRows[prevIdx]!.member.id);
  }, [rosterRows, quickPeekIdx]);

  const handleQuickPeekNext = useCallback(() => {
    if (rosterRows.length < 2 || quickPeekIdx < 0) return;
    const nextIdx = (quickPeekIdx + 1) % rosterRows.length;
    setQuickPeekEmpId(rosterRows[nextIdx]!.member.id);
  }, [rosterRows, quickPeekIdx]);

  const handleQuickPeekIntervalReport = useCallback(
    (memberId: string) => {
      openAiSummaryChat({ employeeId: memberId, horizon: "daily", autoSend: true });
    },
    [openAiSummaryChat]
  );

  function toggleSort(col: SortCol) {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  }

  function handleExportRoster(format: "csv" | "json") {
    const rangeLabel = dateFrom === dateTo ? dateTo : `${dateFrom}_to_${dateTo}`;
    const tsRows = buildTimesheetRows(
      rosterRows.map((r) => r.member),
      filteredIntervals,
      workSchedule
    );
    const content =
      format === "csv"
        ? exportTimesheetCsv(tsRows, rangeLabel)
        : exportTimesheetJson(tsRows, rangeLabel);
    const mime = format === "csv" ? "text/csv;charset=utf-8;" : "application/json;charset=utf-8;";
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Overview_${rangeLabel}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx(
        `Exported ${tsRows.length} employee rows as ${format.toUpperCase()}.`,
        `已导出 ${tsRows.length} 名员工的 ${format.toUpperCase()} 报表。`,
        `已匯出 ${tsRows.length} 位員工的 ${format.toUpperCase()} 報表。`
      ),
      "success"
    );
  }

  const widgetLabels: Record<WidgetId, string> = {
    kpis: tx("Key Productivity KPIs", "核心效率指标卡", "核心效率指標卡"),
    alerts: tx("Procrastination & Distraction Alerts", "摸鱼与分心预警", "摸魚與分心預警"),
    breakdown: tx("Time Quality Breakdown", "时间分布比例条", "時間分佈比例條"),
    roster: tx("Live Employee Workstations", "员工实时电脑明细", "員工即時電腦明細"),
  };

  function pctOfTotal(sec: number): number {
    return safePct(sec, totalSec);
  }

  const singleDayView = dateFrom === dateTo;

  return (
    <AppShell>
      <AnalyticsGate>
        <div className="space-y-5">
          {/* Header Actions */}
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Real-Time Team Dashboard", "团队实时效率控制台", "團隊即時效率控制台")}
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {compareEnabled && previousDateRange
                  ? tx(
                      `Comparing ${dateFrom === dateTo ? dateTo : `${dateFrom} → ${dateTo}`} vs prior period (${previousDateRange.from} → ${previousDateRange.to}).`,
                      `正在对比 ${dateFrom === dateTo ? dateTo : `${dateFrom} → ${dateTo}`} 与上一周期（${previousDateRange.from} → ${previousDateRange.to}）。`,
                      `正在對比 ${dateFrom === dateTo ? dateTo : `${dateFrom} → ${dateTo}`} 與上一週期（${previousDateRange.from} → ${previousDateRange.to}）。`
                    )
                  : tx(
                      "Track active focus, meetings, distraction alerts, and device status across desktop & mobile.",
                      "同时适配电脑与手机屏幕，掌握全员实时工作、会议、分心预警与连接状态。",
                      "同時適配電腦與手機螢幕，掌握全員即時工作、會議、分心預警與連線狀態。"
                    )}
              </p>
              <div className="flex items-center gap-2 flex-wrap mt-1.5">
                <Link
                  href="/settings"
                  data-testid="dashboard-schedule-pill"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F7F7F5] border border-[#EAEAEA] text-[11px] font-mono font-semibold text-zinc-700 hover:border-[#FF4D00] transition-colors tabular-nums"
                >
                  <Globe className="w-3 h-3 text-[#FF4D00]" />
                  <span>
                    {effectiveTimeZone} ({getTimeZoneOffsetLabel(effectiveTimeZone)})
                  </span>
                  <span>·</span>
                  <span className="text-[#FF4D00] font-bold">
                    {calcScope === "working_hours"
                      ? `${tx("Shift", "工作时段", "工作時段")} ${workSchedule.workStart}–${workSchedule.workEnd}${
                          workSchedule.breakEnabled
                            ? ` · ☕ ${workSchedule.breakStart}–${workSchedule.breakEnd}`
                            : ""
                        }`
                      : tx("24h Flexible Mode", "24h 全天弹性统计", "24h 全天彈性統計")}
                  </span>
                  {duringBreakSec > 60 && calcScope === "working_hours" && (
                    <span className="text-amber-700 dark:text-amber-400">
                      · {formatShortHm(duringBreakSec)} {tx("break excluded", "午休已豁免", "午休已豁免")}
                    </span>
                  )}
                  {afterHoursSec > 60 && (
                    <span className="text-zinc-500">
                      · +{formatShortHm(afterHoursSec)} {tx("after-hours", "班外加班", "班外加班")}
                    </span>
                  )}
                </Link>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleExportRoster("csv")}
                data-testid="dashboard-export-csv"
                className="inline-flex items-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold text-zinc-700 hover:border-[#FF6600]"
              >
                <Download className="w-3.5 h-3.5 text-[#FF6600]" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => handleExportRoster("json")}
                data-testid="dashboard-export-json"
                className="inline-flex items-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold text-zinc-700 hover:border-[#FF6600]"
              >
                <FileJson className="w-3.5 h-3.5 text-zinc-600" />
                JSON
              </button>
              <button
                type="button"
                onClick={() => setLayoutOpen((v) => !v)}
                data-testid="customize-layout-btn"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold text-zinc-700 hover:border-[#FF6600]"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#FF6600]" />
                {tx("Customize Layout", "自定义看板布局", "自訂看板佈局")}
              </button>
              {session && !simulatorActive && session.currentUser.role !== "employee" && (
                <button
                  type="button"
                  onClick={() => setAddEmpOpen(true)}
                  data-testid="open-add-employee-btn"
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {tx("Add Employee", "添加员工", "新增員工")}
                </button>
              )}
            </div>
          </div>

          {/* Automated Time-Interval Productivity Notifications Bar */}
          <div
            data-testid="dashboard-ai-summary-strip"
            className="bg-white border border-[#E5E7EB] rounded-xl p-3.5 sm:px-5 flex items-center justify-between gap-3 flex-wrap shadow-sm"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#FFF3EB] border border-[#FFD5B8] text-[#FF6600] grid place-items-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-[#09090B]">
                    {tx(
                      "Automated Time-Interval Productivity Feed",
                      "各时间段员工效率自动汇总通知",
                      "各時間段員工效率自動彙總通知"
                    )}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-emerald-800 text-[10px] font-bold">
                    {tx("Instant · Mobile & Desktop", "毫秒级响应 · 手机与电脑同步", "毫秒級回應 · 手機與電腦同步")}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 truncate">
                  {tx(
                    "Automated productivity & activity summary notifications for every 1h, 4h, daily, or weekly interval.",
                    "自动播报每 1 小时、4 小时、今日或本周的全员效率、具体工作软件及分心预警通知。",
                    "自動播報每 1 小時、4 小時、今日或本週的全員效率、具體工作軟體及分心預警通知。"
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                data-testid="dash-ai-4h-btn"
                onClick={() => openAiSummaryChat({ horizon: "4h", autoSend: true })}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#FFF3EB] border border-[#FFD5B8] text-xs font-bold text-[#FF6600] hover:bg-orange-100 transition-colors"
              >
                {tx("⚡ 4-Hour Report", "⚡ 最近 4 小时", "⚡ 最近 4 小時")}
              </button>
              <button
                type="button"
                data-testid="dash-ai-daily-btn"
                onClick={() => openAiSummaryChat({ horizon: "daily", autoSend: true })}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-bold text-[#09090B] hover:border-[#FF6600] transition-colors"
              >
                {tx("📅 Daily Report", "📅 今日日报", "📅 今日日報")}
              </button>
              <button
                type="button"
                data-testid="dash-ai-weekly-btn"
                onClick={() => openAiSummaryChat({ horizon: "weekly", autoSend: true })}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-bold text-[#09090B] hover:border-[#FF6600] transition-colors"
              >
                {tx("📊 Weekly Report", "📊 本周周报", "📊 本週週報")}
              </button>
              <button
                type="button"
                data-testid="dash-ai-feedback-btn"
                onClick={() => openAiSummaryChat({ tab: "feedback", autoSend: false })}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs font-bold text-[#09090B] hover:border-[#FF4D00] transition-colors"
              >
                {tx("💡 Feature Request", "💡 提功能建议", "💡 提功能建議")}
              </button>
              <button
                type="button"
                data-testid="dash-ai-open-chat-btn"
                onClick={() => openAiSummaryChat({ tab: "feed", autoSend: false })}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800 transition-colors"
              >
                {tx("Open Feed →", "查看通知框 →", "查看通知框 →")}
              </button>
            </div>
          </div>

          {/* 1-Click AI Workflow, Daily Routine, Repetitive-Task & Strategic Effectiveness Share Bar */}
          <AiExternalShareBar buildPrompt={buildTeamAiWorkflowScript} />

          {/* Layout Customizer Panel */}
          {layoutOpen && (
            <div
              data-testid="layout-customizer-panel"
              className="bg-white border-2 border-[#FF6600]/40 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-xs font-bold text-[#09090B]">
                  {tx(
                    "Customize Dashboard Sections (Toggle visibility or change order)",
                    "自定义首页模块（勾选显示/隐藏，上下调整位置）",
                    "自訂首頁模組（勾選顯示/隱藏，上下調整順序）"
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updateLayout(DEFAULT_LAYOUT);
                    pushToast(tx("Dashboard layout reset to default.", "看板布局已恢复默认。", "看板佈局已恢復預設。"), "info");
                  }}
                  className="text-xs font-semibold text-[#FF6600] hover:underline"
                >
                  {tx("Reset Default", "恢复默认", "恢復預設")}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {layout.map((w, idx) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs"
                  >
                    <label className="flex items-center gap-2 font-semibold text-[#09090B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={w.visible}
                        onChange={() => toggleWidget(w.id)}
                      />
                      <span>{widgetLabels[w.id]}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => moveWidget(idx, -1)}
                        disabled={idx === 0}
                        className="w-11 h-11 sm:w-7 sm:h-7 grid place-items-center rounded-lg hover:bg-zinc-200 disabled:opacity-30"
                        aria-label={`Move ${w.id} up`}
                      >
                        <ArrowUp className="w-4 h-4 sm:w-3 sm:h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveWidget(idx, 1)}
                        disabled={idx === layout.length - 1}
                        className="w-11 h-11 sm:w-7 sm:h-7 grid place-items-center rounded-lg hover:bg-zinc-200 disabled:opacity-30"
                        aria-label={`Move ${w.id} down`}
                      >
                        <ArrowDown className="w-4 h-4 sm:w-3 sm:h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loading && visibleMembers.length === 0 ? (
            <div className="space-y-5">
              <KpiSkeletonGrid count={4} />
              <TableSkeleton rows={5} cols={6} />
            </div>
          ) : (
            layout.map((w) => {
              if (!w.visible) return null;

              if (w.id === "kpis") {
                return (
                  <section key="kpis" data-widget="kpis" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          {tx("ACTIVE NOW", "正在工作", "正在工作")}
                          <HelpTip entryId="active_now" />
                        </span>
                        <Users className="w-4 h-4 text-[#22C55E] shrink-0" />
                      </div>
                      <div className="text-2xl font-black text-[#09090B] mt-2 tabular-nums">{activeNow}</div>
                      <div className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                        {tx(`of ${visibleMembers.length} tracked seats`, `共 ${visibleMembers.length} 名成员`, `共 ${visibleMembers.length} 位成員`)}
                      </div>
                    </div>

                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          {tx("IN MEETING", "会议中", "會議中")}
                          <HelpTip entryId="in_meeting" />
                        </span>
                        <Video className="w-4 h-4 text-[#0EA5E9] shrink-0" />
                      </div>
                      <div className="text-2xl font-black text-[#0EA5E9] mt-2 tabular-nums">{inMeeting}</div>
                      <div className="text-[11px] text-zinc-500 mt-1">
                        {tx("Audio/Call protected", "通话不计为空闲", "通話不計為閒置")}
                      </div>
                    </div>

                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          {tx("TOTAL TRACKED", "累计工时", "累計工時")}
                          <HelpTip entryId="idle" align="right" />
                        </span>
                        <PauseCircle className="w-4 h-4 text-[#F59E0B] shrink-0" />
                      </div>
                      <div className="text-2xl font-black text-[#09090B] mt-2 font-mono tabular-nums">
                        {formatHms(totalSec)}
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-zinc-500 tabular-nums flex-wrap">
                        <span>{idleNow} {tx("idle now", "当前空闲", "目前閒置")}</span>
                        {totalTrackedDelta && (
                          <span
                            data-testid="kpi-tracked-delta"
                            className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                              totalTrackedDelta.direction === "up"
                                ? "bg-[#DCFCE7] text-emerald-800"
                                : totalTrackedDelta.direction === "down"
                                  ? "bg-[#FEE2E2] text-rose-800"
                                  : "bg-zinc-100 text-zinc-600"
                            }`}
                          >
                            {totalTrackedDelta.delta >= 0 ? "+" : "-"}
                            {formatHms(Math.abs(totalTrackedDelta.delta))} {tx("vs prev", "较上期", "較上期")}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          {tx("PRODUCTIVE %", "团队高效比", "團隊高效比")}
                          <HelpTip entryId="productive_pct" align="right" />
                        </span>
                        <TrendingUp className="w-4 h-4 text-[#FF6600] shrink-0" />
                      </div>
                      <div className="text-2xl font-black text-[#FF6600] mt-2 tabular-nums">
                        {teamProductivePct}%
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-zinc-500 tabular-nums flex-wrap">
                        <span>{tx("Work + Meeting share", "高效+会议总占比", "高效+會議總佔比")}</span>
                        {prodPctDelta && (
                          <span
                            data-testid="kpi-prod-delta"
                            className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                              prodPctDelta.direction === "up"
                                ? "bg-[#DCFCE7] text-emerald-800"
                                : prodPctDelta.direction === "down"
                                  ? "bg-[#FEE2E2] text-rose-800"
                                  : "bg-zinc-100 text-zinc-600"
                            }`}
                          >
                            {prodPctDelta.delta >= 0 ? "+" : ""}
                            {prodPctDelta.delta}pp {tx("vs prev", "较上期", "較上期")}
                          </span>
                        )}
                      </div>
                    </div>
                  </section>
                );
              }

              if (w.id === "alerts") {
                return (
                  <section
                    key="alerts"
                    data-widget="alerts"
                    data-testid="procrastination-alerts-card"
                    className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-3"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-[#FF6600]" />
                        <h2 className="font-bold text-sm text-[#09090B]">
                          {tx(
                            `Procrastination & Distraction Alerts (${alerts.length})`,
                            `摸鱼与分心预警 (${alerts.length})`,
                            `摸魚與分心預警 (${alerts.length})`
                          )}
                        </h2>
                        <HelpTip entryId="procrastination_alert" />
                      </div>
                      <Link href="/timeline" className="text-xs font-semibold text-[#FF6600] hover:underline">
                        {tx("Inspect 24h Timelines →", "查看全天轨迹明细 →", "檢視全天軌跡明細 →")}
                      </Link>
                    </div>

                    {alerts.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {alerts.map((a) => (
                          <Link
                            key={a.employeeId}
                            href={`/employee?id=${encodeURIComponent(a.employeeId)}`}
                            className={`block rounded-xl p-4 border text-xs space-y-2 transition-colors ${
                              a.risk === "high"
                                ? "bg-[#FEE2E2]/50 border-rose-200 hover:border-rose-400"
                                : "bg-[#FEF3C7]/60 border-amber-200 hover:border-amber-400"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#09090B]">
                                {a.displayName} <span className="font-normal text-zinc-500">({a.teamId})</span>
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                  a.risk === "high"
                                    ? "bg-[#EF4444] text-white"
                                    : "bg-[#F59E0B] text-white"
                                }`}
                              >
                                {a.risk === "high"
                                  ? tx("High Risk", "高风险摸鱼", "高風險分心")
                                  : tx("Watch", "需关注", "需關注")}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-3 font-mono tabular-nums text-[11px] text-zinc-700">
                              <span>
                                {tx("Unproductive:", "分心网站:", "分心網站:")} <strong>{formatHms(a.unproductiveSec)}</strong>
                              </span>
                              <span>
                                {tx("Idle:", "空闲:", "閒置:")} <strong>{formatHms(a.idleSec)}</strong>
                              </span>
                              <span>
                                {tx("Share:", "占比:", "佔比:")} <strong>{a.sharePct}%</strong>
                              </span>
                            </div>
                            {a.topDistractions.length > 0 && (
                              <div className="text-[11px] text-zinc-600 tabular-nums">
                                {tx("Evidence:", "主要分心来源:", "主要分心來源:")}{" "}
                                {a.topDistractions.map((d) => `${d.name} (${formatHms(d.sec)})`).join(", ")}
                              </div>
                            )}
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-800 bg-[#DCFCE7]/70 border border-emerald-200 rounded-lg px-4 py-3 font-medium">
                        {tx(
                          "No employees triggered distraction or long-idle thresholds in this date range.",
                          "当前所选时段内暂无员工触发分心或长时摸鱼预警。",
                          "目前所選時段內尚無員工觸發分心或長時閒置預警。"
                        )}
                      </div>
                    )}
                  </section>
                );
              }

              if (w.id === "breakdown") {
                return (
                  <section
                    key="breakdown"
                    data-widget="breakdown"
                    className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <h2 className="font-bold text-sm text-[#09090B]">
                          {tx("Team Productivity Comparison & Work Quality", "全员工作时长对比与效率分布图", "全員工時對比與效率分佈圖")}
                        </h2>
                        <HelpTip entryId="unproductive" />
                      </div>
                      {unclassifiedItems.length > 0 && (
                        <Link
                          href="/settings"
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFF3EB] border border-[#FFD5B8] text-[#FF6600] text-[11px] font-bold hover:bg-orange-100"
                        >
                          <Sparkles className="w-3 h-3" />
                          {tx(
                            `${unclassifiedItems.length} New Unclassified Apps → AI Classify`,
                            `发现 ${unclassifiedItems.length} 个新软件待 AI 分类 →`,
                            `發現 ${unclassifiedItems.length} 個新項目待 AI 分類 →`
                          )}
                        </Link>
                      )}
                    </div>
                    <TeamComparisonChart
                      members={visibleMembers}
                      intervals={filteredIntervals}
                      targetHours={singleDayView ? scheduledShiftHours : 0}
                      schedule={workSchedule}
                    />

                    <div className="h-3.5 w-full rounded-full bg-zinc-100 overflow-hidden flex">
                      <div style={{ width: `${pctOfTotal(prodSec)}%` }} className="bg-[#22C55E]" title="Productive" />
                      <div style={{ width: `${pctOfTotal(meetSec)}%` }} className="bg-[#0EA5E9]" title="Meeting" />
                      <div style={{ width: `${pctOfTotal(neutralSec)}%` }} className="bg-[#818CF8]" title="Neutral / Unclassified" />
                      <div style={{ width: `${pctOfTotal(idleSec)}%` }} className="bg-[#F59E0B]" title="Idle" />
                      <div style={{ width: `${pctOfTotal(unprodSec)}%` }} className="bg-[#EF4444]" title="Unproductive" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                      {[
                        { label: tx("Productive", "高效专注", "高效專注"), color: "bg-[#22C55E]", sec: prodSec },
                        { label: tx("Meeting", "会议通话", "會議通話"), color: "bg-[#0EA5E9]", sec: meetSec },
                        { label: tx("Neutral", "中立工具", "中立工具"), color: "bg-[#818CF8]", sec: neutralSec },
                        { label: tx("Idle", "键鼠空闲", "鍵鼠閒置"), color: "bg-[#F59E0B]", sec: idleSec },
                        { label: tx("Unproductive", "分心网站", "分心網站"), color: "bg-[#EF4444]", sec: unprodSec },
                      ].map((b) => (
                        <div key={b.label} className="p-3 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-600">
                            <span className={`w-2.5 h-2.5 rounded-sm ${b.color}`} />
                            {b.label}
                          </div>
                          <div className="font-mono font-bold text-[#09090B] mt-1 tabular-nums">
                            {formatHms(b.sec)}{" "}
                            <span className="text-[10px] font-normal text-zinc-500">({pctOfTotal(b.sec)}%)</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              }

              // widget === "roster"
              return (
                <section
                  key="roster"
                  data-widget="roster"
                  className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-[#E5E7EB] space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <div>
                        <h2 className="font-bold text-sm text-[#09090B]">
                          {tx("Live Employee Workstations", "员工实时工作明细", "員工即時工作明細")}{" "}
                          <span className="font-mono text-zinc-400 tabular-nums">({rosterRows.length})</span>
                        </h2>
                        <span className="text-[11px] text-zinc-500">
                          {simulatorActive
                            ? tx("Isolated Sample Demo Preview", "隔离演示示例预览", "隔離展示範例預覽")
                            : tx("Synced to local browser vault", "已同步至本地控制台", "已同步至本地控制台")}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto">
                        <div className="relative w-full sm:w-56 min-w-0">
                          <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="search"
                            value={rosterSearch}
                            onChange={(e) => setRosterSearch(e.target.value)}
                            data-testid="roster-search-input"
                            placeholder={tx("Filter employee, app, file...", "搜索员工、软件或文档...", "搜尋員工、軟件或文件...")}
                            className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-[#F8F9FC] focus:bg-white"
                          />
                        </div>

                        {/* Card & Table Sort Selector */}
                        <select
                          aria-label={tx("Sort employees", "排序方式", "排序方式")}
                          data-testid="roster-sort-select"
                          value={`${sortCol}:${sortDir}`}
                          onChange={(e) => {
                            const [col, dir] = e.target.value.split(":") as [SortCol, "asc" | "desc"];
                            setSortCol(col);
                            setSortDir(dir);
                          }}
                          className="flex-1 sm:flex-initial min-w-0 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs font-semibold bg-[#F8F9FC] text-zinc-700 hover:border-[#FF6600]"
                        >
                          <option value="tracked:desc">{tx("Sort: Most Tracked", "排序：工时最高", "排序：工時最高")}</option>
                          <option value="productivePct:desc">{tx("Sort: Highest Focus %", "排序：高效比最高", "排序：高效比最高")}</option>
                          <option value="productivePct:asc">{tx("Sort: Lowest Focus %", "排序：高效比最低", "排序：高效比最低")}</option>
                          <option value="unproductive:desc">{tx("Sort: Most Distraction", "排序：分心最多", "排序：分心最多")}</option>
                          <option value="state:asc">{tx("Sort: Live Status", "排序：在线状态", "排序：在線狀態")}</option>
                          <option value="name:asc">{tx("Sort: Name A–Z", "排序：姓名 A–Z", "排序：姓名 A–Z")}</option>
                        </select>

                        {/* Notion-Style Card Properties Toggle + Grid Density */}
                        {rosterView === "cards" && (
                          <>
                            <div className="relative">
                              <button
                                type="button"
                                data-testid="card-properties-btn"
                                aria-expanded={cardPropsOpen}
                                onClick={() => setCardPropsOpen((v) => !v)}
                                className={`min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg border text-xs font-bold transition-colors ${
                                  cardPropsOpen
                                    ? "bg-[#09090B] text-white border-[#09090B]"
                                    : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                                }`}
                              >
                                <SlidersHorizontal className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#FF6600]" />
                                {tx("Card Elements", "卡片元素", "卡片元素")}
                              </button>

                              {cardPropsOpen && (
                                <>
                                  <div
                                    className="fixed inset-0 z-30 bg-black/20 sm:bg-transparent"
                                    onClick={() => setCardPropsOpen(false)}
                                  />
                                  <div
                                    data-testid="card-properties-popover"
                                    className="fixed inset-x-4 top-32 sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-64 rounded-2xl bg-white border border-[#E5E7EB] shadow-2xl p-3.5 space-y-2 z-40"
                                  >
                                    <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600 uppercase px-1">
                                      <span>{tx("Show on Each Card", "每张员工卡片显示", "每張員工卡片顯示")}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCardProperties(DEFAULT_CARD_PROPERTIES);
                                          try {
                                            localStorage.setItem(
                                              CARD_PROPS_STORAGE_KEY,
                                              JSON.stringify(DEFAULT_CARD_PROPERTIES)
                                            );
                                          } catch {
                                            // ignore
                                          }
                                        }}
                                        className="min-h-[44px] sm:min-h-0 px-2 text-[#FF6600] hover:underline normal-case"
                                      >
                                        {tx("Reset", "重置", "重設")}
                                      </button>
                                    </div>
                                    {(
                                      [
                                        { key: "showCover", label: tx("Latest Screen Cover", "最新屏幕预览封面", "最新螢幕預覽封面") },
                                        { key: "showKpis", label: tx("4-Metric KPI Grid", "四维工时效率指标", "四維工時效率指標") },
                                        { key: "showTimeline24h", label: tx("24h Activity Strip", "24 小时工作轨迹条", "24 小時工作軌跡條") },
                                        { key: "showSparkline", label: tx("7-Day Mon–Sun Chart", "本周 7 天趋势图", "本週 7 天趨勢圖") },
                                        { key: "showTopApps", label: tx("Top 3 Apps & Files", "主要软件与文档清单", "主要軟件與文件清單") },
                                      ] as Array<{ key: keyof CardPropertiesConfig; label: string }>
                                    ).map((item) => (
                                      <label
                                        key={item.key}
                                        className="min-h-[44px] sm:min-h-[34px] flex items-center justify-between px-2.5 py-1.5 rounded-xl hover:bg-[#F8F9FC] text-xs font-semibold text-zinc-700 cursor-pointer"
                                      >
                                        <span>{item.label}</span>
                                        <input
                                          type="checkbox"
                                          data-testid={`card-prop-${item.key}`}
                                          checked={cardProperties[item.key]}
                                          onChange={() => toggleCardProperty(item.key)}
                                          className="w-4 h-4 accent-[#FF6600]"
                                        />
                                      </label>
                                    ))}
                                  </div>
                                </>
                              )}
                            </div>

                            <div
                              className="hidden xl:inline-flex items-center rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] p-0.5 text-xs font-bold shrink-0"
                              role="group"
                              aria-label={tx("Card column density", "卡片列数", "卡片欄數")}
                            >
                              <button
                                type="button"
                                data-testid="card-density-wide"
                                aria-label={tx("2-Column Holistic Cards", "双列全景大卡片", "雙欄全景大卡片")}
                                onClick={() => updateCardDensity("wide")}
                                title={tx("2-Column Holistic Cards", "双列全景大卡片", "雙欄全景大卡片")}
                                className={`p-1.5 rounded-md ${
                                  cardDensity === "wide"
                                    ? "bg-[#09090B] text-white"
                                    : "text-zinc-600 hover:text-[#09090B]"
                                }`}
                              >
                                <Columns2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                data-testid="card-density-compact"
                                aria-label={tx("3-Column Grid Cards", "三列紧凑卡片", "三欄緊湊卡片")}
                                onClick={() => updateCardDensity("compact")}
                                title={tx("3-Column Grid Cards", "三列紧凑卡片", "三欄緊湊卡片")}
                                className={`p-1.5 rounded-md ${
                                  cardDensity === "compact"
                                    ? "bg-[#09090B] text-white"
                                    : "text-zinc-600 hover:text-[#09090B]"
                                }`}
                              >
                                <Columns3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}

                        {/* Persistent View Switcher: Cards [Default] | Table */}
                        <div
                          className="inline-flex items-center gap-1 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] p-1 sm:p-0.5 text-xs font-bold shrink-0"
                          role="group"
                          aria-label={tx("Switch employee view", "切换展示视图", "切換檢視模式")}
                        >
                          <button
                            type="button"
                            data-testid="roster-view-cards-btn"
                            aria-pressed={rosterView === "cards"}
                            onClick={() => updateRosterView("cards")}
                            className={`min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 sm:px-2.5 py-1.5 rounded-lg sm:rounded-md transition-colors ${
                              rosterView === "cards"
                                ? "bg-[#09090B] text-white shadow-xs"
                                : "text-zinc-700 hover:text-[#09090B]"
                            }`}
                          >
                            <LayoutGrid className="w-3.5 h-3.5" />
                            {tx("Cards", "卡片", "卡片")}
                          </button>
                          <button
                            type="button"
                            data-testid="roster-view-table-btn"
                            aria-pressed={rosterView === "table"}
                            onClick={() => updateRosterView("table")}
                            className={`min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 sm:px-2.5 py-1.5 rounded-lg sm:rounded-md transition-colors ${
                              rosterView === "table"
                                ? "bg-[#09090B] text-white shadow-xs"
                                : "text-zinc-700 hover:text-[#09090B]"
                            }`}
                          >
                            <Table2 className="w-3.5 h-3.5" />
                            {tx("Table", "列表", "列表")}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Status Filter Pills */}
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap text-[11px] font-bold">
                      {(
                        [
                          { id: "all", label: tx("All", "全部", "全部") },
                          { id: "active", label: tx("Active", "工作中", "工作中") },
                          { id: "meeting", label: tx("Meeting", "会议中", "會議中") },
                          { id: "idle", label: tx("Idle", "空闲", "閒置") },
                          { id: "offline", label: tx("Offline", "离线", "離線") },
                          { id: "pending_setup", label: tx("Pending Setup", "待绑定", "待綁定") },
                        ] as Array<{ id: StatusFilter; label: string }>
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setStatusFilter(f.id)}
                          className={`min-h-[44px] min-w-[44px] sm:min-h-[30px] sm:min-w-0 px-3 py-1 rounded-full border whitespace-nowrap shrink-0 transition-colors ${
                            statusFilter === f.id
                              ? "bg-[#09090B] text-white border-[#09090B]"
                              : "bg-[#F8F9FC] text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {rosterRows.length === 0 ? (
                    <div className="p-6">
                      <EmptyStateCard
                        icon={Users}
                        title={tx("No matching employees", "没有符合条件的员工", "沒有符合條件的員工")}
                        description={tx(
                          "Try clearing your search filter or add a new employee workstation to start tracking.",
                          "请尝试清除搜索条件，或点击添加员工以开始电脑追踪。",
                          "請嘗試清除搜尋條件，或點擊新增員工以開始電腦追蹤。"
                        )}
                        actionLabel={
                          rosterSearch || statusFilter !== "all"
                            ? tx("Clear Filters", "清除筛选条件", "清除篩選條件")
                            : tx("Open Guided Setup", "打开引导式设置", "開啟引導式設定")
                        }
                        onAction={
                          rosterSearch || statusFilter !== "all"
                            ? () => {
                                setRosterSearch("");
                                setStatusFilter("all");
                              }
                            : undefined
                        }
                        actionHref={!rosterSearch && statusFilter === "all" ? "/onboarding" : undefined}
                      />
                    </div>
                  ) : rosterView === "cards" ? (
                    <div
                      data-testid="roster-cards-grid"
                      className={`p-4 sm:p-5 bg-[#F4F4F1] dark:bg-[#121212] grid grid-cols-1 gap-4 sm:gap-5 ${
                        cardDensity === "wide"
                          ? "xl:grid-cols-2"
                          : "md:grid-cols-2 xl:grid-cols-3"
                      }`}
                    >
                      {rosterRows.map(
                        ({
                          member: m,
                          peer: p,
                          wm,
                          state,
                          holisticSnapshot,
                          latestScreenshot,
                          screenshotCount,
                        }) => {
                          const empCode = m.employeeCode || m.email || m.id;
                          const pairLink = session
                            ? `boomteam://pair?company=${encodeURIComponent(session.inviteCode)}&emp=${encodeURIComponent(empCode)}`
                            : "";
                          return (
                            <EmployeePulseCard
                              key={m.id}
                              member={m}
                              peer={p}
                              watermark={wm}
                              state={state}
                              snapshot={holisticSnapshot}
                              latestScreenshot={latestScreenshot}
                              screenshotCount={screenshotCount}
                              cardProperties={cardProperties}
                              pairLink={pairLink}
                              copiedEmpId={copiedEmpId === m.id ? copiedEmpId : ""}
                              onInspectScreenshot={handleInspectScreenshot}
                              onCopyPairLink={handleCopyPairLink}
                              onQuickPeek={handleQuickPeek}
                            />
                          );
                        }
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Responsive Data Table View (Secondary Toggle) */}
                      <div data-testid="roster-table-view" className="overflow-x-auto">
                        <table className="w-full text-left text-sm min-w-[760px]">
                          <thead className="bg-[#F8F9FC] text-[11px] uppercase tracking-wider text-zinc-500 border-b border-[#E5E7EB]">
                            <tr>
                              <th className="px-5 py-3 font-semibold">
                                <button type="button" onClick={() => toggleSort("name")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                                  {tx("Employee", "员工", "員工")} <ArrowUpDown className="w-3 h-3" />
                                </button>
                              </th>
                              <th className="px-5 py-3 font-semibold">
                                <button type="button" onClick={() => toggleSort("state")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                                  {tx("State", "状态", "狀態")} <ArrowUpDown className="w-3 h-3" />
                                </button>
                              </th>
                              <th className="px-5 py-3 font-semibold">{tx("Current App & Website", "当前软件与网站", "目前軟件與網站")}</th>
                              <th className="px-5 py-3 font-semibold">{tx("Project", "项目", "專案")}</th>
                              <th className="px-5 py-3 font-semibold">
                                <button type="button" onClick={() => toggleSort("tracked")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                                  {tx("Tracked Time", "记录工时", "記錄工時")} <ArrowUpDown className="w-3 h-3" />
                                </button>
                              </th>
                              <th className="px-5 py-3 font-semibold">
                                <button type="button" onClick={() => toggleSort("productivePct")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                                  {tx("Focus %", "高效比", "高效比")} <ArrowUpDown className="w-3 h-3" />
                                </button>
                              </th>
                              <th className="px-5 py-3 font-semibold">{tx("Sync", "同步状态", "同步狀態")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB]">
                            {rosterRows.map(({ member: m, peer: p, wm, isPendingSetup, state, empSec, productivityPct }) => {
                              const dotCls =
                                state === "active"
                                  ? "bg-[#22C55E]"
                                  : state === "meeting"
                                    ? "bg-[#0EA5E9]"
                                    : state === "idle"
                                      ? "bg-[#F59E0B]"
                                      : state === "pending_setup"
                                        ? "bg-[#FF6600]"
                                        : "bg-zinc-300";
                              const badgeCls =
                                state === "active"
                                  ? "bg-[#DCFCE7] text-emerald-800"
                                  : state === "meeting"
                                    ? "bg-[#E0F2FE] text-sky-800"
                                    : state === "idle"
                                      ? "bg-[#FEF3C7] text-amber-800"
                                      : state === "pending_setup"
                                        ? "bg-[#FFF3EB] text-[#FF6600]"
                                        : "bg-zinc-100 text-zinc-600";

                              const empCode = m.employeeCode || m.email || m.id;
                              const pairLink = session
                                ? `boomteam://pair?company=${encodeURIComponent(session.inviteCode)}&emp=${encodeURIComponent(empCode)}`
                                : "";

                              return (
                                <tr
                                  key={m.id}
                                  onClick={(e) => {
                                    const target = e.target as HTMLElement | null;
                                    if (target?.closest("a, button")) return;
                                    handleQuickPeek(m.id);
                                  }}
                                  className="cursor-pointer hover:bg-[#F3F4F6]/60 transition-colors"
                                >
                                  <td className="px-5 py-3.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <Link
                                        href={`/employee?id=${encodeURIComponent(m.id)}`}
                                        prefetch
                                        className="flex items-center gap-3 group"
                                      >
                                        <div className="w-8 h-8 rounded-full bg-[#09090B] text-[#FF6600] font-bold text-xs grid place-items-center shrink-0">
                                          {m.displayName.slice(0, 2).toUpperCase()}
                                        </div>
                                        <div>
                                          <div className="font-semibold text-[#09090B] group-hover:text-[#FF6600] group-hover:underline">
                                            {m.displayName}{" "}
                                            {m.employeeCode && (
                                              <span className="ml-1 px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono text-[10px]">
                                                {m.employeeCode}
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-xs text-zinc-500">
                                            {m.teamId} · {m.role} · <span className="text-[#FF6600]">{tx("Full Profile", "完整档案", "完整檔案")}</span>
                                          </div>
                                        </div>
                                      </Link>
                                      <button
                                        type="button"
                                        onClick={() => handleQuickPeek(m.id)}
                                        className="px-2 py-1 rounded-md border border-[#E5E7EB] bg-white text-[11px] font-bold text-[#111111] hover:border-[#FF4D00] hover:text-[#FF4D00] shrink-0"
                                      >
                                        {tx("Quick View", "秒开预览", "秒開預覽")}
                                      </button>
                                    </div>
                                  </td>
                                  <td className="px-5 py-3.5">
                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeCls}`}>
                                      <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                                      {state === "pending_setup" ? tx("Pending Setup", "待绑定", "待綁定") : state}
                                    </span>
                                    {typeof p?.idleSec === "number" && p.idleSec >= 60 && (
                                      <div className="text-[10px] font-mono tabular-nums text-amber-600 mt-0.5">
                                        {tx("Idle", "无操作", "無操作")} {Math.floor(p.idleSec / 60)}m
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-5 py-3.5 max-w-[260px]">
                                    <div className="flex items-center gap-2 text-xs">
                                      <Laptop className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                      <span className="font-medium text-zinc-800 shrink-0">{p?.currentApp || "--"}</span>
                                      {p?.currentDomain && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-100 text-zinc-600 font-mono text-[11px] truncate">
                                          <Globe className="w-3 h-3 shrink-0" />
                                          {p.currentDomain}
                                        </span>
                                      )}
                                    </div>
                                    {p?.currentTitle && (
                                      <div className="text-[11px] text-zinc-500 truncate mt-0.5" title={p.currentTitle}>
                                        {p.currentTitle}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-5 py-3.5 text-xs text-zinc-600">
                                    {p?.projectId ? projectNames.get(p.projectId) || p.projectId : "--"}
                                  </td>
                                  <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#09090B] tabular-nums">
                                    {formatHms(empSec)}
                                  </td>
                                  <td className="px-5 py-3.5">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-full font-mono text-xs font-bold tabular-nums ${
                                        productivityPct >= 75
                                          ? "bg-[#DCFCE7] text-emerald-800"
                                          : productivityPct >= 50
                                            ? "bg-[#FEF3C7] text-amber-800"
                                            : "bg-[#FEE2E2] text-rose-800"
                                      }`}
                                    >
                                      {productivityPct}%
                                    </span>
                                  </td>
                                  <td className="px-5 py-3.5">
                                    {isPendingSetup && pairLink ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void navigator.clipboard.writeText(pairLink);
                                          setCopiedEmpId(m.id);
                                          pushToast(tx(`Copied pairing link for ${m.displayName}.`, `已复制 ${m.displayName} 的配对链接。`, `已複製 ${m.displayName} 的配對連結。`), "success");
                                          setTimeout(() => setCopiedEmpId(""), 2000);
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-[#FFF3EB] text-[#FF6600] hover:bg-orange-100"
                                      >
                                        <Copy className="w-3 h-3" />
                                        {copiedEmpId === m.id ? tx("Copied", "已复制", "已複製") : tx("Copy Link", "复制链接", "複製連結")}
                                      </button>
                                    ) : (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-100 text-zinc-600">
                                          {wm?.syncSource === "webrtc" || wm?.syncSource === "edge"
                                            ? tx("Live Sync", "实时同步", "即時同步")
                                            : wm?.syncSource === "drive"
                                              ? tx("Drive Synced", "云盘同步", "雲端同步")
                                              : wm?.syncSource === "simulator"
                                                ? tx("Sample Demo", "演示数据", "展示資料")
                                                : tx("Saved Locally", "本地缓存", "本地快取")}
                                        </span>
                                        {p?.agentVersion && (
                                          <span
                                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                                              compareSemver(p.agentVersion, LATEST_AGENT_VERSION) >= 0
                                                ? "bg-[#DCFCE7] text-emerald-800"
                                                : "bg-[#FEF3C7] text-amber-800"
                                            }`}
                                          >
                                            v{p.agentVersion}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              );
            })
          )}
        </div>
      </AnalyticsGate>

      {session && !simulatorActive && (
        <AddEmployeeModal
          open={addEmpOpen}
          orgName={session.orgName}
          inviteCode={session.inviteCode}
          signalingUrl={session.signalingUrl}
          teams={session.teams ?? [{ id: "default", name: "Core Team" }]}
          onClose={() => setAddEmpOpen(false)}
          onAdded={refreshVault}
        />
      )}

      <EmployeeQuickPeekDrawer
        item={quickPeekItem}
        currentIndex={Math.max(0, quickPeekIdx)}
        totalCount={rosterRows.length}
        timeZone={workSchedule.timezone}
        workStart={workSchedule.workStart}
        workEnd={workSchedule.workEnd}
        breakEnabled={Boolean(workSchedule.breakEnabled)}
        breakStart={workSchedule.breakStart}
        breakEnd={workSchedule.breakEnd}
        onClose={() => setQuickPeekEmpId(null)}
        onPrev={handleQuickPeekPrev}
        onNext={handleQuickPeekNext}
        onInspectScreenshot={handleInspectScreenshot}
        onOpenIntervalReport={handleQuickPeekIntervalReport}
      />

      <ScreenshotLightbox
        screenshot={previewShot}
        screenshots={
          previewShot
            ? (screenshotsByEmployee.get(previewShot.employeeId) ?? [])
                .filter((s) =>
                  isInDateRange(s.capturedAt, dateFrom, dateTo, workSchedule.timezone)
                )
                .sort((a, b) => b.capturedAt - a.capturedAt)
            : undefined
        }
        peerId={previewShot ? peerMap.get(previewShot.employeeId)?.peerId : undefined}
        timeZone={workSchedule.timezone}
        employeeName={
          previewShot
            ? visibleMembers.find((m) => m.id === previewShot.employeeId)?.displayName
            : undefined
        }
        onSelectScreenshot={setPreviewShot}
        onClose={() => setPreviewShot(null)}
      />
    </AppShell>
  );
}
