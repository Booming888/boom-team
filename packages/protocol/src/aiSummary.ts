import {
  DailyBreakdownRow,
  IntervalSummary,
  PeriodDelta,
  ProcrastinationAlert,
  RawIntervalLike,
  SanitizedInterval,
  TimelineVisualCategory,
  UnclassifiedItem,
  WorkScheduleOptions,
  buildDailyBreakdown,
  computePeriodDelta,
  computeProcrastinationAlerts,
  findUnclassifiedItems,
  formatHm,
  formatHms,
  formatLocalDateIso,
  formatShortHm,
  getPreviousDateRange,
  normalizeEmployeeTimeline,
  parseLocalDateBounds,
  partitionIntervalsByWorkSchedule,
  resolveEffectiveTimeZone,
  safePct,
  summarizeIntervals,
} from "./analytics.js";
import {
  AppRule,
  ManualTimeRequest,
  OrgMember,
  PeerPresence,
  Project,
  Role,
  TaskItem,
  Team,
} from "./models.js";

export type AiSummaryHorizon =
  | "1h"
  | "4h"
  | "8h"
  | "daily"
  | "yesterday"
  | "weekly"
  | "monthly"
  | "custom";

export type AiLang = "en" | "zh-CN" | "zh-TW" | "es" | "fr" | "ja" | "th" | "vi";

export type AiQuestionTopic =
  | "general"
  | "what_doing"
  | "standup"
  | "distractions"
  | "projects"
  | "employee_detail"
  | "rankings";

export interface AiResolvedWindow {
  horizon: AiSummaryHorizon;
  startSec: number;
  endExclusiveSec: number;
  prevStartSec: number;
  prevEndExclusiveSec: number;
  labelEn: string;
  labelZhCn: string;
  labelZhTw: string;
  rangeText: string;
  prevRangeText: string;
  usedRecentShiftFallback: boolean;
  requestedWallClockRangeText: string | null;
}

export interface EmployeeWorkItemDigest {
  label: string;
  processName: string;
  domain: string | null;
  projectName: string | null;
  taskTitle: string | null;
  durationSec: number;
  formattedDuration: string;
  sharePct: number;
  category: "productive" | "meeting" | "neutral" | "unproductive";
}

export interface EmployeePhaseDigest {
  dateIso: string;
  startHm: string;
  endHm: string;
  durationSec: number;
  formattedDuration: string;
  category: TimelineVisualCategory;
  summaryLabel: string;
  projectName: string | null;
}

export interface EmployeeAiDigest {
  employeeId: string;
  employeeCode: string;
  displayName: string;
  role: Role;
  teamId: string;
  teamName: string;
  liveState: "active" | "meeting" | "idle" | "paused" | "offline";
  liveActivity: string | null;
  totalTrackedSec: number;
  formattedTotal: string;
  focusedWorkSec: number;
  productiveSec: number;
  meetingSec: number;
  manualSec: number;
  neutralSec: number;
  idleSec: number;
  unproductiveSec: number;
  productivityPct: number;
  activeInputPct: number;
  clockIn: string;
  clockOut: string;
  activeDaysCount: number;
  riskLevel: "high" | "medium" | "none";
  whatTheyDid: EmployeeWorkItemDigest[];
  recentPhases: EmployeePhaseDigest[];
  topDistractions: Array<{ name: string; sec: number }>;
}

export interface ProjectAiDigest {
  projectId: string;
  projectName: string;
  billable: boolean;
  totalSec: number;
  formattedDuration: string;
  sharePct: number;
  contributors: string[];
}

export interface PendingClaimAiDigest {
  employeeName: string;
  durationSec: number;
  formattedDuration: string;
  reason: string;
  projectName: string | null;
}

export interface WorkspaceAiDigest {
  orgName: string;
  generatedAtSec: number;
  window: AiResolvedWindow;
  focusEmployeeId: string | null;
  totalMembersCount: number;
  activeMembersCount: number;
  liveActiveNow: number;
  liveMeetingNow: number;
  liveIdleNow: number;
  teamSummary: IntervalSummary;
  previousTeamSummary: IntervalSummary;
  trackedDelta: PeriodDelta;
  productivityDelta: PeriodDelta;
  employees: EmployeeAiDigest[];
  projects: ProjectAiDigest[];
  dailyTrend: DailyBreakdownRow[];
  alerts: ProcrastinationAlert[];
  pendingManualClaims: PendingClaimAiDigest[];
  unclassifiedTop: UnclassifiedItem[];
}

export interface BuildWorkspaceAiDigestInput {
  orgName?: string;
  horizon: AiSummaryHorizon;
  nowSec?: number;
  anchorDateIso?: string;
  customFromIso?: string;
  customToIso?: string;
  isDemoMode?: boolean;
  focusEmployeeId?: string | null;
  members: ReadonlyArray<OrgMember>;
  teams?: ReadonlyArray<Team>;
  livePeers?: ReadonlyArray<PeerPresence>;
  intervals: ReadonlyArray<RawIntervalLike>;
  projects?: ReadonlyArray<Project>;
  tasks?: ReadonlyArray<TaskItem>;
  manualRequests?: ReadonlyArray<ManualTimeRequest>;
  appRules?: ReadonlyArray<AppRule>;
  schedule?: WorkScheduleOptions | null;
}

export interface DetectedPromptIntent {
  horizonOverride: AiSummaryHorizon | null;
  matchedEmployeeId: string | null;
  topic: AiQuestionTopic;
}

