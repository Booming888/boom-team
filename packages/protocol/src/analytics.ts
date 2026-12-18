import {
  ActivityInterval,
  AppRule,
  IntervalState,
  isValidIanaTimeZone,
  OrgMember,
  ProductivityScore,
} from "./models.js";

export type WorkingHoursCalcScope = "working_hours" | "all_24h";

export interface WorkScheduleOptions {
  /** Company IANA timezone (e.g. "Asia/Taipei", "America/New_York"). Empty/omitted = local runtime timezone. */
  timezone?: string | null;
  /** Daily working-hours start "HH:MM" (00:00 - 23:59), default "09:00". */
  workStart?: string | null;
  /** Daily working-hours end "HH:MM" (00:01 - 24:00), default "18:00". */
  workEnd?: string | null;
  /** When true, excludes [breakStart, breakEnd] (e.g. 12:00-13:00 lunch break) from net working hours & idle alerts. */
  breakEnabled?: boolean | null;
  /** Daily lunch / break start "HH:MM", default "12:00". */
  breakStart?: string | null;
  /** Daily lunch / break end "HH:MM", default "13:00". */
  breakEnd?: string | null;
  /** Scheduled active workdays (0 = Sun .. 6 = Sat). */
  workDays?: ReadonlyArray<number> | null;
  /** Calculation scope: "working_hours" scopes calculation modules to [workStart, workEnd] minus break while 24h raw telemetry remains intact. */
  scope?: WorkingHoursCalcScope;
}

export interface CompanyTimeZoneOption {
  id: string;
  region: "UTC" | "Americas" | "Europe & Africa" | "Middle East & South Asia" | "Asia-Pacific";
  label: string;
}

export const COMMON_COMPANY_TIMEZONES: ReadonlyArray<CompanyTimeZoneOption> = [
  { id: "UTC", region: "UTC", label: "UTC — Coordinated Universal Time" },
  { id: "Pacific/Honolulu", region: "Americas", label: "Honolulu (HST)" },
  { id: "America/Anchorage", region: "Americas", label: "Anchorage (AKST)" },
  { id: "America/Los_Angeles", region: "Americas", label: "Los Angeles / San Francisco (PT)" },
  { id: "America/Vancouver", region: "Americas", label: "Vancouver (PT)" },
  { id: "America/Denver", region: "Americas", label: "Denver / Phoenix (MT)" },
  { id: "America/Chicago", region: "Americas", label: "Chicago / Dallas (CT)" },
  { id: "America/Mexico_City", region: "Americas", label: "Mexico City (CST)" },
  { id: "America/New_York", region: "Americas", label: "New York / Miami (ET)" },
  { id: "America/Toronto", region: "Americas", label: "Toronto (ET)" },
  { id: "America/Bogota", region: "Americas", label: "Bogotá / Lima" },
  { id: "America/Sao_Paulo", region: "Americas", label: "São Paulo (BRT)" },
  { id: "America/Argentina/Buenos_Aires", region: "Americas", label: "Buenos Aires (ART)" },
  { id: "Europe/London", region: "Europe & Africa", label: "London / Dublin (GMT/BST)" },
  { id: "Europe/Lisbon", region: "Europe & Africa", label: "Lisbon" },
  { id: "Europe/Paris", region: "Europe & Africa", label: "Paris / Brussels (CET)" },
  { id: "Europe/Berlin", region: "Europe & Africa", label: "Berlin / Zurich / Amsterdam (CET)" },
  { id: "Europe/Madrid", region: "Europe & Africa", label: "Madrid / Rome (CET)" },
  { id: "Europe/Warsaw", region: "Europe & Africa", label: "Warsaw / Prague (CET)" },
  { id: "Europe/Athens", region: "Europe & Africa", label: "Athens / Helsinki (EET)" },
  { id: "Europe/Istanbul", region: "Europe & Africa", label: "Istanbul (TRT)" },
  { id: "Africa/Johannesburg", region: "Europe & Africa", label: "Johannesburg (SAST)" },
  { id: "Asia/Jerusalem", region: "Middle East & South Asia", label: "Tel Aviv / Jerusalem (IST)" },
  { id: "Asia/Riyadh", region: "Middle East & South Asia", label: "Riyadh (AST)" },
  { id: "Asia/Dubai", region: "Middle East & South Asia", label: "Dubai / Abu Dhabi (GST)" },
  { id: "Asia/Karachi", region: "Middle East & South Asia", label: "Karachi (PKT)" },
  { id: "Asia/Kolkata", region: "Middle East & South Asia", label: "Mumbai / Bengaluru / Delhi (IST)" },
  { id: "Asia/Dhaka", region: "Middle East & South Asia", label: "Dhaka (BST)" },
  { id: "Asia/Bangkok", region: "Asia-Pacific", label: "Bangkok / Jakarta (ICT)" },
  { id: "Asia/Ho_Chi_Minh", region: "Asia-Pacific", label: "Ho Chi Minh City / Hanoi (ICT)" },
  { id: "Asia/Singapore", region: "Asia-Pacific", label: "Singapore / Kuala Lumpur (SGT)" },
  { id: "Asia/Hong_Kong", region: "Asia-Pacific", label: "Hong Kong (HKT)" },
  { id: "Asia/Taipei", region: "Asia-Pacific", label: "Taipei (CST)" },
  { id: "Asia/Shanghai", region: "Asia-Pacific", label: "Shanghai / Beijing / Shenzhen (CST)" },
  { id: "Asia/Manila", region: "Asia-Pacific", label: "Manila (PHT)" },
  { id: "Asia/Seoul", region: "Asia-Pacific", label: "Seoul (KST)" },
  { id: "Asia/Tokyo", region: "Asia-Pacific", label: "Tokyo / Osaka (JST)" },
  { id: "Australia/Perth", region: "Asia-Pacific", label: "Perth (AWST)" },
  { id: "Australia/Sydney", region: "Asia-Pacific", label: "Sydney / Melbourne (AEST)" },
  { id: "Pacific/Auckland", region: "Asia-Pacific", label: "Auckland (NZST)" },
];

