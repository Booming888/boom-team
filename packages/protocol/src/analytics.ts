import {
  ActivityInterval,
  AppRule,
  IntervalState,
  OrgMember,
  ProductivityScore,
} from "./models.js";

/**
 * Permissive legacy/raw interval input shape so historical or partial rows
 * from older desktop agents never throw or poison aggregate totals with NaN.
 */
export interface RawIntervalLike {
  employeeId?: string | null;
  startedAt?: number | null;
  durationSec?: number | null;
  state?: string | null;
  processName?: string | null;
  domain?: string | null;
  productivityScore?: number | null;
  projectId?: string | null;
  taskId?: string | null;
  windowTitle?: string | null;
  fullUrl?: string | null;
  idleSec?: number | null;
}

export interface SanitizedInterval extends ActivityInterval {
  idleSec: number;
}

export interface IntervalSummary {
  totalTrackedSec: number;
  activeWorkedSec: number;
  focusedWorkSec: number;
  productiveSec: number;
  meetingSec: number;
  manualSec: number;
  neutralSec: number;
  idleSec: number;
  unproductiveSec: number;
  productivityPct: number;
  activeInputPct: number;
  maxIdleSecObserved: number;
  shiftSpanSec: number;
  offlineGapSec: number;
  activeDaysCount: number;
}

export interface DailyBreakdownRow {
  date: string;
  firstTs: number;
  lastTs: number;
  totalSec: number;
  shiftSpanSec: number;
  offlineGapSec: number;
  productiveSec: number;
  meetingSec: number;
  manualSec: number;
  neutralSec: number;
  idleSec: number;
  unproductiveSec: number;
  productivityPct: number;
}

export interface TimesheetRow {
  employeeId: string;
  employeeCode: string;
  displayName: string;
  teamId: string;
  clockIn: string;
  clockOut: string;
  totalSec: number;
  activeWorkedSec: number;
  productiveSec: number;
  meetingSec: number;
  idleSec: number;
  manualSec: number;
  neutralSec: number;
  unproductiveSec: number;
  spanSec: number;
  offlineGapSec: number;
  productivityPct: number;
}

export interface UnclassifiedItem {
  identifier: string;
  kind: "domain" | "app";
  totalSec: number;
  intervalCount: number;
}

export interface ProcrastinationAlert {
  employeeId: string;
  displayName: string;
  teamId: string;
  risk: "high" | "medium";
  unproductiveSec: number;
  idleSec: number;
  totalSec: number;
  sharePct: number;
  topDistractions: Array<{ name: string; sec: number }>;
}

export interface PeriodDelta {
  delta: number;
  pctChange: number | null;
  direction: "up" | "down" | "flat";
}

export interface SubscriptionPricing {
  seatCount: number;
  cycle: "monthly" | "annual";
  unitPriceMonthly: number;
  monthlyTotal: number;
  annualBilledTotal: number;
  annualSavingsVsMonthly: number;
  savingsPct: number;
}

const STATE_PRIORITY: Record<IntervalState, number> = {
  manual_approved: 4,
  meeting: 3,
  active: 2,
  idle: 1,
};

function normalizeState(raw: string | null | undefined): IntervalState {
  if (raw === "meeting" || raw === "idle" || raw === "manual_approved" || raw === "active") {
    return raw;
  }
  return "active";
}

function normalizeScore(raw: number | null | undefined): ProductivityScore {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  if (raw > 0) return 1;
  if (raw < 0) return -1;
  return 0;
}

export function sanitizeInterval(raw: RawIntervalLike | null | undefined): SanitizedInterval | null {
  if (!raw || typeof raw.employeeId !== "string" || !raw.employeeId.trim()) return null;
  if (typeof raw.startedAt !== "number" || !Number.isFinite(raw.startedAt) || raw.startedAt <= 0) {
    return null;
  }
  if (typeof raw.durationSec !== "number" || !Number.isFinite(raw.durationSec) || raw.durationSec <= 0) {
    return null;
  }
  const startedAt = Math.floor(raw.startedAt);
  const durationSec = Math.min(86400, Math.max(1, Math.floor(raw.durationSec)));
  const state = normalizeState(raw.state);
  const idleSec =
    typeof raw.idleSec === "number" && Number.isFinite(raw.idleSec) && raw.idleSec >= 0
      ? Math.min(86400, Math.floor(raw.idleSec))
      : state === "idle"
        ? durationSec
        : 0;

  return {
    employeeId: raw.employeeId.trim(),
    startedAt,
    durationSec,
    state,
    processName: typeof raw.processName === "string" && raw.processName.trim() ? raw.processName.trim() : null,
    domain: typeof raw.domain === "string" && raw.domain.trim() ? raw.domain.trim() : null,
    productivityScore: normalizeScore(raw.productivityScore),
    projectId: typeof raw.projectId === "string" && raw.projectId.trim() ? raw.projectId.trim() : null,
    taskId: typeof raw.taskId === "string" && raw.taskId.trim() ? raw.taskId.trim() : null,
    windowTitle: typeof raw.windowTitle === "string" && raw.windowTitle.trim() ? raw.windowTitle.trim() : null,
    fullUrl: typeof raw.fullUrl === "string" && raw.fullUrl.trim() ? raw.fullUrl.trim() : null,
    idleSec,
  };
}