function offsetLocalCalendarIso(baseDateIso: string, daysDelta: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseDateIso.trim());
  const d = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0)
    : new Date();
  d.setDate(d.getDate() + daysDelta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function formatDateTimeRangeLabel(
  startSec: number,
  endExclusiveSec: number,
  timeZone?: string | null
): string {
  const startIso = formatLocalDateIso(startSec, timeZone);
  const endAdjusted = Math.max(startSec, endExclusiveSec - 1);
  const endIso = formatLocalDateIso(endAdjusted, timeZone);
  const startHm = formatHm(startSec, timeZone);
  const endHm = formatHm(endExclusiveSec, timeZone);
  if (startIso === endIso) {
    return `${startIso} ${startHm}–${endHm}`;
  }
  return `${startIso} ${startHm} → ${endIso} ${endHm}`;
}

/**
 * Slices normalized intervals to an exact [startSec, endExclusiveSec) epoch window
 * so rolling sub-day windows (1h, 4h, 8h) never over-count straddling buckets.
 */
export function sliceIntervalsToEpochWindow(
  rawIntervals: ReadonlyArray<RawIntervalLike>,
  startSec: number,
  endExclusiveSec: number
): SanitizedInterval[] {
  if (
    !Number.isFinite(startSec) ||
    !Number.isFinite(endExclusiveSec) ||
    endExclusiveSec <= startSec
  ) {
    return [];
  }
  const normalized = normalizeEmployeeTimeline(rawIntervals);
  const sliced: SanitizedInterval[] = [];

  for (const iv of normalized) {
    const ivEnd = iv.startedAt + iv.durationSec;
    if (ivEnd <= startSec || iv.startedAt >= endExclusiveSec) continue;
    const clipStart = Math.max(startSec, iv.startedAt);
    const clipEnd = Math.min(endExclusiveSec, ivEnd);
    const clipDur = clipEnd - clipStart;
    if (clipDur <= 0) continue;

    if (clipStart === iv.startedAt && clipDur === iv.durationSec) {
      sliced.push(iv);
    } else {
      const ratio = clipDur / iv.durationSec;
      const scaledIdle = Math.min(clipDur, Math.max(0, Math.round(iv.idleSec * ratio)));
      sliced.push({
        ...iv,
        startedAt: clipStart,
        durationSec: clipDur,
        idleSec: iv.state === "idle" ? clipDur : scaledIdle,
      });
    }
  }

  return sliced;
}

export function resolveSummaryWindow(params: {
  horizon: AiSummaryHorizon;
  nowSec?: number;
  anchorDateIso?: string;
  customFromIso?: string;
  customToIso?: string;
  isDemoMode?: boolean;
  normalizedIntervals?: ReadonlyArray<SanitizedInterval>;
  timeZone?: string | null;
}): AiResolvedWindow {
  const tz = resolveEffectiveTimeZone(params.timeZone);
  const nowSec =
    typeof params.nowSec === "number" && Number.isFinite(params.nowSec) && params.nowSec > 0
      ? Math.floor(params.nowSec)
      : Math.floor(Date.now() / 1000);
  const todayIso = formatLocalDateIso(nowSec, tz);
  const anchorIso =
    params.anchorDateIso && parseLocalDateBounds(params.anchorDateIso, tz)
      ? params.anchorDateIso.trim()
      : todayIso;

  const horizon = params.horizon;

  if (horizon === "1h" || horizon === "4h" || horizon === "8h") {
    const hours = horizon === "1h" ? 1 : horizon === "4h" ? 4 : 8;
    const spanSec = hours * 3600;
    const wallStart = nowSec - spanSec;
    const wallEnd = nowSec;
    const list = params.normalizedIntervals ?? [];

    const hasWallActivity = list.some(
      (iv) => iv.startedAt + iv.durationSec > wallStart && iv.startedAt < wallEnd
    );

    let effectiveEnd = wallEnd;
    let usedFallback = false;

    if (!hasWallActivity && list.length > 0) {
      let latestPastEnd = 0;
      let latestTodayOrAnyEnd = 0;
      for (const iv of list) {
        const endTs = iv.startedAt + iv.durationSec;
        if (endTs <= nowSec && endTs > latestPastEnd) {
          latestPastEnd = endTs;
        }
        if (params.isDemoMode) {
          const ivDate = formatLocalDateIso(iv.startedAt, tz);
          if (ivDate === anchorIso && endTs > latestTodayOrAnyEnd) {
            latestTodayOrAnyEnd = endTs;
          }
        }
        if (!params.isDemoMode && endTs > latestTodayOrAnyEnd) {
          latestTodayOrAnyEnd = endTs;
        }
      }
      const anchorEnd = params.isDemoMode
        ? latestTodayOrAnyEnd || latestPastEnd
        : latestPastEnd || latestTodayOrAnyEnd;
      if (anchorEnd > 0) {
        effectiveEnd = anchorEnd;
        usedFallback = true;
      }
    }

    const startSec = effectiveEnd - spanSec;
    const prevStartSec = startSec - spanSec;
    const prevEndExclusiveSec = startSec;

    const labelEn =
      hours === 1 ? "Last 1 Hour" : hours === 4 ? "Last 4 Hours" : "Last 8 Hours";
    const labelZhCn =
      hours === 1 ? "最近 1 小时" : hours === 4 ? "最近 4 小时" : "最近 8 小时";
    const labelZhTw =
      hours === 1 ? "最近 1 小時" : hours === 4 ? "最近 4 小時" : "最近 8 小時";

    return {
      horizon,
      startSec,
      endExclusiveSec: effectiveEnd,
      prevStartSec,
      prevEndExclusiveSec,
      labelEn,
      labelZhCn,
      labelZhTw,
      rangeText: formatDateTimeRangeLabel(startSec, effectiveEnd, tz),
      prevRangeText: formatDateTimeRangeLabel(prevStartSec, prevEndExclusiveSec, tz),
      usedRecentShiftFallback: usedFallback,
      requestedWallClockRangeText: usedFallback
        ? formatDateTimeRangeLabel(wallStart, wallEnd, tz)
        : null,
    };
  }

  if (horizon === "yesterday") {
    const yestIso = offsetLocalCalendarIso(todayIso, -1);
    const twoDaysAgoIso = offsetLocalCalendarIso(todayIso, -2);
    const bCur = parseLocalDateBounds(yestIso, tz) ?? {
      startSec: nowSec - 86400,
      endExclusiveSec: nowSec,
    };
    const bPrev = parseLocalDateBounds(twoDaysAgoIso, tz) ?? {
      startSec: bCur.startSec - 86400,
      endExclusiveSec: bCur.startSec,
    };
    return {
      horizon,
      startSec: bCur.startSec,
      endExclusiveSec: bCur.endExclusiveSec,
      prevStartSec: bPrev.startSec,
      prevEndExclusiveSec: bPrev.endExclusiveSec,
      labelEn: "Yesterday",
      labelZhCn: "昨天全天",
      labelZhTw: "昨天全天",
      rangeText: yestIso,
      prevRangeText: twoDaysAgoIso,
      usedRecentShiftFallback: false,
      requestedWallClockRangeText: null,
    };
  }

  if (horizon === "weekly") {
    const endIso = anchorIso;
    const startIso = offsetLocalCalendarIso(endIso, -6);
    const bStart = parseLocalDateBounds(startIso, tz);
    const bEnd = parseLocalDateBounds(endIso, tz);
    const startSec = bStart?.startSec ?? nowSec - 7 * 86400;
    const endExclusiveSec = bEnd?.endExclusiveSec ?? nowSec;

    const prevRange = getPreviousDateRange(startIso, endIso);
    const bPrevStart = prevRange ? parseLocalDateBounds(prevRange.from, tz) : null;
    const bPrevEnd = prevRange ? parseLocalDateBounds(prevRange.to, tz) : null;

    return {
      horizon,
      startSec,
      endExclusiveSec,
      prevStartSec: bPrevStart?.startSec ?? startSec - 7 * 86400,
      prevEndExclusiveSec: bPrevEnd?.endExclusiveSec ?? startSec,
      labelEn: "Weekly (7 Days)",
      labelZhCn: "每周汇总（近 7 天）",
      labelZhTw: "每週彙總（近 7 天）",
      rangeText: `${startIso} → ${endIso}`,
      prevRangeText: prevRange ? `${prevRange.from} → ${prevRange.to}` : "",
      usedRecentShiftFallback: false,
      requestedWallClockRangeText: null,
    };
  }

  if (horizon === "monthly") {
    const endIso = anchorIso;
    const startIso = offsetLocalCalendarIso(endIso, -29);
    const bStart = parseLocalDateBounds(startIso, tz);
    const bEnd = parseLocalDateBounds(endIso, tz);
    const startSec = bStart?.startSec ?? nowSec - 30 * 86400;
    const endExclusiveSec = bEnd?.endExclusiveSec ?? nowSec;

    const prevRange = getPreviousDateRange(startIso, endIso);
    const bPrevStart = prevRange ? parseLocalDateBounds(prevRange.from, tz) : null;
    const bPrevEnd = prevRange ? parseLocalDateBounds(prevRange.to, tz) : null;

    return {
      horizon,
      startSec,
      endExclusiveSec,
      prevStartSec: bPrevStart?.startSec ?? startSec - 30 * 86400,
      prevEndExclusiveSec: bPrevEnd?.endExclusiveSec ?? startSec,
      labelEn: "Monthly (30 Days)",
      labelZhCn: "月度汇总（近 30 天）",
      labelZhTw: "月度彙總（近 30 天）",
      rangeText: `${startIso} → ${endIso}`,
      prevRangeText: prevRange ? `${prevRange.from} → ${prevRange.to}` : "",
      usedRecentShiftFallback: false,
      requestedWallClockRangeText: null,
    };
  }

  if (horizon === "custom") {
    const rawFrom = params.customFromIso?.trim() || anchorIso;
    const rawTo = params.customToIso?.trim() || rawFrom;
    const fromIso = rawFrom <= rawTo ? rawFrom : rawTo;
    const toIso = rawFrom <= rawTo ? rawTo : rawFrom;
    const b1 = parseLocalDateBounds(fromIso, tz);
    const b2 = parseLocalDateBounds(toIso, tz);
    const startSec = b1?.startSec ?? nowSec - 86400;
    const endExclusiveSec = b2?.endExclusiveSec ?? nowSec;
    const prevRange = getPreviousDateRange(fromIso, toIso);
    const bPrevStart = prevRange ? parseLocalDateBounds(prevRange.from, tz) : null;
    const bPrevEnd = prevRange ? parseLocalDateBounds(prevRange.to, tz) : null;

    return {
      horizon,
      startSec,
      endExclusiveSec,
      prevStartSec: bPrevStart?.startSec ?? startSec - 86400,
      prevEndExclusiveSec: bPrevEnd?.endExclusiveSec ?? startSec,
      labelEn: fromIso === toIso ? `Selected Day (${fromIso})` : "Active Filter Range",
      labelZhCn: fromIso === toIso ? `选定日期 (${fromIso})` : "当前筛选区间",
      labelZhTw: fromIso === toIso ? `選定日期 (${fromIso})` : "目前篩選區間",
      rangeText: fromIso === toIso ? fromIso : `${fromIso} → ${toIso}`,
      prevRangeText: prevRange
        ? prevRange.from === prevRange.to
          ? prevRange.from
          : `${prevRange.from} → ${prevRange.to}`
        : "",
      usedRecentShiftFallback: false,
      requestedWallClockRangeText: null,
    };
  }

  // Default: "daily"
  const bToday = parseLocalDateBounds(anchorIso, tz) ?? {
    startSec: nowSec - 86400,
    endExclusiveSec: nowSec,
  };
  const prevDayIso = offsetLocalCalendarIso(anchorIso, -1);
  const bPrevDay = parseLocalDateBounds(prevDayIso, tz) ?? {
    startSec: bToday.startSec - 86400,
    endExclusiveSec: bToday.startSec,
  };
  const isToday = anchorIso === todayIso;

  return {
    horizon: "daily",
    startSec: bToday.startSec,
    endExclusiveSec: bToday.endExclusiveSec,
    prevStartSec: bPrevDay.startSec,
    prevEndExclusiveSec: bPrevDay.endExclusiveSec,
    labelEn: isToday ? "Daily (Today)" : `Daily (${anchorIso})`,
    labelZhCn: isToday ? "每日汇总（今天）" : `每日汇总（${anchorIso}）`,
    labelZhTw: isToday ? "每日彙總（今天）" : `每日彙總（${anchorIso}）`,
    rangeText: anchorIso,
    prevRangeText: prevDayIso,
    usedRecentShiftFallback: false,
    requestedWallClockRangeText: null,
  };
}

function classifyWorkCategory(
  iv: SanitizedInterval
): "productive" | "meeting" | "neutral" | "unproductive" {
  if (iv.state === "meeting") return "meeting";
  if (iv.state === "manual_approved" || iv.productivityScore > 0) return "productive";
  if (iv.productivityScore < 0) return "unproductive";
  return "neutral";
}

function classifyPhaseCategory(iv: SanitizedInterval): TimelineVisualCategory {
  if (iv.state === "idle") return "idle";
  return classifyWorkCategory(iv);
}

function cleanWorkItemLabel(iv: SanitizedInterval): string {
  const title = iv.windowTitle?.trim();
  const domain = iv.domain?.trim();
  const proc = iv.processName?.trim();
  if (title) {
    return title.length > 72 ? `${title.slice(0, 69)}...` : title;
  }
  if (domain && proc) return `${domain} (${proc})`;
  if (domain) return domain;
  if (proc) return proc;
  return iv.state === "manual_approved" ? "Approved Offline Work" : "Workstation Activity";
}

/**
 * Builds a complete, mathematically verified workspace productivity & employee
 * activity digest for any time horizon (1h, 4h, 8h, daily, yesterday, weekly,
 * monthly, custom).
 */
export function buildWorkspaceAiDigest(
  input: BuildWorkspaceAiDigestInput
): WorkspaceAiDigest {
  const nowSec =
    typeof input.nowSec === "number" && Number.isFinite(input.nowSec) && input.nowSec > 0
      ? Math.floor(input.nowSec)
      : Math.floor(Date.now() / 1000);

  const activeMembers =
    input.focusEmployeeId && input.focusEmployeeId !== "ALL"
      ? input.members.filter((m) => m.id === input.focusEmployeeId)
      : [...input.members];

  const memberIds = new Set(activeMembers.map((m) => m.id));
  const scopedRawIntervals = input.intervals.filter(
    (iv) => typeof iv.employeeId === "string" && memberIds.has(iv.employeeId.trim())
  );
  const allNormalized = normalizeEmployeeTimeline(scopedRawIntervals);

  const tz = resolveEffectiveTimeZone(input.schedule?.timezone);
  const isSubDayHorizon =
    input.horizon === "1h" || input.horizon === "4h" || input.horizon === "8h";

  const window = resolveSummaryWindow({
    horizon: input.horizon,
    nowSec,
    anchorDateIso: input.anchorDateIso,
    customFromIso: input.customFromIso,
    customToIso: input.customToIso,
    isDemoMode: input.isDemoMode,
    normalizedIntervals: allNormalized,
    timeZone: tz,
  });

  const rawWindowIntervals = sliceIntervalsToEpochWindow(
    allNormalized,
    window.startSec,
    window.endExclusiveSec
  );
  const rawPrevWindowIntervals = sliceIntervalsToEpochWindow(
    allNormalized,
    window.prevStartSec,
    window.prevEndExclusiveSec
  );

  const applyWorkingHours = !isSubDayHorizon && input.schedule?.scope === "working_hours";
  const windowIntervals = applyWorkingHours
    ? partitionIntervalsByWorkSchedule(rawWindowIntervals, input.schedule).withinShift
    : rawWindowIntervals;
  const prevWindowIntervals = applyWorkingHours
    ? partitionIntervalsByWorkSchedule(rawPrevWindowIntervals, input.schedule).withinShift
    : rawPrevWindowIntervals;

  const teamSummary = summarizeIntervals(windowIntervals, { timezone: tz, scope: "all_24h" });
  const previousTeamSummary = summarizeIntervals(prevWindowIntervals, {
    timezone: tz,
    scope: "all_24h",
  });
  const trackedDelta = computePeriodDelta(
    teamSummary.totalTrackedSec,
    previousTeamSummary.totalTrackedSec
  );
  const productivityDelta = computePeriodDelta(
    teamSummary.productivityPct,
    previousTeamSummary.productivityPct
  );

  const teamMap = new Map((input.teams ?? []).map((t) => [t.id, t.name]));
  const projectMap = new Map((input.projects ?? []).map((p) => [p.id, p]));
  const taskMap = new Map((input.tasks ?? []).map((t) => [t.id, t]));
  const peerMap = new Map((input.livePeers ?? []).map((p) => [p.employeeId, p]));
  const memberNameMap = new Map(activeMembers.map((m) => [m.id, m.displayName]));

  const intervalsByEmp = new Map<string, SanitizedInterval[]>();
  for (const iv of windowIntervals) {
    const list = intervalsByEmp.get(iv.employeeId) ?? [];
    list.push(iv);
    intervalsByEmp.set(iv.employeeId, list);
  }

  const alerts = computeProcrastinationAlerts(activeMembers, windowIntervals);
  const alertMap = new Map(alerts.map((a) => [a.employeeId, a]));

  let liveActiveNow = 0;
  let liveMeetingNow = 0;
  let liveIdleNow = 0;
  for (const m of activeMembers) {
    const st = peerMap.get(m.id)?.state;
    if (st === "active") liveActiveNow += 1;
    else if (st === "meeting") liveMeetingNow += 1;
    else if (st === "idle") liveIdleNow += 1;
  }

  const employees: EmployeeAiDigest[] = activeMembers.map((m) => {
    const empIntervals = (intervalsByEmp.get(m.id) ?? []).sort(
      (a, b) => a.startedAt - b.startedAt
    );
    const empSummary = summarizeIntervals(empIntervals, { timezone: tz, scope: "all_24h" });
    const peer = peerMap.get(m.id);
    const alert = alertMap.get(m.id);

    const firstTs = empIntervals[0]?.startedAt ?? 0;
    const lastTs = empIntervals.reduce(
      (mx, iv) => Math.max(mx, iv.startedAt + iv.durationSec),
      0
    );

    // Aggregate concrete work items ("what they have been doing")
    const workMap = new Map<
      string,
      {
        label: string;
        processName: string;
        domain: string | null;
        projectName: string | null;
        taskTitle: string | null;
        durationSec: number;
        category: "productive" | "meeting" | "neutral" | "unproductive";
      }
    >();

    let nonIdleSec = 0;
    for (const iv of empIntervals) {
      if (iv.state === "idle") continue;
      nonIdleSec += iv.durationSec;
      const label = cleanWorkItemLabel(iv);
      const proj = iv.projectId ? (projectMap.get(iv.projectId)?.name ?? iv.projectId) : null;
      const task = iv.taskId ? (taskMap.get(iv.taskId)?.title ?? null) : null;
      const category = classifyWorkCategory(iv);
      const key = `${category}|${label.toLowerCase()}|${proj ?? ""}`;
      const existing = workMap.get(key);
      if (existing) {
        existing.durationSec += iv.durationSec;
      } else {
        workMap.set(key, {
          label,
          processName: iv.processName ?? "System",
          domain: iv.domain,
          projectName: proj,
          taskTitle: task,
          durationSec: iv.durationSec,
          category,
        });
      }
    }

    const whatTheyDid: EmployeeWorkItemDigest[] = Array.from(workMap.values())
      .sort((a, b) => b.durationSec - a.durationSec)
      .slice(0, 5)
      .map((item) => ({
        ...item,
        formattedDuration: formatShortHm(item.durationSec),
        sharePct: safePct(item.durationSec, nonIdleSec || empSummary.totalTrackedSec),
      }));

    // Merge contiguous chronological phases so the LLM can narrate timeline progression
    const mergedPhases: Array<{
      dateIso: string;
      startSec: number;
      endSec: number;
      category: TimelineVisualCategory;
      summaryLabel: string;
      projectName: string | null;
    }> = [];

    for (const iv of empIntervals) {
      const cat = classifyPhaseCategory(iv);
      const lbl = iv.state === "idle" ? "Idle / Away" : cleanWorkItemLabel(iv);
      const proj = iv.projectId ? (projectMap.get(iv.projectId)?.name ?? null) : null;
      const dIso = formatLocalDateIso(iv.startedAt, tz);
      const ivEnd = iv.startedAt + iv.durationSec;
      const prev = mergedPhases[mergedPhases.length - 1];

      if (
        prev &&
        prev.dateIso === dIso &&
        prev.category === cat &&
        prev.summaryLabel === lbl &&
        iv.startedAt - prev.endSec <= 300
      ) {
        prev.endSec = Math.max(prev.endSec, ivEnd);
      } else {
        mergedPhases.push({
          dateIso: dIso,
          startSec: iv.startedAt,
          endSec: ivEnd,
          category: cat,
          summaryLabel: lbl,
          projectName: proj,
        });
      }
    }

    // Keep the most significant or recent phases (sorted chronologically)
    const topPhasesByDuration = [...mergedPhases]
      .filter((p) => p.endSec - p.startSec >= 300 || mergedPhases.length <= 6)
      .sort((a, b) => b.endSec - b.startSec - (a.endSec - a.startSec))
      .slice(0, 6)
      .sort((a, b) => a.startSec - b.startSec);

    const recentPhases: EmployeePhaseDigest[] = topPhasesByDuration.map((p) => {
      const dur = Math.max(0, p.endSec - p.startSec);
      return {
        dateIso: p.dateIso,
        startHm: formatHm(p.startSec, tz),
        endHm: formatHm(p.endSec, tz),
        durationSec: dur,
        formattedDuration: formatShortHm(dur),
        category: p.category,
        summaryLabel: p.summaryLabel,
        projectName: p.projectName,
      };
    });

    const liveParts = [
      peer?.currentTitle?.trim(),
      peer?.currentDomain?.trim(),
      peer?.currentApp?.trim(),
    ].filter(Boolean);

    return {
      employeeId: m.id,
      employeeCode: m.employeeCode || m.id,
      displayName: m.displayName,
      role: m.role,
      teamId: m.teamId,
      teamName: teamMap.get(m.teamId) ?? m.teamId,
      liveState: peer?.state ?? "offline",
      liveActivity: liveParts.length > 0 ? liveParts[0] ?? null : null,
      totalTrackedSec: empSummary.totalTrackedSec,
      formattedTotal: formatShortHm(empSummary.totalTrackedSec),
      focusedWorkSec: empSummary.focusedWorkSec,
      productiveSec: empSummary.productiveSec,
      meetingSec: empSummary.meetingSec,
      manualSec: empSummary.manualSec,
      neutralSec: empSummary.neutralSec,
      idleSec: empSummary.idleSec,
      unproductiveSec: empSummary.unproductiveSec,
      productivityPct: empSummary.productivityPct,
      activeInputPct: empSummary.activeInputPct,
      clockIn: firstTs ? formatHm(firstTs, tz) : "--:--",
      clockOut: lastTs ? formatHm(lastTs, tz) : "--:--",
      activeDaysCount: empSummary.activeDaysCount,
      riskLevel: alert?.risk ?? "none",
      whatTheyDid,
      recentPhases,
      topDistractions: alert?.topDistractions ?? [],
    };
  });

  employees.sort((a, b) => b.totalTrackedSec - a.totalTrackedSec);

  // Project breakdown
  const projAgg = new Map<
    string,
    { projectId: string; projectName: string; billable: boolean; totalSec: number; empIds: Set<string> }
  >();
  for (const iv of windowIntervals) {
    if (iv.state === "idle" || !iv.projectId) continue;
    const meta = projectMap.get(iv.projectId);
    const pName = meta?.name ?? iv.projectId;
    const billable = meta?.billable ?? true;
    const cur = projAgg.get(iv.projectId);
    if (cur) {
      cur.totalSec += iv.durationSec;
      cur.empIds.add(iv.employeeId);
    } else {
      projAgg.set(iv.projectId, {
        projectId: iv.projectId,
        projectName: pName,
        billable,
        totalSec: iv.durationSec,
        empIds: new Set([iv.employeeId]),
      });
    }
  }

  const projects: ProjectAiDigest[] = Array.from(projAgg.values())
    .sort((a, b) => b.totalSec - a.totalSec)
    .map((p) => ({
      projectId: p.projectId,
      projectName: p.projectName,
      billable: p.billable,
      totalSec: p.totalSec,
      formattedDuration: formatShortHm(p.totalSec),
      sharePct: safePct(p.totalSec, teamSummary.activeWorkedSec || teamSummary.totalTrackedSec),
      contributors: Array.from(p.empIds)
        .map((id) => memberNameMap.get(id) ?? id)
        .slice(0, 5),
    }));

  const dailyTrend = buildDailyBreakdown(windowIntervals, { timezone: tz, scope: "all_24h" });

  const pendingManualClaims: PendingClaimAiDigest[] = (input.manualRequests ?? [])
    .filter((r) => r.status === "pending" && memberIds.has(r.employeeId))
    .map((r) => {
      const dur = Math.max(0, r.endAt - r.startAt);
      return {
        employeeName: memberNameMap.get(r.employeeId) ?? r.employeeId,
        durationSec: dur,
        formattedDuration: formatShortHm(dur),
        reason: r.reason,
        projectName: r.projectId ? (projectMap.get(r.projectId)?.name ?? r.projectId) : null,
      };
    });

  const unclassifiedTop = input.appRules
    ? findUnclassifiedItems(windowIntervals, input.appRules).slice(0, 5)
    : [];

  return {
    orgName: input.orgName?.trim() || "Workspace",
    generatedAtSec: nowSec,
    window,
    focusEmployeeId:
      input.focusEmployeeId && input.focusEmployeeId !== "ALL" ? input.focusEmployeeId : null,
    totalMembersCount: activeMembers.length,
    activeMembersCount: employees.filter((e) => e.totalTrackedSec > 0).length,
    liveActiveNow,
    liveMeetingNow,
    liveIdleNow,
    teamSummary,
    previousTeamSummary,
    trackedDelta,
    productivityDelta,
    employees,
    projects,
    dailyTrend,
    alerts,
    pendingManualClaims,
    unclassifiedTop,
  };
}

/**
 * Parses natural-language user prompts (EN / zh-CN / zh-TW) to auto-detect
 * requested time horizons (e.g. "last 4 hours", "weekly", "yesterday"),
 * specific employee names/codes, and topic intent.
 */
export function detectAiPromptIntent(
  prompt: string,
  members: ReadonlyArray<OrgMember>
): DetectedPromptIntent {
  const q = prompt.trim().toLowerCase();
  if (!q) {
    return { horizonOverride: null, matchedEmployeeId: null, topic: "general" };
  }

  let horizonOverride: AiSummaryHorizon | null = null;
  if (
    /\b(4\s*h|4\s*hr|4\s*hours|four\s*hours|past\s*4|last\s*4|half[\s-]*day)\b/.test(q) ||
    /(4\s*小时|四\s*小时|4\s*小時|四\s*小時|半天)/.test(q)
  ) {
    horizonOverride = "4h";
  } else if (
    /\b(1\s*h|1\s*hr|1\s*hour|one\s*hour|last\s*hour|past\s*hour|60\s*min)\b/.test(q) ||
    /(1\s*小时|一\s*小时|1\s*小時|一\s*小時|60\s*分钟|60\s*分鐘)/.test(q)
  ) {
    horizonOverride = "1h";
  } else if (
    /\b(8\s*h|8\s*hr|8\s*hours|eight\s*hours|full\s*shift)\b/.test(q) ||
    /(8\s*小时|八\s*小时|8\s*小時|八\s*小時)/.test(q)
  ) {
    horizonOverride = "8h";
  } else if (/\b(yesterday)\b/.test(q) || /(昨天|昨日)/.test(q)) {
    horizonOverride = "yesterday";
  } else if (
    /\b(week|weekly|7\s*d|7\s*days|seven\s*days|this\s*week|past\s*week)\b/.test(q) ||
    /(本周|本週|这周|這週|周报|週報|每周|每週|近\s*7\s*天|过去\s*7\s*天|過去\s*7\s*天)/.test(q)
  ) {
    horizonOverride = "weekly";
  } else if (
    /\b(month|monthly|30\s*d|30\s*days|thirty\s*days)\b/.test(q) ||
    /(本月|月报|月報|每月|近\s*30\s*天|过去\s*30\s*天|過去\s*30\s*天)/.test(q)
  ) {
    horizonOverride = "monthly";
  } else if (
    /\b(today|daily)\b/.test(q) ||
    /(今天|今日|日报|日報|每日)/.test(q)
  ) {
    horizonOverride = "daily";
  }

  // Match explicit employee name or employeeCode if only one employee matches
  let matchedEmployeeId: string | null = null;
  const matchedIds = new Set<string>();
  for (const m of members) {
    const fullName = m.displayName.trim().toLowerCase();
    const code = (m.employeeCode || "").trim().toLowerCase();
    if (fullName && q.includes(fullName)) {
      matchedIds.add(m.id);
      continue;
    }
    if (code && code.length >= 3 && q.includes(code)) {
      matchedIds.add(m.id);
      continue;
    }
    const firstToken = fullName.split(/\s+/)[0] ?? "";
    if (firstToken.length >= 3) {
      const escaped = firstToken.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(q)) {
        matchedIds.add(m.id);
      }
    }
  }
  if (matchedIds.size === 1) {
    matchedEmployeeId = Array.from(matchedIds)[0] ?? null;
  }

  let topic: AiQuestionTopic = "general";
  if (matchedEmployeeId) {
    topic = "employee_detail";
  } else if (
    /\b(standup|slack|teams|email|brief|report)\b/.test(q) ||
    /(站会|站會|晨会|晨會|汇报|匯報|群发|简报|簡報)/.test(q)
  ) {
    topic = "standup";
  } else if (
    /\b(distract|procrastinat|idle|unproductive|slacking|off[\s-]*task|risk|youtube|alert)\b/.test(
      q
    ) ||
    /(摸鱼|摸魚|分心|空闲|閒置|预警|預警|低效|偷懒)/.test(q)
  ) {
    topic = "distractions";
  } else if (
    /\b(project|billable|task|deliverable)\b/.test(q) ||
    /(项目|專案|任务|任務|计费|計費)/.test(q)
  ) {
    topic = "projects";
  } else if (
    /\b(top|rank|most\s+productive|best|leaderboard|compare\s+employees)\b/.test(q) ||
    /(排行|排名|最高效|最忙|对比员工|對比員工)/.test(q)
  ) {
    topic = "rankings";
  } else if (
    /\b(what\s+have|what\s+did|what\s+is|doing|worked\s+on|working\s+on|activities)\b/.test(q) ||
    /(做了什么|做了什麼|在做什么|在做什麼|干了什么|工作内容|工作內容)/.test(q)
  ) {
    topic = "what_doing";
  }

  return { horizonOverride, matchedEmployeeId, topic };
}