let cachedDetectedLocalTz: string | null = null;

export function detectLocalTimeZone(): string {
  if (cachedDetectedLocalTz) return cachedDetectedLocalTz;
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected && isValidIanaTimeZone(detected)) {
      cachedDetectedLocalTz = detected;
      return detected;
    }
  } catch {
    // Fallback below
  }
  cachedDetectedLocalTz = "UTC";
  return "UTC";
}

export function resolveEffectiveTimeZone(tz?: string | null): string | null {
  if (!tz || typeof tz !== "string") return null;
  const trimmed = tz.trim();
  if (!trimmed) return null;
  return isValidIanaTimeZone(trimmed) ? trimmed : null;
}

const TWO_DIGIT: ReadonlyArray<string> = Array.from({ length: 100 }, (_, i) =>
  i < 10 ? `0${i}` : String(i)
);

const epochDayIsoCache = new Map<number, string>();

/**
 * Howard Hinnant O(1) pure-integer civil-from-days conversion (days since 1970-01-01 -> YYYY-MM-DD).
 * Zero Date allocations and zero Intl calls.
 */
function civilDateIsoFromEpochDays(daysSince1970: number): string {
  const hit = epochDayIsoCache.get(daysSince1970);
  if (hit !== undefined) return hit;

  const z = daysSince1970 + 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) /
      365
  );
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const year = y + (m <= 2 ? 1 : 0);
  const iso = `${year}-${TWO_DIGIT[m]!}-${TWO_DIGIT[d]!}`;

  if (epochDayIsoCache.size > 4096) {
    epochDayIsoCache.clear();
  }
  epochDayIsoCache.set(daysSince1970, iso);
  return iso;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const dtfPartsCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = dtfPartsCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    dtfPartsCache.set(tz, fmt);
  }
  return fmt;
}

function getZonedParts(epochSec: number, tz: string): ZonedParts {
  const parts = getPartsFormatter(tz).formatToParts(new Date(epochSec * 1000));
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === "year") year = Number(p.value);
    else if (p.type === "month") month = Number(p.value);
    else if (p.type === "day") day = Number(p.value);
    else if (p.type === "hour") hour = Number(p.value) % 24;
    else if (p.type === "minute") minute = Number(p.value);
    else if (p.type === "second") second = Number(p.value);
  }
  return { year, month, day, hour, minute, second };
}

function tzOffsetMsAt(guessEpochSec: number, tz: string): number {
  const p = getZonedParts(guessEpochSec, tz);
  const zonedAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return zonedAsUtcMs - guessEpochSec * 1000;
}

/**
 * Caches constant UTC-day integer offsets (in seconds) per `(tz, utcDay)`.
 * On 100% of days in non-DST zones and 363/365 days in DST zones, the entire 86,400s UTC day
 * has a single constant offset `offsetSec` (offStart === offNoon === offEnd), eliminating
 * >99.9% of `Intl.DateTimeFormat.formatToParts` calls while falling back to `getZonedParts`
 * on the 2 annual DST-transition days so second-level DST accuracy stays 100% exact.
 */
const constantUtcDayOffsetCache = new Map<string, number | null>();

function getConstantUtcDayOffsetSec(utcDay: number, tz: string | null): number | null {
  const key = `${tz ?? "__local__"}|${utcDay}`;
  const cached = constantUtcDayOffsetCache.get(key);
  if (cached !== undefined) return cached;

  const s0 = utcDay * 86400;
  const sMid = s0 + 43200;
  const sEnd = s0 + 86400;

  let off0: number;
  let offMid: number;
  let offEnd: number;
  if (tz) {
    off0 = Math.round(tzOffsetMsAt(s0, tz) / 1000);
    offMid = Math.round(tzOffsetMsAt(sMid, tz) / 1000);
    offEnd = Math.round(tzOffsetMsAt(sEnd, tz) / 1000);
  } else {
    off0 = -new Date(s0 * 1000).getTimezoneOffset() * 60;
    offMid = -new Date(sMid * 1000).getTimezoneOffset() * 60;
    offEnd = -new Date(sEnd * 1000).getTimezoneOffset() * 60;
  }

  const constantOffset = off0 === offMid && offMid === offEnd ? off0 : null;
  if (constantUtcDayOffsetCache.size > 4096) {
    constantUtcDayOffsetCache.clear();
  }
  constantUtcDayOffsetCache.set(key, constantOffset);
  return constantOffset;
}

/**
 * DST-safe conversion from wall-clock (year, month, day, hour, minute, second)
 * in `tz` (or local runtime timezone when `tz` is null/empty) to UTC epoch seconds.
 */