/**
 * Deduplicates and clamps overlapping intervals per employee so wall-clock time
 * is never double-counted (e.g. when manual_approved overlaps tracked buckets or
 * historical backfill overlaps live samples).
 */
export function normalizeEmployeeTimeline(
  rawIntervals: ReadonlyArray<RawIntervalLike>
): SanitizedInterval[] {
  const byEmp = new Map<string, SanitizedInterval[]>();
  for (const raw of rawIntervals) {
    const clean = sanitizeInterval(raw);
    if (!clean) continue;
    const arr = byEmp.get(clean.employeeId) ?? [];
    arr.push(clean);
    byEmp.set(clean.employeeId, arr);
  }

  const output: SanitizedInterval[] = [];

  for (const list of byEmp.values()) {
    list.sort((a, b) => {
      if (a.startedAt !== b.startedAt) return a.startedAt - b.startedAt;
      const priDiff = STATE_PRIORITY[b.state] - STATE_PRIORITY[a.state];
      if (priDiff !== 0) return priDiff;
      return b.durationSec - a.durationSec;
    });

    let watermarkEnd = 0;
    for (const iv of list) {
      const ivEnd = iv.startedAt + iv.durationSec;
      if (ivEnd <= watermarkEnd) {
        // Completely subsumed by a higher-priority or earlier interval
        continue;
      }
      if (iv.startedAt < watermarkEnd) {
        // Trim leading overlap to preserve exact non-overlapping wall-clock sums
        const trimmedStart = watermarkEnd;
        const trimmedDur = ivEnd - trimmedStart;
        if (trimmedDur > 0) {
          output.push({
            ...iv,
            startedAt: trimmedStart,
            durationSec: trimmedDur,
          });
          watermarkEnd = ivEnd;
        }
      } else {
        output.push(iv);
        watermarkEnd = ivEnd;
      }
    }
  }

  return output.sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * Formats an epoch timestamp (seconds) into local YYYY-MM-DD.
 */
export function formatLocalDateIso(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return "";
  const dt = new Date(epochSec * 1000);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

/**
 * Parses a YYYY-MM-DD string into exact DST-safe local midnight epoch bounds
 * [startSec, endExclusiveSec). Never adds fixed 86400s, avoiding 23h/25h DST drift.
 */
export function parseLocalDateBounds(
  dateIso: string
): { startSec: number; endExclusiveSec: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    start.getFullYear() !== year ||
    start.getMonth() !== month - 1 ||
    start.getDate() !== day
  ) {
    return null;
  }
  const next = new Date(year, month - 1, day + 1, 0, 0, 0, 0);
  return {
    startSec: Math.floor(start.getTime() / 1000),
    endExclusiveSec: Math.floor(next.getTime() / 1000),
  };
}

export function isInSelectedDate(epochSec: number, dateIso: string): boolean {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return false;
  if (!dateIso) return true;
  const bounds = parseLocalDateBounds(dateIso);
  if (!bounds) return true;
  return epochSec >= bounds.startSec && epochSec < bounds.endExclusiveSec;
}

export function isInDateRange(epochSec: number, fromIso: string, toIso: string): boolean {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return false;
  if (!fromIso && !toIso) return true;
  const f = fromIso || toIso;
  const t = toIso || fromIso;
  const b1 = parseLocalDateBounds(f);
  const b2 = parseLocalDateBounds(t);
  if (!b1 || !b2) return true;
  const startSec = Math.min(b1.startSec, b2.startSec);
  const endExclusive = Math.max(b1.endExclusiveSec, b2.endExclusiveSec);
  return epochSec >= startSec && epochSec < endExclusive;
}

/**
 * Computes the immediately preceding equal-length local calendar range for
 * period-over-period comparisons (e.g. Today -> Yesterday; 7d -> Prior 7d).
 */
export function getPreviousDateRange(
  fromIso: string,
  toIso: string
): { from: string; to: string; daySpan: number } | null {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec((fromIso || toIso).trim());
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec((toIso || fromIso).trim());
  if (!m1 || !m2) return null;
  const d1 = new Date(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]), 12, 0, 0, 0);
  const d2 = new Date(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]), 12, 0, 0, 0);
  const start = d1 <= d2 ? d1 : d2;
  const end = d1 <= d2 ? d2 : d1;
  const daySpan = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
  const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 12, 0, 0, 0);
  const prevStart = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() - daySpan,
    12,
    0,
    0,
    0
  );
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  return { from: fmt(prevStart), to: fmt(prevEnd), daySpan };
}

export function formatHms(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return "00:00:00";
  const s = Math.floor(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, "0")).join(":");
}