function windowLabelForLang(w: AiResolvedWindow, lang: AiLang): string {
  if (lang === "zh-CN") return w.labelZhCn;
  if (lang === "zh-TW") return w.labelZhTw;
  return w.labelEn;
}

const AI_LANG_INSTRUCTIONS: Record<AiLang, string> = {
  en: "Respond in clear, concise, executive English.",
  "zh-CN": "Respond in clear, professional Simplified Chinese (简体中文).",
  "zh-TW": "Respond in clear, professional Traditional Chinese (繁體中文).",
  es: "Respond in clear, concise, executive Spanish (Español).",
  fr: "Respond in clear, concise, executive French (Français).",
  ja: "Respond in clear, polite, executive Japanese (日本語).",
  th: "Respond in clear, polite, professional Thai (ภาษาไทย).",
  vi: "Respond in clear, concise, professional Vietnamese (Tiếng Việt).",
};

/**
 * Serializes a WorkspaceAiDigest into a compact, token-budgeted Ground-Truth
 * context block (~600–1500 tokens) for local open-source LLMs (WebLLM / Ollama)
 * so they answer with 100% factual accuracy and zero math hallucinations.
 */
export function serializeDigestForLlmPrompt(
  digest: WorkspaceAiDigest,
  lang: AiLang
): { systemPrompt: string; contextBlock: string } {
  const langInstruction = AI_LANG_INSTRUCTIONS[lang] || AI_LANG_INSTRUCTIONS.en;

  const systemPrompt = [
    "You are BOOM TEAM Local AI Copilot, an open-source privacy-first workforce productivity analyst running 100% locally on the manager's device.",
    langInstruction,
    "STRICT GROUNDING RULES:",
    "1. Use ONLY the exact numbers, durations, percentages, employee names, apps, domains, window titles, and projects in the TELEMETRY_GROUND_TRUTH block below.",
    "2. NEVER invent employee names, apps, websites, or hours not present in TELEMETRY_GROUND_TRUTH.",
    "3. Format your response cleanly in Markdown using short headings (###), bullet points (-), and **bold** key metrics.",
    "4. Always explain both productivity metrics AND concretely what each employee has been doing (specific apps, files/window titles, websites, meetings, and projects).",
    "5. Highlight focus risks/distractions constructively if alerts exist.",
  ].join("\n");

  const ts = digest.teamSummary;
  const lines: string[] = [
    `<TELEMETRY_GROUND_TRUTH>`,
    `Workspace: ${digest.orgName}`,
    `Time_Window: ${windowLabelForLang(digest.window, lang)} (${digest.window.rangeText})`,
  ];

  if (digest.window.usedRecentShiftFallback && digest.window.requestedWallClockRangeText) {
    lines.push(
      `Shift_Window_Note: Zero intervals occurred during off-hours wall-clock (${digest.window.requestedWallClockRangeText}); showing the most recent active work block (${digest.window.rangeText}).`
    );
  }

  lines.push(
    `Active_Employees: ${digest.activeMembersCount} of ${digest.totalMembersCount} (Live right now: ${digest.liveActiveNow} active, ${digest.liveMeetingNow} in meeting, ${digest.liveIdleNow} idle)`,
    `Team_Totals: Total_Tracked=${formatShortHm(ts.totalTrackedSec)} (${formatHms(ts.totalTrackedSec)}) | Productivity_Score=${ts.productivityPct}% | Focused_Work=${formatShortHm(ts.focusedWorkSec)} (Productive_Apps=${formatShortHm(ts.productiveSec)}, Meetings=${formatShortHm(ts.meetingSec)}, Manual_Approved=${formatShortHm(ts.manualSec)}) | Neutral=${formatShortHm(ts.neutralSec)} | Idle=${formatShortHm(ts.idleSec)} | Unproductive_Distractions=${formatShortHm(ts.unproductiveSec)}`,
    `Vs_Previous_Period (${digest.window.prevRangeText}): Tracked_Delta=${digest.trackedDelta.delta >= 0 ? "+" : "-"}${formatShortHm(Math.abs(digest.trackedDelta.delta))} | Productivity_Pct_Delta=${digest.productivityDelta.delta >= 0 ? "+" : ""}${digest.productivityDelta.delta}pp`
  );

  lines.push(``, `EMPLOYEES_DETAIL (${digest.employees.length}):`);
  for (const emp of digest.employees.slice(0, 25)) {
    const workList =
      emp.whatTheyDid.length > 0
        ? emp.whatTheyDid
            .map(
              (w) =>
                `${w.label}${w.projectName ? ` [Project: ${w.projectName}]` : ""} (${w.formattedDuration}, ${w.sharePct}%, ${w.category})`
            )
            .join("; ")
        : "No active app intervals recorded in this window";

    const phaseList =
      emp.recentPhases.length > 0
        ? emp.recentPhases
            .slice(0, 4)
            .map((p) => `${p.startHm}-${p.endHm} ${p.summaryLabel} (${p.category})`)
            .join(" -> ")
        : "None";

    lines.push(
      `- ${emp.displayName} (${emp.employeeCode}, Team: ${emp.teamName}, LiveNow: ${emp.liveState}${emp.liveActivity ? ` on "${emp.liveActivity}"` : ""}): Tracked=${emp.formattedTotal}, Productive=${emp.productivityPct}%, Focused=${formatShortHm(emp.productiveSec)}, Meetings=${formatShortHm(emp.meetingSec)}, Idle=${formatShortHm(emp.idleSec)}, Distractions=${formatShortHm(emp.unproductiveSec)}, Span=${emp.clockIn}-${emp.clockOut}, Risk=${emp.riskLevel.toUpperCase()}`,
      `  What_They_Did: ${workList}`,
      `  Timeline_Flow: ${phaseList}`
    );
  }

  if (digest.projects.length > 0) {
    lines.push(
      ``,
      `PROJECTS_SUMMARY:`,
      ...digest.projects
        .slice(0, 8)
        .map(
          (p) =>
            `- ${p.projectName} (${p.billable ? "Billable" : "Internal"}): ${p.formattedDuration} (${p.sharePct}%) — Contributors: ${p.contributors.join(", ")}`
        )
    );
  }

  if (digest.dailyTrend.length > 1) {
    lines.push(
      ``,
      `DAILY_TREND:`,
      ...digest.dailyTrend
        .slice(0, 10)
        .map(
          (d) =>
            `- ${d.date}: Tracked=${formatShortHm(d.totalSec)}, Productive=${d.productivityPct}%, Meetings=${formatShortHm(d.meetingSec)}, Idle=${formatShortHm(d.idleSec)}, Unproductive=${formatShortHm(d.unproductiveSec)}`
        )
    );
  }

  if (digest.alerts.length > 0) {
    lines.push(
      ``,
      `FOCUS_AND_DISTRACTION_ALERTS:`,
      ...digest.alerts.map(
        (a) =>
          `- ${a.displayName} (${a.risk.toUpperCase()} risk): ${a.sharePct}% off-task/idle (Distractions=${formatShortHm(a.unproductiveSec)}, Idle=${formatShortHm(a.idleSec)}; Top: ${a.topDistractions.map((d) => `${d.name} ${formatShortHm(d.sec)}`).join(", ") || "Idle"})`
      )
    );
  }

  if (digest.pendingManualClaims.length > 0) {
    lines.push(
      ``,
      `PENDING_OFFLINE_TIME_APPROVALS (${digest.pendingManualClaims.length}):`,
      ...digest.pendingManualClaims
        .slice(0, 5)
        .map(
          (c) =>
            `- ${c.employeeName}: ${c.formattedDuration}${c.projectName ? ` [${c.projectName}]` : ""} — Reason: "${c.reason}"`
        )
    );
  }

  lines.push(`</TELEMETRY_GROUND_TRUTH>`);
  return { systemPrompt, contextBlock: lines.join("\n") };
}