export function zonedWallClockToEpochSec(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  timeZone?: string | null
): number {
  const tz = resolveEffectiveTimeZone(timeZone);
  if (!tz) {
    return Math.floor(new Date(year, month - 1, day, hour, minute, second, 0).getTime() / 1000);
  }
  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const guess1Sec = Math.floor(targetUtcMs / 1000);
  const off1 = tzOffsetMsAt(guess1Sec, tz);
  const guess2Sec = Math.floor((targetUtcMs - off1) / 1000);
  const off2 = tzOffsetMsAt(guess2Sec, tz);
  return Math.floor((targetUtcMs - off2) / 1000);
}

export function getTimeZoneOffsetLabel(
  timeZone?: string | null,
  epochSec = Math.floor(Date.now() / 1000)
): string {
  const tz = resolveEffectiveTimeZone(timeZone) || detectLocalTimeZone();
  const offsetMin = Math.round(tzOffsetMsAt(epochSec, tz) / 60000);
  if (offsetMin === 0) return "UTC+00:00";
  const sign = offsetMin > 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${hh}:${mm}`;
}

export function parseHmToMinutes(hm: string | null | undefined, fallbackMin = 540): number {
  if (!hm || typeof hm !== "string") return fallbackMin;
  const trimmed = hm.trim();
  if (trimmed === "24:00") return 1440;
  if (trimmed === "23:59") return 1439;
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return fallbackMin;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm)) return fallbackMin;
  if (hh === 24 && mm === 0) return 1440;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallbackMin;
  return hh * 60 + mm;
}

export function minutesToHm(totalMin: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(totalMin)));
  if (clamped === 1440) return "24:00";
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function computeScheduledBreakOverlapMinutes(
  workStart?: string | null,
  workEnd?: string | null,
  breakEnabled?: boolean | null,
  breakStart?: string | null,
  breakEnd?: string | null
): number {
  if (!breakEnabled) return 0;
  const sMin = parseHmToMinutes(workStart, 540);
  const eRaw = parseHmToMinutes(workEnd, 1080);
  if (sMin === eRaw) return 0;
  const eMin = eRaw > sMin ? eRaw : eRaw + 1440;

  const bStart = parseHmToMinutes(breakStart, 720);
  const bEndRaw = parseHmToMinutes(breakEnd, 780);
  if (bStart === bEndRaw) return 0;
  const bEnd = bEndRaw > bStart ? bEndRaw : bEndRaw + 1440;

  let overlap = 0;
  for (const offset of [-1440, 0, 1440]) {
    const bs = bStart + offset;
    const be = bEnd + offset;
    const lo = Math.max(sMin, bs);
    const hi = Math.min(eMin, be);
    if (hi > lo) {
      overlap += hi - lo;
    }
  }
  return Math.min(eMin - sMin, overlap);
}

export function computeScheduledShiftSeconds(
  workStart?: string | null,
  workEnd?: string | null,
  breakEnabled?: boolean | null,
  breakStart?: string | null,
  breakEnd?: string | null
): number {
  const startMin = parseHmToMinutes(workStart, 540);
  const endMin = parseHmToMinutes(workEnd, 1080);
  const grossMin =
    startMin === endMin
      ? 1440
      : endMin > startMin
        ? endMin - startMin
        : 1440 - startMin + endMin;
  const breakOverlapMin = computeScheduledBreakOverlapMinutes(
    workStart,
    workEnd,
    breakEnabled,
    breakStart,
    breakEnd
  );
  return Math.max(0, grossMin - breakOverlapMin) * 60;
}

export function computeScheduledShiftHours(
  workStart?: string | null,
  workEnd?: string | null,
  breakEnabled?: boolean | null,
  breakStart?: string | null,
  breakEnd?: string | null
): number {
  return +(
    computeScheduledShiftSeconds(workStart, workEnd, breakEnabled, breakStart, breakEnd) /
    3600
  ).toFixed(2);
}

export function offsetCalendarDateIso(baseDateIso: string, daysDelta: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((baseDateIso || "").trim());
  const d = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + daysDelta, 12, 0, 0))
    : new Date(Date.now() + daysDelta * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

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
  withinShiftSec?: number;
  duringBreakSec?: number;
  outsideShiftSec?: number;
  all24hTotalSec?: number;
  scheduledShiftSec?: number;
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

const normalizedTimelineSet = new WeakSet<ReadonlyArray<RawIntervalLike>>();

/**
 * Deduplicates and clamps overlapping intervals per employee so wall-clock time
 * is never double-counted (e.g. when manual_approved overlaps tracked buckets or
 * historical backfill overlaps live samples).
 */
export function normalizeEmployeeTimeline(
  rawIntervals: ReadonlyArray<RawIntervalLike>
): SanitizedInterval[] {
  if (normalizedTimelineSet.has(rawIntervals)) {
    return rawIntervals as SanitizedInterval[];
  }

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

  const sorted = output.sort((a, b) => a.startedAt - b.startedAt);
  normalizedTimelineSet.add(sorted);
  return sorted;
}

/**
 * Formats an epoch timestamp (seconds) into YYYY-MM-DD in `timeZone`
 * (or runtime local timezone when `timeZone` is omitted/empty).
 */
export function formatLocalDateIso(epochSec: number, timeZone?: string | null): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return "";
  const wholeSec = Math.floor(epochSec);
  const tz = resolveEffectiveTimeZone(timeZone);
  const utcDay = Math.floor(wholeSec / 86400);
  const constOffSec = getConstantUtcDayOffsetSec(utcDay, tz);
  if (constOffSec !== null) {
    return civilDateIsoFromEpochDays(Math.floor((wholeSec + constOffSec) / 86400));
  }
  if (tz) {
    const p = getZonedParts(wholeSec, tz);
    return `${p.year}-${TWO_DIGIT[p.month]!}-${TWO_DIGIT[p.day]!}`;
  }
  const dt = new Date(wholeSec * 1000);
  return `${dt.getFullYear()}-${TWO_DIGIT[dt.getMonth() + 1]!}-${TWO_DIGIT[dt.getDate()]!}`;
}

const localDateBoundsCache = new Map<
  string,
  { startSec: number; endExclusiveSec: number } | null
>();

/**
 * Parses a YYYY-MM-DD string into exact DST-safe midnight epoch bounds
 * [startSec, endExclusiveSec) in `timeZone` (or runtime local timezone when omitted).
 * Memoized in O(1) so `.filter(iv => isInDateRange(...))` executes in 2 integer comparisons.
 */
export function parseLocalDateBounds(
  dateIso: string,
  timeZone?: string | null
): { startSec: number; endExclusiveSec: number } | null {
  const trimmedDate = dateIso.trim();
  const tz = resolveEffectiveTimeZone(timeZone);
  const cacheKey = `${tz ?? "__local__"}|${trimmedDate}`;
  const cached = localDateBoundsCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmedDate);
  if (!m) {
    localDateBoundsCache.set(cacheKey, null);
    return null;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    localDateBoundsCache.set(cacheKey, null);
    return null;
  }

  let result: { startSec: number; endExclusiveSec: number };
  if (tz) {
    result = {
      startSec: zonedWallClockToEpochSec(year, month, day, 0, 0, 0, tz),
      endExclusiveSec: zonedWallClockToEpochSec(year, month, day + 1, 0, 0, 0, tz),
    };
  } else {
    const start = new Date(year, month - 1, day, 0, 0, 0, 0);
    const next = new Date(year, month - 1, day + 1, 0, 0, 0, 0);
    result = {
      startSec: Math.floor(start.getTime() / 1000),
      endExclusiveSec: Math.floor(next.getTime() / 1000),
    };
  }

  if (localDateBoundsCache.size > 2048) {
    localDateBoundsCache.clear();
  }
  localDateBoundsCache.set(cacheKey, result);
  return result;
}

export function isInSelectedDate(
  epochSec: number,
  dateIso: string,
  timeZone?: string | null
): boolean {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return false;
  if (!dateIso) return true;
  const bounds = parseLocalDateBounds(dateIso, timeZone);
  if (!bounds) return true;
  return epochSec >= bounds.startSec && epochSec < bounds.endExclusiveSec;
}

export function isInDateRange(
  epochSec: number,
  fromIso: string,
  toIso: string,
  timeZone?: string | null
): boolean {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return false;
  if (!fromIso && !toIso) return true;
  const f = fromIso || toIso;
  const t = toIso || fromIso;
  const b1 = parseLocalDateBounds(f, timeZone);
  const b2 = parseLocalDateBounds(t, timeZone);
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

export function formatHm(epochSec: number, timeZone?: string | null): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return "--:--";
  const wholeSec = Math.floor(epochSec);
  const tz = resolveEffectiveTimeZone(timeZone);
  const utcDay = Math.floor(wholeSec / 86400);
  const constOffSec = getConstantUtcDayOffsetSec(utcDay, tz);
  if (constOffSec !== null) {
    const localSec = wholeSec + constOffSec;
    const localDay = Math.floor(localSec / 86400);
    const secOfDay = localSec - localDay * 86400;
    const hh = Math.floor(secOfDay / 3600);
    const mm = Math.floor((secOfDay % 3600) / 60);
    return `${TWO_DIGIT[hh]!}:${TWO_DIGIT[mm]!}`;
  }
  if (tz) {
    const p = getZonedParts(wholeSec, tz);
    return `${TWO_DIGIT[p.hour]!}:${TWO_DIGIT[p.minute]!}`;
  }
  const d = new Date(wholeSec * 1000);
  return `${TWO_DIGIT[d.getHours()]!}:${TWO_DIGIT[d.getMinutes()]!}`;
}

export interface PartitionedScheduleIntervals {
  withinShift: SanitizedInterval[];
  duringBreak: SanitizedInterval[];
  outsideShift: SanitizedInterval[];
  all24h: SanitizedInterval[];
}

function makeSubSlice(iv: SanitizedInterval, subStart: number, subEnd: number): SanitizedInterval {
  const subDur = subEnd - subStart;
  if (subStart === iv.startedAt && subDur === iv.durationSec) {
    return iv;
  }
  const ratio = subDur / iv.durationSec;
  const scaledIdle =
    iv.state === "idle" ? subDur : Math.min(subDur, Math.max(0, Math.round(iv.idleSec * ratio)));
  return {
    ...iv,
    startedAt: subStart,
    durationSec: subDur,
    idleSec: scaledIdle,
  };
}

interface TaggedScheduleSegment {
  startSec: number;
  endSec: number;
  kind: "shift" | "break";
}

/**
 * MECE 3-bucket partitioner: divides normalized 24-hour intervals into:
 * - `withinShift`: active working hours `[workStart, workEnd]` MINUS `[breakStart, breakEnd]` (when `breakEnabled`)
 * - `duringBreak`: scheduled lunch/break window `[breakStart, breakEnd]` (never penalized as idle/distraction)
 * - `outsideShift`: before shift / after-hours overtime
 * Guaranteeing exact second-level conservation:
 * `sum(withinShift) + sum(duringBreak) + sum(outsideShift) === sum(all24h)`.
 */
export function partitionIntervalsByWorkSchedule(
  rawIntervals: ReadonlyArray<RawIntervalLike>,
  schedule?: WorkScheduleOptions | null
): PartitionedScheduleIntervals {
  const all24h = normalizeEmployeeTimeline(rawIntervals);
  if (all24h.length === 0) {
    return { withinShift: [], duringBreak: [], outsideShift: [], all24h: [] };
  }
  const startMin = parseHmToMinutes(schedule?.workStart, 540);
  const endMin = parseHmToMinutes(schedule?.workEnd, 1080);
  const breakOn = Boolean(schedule?.breakEnabled);
  const bStartMin = parseHmToMinutes(schedule?.breakStart, 720);
  const bEndMin = parseHmToMinutes(schedule?.breakEnd, 780);
  const hasValidBreak = breakOn && bStartMin !== bEndMin;

  if (((startMin === 0 && endMin === 1440) || startMin === endMin) && !hasValidBreak) {
    return { withinShift: all24h, duringBreak: [], outsideShift: [], all24h };
  }

  const tz = resolveEffectiveTimeZone(schedule?.timezone);
  const withinShift: SanitizedInterval[] = [];
  const duringBreak: SanitizedInterval[] = [];
  const outsideShift: SanitizedInterval[] = [];
  const segmentsCache = new Map<string, TaggedScheduleSegment[]>();

  const toWallEpoch = (y: number, mo: number, d: number, minOfDay: number): number => {
    if (minOfDay === 1440) {
      return zonedWallClockToEpochSec(y, mo, d + 1, 0, 0, 0, tz);
    }
    return zonedWallClockToEpochSec(
      y,
      mo,
      d,
      Math.floor(minOfDay / 60),
      minOfDay % 60,
      0,
      tz
    );
  };

  const getSegmentsForDate = (dateIso: string): TaggedScheduleSegment[] => {
    const hit = segmentsCache.get(dateIso);
    if (hit) return hit;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
    if (!m) return [];
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);

    let shiftStartSec: number;
    let shiftEndSec: number;
    if ((startMin === 0 && endMin === 1440) || startMin === endMin) {
      shiftStartSec = toWallEpoch(y, mo, d, 0);
      shiftEndSec = toWallEpoch(y, mo, d, 1440);
    } else if (endMin > startMin) {
      shiftStartSec = toWallEpoch(y, mo, d, startMin);
      shiftEndSec = toWallEpoch(y, mo, d, endMin);
    } else {
      shiftStartSec = toWallEpoch(y, mo, d, startMin);
      shiftEndSec = toWallEpoch(y, mo, d + 1, endMin);
    }

    if (!hasValidBreak) {
      const single: TaggedScheduleSegment[] = [
        { startSec: shiftStartSec, endSec: shiftEndSec, kind: "shift" },
      ];
      segmentsCache.set(dateIso, single);
      return single;
    }

    // Collect break windows on `d` and `d + 1` (for overnight shifts) that overlap [shiftStartSec, shiftEndSec]
    const breakWindows: Array<{ startSec: number; endSec: number }> = [];
    for (const dayOffset of [0, 1]) {
      const bs = toWallEpoch(y, mo, d + dayOffset, bStartMin);
      const be =
        bEndMin > bStartMin
          ? toWallEpoch(y, mo, d + dayOffset, bEndMin)
          : toWallEpoch(y, mo, d + dayOffset + 1, bEndMin);
      const lo = Math.max(shiftStartSec, bs);
      const hi = Math.min(shiftEndSec, be);
      if (hi > lo) {
        breakWindows.push({ startSec: lo, endSec: hi });
      }
    }
    breakWindows.sort((a, b) => a.startSec - b.startSec);

    const segs: TaggedScheduleSegment[] = [];
    let cur = shiftStartSec;
    for (const bw of breakWindows) {
      if (bw.endSec <= cur) continue;
      if (bw.startSec > cur) {
        segs.push({ startSec: cur, endSec: bw.startSec, kind: "shift" });
      }
      const bLo = Math.max(cur, bw.startSec);
      if (bw.endSec > bLo) {
        segs.push({ startSec: bLo, endSec: bw.endSec, kind: "break" });
        cur = bw.endSec;
      }
    }
    if (cur < shiftEndSec) {
      segs.push({ startSec: cur, endSec: shiftEndSec, kind: "shift" });
    }
    segmentsCache.set(dateIso, segs);
    return segs;
  };

  for (const iv of all24h) {
    const s = iv.startedAt;
    const e = iv.startedAt + iv.durationSec;
    const d0 = formatLocalDateIso(s, tz);
    const candidateDates = [
      offsetCalendarDateIso(d0, -1),
      d0,
      offsetCalendarDateIso(d0, 1),
    ];
    const windows: TaggedScheduleSegment[] = [];
    for (const cDate of candidateDates) {
      const daySegs = getSegmentsForDate(cDate);
      for (const seg of daySegs) {
        if (seg.endSec > s && seg.startSec < e) {
          windows.push(seg);
        }
      }
    }
    if (windows.length === 0) {
      outsideShift.push(iv);
      continue;
    }
    windows.sort((a, b) => a.startSec - b.startSec);

    let cursor = s;
    for (const w of windows) {
      if (cursor >= e) break;
      if (w.endSec <= cursor) continue;
      if (w.startSec > cursor) {
        const outEnd = Math.min(e, w.startSec);
        if (outEnd > cursor) {
          outsideShift.push(makeSubSlice(iv, cursor, outEnd));
          cursor = outEnd;
        }
      }
      if (cursor < e && w.startSec <= cursor && w.endSec > cursor) {
        const segEnd = Math.min(e, w.endSec);
        if (segEnd > cursor) {
          const slice = makeSubSlice(iv, cursor, segEnd);
          if (w.kind === "break") {
            duringBreak.push(slice);
          } else {
            withinShift.push(slice);
          }
          cursor = segEnd;
        }
      }
    }
    if (cursor < e) {
      outsideShift.push(makeSubSlice(iv, cursor, e));
    }
  }

  normalizedTimelineSet.add(withinShift);
  normalizedTimelineSet.add(duringBreak);
  normalizedTimelineSet.add(outsideShift);
  return { withinShift, duringBreak, outsideShift, all24h };
}

function resolveIntervalsForSchedule(
  rawIntervals: ReadonlyArray<RawIntervalLike>,
  schedule?: WorkScheduleOptions | null
): SanitizedInterval[] {
  if (schedule?.scope === "working_hours") {
    return partitionIntervalsByWorkSchedule(rawIntervals, schedule).withinShift;
  }
  return normalizeEmployeeTimeline(rawIntervals);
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
  rawIntervals: ReadonlyArray<RawIntervalLike>,
  schedule?: WorkScheduleOptions | null
): IntervalSummary {
  const normalized = resolveIntervalsForSchedule(rawIntervals, schedule);
  const tz = resolveEffectiveTimeZone(schedule?.timezone);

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

    const dayKey = formatLocalDateIso(iv.startedAt, tz);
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
  rawIntervals: ReadonlyArray<RawIntervalLike>,
  schedule?: WorkScheduleOptions | null
): DailyBreakdownRow[] {
  const scoped = resolveIntervalsForSchedule(rawIntervals, schedule);
  const tz = resolveEffectiveTimeZone(schedule?.timezone);
  const byDay = new Map<string, SanitizedInterval[]>();
  for (const iv of scoped) {
    const day = formatLocalDateIso(iv.startedAt, tz);
    const arr = byDay.get(day) ?? [];
    arr.push(iv);
    byDay.set(day, arr);
  }

  const rows: DailyBreakdownRow[] = [];
  for (const [date, list] of byDay.entries()) {
    normalizedTimelineSet.add(list);
    const summary = summarizeIntervals(list, { timezone: tz, scope: "all_24h" });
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
  intervals: ReadonlyArray<RawIntervalLike>,
  schedule?: WorkScheduleOptions | null
): TimesheetRow[] {
  const normalized = normalizeEmployeeTimeline(intervals);
  const tz = resolveEffectiveTimeZone(schedule?.timezone);
  const scheduledShiftSec = computeScheduledShiftSeconds(
    schedule?.workStart,
    schedule?.workEnd,
    schedule?.breakEnabled,
    schedule?.breakStart,
    schedule?.breakEnd
  );
  const byEmp = new Map<string, SanitizedInterval[]>();
  for (const iv of normalized) {
    const arr = byEmp.get(iv.employeeId) ?? [];
    arr.push(iv);
    byEmp.set(iv.employeeId, arr);
  }

  return members.map((m) => {
    const allList = byEmp.get(m.id) ?? [];
    normalizedTimelineSet.add(allList);
    const partitioned = partitionIntervalsByWorkSchedule(allList, schedule);
    const scopedList = schedule?.scope === "working_hours" ? partitioned.withinShift : partitioned.all24h;
    const s = summarizeIntervals(scopedList, { timezone: tz, scope: "all_24h" });
    const withinShiftSec = partitioned.withinShift.reduce((acc, iv) => acc + iv.durationSec, 0);
    const duringBreakSec = partitioned.duringBreak.reduce((acc, iv) => acc + iv.durationSec, 0);
    const outsideShiftSec = partitioned.outsideShift.reduce((acc, iv) => acc + iv.durationSec, 0);
    const all24hTotalSec = withinShiftSec + duringBreakSec + outsideShiftSec;
    const firstTs = allList[0]?.startedAt ?? 0;
    const lastTs = allList.reduce((mx, iv) => Math.max(mx, iv.startedAt + iv.durationSec), 0);

    return {
      employeeId: m.id,
      employeeCode: m.employeeCode || m.id,
      displayName: m.displayName,
      teamId: m.teamId,
      clockIn: firstTs ? formatHm(firstTs, tz) : "--:--",
      clockOut: lastTs ? formatHm(lastTs, tz) : "--:--",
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
      withinShiftSec,
      duringBreakSec,
      outsideShiftSec,
      all24hTotalSec,
      scheduledShiftSec,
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

interface CompiledWildcardRule {
  suffix: string;
  dotSuffix: string;
  rule: AppRule;
  index: number;
}

interface CompiledRuleIndex {
  exact: Map<string, { rule: AppRule; index: number }>;
  wildcards: CompiledWildcardRule[];
}

const compiledRuleCache = new WeakMap<ReadonlyArray<AppRule>, CompiledRuleIndex>();

function getCompiledRuleIndex(rules: ReadonlyArray<AppRule>): CompiledRuleIndex {
  const cached = compiledRuleCache.get(rules);
  if (cached) return cached;

  const exact = new Map<string, { rule: AppRule; index: number }>();
  const wildcards: CompiledWildcardRule[] = [];

  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (!rule) continue;
    const pat = rule.pattern.trim().toLowerCase();
    if (!pat) continue;
    if (pat.startsWith("*.")) {
      const suffix = pat.slice(2);
      if (suffix) {
        wildcards.push({ suffix, dotSuffix: `.${suffix}`, rule, index: i });
      }
    } else if (!exact.has(pat)) {
      exact.set(pat, { rule, index: i });
    }
  }

  const compiled: CompiledRuleIndex = { exact, wildcards };
  compiledRuleCache.set(rules, compiled);
  return compiled;
}

function matchTargetCompiled(target: string, compiled: CompiledRuleIndex): AppRule | null {
  const val = target.trim().toLowerCase();
  if (!val) return null;

  const exactHit = compiled.exact.get(val);
  if (
    exactHit &&
    (compiled.wildcards.length === 0 || exactHit.index < compiled.wildcards[0]!.index)
  ) {
    return exactHit.rule;
  }

  const maxIndex = exactHit ? exactHit.index : Number.POSITIVE_INFINITY;
  for (let i = 0; i < compiled.wildcards.length; i++) {
    const w = compiled.wildcards[i]!;
    if (w.index >= maxIndex) break;
    if (val === w.suffix || val.endsWith(w.dotSuffix)) {
      return w.rule;
    }
  }

  return exactHit ? exactHit.rule : null;
}

export function matchAppRule(
  processName: string | null | undefined,
  domain: string | null | undefined,
  rules: ReadonlyArray<AppRule>
): AppRule | null {
  if (!rules.length) return null;
  const compiled = getCompiledRuleIndex(rules);
  if (domain) {
    const hit = matchTargetCompiled(domain, compiled);
    if (hit) return hit;
  }
  if (processName) {
    const hit = matchTargetCompiled(processName, compiled);
    if (hit) return hit;
  }
  return null;
}

export function findUnclassifiedItems(
  intervals: ReadonlyArray<RawIntervalLike>,
  rules: ReadonlyArray<AppRule>
): UnclassifiedItem[] {
  const normalized = normalizeEmployeeTimeline(intervals);
  const map = new Map<string, UnclassifiedItem>();
  const matchedPairCache = new Map<string, boolean>();
  for (const iv of normalized) {
    const dom = iv.domain?.trim() || "";
    const proc = iv.processName?.trim() || "";
    if (!dom && !proc) continue;

    const pairKey = `${dom.toLowerCase()}\0${proc.toLowerCase()}`;
    let isMatched = matchedPairCache.get(pairKey);
    if (isMatched === undefined) {
      isMatched = Boolean(matchAppRule(proc || null, dom || null, rules));
      matchedPairCache.set(pairKey, isMatched);
    }
    if (isMatched) continue;

    const id = dom || proc;
    const kind: "domain" | "app" = dom ? "domain" : "app";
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
  intervals: ReadonlyArray<RawIntervalLike>,
  schedule?: WorkScheduleOptions | null
): ProcrastinationAlert[] {
  const normalized = resolveIntervalsForSchedule(intervals, schedule);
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
  rangeToIso?: string,
  schedule?: WorkScheduleOptions | null
): EmployeeCardMetrics {
  const all24h = normalizeEmployeeTimeline(allEmployeeIntervals);
  const scoped = schedule?.scope === "working_hours"
    ? partitionIntervalsByWorkSchedule(all24h, schedule).withinShift
    : all24h;
  const tz = resolveEffectiveTimeZone(schedule?.timezone);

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
  for (const iv of all24h) {
    const endTs = iv.startedAt + iv.durationSec;
    if (endTs > lastSeenTs) lastSeenTs = endTs;
  }

  const rangeIntervals: SanitizedInterval[] = [];
  const anchorDayIntervals: SanitizedInterval[] = [];

  for (const iv of scoped) {
    const dIso = formatLocalDateIso(iv.startedAt, tz);
    if (weekSet.has(dIso)) {
      perDaySec.set(dIso, (perDaySec.get(dIso) ?? 0) + iv.durationSec);
    }
    if (dIso === anchorIso) {
      anchorDayIntervals.push(iv);
    }
    if (rangeFromIso && rangeToIso) {
      if (isInDateRange(iv.startedAt, rangeFromIso, rangeToIso, tz)) {
        rangeIntervals.push(iv);
      }
    } else if (dIso === anchorIso) {
      rangeIntervals.push(iv);
    }
  }

  normalizedTimelineSet.add(anchorDayIntervals);
  normalizedTimelineSet.add(rangeIntervals);
  const dailySummary = summarizeIntervals(anchorDayIntervals, { timezone: tz, scope: "all_24h" });
  const barSummary = summarizeIntervals(rangeIntervals, { timezone: tz, scope: "all_24h" });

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
  withinShiftSec: number;
  duringBreakSec: number;
  outsideShiftSec: number;
  all24hRangeSec: number;
  workStartPct: number;
  workEndPct: number;
  breakEnabled: boolean;
  breakStartPct: number;
  breakEndPct: number;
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
  rangeToIso?: string,
  schedule?: WorkScheduleOptions | null
): EmployeeHolisticSnapshot {
  const normalized = normalizeEmployeeTimeline(allEmployeeIntervals);
  const tz = resolveEffectiveTimeZone(schedule?.timezone);
  const baseCard = summarizeEmployeeCardMetrics(
    normalized,
    anchorDateIso,
    rangeFromIso,
    rangeToIso,
    schedule
  );

  const bounds = parseLocalDateBounds(anchorDateIso, tz);
  const effectiveFrom = rangeFromIso || anchorDateIso;
  const effectiveTo = rangeToIso || anchorDateIso;

  const rangeAll24h: SanitizedInterval[] = [];
  const anchorIntervals: SanitizedInterval[] = [];
  const activeDaySet = new Set<string>();
  let firstRangeTs = 0;
  let lastRangeEndTs = 0;

  for (const iv of normalized) {
    const dIso = formatLocalDateIso(iv.startedAt, tz);
    if (isInDateRange(iv.startedAt, effectiveFrom, effectiveTo, tz)) {
      rangeAll24h.push(iv);
      activeDaySet.add(dIso);
      if (firstRangeTs === 0 || iv.startedAt < firstRangeTs) firstRangeTs = iv.startedAt;
      const endTs = iv.startedAt + iv.durationSec;
      if (endTs > lastRangeEndTs) lastRangeEndTs = endTs;
    }
    // Full 24h timeline blocks always preserve continuous 24h tracking visibility!
    const ivEnd = iv.startedAt + iv.durationSec;
    if (bounds && ivEnd > bounds.startSec && iv.startedAt < bounds.endExclusiveSec) {
      anchorIntervals.push(iv);
    }
  }

  normalizedTimelineSet.add(rangeAll24h);
  const partitionedRange = partitionIntervalsByWorkSchedule(rangeAll24h, schedule);
  const withinShiftSec = partitionedRange.withinShift.reduce((acc, iv) => acc + iv.durationSec, 0);
  const duringBreakSec = partitionedRange.duringBreak.reduce((acc, iv) => acc + iv.durationSec, 0);
  const outsideShiftSec = partitionedRange.outsideShift.reduce((acc, iv) => acc + iv.durationSec, 0);
  const all24hRangeSec = withinShiftSec + duringBreakSec + outsideShiftSec;
  const rangeIntervals =
    schedule?.scope === "working_hours" ? partitionedRange.withinShift : partitionedRange.all24h;

  const rangeSummary = summarizeIntervals(rangeIntervals, { timezone: tz, scope: "all_24h" });
  const rangeTotalSec = rangeSummary.totalTrackedSec;

  // Risk calculation aligned 1:1 with computeProcrastinationAlerts (scoped to working hours when active!)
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

  // Build compact merged 24-hour timeline blocks on anchorDateIso (always full 24h!)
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
        prev.endHm = formatHm(prev.endSec, tz);
      } else {
        const dur = endSec - startSec;
        timelineBlocks.push({
          startSec,
          endSec,
          durationSec: dur,
          startPct: +(((startSec - bounds.startSec) / daySpan) * 100).toFixed(2),
          widthPct: Math.max(0.35, +((dur / daySpan) * 100).toFixed(2)),
          startHm: formatHm(startSec, tz),
          endHm: formatHm(endSec, tz),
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
  const startMin = parseHmToMinutes(schedule?.workStart, 540);
  const endMin = parseHmToMinutes(schedule?.workEnd, 1080);
  const workStartPct = +((startMin / 1440) * 100).toFixed(2);
  const workEndPct = +((endMin / 1440) * 100).toFixed(2);
  const breakOn = Boolean(schedule?.breakEnabled);
  const bStartMin = parseHmToMinutes(schedule?.breakStart, 720);
  const bEndMin = parseHmToMinutes(schedule?.breakEnd, 780);
  const breakStartPct = +((bStartMin / 1440) * 100).toFixed(2);
  const breakEndPct = +((bEndMin / 1440) * 100).toFixed(2);

  return {
    ...baseCard,
    rangeTotalSec,
    rangeFormatted: formatShortHm(rangeTotalSec),
    withinShiftSec,
    duringBreakSec,
    outsideShiftSec,
    all24hRangeSec,
    workStartPct,
    workEndPct,
    breakEnabled: breakOn,
    breakStartPct,
    breakEndPct,
    meetingSec: rangeSummary.meetingSec,
    manualSec: rangeSummary.manualSec,
    focusedOnlySec,
    meetingPct: safePct(rangeSummary.meetingSec, rangeTotalSec),
    activeInputPct: rangeSummary.activeInputPct,
    maxIdleSecObserved: rangeSummary.maxIdleSecObserved,
    clockIn: formatHm(firstRangeTs, tz),
    clockOut: formatHm(lastRangeEndTs, tz),
    shiftSpanSec: rangeSummary.shiftSpanSec,
    activeDays: activeDaySet.size,
    riskLevel,
    anchorDateIso,
    timelineBlocks,
    topActivities,
  };
}