export function formatHm(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return "--:--";
  const d = new Date(epochSec * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function safePct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const pct = Math.round((numerator / denominator) * 100);
  return Math.min(100, Math.max(0, pct));
}

export function computePeriodDelta(current: number, previous: number): PeriodDelta {
  const cur = Number.isFinite(current) ? current : 0;
  const prev = Number.isFinite(previous) ? previous : 0;
  const delta = cur - prev;
  const direction: PeriodDelta["direction"] = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const pctChange = prev > 0 ? Math.round((delta / prev) * 100) : null;
  return { delta, pctChange, direction };
}

/**
 * Single authoritative KPI aggregator used across Dashboard, Employee Profile,
 * Timesheets, TeamComparisonChart, and CSV/JSON exports.
 */
export function summarizeIntervals(
  rawIntervals: ReadonlyArray<RawIntervalLike>
): IntervalSummary {
  const normalized = normalizeEmployeeTimeline(rawIntervals);

  let productiveSec = 0;
  let meetingSec = 0;
  let manualSec = 0;
  let neutralSec = 0;
  let idleSec = 0;
  let unproductiveSec = 0;
  let activeMouseSec = 0;
  let maxIdleSecObserved = 0;

  // Per-(employee, local-day) shift spans
  const empDaySpans = new Map<string, { first: number; last: number }>();
  const uniqueDays = new Set<string>();

  for (const iv of normalized) {
    if (iv.idleSec > maxIdleSecObserved) maxIdleSecObserved = iv.idleSec;

    if (iv.state === "idle") {
      idleSec += iv.durationSec;
    } else {
      if (iv.idleSec < 60 || iv.state === "meeting" || iv.state === "manual_approved") {
        activeMouseSec += iv.durationSec;
      }
      if (iv.state === "meeting") {
        meetingSec += iv.durationSec;
      } else if (iv.state === "manual_approved") {
        manualSec += iv.durationSec;
      } else if (iv.productivityScore > 0) {
        productiveSec += iv.durationSec;
      } else if (iv.productivityScore < 0) {
        unproductiveSec += iv.durationSec;
      } else {
        neutralSec += iv.durationSec;
      }
    }

    const dayKey = formatLocalDateIso(iv.startedAt);
    uniqueDays.add(dayKey);
    const empDayKey = `${iv.employeeId}|${dayKey}`;
    const endTs = iv.startedAt + iv.durationSec;
    const cur = empDaySpans.get(empDayKey);
    if (!cur) {
      empDaySpans.set(empDayKey, { first: iv.startedAt, last: endTs });
    } else {
      cur.first = Math.min(cur.first, iv.startedAt);
      cur.last = Math.max(cur.last, endTs);
    }
  }

  const totalTrackedSec =
    productiveSec + meetingSec + manualSec + neutralSec + idleSec + unproductiveSec;
  const activeWorkedSec = totalTrackedSec - idleSec;
  const focusedWorkSec = productiveSec + meetingSec + manualSec;

  let shiftSpanSec = 0;
  for (const span of empDaySpans.values()) {
    shiftSpanSec += Math.max(0, span.last - span.first);
  }
  // Guarantee shiftSpanSec >= totalTrackedSec even if an interval spans midnight
  shiftSpanSec = Math.max(shiftSpanSec, totalTrackedSec);
  const offlineGapSec = Math.max(0, shiftSpanSec - totalTrackedSec);

  return {
    totalTrackedSec,
    activeWorkedSec,
    focusedWorkSec,
    productiveSec,
    meetingSec,
    manualSec,
    neutralSec,
    idleSec,
    unproductiveSec,
    productivityPct: safePct(focusedWorkSec, totalTrackedSec),
    activeInputPct: safePct(activeMouseSec, totalTrackedSec),
    maxIdleSecObserved,
    shiftSpanSec,
    offlineGapSec,
    activeDaysCount: uniqueDays.size,
  };
}

export function buildDailyBreakdown(
  rawIntervals: ReadonlyArray<RawIntervalLike>
): DailyBreakdownRow[] {
  const normalized = normalizeEmployeeTimeline(rawIntervals);
  const byDay = new Map<string, SanitizedInterval[]>();
  for (const iv of normalized) {
    const day = formatLocalDateIso(iv.startedAt);
    const arr = byDay.get(day) ?? [];
    arr.push(iv);
    byDay.set(day, arr);
  }

  const rows: DailyBreakdownRow[] = [];
  for (const [date, list] of byDay.entries()) {
    const summary = summarizeIntervals(list);
    const firstTs = list[0]?.startedAt ?? 0;
    const lastTs = list.reduce((mx, iv) => Math.max(mx, iv.startedAt + iv.durationSec), 0);
    rows.push({
      date,
      firstTs,
      lastTs,
      totalSec: summary.totalTrackedSec,
      shiftSpanSec: summary.shiftSpanSec,
      offlineGapSec: summary.offlineGapSec,
      productiveSec: summary.productiveSec,
      meetingSec: summary.meetingSec,
      manualSec: summary.manualSec,
      neutralSec: summary.neutralSec,
      idleSec: summary.idleSec,
      unproductiveSec: summary.unproductiveSec,
      productivityPct: summary.productivityPct,
    });
  }

  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function buildTimesheetRows(
  members: ReadonlyArray<OrgMember>,
  intervals: ReadonlyArray<RawIntervalLike>
): TimesheetRow[] {
  const normalized = normalizeEmployeeTimeline(intervals);
  const byEmp = new Map<string, SanitizedInterval[]>();
  for (const iv of normalized) {
    const arr = byEmp.get(iv.employeeId) ?? [];
    arr.push(iv);
    byEmp.set(iv.employeeId, arr);
  }

  return members.map((m) => {
    const list = byEmp.get(m.id) ?? [];
    const s = summarizeIntervals(list);
    const firstTs = list[0]?.startedAt ?? 0;
    const lastTs = list.reduce((mx, iv) => Math.max(mx, iv.startedAt + iv.durationSec), 0);

    return {
      employeeId: m.id,
      employeeCode: m.employeeCode || m.id,
      displayName: m.displayName,
      teamId: m.teamId,
      clockIn: firstTs ? formatHm(firstTs) : "--:--",
      clockOut: lastTs ? formatHm(lastTs) : "--:--",
      totalSec: s.totalTrackedSec,
      activeWorkedSec: s.activeWorkedSec,
      productiveSec: s.productiveSec,
      meetingSec: s.meetingSec,
      idleSec: s.idleSec,
      manualSec: s.manualSec,
      neutralSec: s.neutralSec,
      unproductiveSec: s.unproductiveSec,
      spanSec: s.shiftSpanSec,
      offlineGapSec: s.offlineGapSec,
      productivityPct: s.productivityPct,
    };
  });
}

export function escapeCsvCell(val: string | number | null | undefined): string {
  const raw = val == null ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportTimesheetCsv(rows: ReadonlyArray<TimesheetRow>, dateLabel: string): string {
  const header = [
    "Employee ID",
    "Employee",
    "Team",
    "Date",
    "Clock In",
    "Clock Out",
    "Shift Span",
    "Total Tracked",
    "Active Worked",
    "Productive",
    "Meeting",
    "Idle",
    "Unproductive",
    "Manual Approved",
    "Offline Gap",
    "Productivity %",
  ].join(",");

  const lines = rows.map((r) =>
    [
      escapeCsvCell(r.employeeCode),
      escapeCsvCell(r.displayName),
      escapeCsvCell(r.teamId),
      escapeCsvCell(dateLabel),
      escapeCsvCell(r.clockIn),
      escapeCsvCell(r.clockOut),
      escapeCsvCell(formatHms(r.spanSec)),
      escapeCsvCell(formatHms(r.totalSec)),
      escapeCsvCell(formatHms(r.activeWorkedSec)),
      escapeCsvCell(formatHms(r.productiveSec)),
      escapeCsvCell(formatHms(r.meetingSec)),
      escapeCsvCell(formatHms(r.idleSec)),
      escapeCsvCell(formatHms(r.unproductiveSec)),
      escapeCsvCell(formatHms(r.manualSec)),
      escapeCsvCell(formatHms(r.offlineGapSec)),
      escapeCsvCell(`${r.productivityPct}%`),
    ].join(",")
  );

  return "\uFEFF" + [header, ...lines].join("\r\n") + "\r\n";
}

export function exportTimesheetJson(rows: ReadonlyArray<TimesheetRow>, dateLabel: string): string {
  return JSON.stringify(
    {
      schema: "boomteam-timesheets-v2",
      dateRange: dateLabel,
      exportedAt: new Date().toISOString(),
      rowCount: rows.length,
      rows: rows.map((r) => ({
        ...r,
        totalFormatted: formatHms(r.totalSec),
        activeWorkedFormatted: formatHms(r.activeWorkedSec),
        productiveFormatted: formatHms(r.productiveSec),
        meetingFormatted: formatHms(r.meetingSec),
        idleFormatted: formatHms(r.idleSec),
        unproductiveFormatted: formatHms(r.unproductiveSec),
        manualFormatted: formatHms(r.manualSec),
        spanFormatted: formatHms(r.spanSec),
        offlineGapFormatted: formatHms(r.offlineGapSec),
      })),
    },
    null,
    2
  );
}

function ruleMatchesTarget(pattern: string, target: string): boolean {
  const pat = pattern.trim().toLowerCase();
  const val = target.trim().toLowerCase();
  if (!pat || !val) return false;
  if (pat === val) return true;
  if (pat.startsWith("*.")) {
    const suffix = pat.slice(2);
    return val === suffix || val.endsWith(`.${suffix}`);
  }
  return false;
}

export function matchAppRule(
  processName: string | null | undefined,
  domain: string | null | undefined,
  rules: ReadonlyArray<AppRule>
): AppRule | null {
  if (domain) {
    for (const r of rules) {
      if (ruleMatchesTarget(r.pattern, domain)) return r;
    }
  }
  if (processName) {
    for (const r of rules) {
      if (ruleMatchesTarget(r.pattern, processName)) return r;
    }
  }
  return null;
}

export function findUnclassifiedItems(
  intervals: ReadonlyArray<RawIntervalLike>,
  rules: ReadonlyArray<AppRule>
): UnclassifiedItem[] {
  const normalized = normalizeEmployeeTimeline(intervals);
  const map = new Map<string, UnclassifiedItem>();
  for (const iv of normalized) {
    const matched = matchAppRule(iv.processName, iv.domain, rules);
    if (matched) continue;
    const id = iv.domain?.trim() || iv.processName?.trim();
    if (!id) continue;
    const kind: "domain" | "app" = iv.domain?.trim() ? "domain" : "app";
    const key = `${kind}:${id.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.totalSec += iv.durationSec;
      existing.intervalCount += 1;
    } else {
      map.set(key, {
        identifier: id,
        kind,
        totalSec: iv.durationSec,
        intervalCount: 1,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.totalSec - a.totalSec);
}

export function computeProcrastinationAlerts(
  members: ReadonlyArray<OrgMember>,
  intervals: ReadonlyArray<RawIntervalLike>
): ProcrastinationAlert[] {
  const normalized = normalizeEmployeeTimeline(intervals);
  const byEmp = new Map<string, SanitizedInterval[]>();
  for (const iv of normalized) {
    const arr = byEmp.get(iv.employeeId) ?? [];
    arr.push(iv);
    byEmp.set(iv.employeeId, arr);
  }

  const alerts: ProcrastinationAlert[] = [];
  for (const m of members) {
    const mine = byEmp.get(m.id);
    if (!mine || !mine.length) continue;
    let totalSec = 0;
    let unproductiveSec = 0;
    let idleSec = 0;
    const distMap = new Map<string, number>();

    for (const iv of mine) {
      totalSec += iv.durationSec;
      if (iv.state === "idle") {
        idleSec += iv.durationSec;
      } else if (iv.productivityScore < 0) {
        unproductiveSec += iv.durationSec;
        const label = iv.domain || iv.processName || "Distraction";
        distMap.set(label, (distMap.get(label) ?? 0) + iv.durationSec);
      }
    }

    const wasted = unproductiveSec + idleSec;
    const sharePct = safePct(wasted, totalSec);
    const isHigh =
      unproductiveSec >= 1800 ||
      wasted >= 2700 ||
      (totalSec >= 1800 && wasted / totalSec >= 0.4);
    const isMed =
      !isHigh &&
      (unproductiveSec >= 900 ||
        wasted >= 1200 ||
        (totalSec >= 1800 && wasted / totalSec >= 0.25));

    if (isHigh || isMed) {
      const topDistractions = Array.from(distMap.entries())
        .map(([name, sec]) => ({ name, sec }))
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 3);
      alerts.push({
        employeeId: m.id,
        displayName: m.displayName,
        teamId: m.teamId,
        risk: isHigh ? "high" : "medium",
        unproductiveSec,
        idleSec,
        totalSec,
        sharePct,
        topDistractions,
      });
    }
  }
  return alerts.sort((a, b) =>
    a.risk === b.risk
      ? b.unproductiveSec + b.idleSec - (a.unproductiveSec + a.idleSec)
      : a.risk === "high"
        ? -1
        : 1
  );
}

/**
 * Proper SemVer numeric comparison (e.g. 1.10.0 > 1.2.0 > 1.1.4 > 1.0.9).
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 {
  const parse = (v: string | null | undefined): [number, number, number] => {
    const clean = String(v || "")
      .trim()
      .replace(/^v/i, "")
      .split("-")[0];
    const parts = clean.split(".").map((n) => {
      const num = parseInt(n, 10);
      return Number.isFinite(num) && num >= 0 ? num : 0;
    });
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };
  const [aMaj, aMin, aPat] = parse(a);
  const [bMaj, bMin, bPat] = parse(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

export function calculateSubscriptionPricing(
  rawSeats: number,
  cycle: "monthly" | "annual"
): SubscriptionPricing {
  const seatCount = Number.isFinite(rawSeats)
    ? Math.min(10000, Math.max(1, Math.floor(rawSeats)))
    : 1;
  const unitPriceMonthly = cycle === "annual" ? 8 : 10;
  const monthlyTotal = seatCount * unitPriceMonthly;
  const annualBilledTotal = monthlyTotal * 12;
  const standardAnnual = seatCount * 10 * 12;
  const annualSavingsVsMonthly = cycle === "annual" ? standardAnnual - annualBilledTotal : 0;
  const savingsPct = cycle === "annual" ? 20 : 0;

  return {
    seatCount,
    cycle,
    unitPriceMonthly,
    monthlyTotal,
    annualBilledTotal,
    annualSavingsVsMonthly,
    savingsPct,
  };
}

export function validateManualTimeWindow(
  startAt: number,
  endAt: number
): { ok: true; durationSec: number } | { ok: false; error: string } {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt <= 0 || endAt <= 0) {
    return { ok: false, error: "Invalid start or end time." };
  }
  const durationSec = Math.floor(endAt - startAt);
  if (durationSec < 60) {
    return { ok: false, error: "End time must be at least 1 minute after start time." };
  }
  if (durationSec > 16 * 3600) {
    return { ok: false, error: "Single offline claim cannot exceed 16 hours." };
  }
  return { ok: true, durationSec };
}

export function scopedMembersForViewer(
  members: ReadonlyArray<OrgMember>,
  viewer: OrgMember | null
): OrgMember[] {
  if (!viewer) return [...members];
  if (viewer.role === "owner" || viewer.role === "admin") return [...members];
  if (viewer.role === "team_manager") {
    return members.filter((m) => m.teamId === viewer.teamId);
  }
  return members.filter((m) => m.id === viewer.id);
}

export interface GumroadCheckoutParams {
  productUrl: string;
  quantity: number;
  email?: string | null;
  workspaceId?: string | null;
}

/**
 * Generates a dynamic Gumroad checkout URL with seat quantity, owner email,
 * and workspace_id injected for automated webhook attribution.
 */
export function buildGumroadCheckoutUrl(params: GumroadCheckoutParams): string {
  const rawBase = (params.productUrl || "https://gumroad.com").trim();
  const withProto = /^https?:\/\//i.test(rawBase) ? rawBase : `https://${rawBase}`;
  const qty = Number.isFinite(params.quantity)
    ? Math.min(10000, Math.max(1, Math.floor(params.quantity)))
    : 1;
  try {
    const u = new URL(withProto);
    u.searchParams.set("wanted", "true");
    u.searchParams.set("quantity", String(qty));
    if (params.email && params.email.trim()) {
      u.searchParams.set("email", params.email.trim());
    }
    if (params.workspaceId && params.workspaceId.trim()) {
      u.searchParams.set("workspace_id", params.workspaceId.trim());
    }
    return u.toString();
  } catch {
    const sep = withProto.includes("?") ? "&" : "?";
    const qs = new URLSearchParams({ wanted: "true", quantity: String(qty) });
    if (params.email?.trim()) qs.set("email", params.email.trim());
    if (params.workspaceId?.trim()) qs.set("workspace_id", params.workspaceId.trim());
    return `${withProto}${sep}${qs.toString()}`;
  }
}

export function formatShortHm(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return "0h 00m";
  const minsTotal = Math.floor(totalSec / 60);
  const h = Math.floor(minsTotal / 60);
  const m = minsTotal % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export interface SparklineDayPoint {
  dayLabel: string;
  dateIso: string;
  sec: number;
  hours: number;
  isAnchorDay: boolean;
}

export interface EmployeeCardMetrics {
  dailySec: number;
  weeklySec: number;
  dailyFormatted: string;
  weeklyFormatted: string;
  utilizationPct: number;
  productiveSec: number;
  neutralSec: number;
  unproductiveSec: number;
  idleSec: number;
  productivePct: number;
  neutralPct: number;
  unproductivePct: number;
  idlePct: number;
  sparkline: SparklineDayPoint[];
  lastSeenTs: number;
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Computes exact Daily, Mon-Sun Weekly, 7-day Sparkline, and proportional
 * stacked breakdown metrics for rectangular employee cards from a single
 * normalized timeline (zero NaN, zero cross-page discrepancy).
 */
export function summarizeEmployeeCardMetrics(
  allEmployeeIntervals: ReadonlyArray<RawIntervalLike>,
  anchorDateIso: string,
  rangeFromIso?: string,
  rangeToIso?: string
): EmployeeCardMetrics {
  const normalized = normalizeEmployeeTimeline(allEmployeeIntervals);

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((anchorDateIso || "").trim());
  const anchorDt = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0)
    : new Date();
  const anchorIso = `${anchorDt.getFullYear()}-${String(anchorDt.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(anchorDt.getDate()).padStart(2, "0")}`;

  // Monday of anchor week (Mon = 0 .. Sun = 6)
  const jsDow = anchorDt.getDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (jsDow + 6) % 7;
  const monday = new Date(
    anchorDt.getFullYear(),
    anchorDt.getMonth(),
    anchorDt.getDate() - offsetFromMonday,
    12,
    0,
    0,
    0
  );

  const weekDates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i, 12, 0, 0, 0);
    weekDates.push(
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
        dt.getDate()
      ).padStart(2, "0")}`
    );
  }
  const weekSet = new Set(weekDates);
  const perDaySec = new Map<string, number>();

  let lastSeenTs = 0;
  const rangeIntervals: SanitizedInterval[] = [];
  const anchorDayIntervals: SanitizedInterval[] = [];

  for (const iv of normalized) {
    const endTs = iv.startedAt + iv.durationSec;
    if (endTs > lastSeenTs) lastSeenTs = endTs;

    const dIso = formatLocalDateIso(iv.startedAt);
    if (weekSet.has(dIso)) {
      perDaySec.set(dIso, (perDaySec.get(dIso) ?? 0) + iv.durationSec);
    }
    if (dIso === anchorIso) {
      anchorDayIntervals.push(iv);
    }
    if (rangeFromIso && rangeToIso) {
      if (isInDateRange(iv.startedAt, rangeFromIso, rangeToIso)) {
        rangeIntervals.push(iv);
      }
    } else if (dIso === anchorIso) {
      rangeIntervals.push(iv);
    }
  }

  const dailySummary = summarizeIntervals(anchorDayIntervals);
  const barSummary = summarizeIntervals(rangeIntervals);

  const productiveSec = barSummary.productiveSec + barSummary.meetingSec + barSummary.manualSec;
  const neutralSec = barSummary.neutralSec;
  const unproductiveSec = barSummary.unproductiveSec;
  const idleSec = barSummary.idleSec;
  const totalBarSec = barSummary.totalTrackedSec;

  const sparkline: SparklineDayPoint[] = weekDates.map((dIso, idx) => {
    const sec = perDaySec.get(dIso) ?? 0;
    return {
      dayLabel: WEEKDAY_LABELS[idx],
      dateIso: dIso,
      sec,
      hours: +(sec / 3600).toFixed(2),
      isAnchorDay: dIso === anchorIso,
    };
  });
  const weeklySec = sparkline.reduce((acc, p) => acc + p.sec, 0);

  return {
    dailySec: dailySummary.totalTrackedSec,
    weeklySec,
    dailyFormatted: formatShortHm(dailySummary.totalTrackedSec),
    weeklyFormatted: formatShortHm(weeklySec),
    utilizationPct: barSummary.productivityPct,
    productiveSec,
    neutralSec,
    unproductiveSec,
    idleSec,
    productivePct: safePct(productiveSec, totalBarSec),
    neutralPct: safePct(neutralSec, totalBarSec),
    unproductivePct: safePct(unproductiveSec, totalBarSec),
    idlePct: safePct(idleSec, totalBarSec),
    sparkline,
    lastSeenTs,
  };
}

export type TimelineVisualCategory =
  | "productive"
  | "meeting"
  | "neutral"
  | "idle"
  | "unproductive";

export interface MiniTimelineBlock {
  startSec: number;
  endSec: number;
  durationSec: number;
  startPct: number;
  widthPct: number;
  startHm: string;
  endHm: string;
  category: TimelineVisualCategory;
  label: string;
}

export interface CardTopActivity {
  label: string;
  app: string;
  domain: string | null;
  durationSec: number;
  sharePct: number;
  score: 1 | 0 | -1;
  isMeeting: boolean;
}

export interface EmployeeHolisticSnapshot extends EmployeeCardMetrics {
  rangeTotalSec: number;
  rangeFormatted: string;
  meetingSec: number;
  manualSec: number;
  focusedOnlySec: number;
  meetingPct: number;
  activeInputPct: number;
  maxIdleSecObserved: number;
  clockIn: string;
  clockOut: string;
  shiftSpanSec: number;
  activeDays: number;
  riskLevel: "high" | "medium" | "none";
  anchorDateIso: string;
  timelineBlocks: MiniTimelineBlock[];
  topActivities: CardTopActivity[];
}

function classifyIntervalVisualCategory(iv: SanitizedInterval): TimelineVisualCategory {
  if (iv.state === "idle") return "idle";
  if (iv.state === "meeting") return "meeting";
  if (iv.state === "manual_approved") return "productive";
  if (iv.productivityScore > 0) return "productive";
  if (iv.productivityScore < 0) return "unproductive";
  return "neutral";
}

function intervalDisplayLabel(iv: SanitizedInterval): string {
  const title = iv.windowTitle?.trim();
  if (title) return title;
  if (iv.domain?.trim()) return iv.domain.trim();
  if (iv.processName?.trim()) return iv.processName.trim();
  return iv.state === "manual_approved" ? "Manual Entry" : "System Activity";
}

/**
 * Computes a complete Notion-style holistic employee analytics snapshot for
 * dashboard cards using the exact same centralized normalization & summary
 * formulas as /employee, /timesheets, and /timeline.
 */
export function buildEmployeeHolisticSnapshot(
  allEmployeeIntervals: ReadonlyArray<RawIntervalLike>,
  anchorDateIso: string,
  rangeFromIso?: string,
  rangeToIso?: string
): EmployeeHolisticSnapshot {
  const normalized = normalizeEmployeeTimeline(allEmployeeIntervals);
  const baseCard = summarizeEmployeeCardMetrics(
    normalized,
    anchorDateIso,
    rangeFromIso,
    rangeToIso
  );

  const bounds = parseLocalDateBounds(anchorDateIso);
  const effectiveFrom = rangeFromIso || anchorDateIso;
  const effectiveTo = rangeToIso || anchorDateIso;

  const rangeIntervals: SanitizedInterval[] = [];
  const anchorIntervals: SanitizedInterval[] = [];
  const activeDaySet = new Set<string>();
  let firstRangeTs = 0;
  let lastRangeEndTs = 0;

  for (const iv of normalized) {
    const dIso = formatLocalDateIso(iv.startedAt);
    if (isInDateRange(iv.startedAt, effectiveFrom, effectiveTo)) {
      rangeIntervals.push(iv);
      activeDaySet.add(dIso);
      if (firstRangeTs === 0 || iv.startedAt < firstRangeTs) firstRangeTs = iv.startedAt;
      const endTs = iv.startedAt + iv.durationSec;
      if (endTs > lastRangeEndTs) lastRangeEndTs = endTs;
    }
    if (bounds && iv.startedAt >= bounds.startSec && iv.startedAt < bounds.endExclusiveSec) {
      anchorIntervals.push(iv);
    }
  }

  const rangeSummary = summarizeIntervals(rangeIntervals);
  const rangeTotalSec = rangeSummary.totalTrackedSec;

  // Risk calculation aligned 1:1 with computeProcrastinationAlerts
  const wasted = rangeSummary.unproductiveSec + rangeSummary.idleSec;
  const isHighRisk =
    rangeSummary.unproductiveSec >= 1800 ||
    wasted >= 2700 ||
    (rangeTotalSec >= 1800 && wasted / rangeTotalSec >= 0.4);
  const isMedRisk =
    !isHighRisk &&
    (rangeSummary.unproductiveSec >= 900 ||
      wasted >= 1200 ||
      (rangeTotalSec >= 1800 && wasted / rangeTotalSec >= 0.25));
  const riskLevel: "high" | "medium" | "none" = isHighRisk
    ? "high"
    : isMedRisk
      ? "medium"
      : "none";

  // Build compact merged 24-hour timeline blocks on anchorDateIso
  const timelineBlocks: MiniTimelineBlock[] = [];
  if (bounds && anchorIntervals.length > 0) {
    const daySpan = Math.max(1, bounds.endExclusiveSec - bounds.startSec);
    const sorted = [...anchorIntervals].sort((a, b) => a.startedAt - b.startedAt);

    for (const iv of sorted) {
      const cat = classifyIntervalVisualCategory(iv);
      const startSec = Math.max(bounds.startSec, iv.startedAt);
      const endSec = Math.min(bounds.endExclusiveSec, iv.startedAt + iv.durationSec);
      if (endSec <= startSec) continue;
      const lbl = intervalDisplayLabel(iv);

      const prev = timelineBlocks[timelineBlocks.length - 1];
      if (prev && prev.category === cat && startSec - prev.endSec <= 60) {
        prev.endSec = Math.max(prev.endSec, endSec);
        prev.durationSec = prev.endSec - prev.startSec;
        prev.widthPct = Math.max(
          0.35,
          +((prev.durationSec / daySpan) * 100).toFixed(2)
        );
        prev.endHm = formatHm(prev.endSec);
      } else {
        const dur = endSec - startSec;
        timelineBlocks.push({
          startSec,
          endSec,
          durationSec: dur,
          startPct: +(((startSec - bounds.startSec) / daySpan) * 100).toFixed(2),
          widthPct: Math.max(0.35, +((dur / daySpan) * 100).toFixed(2)),
          startHm: formatHm(startSec),
          endHm: formatHm(endSec),
          category: cat,
          label: lbl,
        });
      }
    }
  }

  // Top 3 specific apps, files, or domains (exact parity with /employee topTitles)
  const actMap = new Map<
    string,
    { label: string; app: string; domain: string | null; durationSec: number; score: 1 | 0 | -1; isMeeting: boolean }
  >();
  let activeActivityTotal = 0;
  for (const iv of rangeIntervals) {
    if (iv.state === "idle") continue;
    activeActivityTotal += iv.durationSec;
    const label = intervalDisplayLabel(iv);
    const key = label.toLowerCase();
    const existing = actMap.get(key);
    if (existing) {
      existing.durationSec += iv.durationSec;
    } else {
      actMap.set(key, {
        label,
        app: iv.processName || "System",
        domain: iv.domain,
        durationSec: iv.durationSec,
        score: iv.productivityScore,
        isMeeting: iv.state === "meeting",
      });
    }
  }

  const topActivities: CardTopActivity[] = Array.from(actMap.values())
    .sort((a, b) => b.durationSec - a.durationSec)
    .slice(0, 3)
    .map((a) => ({
      ...a,
      sharePct: safePct(a.durationSec, activeActivityTotal || rangeTotalSec),
    }));

  const focusedOnlySec = rangeSummary.productiveSec + rangeSummary.manualSec;

  return {
    ...baseCard,
    rangeTotalSec,
    rangeFormatted: formatShortHm(rangeTotalSec),
    meetingSec: rangeSummary.meetingSec,
    manualSec: rangeSummary.manualSec,
    focusedOnlySec,
    meetingPct: safePct(rangeSummary.meetingSec, rangeTotalSec),
    activeInputPct: rangeSummary.activeInputPct,
    maxIdleSecObserved: rangeSummary.maxIdleSecObserved,
    clockIn: formatHm(firstRangeTs),
    clockOut: formatHm(lastRangeEndTs),
    shiftSpanSec: rangeSummary.shiftSpanSec,
    activeDays: activeDaySet.size,
    riskLevel,
    anchorDateIso,
    timelineBlocks,
    topActivities,
  };
}