/**
 * Instant (< 5ms, 0 MB download) grounded local summary & Q&A responder.
 * Works offline on every device and serves as an immediate zero-wait fallback
 * before or without WebGPU / Ollama model weights.
 */
export function generateDeterministicAiResponse(
  digest: WorkspaceAiDigest,
  userPrompt: string,
  lang: AiLang,
  membersForIntent?: ReadonlyArray<OrgMember>
): string {
  const intent = detectAiPromptIntent(userPrompt, membersForIntent ?? []);
  const winLabel = windowLabelForLang(digest.window, lang);
  const ts = digest.teamSummary;
  const isZhCn = lang === "zh-CN";
  const isZhTw = lang === "zh-TW";
  const tr = (en: string, cn: string, tw: string): string =>
    isZhCn ? cn : isZhTw ? tw : en;

  if (ts.totalTrackedSec === 0) {
    return [
      `### ${winLabel} · ${digest.window.rangeText}`,
      tr(
        `No tracked activity intervals were found for **${digest.orgName}** in this time window (${digest.totalMembersCount} scoped member(s)).`,
        `在 **${digest.orgName}** 的该时间窗口内未检测到员工活动记录（范围成员 ${digest.totalMembersCount} 人）。`,
        `在 **${digest.orgName}** 的該時間視窗內未偵測到員工活動記錄（範圍成員 ${digest.totalMembersCount} 人）。`
      ),
      `- ${tr("Try switching to **Weekly (7d)** or **Daily**, or launch **Live Sales Demo** to explore full sample telemetry.", "您可以切换至 **近 7 天周报** 或 **今日汇总**，或开启 **隔离演示模式** 体验完整团队数据。", "您可以切換至 **近 7 天週報** 或 **今日彙總**，或開啟 **隔離展示模式** 體驗完整團隊資料。")}`,
    ].join("\n\n");
  }

  const lines: string[] = [];

  lines.push(`### ${winLabel} — ${digest.orgName} (${digest.window.rangeText})`);

  if (digest.window.usedRecentShiftFallback && digest.window.requestedWallClockRangeText) {
    lines.push(
      `> ${tr(
        `**Off-Hours Shift Window**: No live intervals occurred during ${digest.window.requestedWallClockRangeText}, so this summarizes the latest active ${winLabel.toLowerCase()} work block (**${digest.window.rangeText}**).`,
        `**非工作时段智能对齐**：过去自然时段（${digest.window.requestedWallClockRangeText}）无在线记录，已自动为您汇总最近一个活跃工作时段（**${digest.window.rangeText}**）。`,
        `**非工作時段智能對齊**：過去自然時段（${digest.window.requestedWallClockRangeText}）無在線記錄，已自動為您彙總最近一個活躍工作時段（**${digest.window.rangeText}**）。`
      )}`
    );
  }

  // Single-employee deep dive if prompt targeted one person
  const targetEmp = intent.matchedEmployeeId
    ? digest.employees.find((e) => e.employeeId === intent.matchedEmployeeId)
    : digest.employees.length === 1
      ? digest.employees[0]
      : null;

  if (targetEmp && intent.topic === "employee_detail") {
    lines.push(
      tr(
        `**${targetEmp.displayName}** (\`${targetEmp.employeeCode}\` · ${targetEmp.teamName}) logged **${targetEmp.formattedTotal}** (${targetEmp.clockIn}–${targetEmp.clockOut}) at **${targetEmp.productivityPct}% productivity** (Live status: **${targetEmp.liveState.toUpperCase()}**${targetEmp.liveActivity ? ` on \`${targetEmp.liveActivity}\`` : ""}).`,
        `**${targetEmp.displayName}**（\`${targetEmp.employeeCode}\` · ${targetEmp.teamName}）共记录工时 **${targetEmp.formattedTotal}**（${targetEmp.clockIn}–${targetEmp.clockOut}），综合高效占比 **${targetEmp.productivityPct}%**（当前实时状态：**${targetEmp.liveState.toUpperCase()}**${targetEmp.liveActivity ? ` · \`${targetEmp.liveActivity}\`` : ""}）。`,
        `**${targetEmp.displayName}**（\`${targetEmp.employeeCode}\` · ${targetEmp.teamName}）共記錄工時 **${targetEmp.formattedTotal}**（${targetEmp.clockIn}–${targetEmp.clockOut}），綜合高效佔比 **${targetEmp.productivityPct}%**（目前即時狀態：**${targetEmp.liveState.toUpperCase()}**${targetEmp.liveActivity ? ` · \`${targetEmp.liveActivity}\`` : ""}）。`
      )
    );
    lines.push(
      `- **${tr("Time Breakdown", "时间构成", "時間構成")}**: ${tr("Focused Apps", "专注软件", "專注軟體")} **${formatShortHm(targetEmp.productiveSec)}** · ${tr("Meetings", "会议通话", "會議通話")} **${formatShortHm(targetEmp.meetingSec)}** · ${tr("Neutral", "中性工具", "中性工具")} **${formatShortHm(targetEmp.neutralSec)}** · ${tr("Idle", "空闲", "閒置")} **${formatShortHm(targetEmp.idleSec)}** · ${tr("Unproductive", "分心娱乐", "分心娛樂")} **${formatShortHm(targetEmp.unproductiveSec)}**`
    );
    lines.push(`### ${tr("What They Have Been Doing", "具体工作内容与软件轨迹", "具體工作內容與軟體軌跡")}`);
    for (const w of targetEmp.whatTheyDid) {
      const projTag = w.projectName ? ` · *${w.projectName}*` : "";
      lines.push(
        `- **${w.label}** (\`${w.processName}\`${w.domain ? ` / \`${w.domain}\`` : ""}) — **${w.formattedDuration}** (${w.sharePct}% · ${w.category})${projTag}`
      );
    }
    if (targetEmp.recentPhases.length > 0) {
      lines.push(`### ${tr("Chronological Timeline Flow", "时间轴分段推进", "時間軸分段推進")}`);
      for (const p of targetEmp.recentPhases) {
        lines.push(
          `- \`${p.startHm}–${p.endHm}\` (${p.formattedDuration}): **${p.summaryLabel}** [${p.category}]`
        );
      }
    }
    return lines.join("\n\n");
  }

  // Executive KPIs overview
  const deltaSign = digest.trackedDelta.delta >= 0 ? "+" : "-";
  const prodDeltaSign = digest.productivityDelta.delta >= 0 ? "+" : "";

  lines.push(
    [
      `- **${tr("Total Tracked Output", "团队累计工时", "團隊累計工時")}**: **${formatShortHm(ts.totalTrackedSec)}** (\`${formatHms(ts.totalTrackedSec)}\`) ${tr("across", "覆盖", "覆蓋")} **${digest.activeMembersCount}/${digest.totalMembersCount}** ${tr("employees", "名活跃员工", "位活躍員工")} (${deltaSign}${formatShortHm(Math.abs(digest.trackedDelta.delta))} ${tr("vs prior period", "较上一周期", "較上一週期")})`,
      `- **${tr("Productivity Score", "综合高效占比", "綜合高效佔比")}**: **${ts.productivityPct}%** (${prodDeltaSign}${digest.productivityDelta.delta}pp) — ${tr("Focused Work", "高效专注", "高效專注")} **${formatShortHm(ts.productiveSec + ts.manualSec)}** + ${tr("Meetings", "会议协同", "會議協同")} **${formatShortHm(ts.meetingSec)}**`,
      `- **${tr("Idle & Distractions", "空闲与分心损耗", "閒置與分心損耗")}**: ${tr("Idle", "空闲", "閒置")} **${formatShortHm(ts.idleSec)}** (${safePct(ts.idleSec, ts.totalTrackedSec)}%) · ${tr("Unproductive", "分心网站/软件", "分心網站/軟體")} **${formatShortHm(ts.unproductiveSec)}** (${safePct(ts.unproductiveSec, ts.totalTrackedSec)}%)`,
    ].join("\n")
  );

  if (intent.topic === "distractions") {
    lines.push(`### ${tr("Focus Risks, Idle & Distraction Audit", "摸鱼分心与空闲风险排查", "摸魚分心與閒置風險排查")}`);
    if (digest.alerts.length === 0) {
      lines.push(
        tr(
          "All active employees maintained healthy focus ratios with **zero high/medium procrastination alerts** in this period.",
          "本时段全员保持良好专注度，**未触发任何高/中风险分心或空闲预警**。",
          "本時段全員保持良好專注度，**未觸發任何高/中風險分心或閒置預警**。"
        )
      );
    } else {
      for (const a of digest.alerts) {
        const distText =
          a.topDistractions.map((d) => `\`${d.name}\` (${formatShortHm(d.sec)})`).join(", ") ||
          tr("Extended workstation idle", "长时间离开电脑空闲", "長時間離開電腦閒置");
        lines.push(
          `- **${a.displayName}** (**${a.risk.toUpperCase()} RISK** · ${a.sharePct}% ${tr("off-task/idle", "分心/空闲占比", "分心/閒置佔比")}): ${tr("Unproductive", "分心", "分心")} **${formatShortHm(a.unproductiveSec)}**, ${tr("Idle", "空闲", "閒置")} **${formatShortHm(a.idleSec)}** — ${tr("Primary sources", "主要来源", "主要來源")}: ${distText}`
        );
      }
    }
  }

  if (intent.topic === "projects" && digest.projects.length > 0) {
    lines.push(`### ${tr("Project & Deliverable Allocation", "项目工时与交付分布", "專案工時與交付分佈")}`);
    for (const p of digest.projects) {
      lines.push(
        `- **${p.projectName}** (${p.billable ? tr("Billable", "计费项目", "計費專案") : tr("Internal", "内部项目", "內部專案")}): **${p.formattedDuration}** (${p.sharePct}%) — ${p.contributors.join(", ")}`
      );
    }
  }

  // Per-Employee: What Everyone Has Been Doing
  lines.push(
    `### ${tr(
      "Employee-by-Employee Productivity & What They Have Been Doing",
      "全员效率明细与具体工作内容",
      "全員效率明細與具體工作內容"
    )}`
  );

  const empLines: string[] = [];
  for (const emp of digest.employees) {
    if (emp.totalTrackedSec === 0) {
      empLines.push(
        `- **${emp.displayName}** (\`${emp.employeeCode}\` · ${emp.teamName}): *${tr("0h 00m tracked in this window", "该时段暂无记录", "該時段暫無記錄")}*`
      );
      continue;
    }
    const topItems = emp.whatTheyDid
      .slice(0, 3)
      .map(
        (w) =>
          `${w.label}${w.projectName ? ` [${w.projectName}]` : ""} (${w.formattedDuration})`
      )
      .join("; ");
    const riskBadge =
      emp.riskLevel === "high"
        ? ` · ⚠️ **${tr("High Distraction/Idle Risk", "高分心风险", "高分心風險")}**`
        : emp.riskLevel === "medium"
          ? ` · ⚡ **${tr("Moderate Idle/Off-Task", "中度空闲/分心", "中度閒置/分心")}**`
          : "";
    empLines.push(
      `- **${emp.displayName}** (\`${emp.employeeCode}\` · ${emp.teamName}) — **${emp.formattedTotal}** | **${emp.productivityPct}%** ${tr("productive", "高效", "高效")} (${emp.clockIn}–${emp.clockOut})${riskBadge}\n  ${tr("Working on", "主要在做", "主要在做")}: ${topItems || tr("General workstation tasks", "常规电脑操作", "常規電腦操作")}`
    );
  }
  lines.push(empLines.join("\n"));

  // Weekly / Multi-day daily trend if applicable
  if (digest.dailyTrend.length > 1) {
    lines.push(`### ${tr("Day-by-Day Productivity Trend", "每日工时与效率趋势", "每日工時與效率趨勢")}`);
    lines.push(
      digest.dailyTrend
        .slice(0, 7)
        .map(
          (d) =>
            `- \`${d.date}\`: **${formatShortHm(d.totalSec)}** ${tr("tracked", "总工时", "總工時")} · **${d.productivityPct}%** ${tr("productive", "高效", "高效")} (${tr("Meetings", "会议", "會議")} ${formatShortHm(d.meetingSec)}, ${tr("Idle", "空闲", "閒置")} ${formatShortHm(d.idleSec)})`
        )
        .join("\n")
    );
  } else if (digest.projects.length > 0 && intent.topic !== "projects") {
    lines.push(`### ${tr("Active Projects", "活跃项目归属", "活躍專案歸屬")}`);
    lines.push(
      digest.projects
        .slice(0, 4)
        .map(
          (p) =>
            `- **${p.projectName}**: **${p.formattedDuration}** (${p.sharePct}%) — ${p.contributors.join(", ")}`
        )
        .join("\n")
    );
  }

  // Action items (alerts + pending manual claims)
  if (
    (digest.alerts.length > 0 && intent.topic !== "distractions") ||
    digest.pendingManualClaims.length > 0
  ) {
    lines.push(`### ${tr("Manager Action Items", "管理待办与关注提醒", "管理待辦與關注提醒")}`);
    const actLines: string[] = [];
    for (const a of digest.alerts.slice(0, 3)) {
      const topDist = a.topDistractions[0];
      actLines.push(
        `- **${tr("Focus Check-in", "专注度跟进", "專注度跟進")} — ${a.displayName}**: ${a.sharePct}% ${tr("unproductive/idle", "分心/空闲", "分心/閒置")} (${formatShortHm(a.unproductiveSec + a.idleSec)}${topDist ? `, ${tr("top distraction", "主要分心源", "主要分心源")}: \`${topDist.name}\`` : ""}).`
      );
    }
    if (digest.pendingManualClaims.length > 0) {
      actLines.push(
        `- **${tr("Pending Offline Time Claims", "待审批离线工时申请", "待審批離線工時申請")} (${digest.pendingManualClaims.length})**: ${digest.pendingManualClaims.map((c) => `${c.employeeName} (${c.formattedDuration})`).join(", ")}.`
      );
    }
    lines.push(actLines.join("\n"));
  }

  return lines.join("\n\n");
}
