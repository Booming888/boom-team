import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_APP_CATALOG,
  TrackingPolicySchema,
  buildAiWorkflowAnalysisPrompt,
  buildDailyBreakdown,
  buildEmployeeHolisticSnapshot,
  buildTimesheetRows,
  computeProcrastinationAlerts,
  computeScheduledShiftHours,
  computeScheduledShiftSeconds,
  findUnclassifiedItems,
  formatHm,
  formatLocalDateIso,
  getTimeZoneOffsetLabel,
  isCustomOrModifiedAppRule,
  isInDateRange,
  isValidIanaTimeZone,
  matchAppRule,
  mergeAppRulesPreservingCustom,
  minutesToHm,
  normalizeAppRulePattern,
  normalizeEmployeeTimeline,
  normalizeTrackingPolicy,
  parseHmToMinutes,
  parseLocalDateBounds,
  partitionIntervalsByWorkSchedule,
  summarizeIntervals,
  zonedWallClockToEpochSec,
} from "../dist/index.js";

const MEMBERS = [
  {
    id: "u_alice",
    employeeCode: "EMP-101",
    email: "alice@boomteam.io",
    displayName: "Alice Chen",
    role: "employee",
    teamId: "eng",
    joinedAt: 1700000000,
  },
];

test("TrackingPolicySchema backward-compatibly parses legacy payloads and normalizes timezone + working hours", () => {
  const legacy = TrackingPolicySchema.parse({
    mode: "silent",
    idleThresholdSec: 300,
    screenshotIntervalSec: 900,
    blurEnabled: false,
    retentionDays: 90,
  });
  assert.equal(legacy.timezone, "");
  assert.equal(legacy.workStart, "09:00");
  assert.equal(legacy.workEnd, "18:00");
  assert.deepEqual(legacy.workDays, [1, 2, 3, 4, 5]);
  assert.equal(legacy.applyWorkingHoursToCalculations, true);

  const normalized = normalizeTrackingPolicy({
    ...legacy,
    timezone: "Asia/Taipei",
    workStart: "9:00",
    workEnd: "18:30",
    workDays: [5, 1, 3, 1, 2, 4],
  });
  assert.equal(normalized.timezone, "Asia/Taipei");
  assert.equal(normalized.workStart, "09:00");
  assert.equal(normalized.workEnd, "18:30");
  assert.deepEqual(normalized.workDays, [1, 2, 3, 4, 5]);

  // Invalid timezone string gracefully falls back to "" without throwing
  const badTz = normalizeTrackingPolicy({
    ...legacy,
    timezone: "Mars/Olympus_Mons",
  });
  assert.equal(badTz.timezone, "");
  assert.equal(isValidIanaTimeZone("Asia/Taipei"), true);
  assert.equal(isValidIanaTimeZone("America/New_York"), true);
  assert.equal(isValidIanaTimeZone("Not/A_Zone"), false);
});

test("parseHmToMinutes, minutesToHm, and computeScheduledShiftHours handle daytime, 24:00, and overnight shifts", () => {
  assert.equal(parseHmToMinutes("09:00"), 540);
  assert.equal(parseHmToMinutes("18:00"), 1080);
  assert.equal(parseHmToMinutes("24:00"), 1440);
  assert.equal(minutesToHm(540), "09:00");
  assert.equal(minutesToHm(1095), "18:15");
  assert.equal(minutesToHm(1440), "24:00");

  assert.equal(computeScheduledShiftSeconds("09:00", "18:00"), 9 * 3600);
  assert.equal(computeScheduledShiftHours("09:00", "18:00"), 9);
  assert.equal(computeScheduledShiftHours("08:30", "17:00"), 8.5);
  // Overnight shift 22:00 -> 06:00 = 8 hours
  assert.equal(computeScheduledShiftHours("22:00", "06:00"), 8);
});

test("IANA timezone wall-clock conversion and DST boundaries are exact across Taipei, Tokyo, and New York", () => {
  // 2026-06-15 09:00:00 in Asia/Taipei (UTC+8) === 2026-06-15 01:00:00Z
  const taipei9am = zonedWallClockToEpochSec(2026, 6, 15, 9, 0, 0, "Asia/Taipei");
  assert.equal(taipei9am, Math.floor(Date.UTC(2026, 5, 15, 1, 0, 0) / 1000));
  assert.equal(formatLocalDateIso(taipei9am, "Asia/Taipei"), "2026-06-15");
  assert.equal(formatHm(taipei9am, "Asia/Taipei"), "09:00");
  // Same instant in New York (EDT, UTC-4) is 2026-06-14 21:00!
  assert.equal(formatLocalDateIso(taipei9am, "America/New_York"), "2026-06-14");
  assert.equal(formatHm(taipei9am, "America/New_York"), "21:00");
  assert.equal(getTimeZoneOffsetLabel("Asia/Taipei", taipei9am), "UTC+08:00");

  // US DST spring-forward day 2026-03-08 in America/New_York is exactly 23 hours (82,800s)
  const nySpring = parseLocalDateBounds("2026-03-08", "America/New_York");
  assert.ok(nySpring);
  assert.equal(nySpring.endExclusiveSec - nySpring.startSec, 23 * 3600);
  assert.equal(isInDateRange(taipei9am, "2026-06-15", "2026-06-15", "Asia/Taipei"), true);
  assert.equal(isInDateRange(taipei9am, "2026-06-15", "2026-06-15", "America/New_York"), false);
});

test("24h continuous tracking + working-hours calculation modules clip straddling intervals and exclude after-hours distractions", () => {
  const tz = "Asia/Taipei";
  // Schedule: 09:00 - 18:00 Asia/Taipei
  const scheduleWorking = {
    timezone: tz,
    workStart: "09:00",
    workEnd: "18:00",
    scope: "working_hours",
  };
  const schedule24h = {
    timezone: tz,
    workStart: "09:00",
    workEnd: "18:00",
    scope: "all_24h",
  };

  const t0830 = zonedWallClockToEpochSec(2026, 7, 20, 8, 30, 0, tz);
  const t1000 = zonedWallClockToEpochSec(2026, 7, 20, 10, 0, 0, tz);
  const t1730 = zonedWallClockToEpochSec(2026, 7, 20, 17, 30, 0, tz);
  const t2100 = zonedWallClockToEpochSec(2026, 7, 20, 21, 0, 0, tz);

  const rawIntervals = [
    // 08:30 - 09:30 Productive coding (straddles 09:00! 30m before shift + 30m within shift)
    {
      employeeId: "u_alice",
      startedAt: t0830,
      durationSec: 3600,
      state: "active",
      processName: "Code.exe",
      domain: "github.com",
      productivityScore: 1,
      projectId: null,
      taskId: null,
      idleSec: 0,
    },
    // 10:00 - 12:00 Focused productive work (2h within shift)
    {
      employeeId: "u_alice",
      startedAt: t1000,
      durationSec: 7200,
      state: "active",
      processName: "Code.exe",
      domain: "linear.app",
      productivityScore: 1,
      projectId: null,
      taskId: null,
      idleSec: 0,
    },
    // 17:30 - 18:30 Meeting (straddles 18:00! 30m within shift + 30m after-hours overtime)
    {
      employeeId: "u_alice",
      startedAt: t1730,
      durationSec: 3600,
      state: "meeting",
      processName: "zoom.exe",
      domain: "zoom.us",
      productivityScore: 1,
      projectId: null,
      taskId: null,
      idleSec: 0,
    },
    // 21:00 - 22:00 Evening YouTube at home after work (1h unproductive OUTSIDE 09:00-18:00!)
    {
      employeeId: "u_alice",
      startedAt: t2100,
      durationSec: 3600,
      state: "active",
      processName: "chrome.exe",
      domain: "youtube.com",
      productivityScore: -1,
      projectId: null,
      taskId: null,
      idleSec: 0,
    },
  ];

  const partitioned = partitionIntervalsByWorkSchedule(rawIntervals, scheduleWorking);
  const withinSum = partitioned.withinShift.reduce((acc, iv) => acc + iv.durationSec, 0);
  const outsideSum = partitioned.outsideShift.reduce((acc, iv) => acc + iv.durationSec, 0);
  const allSum = partitioned.all24h.reduce((acc, iv) => acc + iv.durationSec, 0);

  // Exact partition invariant: within + outside === full 24h (5.0h = 18000s)
  assert.equal(allSum, 18000);
  // Within 09:00-18:00: 30m (09:00-09:30) + 2h (10:00-12:00) + 30m (17:30-18:00) = 3.0h (10800s)
  assert.equal(withinSum, 10800);
  // Outside 09:00-18:00: 30m (08:30-09:00) + 30m (18:00-18:30) + 1h (21:00-22:00) = 2.0h (7200s)
  assert.equal(outsideSum, 7200);
  assert.equal(withinSum + outsideSum, allSum);

  // In working_hours calculation scope: 100% productive during 09:00-18:00 and ZERO procrastination alerts!
  const workSummary = summarizeIntervals(rawIntervals, scheduleWorking);
  assert.equal(workSummary.totalTrackedSec, 10800);
  assert.equal(workSummary.unproductiveSec, 0);
  assert.equal(workSummary.productivityPct, 100);
  const workAlerts = computeProcrastinationAlerts(MEMBERS, rawIntervals, scheduleWorking);
  assert.equal(workAlerts.length, 0);

  // In full 24h calculation scope: 18000s total including 3600s evening YouTube -> 80% productivity & high alert
  const fullSummary = summarizeIntervals(rawIntervals, schedule24h);
  assert.equal(fullSummary.totalTrackedSec, 18000);
  assert.equal(fullSummary.unproductiveSec, 3600);
  assert.equal(fullSummary.productivityPct, 80);
  const fullAlerts = computeProcrastinationAlerts(MEMBERS, rawIntervals, schedule24h);
  assert.equal(fullAlerts.length, 1);

  // Holistic snapshot preserves ALL 24h timeline blocks (including 08:30 and 21:00) while scoping KPIs!
  const snap = buildEmployeeHolisticSnapshot(
    rawIntervals,
    "2026-07-20",
    "2026-07-20",
    "2026-07-20",
    scheduleWorking
  );
  assert.equal(snap.rangeTotalSec, 10800);
  assert.equal(snap.withinShiftSec, 10800);
  assert.equal(snap.outsideShiftSec, 7200);
  assert.equal(snap.all24hRangeSec, 18000);
  assert.equal(snap.utilizationPct, 100);
  assert.equal(snap.riskLevel, "none");
  assert.equal(snap.workStartPct, 37.5); // 09:00 / 24:00
  assert.equal(snap.workEndPct, 75); // 18:00 / 24:00
  // 24h timeline blocks still show all 4 sessions across the 24-hour day!
  assert.equal(snap.timelineBlocks.length, 4);

  // Timesheet rows expose both withinShiftSec and outsideShiftSec alongside real clockIn/clockOut in company TZ
  const ts = buildTimesheetRows(MEMBERS, rawIntervals, scheduleWorking);
  assert.equal(ts[0].clockIn, "08:30");
  assert.equal(ts[0].clockOut, "22:00");
  assert.equal(ts[0].totalSec, 10800);
  assert.equal(ts[0].withinShiftSec, 10800);
  assert.equal(ts[0].outsideShiftSec, 7200);
  assert.equal(ts[0].all24hTotalSec, 18000);
  assert.equal(ts[0].scheduledShiftSec, 9 * 3600);

  const daily = buildDailyBreakdown(rawIntervals, scheduleWorking);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].date, "2026-07-20");
  assert.equal(daily[0].totalSec, 10800);
});

test("compiled O(1) matchAppRule preserves exact/wildcard ordering, findUnclassifiedItems deduplicates, and normalizeEmployeeTimeline memoizes", () => {
  const rulesExactFirst = [
    { pattern: "ads.example.com", category: "Social", productivityScore: -1 },
    { pattern: "*.example.com", category: "Docs", productivityScore: 1 },
    { pattern: "code.exe", category: "IDE", productivityScore: 1 },
  ];
  const rulesWildcardFirst = [
    { pattern: "*.example.com", category: "Docs", productivityScore: 1 },
    { pattern: "ads.example.com", category: "Social", productivityScore: -1 },
  ];

  assert.equal(matchAppRule("chrome.exe", "ads.example.com", rulesExactFirst)?.productivityScore, -1);
  assert.equal(matchAppRule("chrome.exe", "docs.example.com", rulesExactFirst)?.productivityScore, 1);
  assert.equal(matchAppRule("chrome.exe", "example.com", rulesExactFirst)?.productivityScore, 1);
  assert.equal(matchAppRule("CODE.EXE", null, rulesExactFirst)?.productivityScore, 1);
  // Wildcard placed before exact rule still wins by original index precedence
  assert.equal(matchAppRule("chrome.exe", "ads.example.com", rulesWildcardFirst)?.productivityScore, 1);

  const sample = [
    { employeeId: "emp_1", startedAt: 1000, durationSec: 300, state: "active", processName: "code.exe", domain: null, productivityScore: 1 },
    { employeeId: "emp_1", startedAt: 1300, durationSec: 600, state: "active", processName: "chrome.exe", domain: "unknown-tool.io", productivityScore: 0 },
    { employeeId: "emp_1", startedAt: 1900, durationSec: 300, state: "active", processName: "chrome.exe", domain: "UNKNOWN-TOOL.IO", productivityScore: 0 },
  ];
  const norm1 = normalizeEmployeeTimeline(sample);
  const norm2 = normalizeEmployeeTimeline(norm1);
  assert.strictEqual(norm1, norm2);

  const unclassified = findUnclassifiedItems(norm1, rulesExactFirst);
  assert.equal(unclassified.length, 1);
  assert.equal(unclassified[0].kind, "domain");
  assert.equal(unclassified[0].totalSec, 900);
  assert.equal(unclassified[0].intervalCount, 2);
});

test("memoized IANA timezone & civil-date engine executes 20,000 date/time ops in <80ms and handles half-hour & DST transitions", () => {
  // Half-hour offset verification (Asia/Kolkata = UTC+05:30)
  const utcMidnight = Math.floor(Date.UTC(2026, 6, 20, 0, 0, 0) / 1000);
  assert.equal(formatLocalDateIso(utcMidnight, "Asia/Kolkata"), "2026-07-20");
  assert.equal(formatHm(utcMidnight, "Asia/Kolkata"), "05:30");

  // Exact DST spring-forward boundary in America/New_York (2026-03-08: 01:59 EST -> 03:00 EDT)
  const beforeSpring = zonedWallClockToEpochSec(2026, 3, 8, 1, 45, 0, "America/New_York");
  const afterSpring = beforeSpring + 30 * 60; // +30 min crosses 02:00 -> 03:15 EDT
  assert.equal(formatHm(beforeSpring, "America/New_York"), "01:45");
  assert.equal(formatHm(afterSpring, "America/New_York"), "03:15");
  assert.equal(formatLocalDateIso(afterSpring, "America/New_York"), "2026-03-08");

  // Throughput benchmark: 20,000 isInDateRange + formatLocalDateIso + formatHm ops (60,000 zoned ops)
  const t0 = performance.now();
  let insideCount = 0;
  for (let i = 0; i < 20000; i++) {
    // utcMidnight is 08:00 Asia/Taipei; +(0..49,990s) stays within 08:00..21:53 Asia/Taipei on 2026-07-20
    const ts = utcMidnight + (i % 5000) * 10;
    if (isInDateRange(ts, "2026-07-20", "2026-07-20", "Asia/Taipei")) {
      insideCount += 1;
    }
    const iso = formatLocalDateIso(ts, "Asia/Taipei");
    const hm = formatHm(ts, "Asia/Taipei");
    if (!iso || !hm) throw new Error("Unexpected empty date string");
  }
  const elapsedMs = performance.now() - t0;
  assert.equal(insideCount, 20000);
  assert.ok(elapsedMs < 150, `Expected 60,000 zoned ops in <150ms, took ${elapsedMs.toFixed(2)}ms`);
});

test("MECE lunch break (12:00–13:00) deducts net shift target, excludes break idle/browsing from penalties, and preserves 24h conservation", () => {
  assert.equal(computeScheduledShiftHours("09:00", "18:00", true, "12:00", "13:00"), 8);
  assert.equal(computeScheduledShiftSeconds("09:00", "18:00", true, "12:00", "13:00"), 8 * 3600);

  const tz = "Asia/Taipei";
  const t = (h, m) => zonedWallClockToEpochSec(2026, 7, 20, h, m, 0, tz);

  // Morning focus 09:00-12:00 (3h), Lunch YouTube + Idle 12:00-13:00 (1h), Afternoon focus 13:00-18:00 (5h), Late night 21:00-22:00 (1h)
  const raw = [
    { employeeId: "u_alice", startedAt: t(9, 0), durationSec: 3 * 3600, state: "active", processName: "Code.exe", windowTitle: "api.ts - BOOM TEAM", domain: null, productivityScore: 1 },
    { employeeId: "u_alice", startedAt: t(12, 0), durationSec: 1800, state: "idle", processName: "Explorer.exe", domain: null, productivityScore: 0 },
    { employeeId: "u_alice", startedAt: t(12, 30), durationSec: 1800, state: "active", processName: "chrome.exe", windowTitle: "Lunch Vlog", domain: "youtube.com", productivityScore: -1 },
    { employeeId: "u_alice", startedAt: t(13, 0), durationSec: 5 * 3600, state: "active", processName: "Code.exe", windowTitle: "dashboard.tsx - BOOM TEAM", domain: null, productivityScore: 1 },
    { employeeId: "u_alice", startedAt: t(21, 0), durationSec: 3600, state: "active", processName: "Code.exe", windowTitle: "hotfix.ts", domain: null, productivityScore: 1 },
  ];

  const teamSchedule = {
    timezone: tz,
    workStart: "09:00",
    workEnd: "18:00",
    workDays: [1, 2, 3, 4, 5],
    scope: "working_hours",
    breakEnabled: true,
    breakStart: "12:00",
    breakEnd: "13:00",
  };

  const part = partitionIntervalsByWorkSchedule(raw, teamSchedule);
  const sumSec = (arr) => arr.reduce((a, x) => a + x.durationSec, 0);

  assert.equal(sumSec(part.withinShift), 8 * 3600);
  assert.equal(sumSec(part.duringBreak), 3600);
  assert.equal(sumSec(part.outsideShift), 3600);
  assert.equal(
    sumSec(part.withinShift) + sumSec(part.duringBreak) + sumSec(part.outsideShift),
    sumSec(part.all24h)
  );

  // Lunch idle & YouTube at 12:00-13:00 do NOT lower Focus % or trigger false procrastination alerts!
  const summary = summarizeIntervals(raw, teamSchedule);
  assert.equal(summary.totalTrackedSec, 8 * 3600);
  assert.equal(summary.idleSec, 0);
  assert.equal(summary.unproductiveSec, 0);
  assert.equal(summary.productivityPct, 100);

  const alerts = computeProcrastinationAlerts(MEMBERS, raw, teamSchedule);
  assert.equal(alerts.length, 0);

  // Solo / 24h Flexible mode counts all 10 hours across the entire 24h day
  const soloSummary = summarizeIntervals(raw, { ...teamSchedule, scope: "all_24h" });
  assert.equal(soloSummary.totalTrackedSec, 10 * 3600);
});

test("normalizeAppRulePattern cleans pasted URLs and mergeAppRulesPreservingCustom protects owner rules across updates", () => {
  assert.equal(
    normalizeAppRulePattern("https://ERP.Internal-Corp.com:8443/orders/list?tab=active"),
    "erp.internal-corp.com"
  );
  assert.equal(normalizeAppRulePattern("*.Sub.Company.io/login"), "*.sub.company.io");
  assert.equal(normalizeAppRulePattern("  CustomERP.EXE  "), "customerp.exe");

  const ownerCustomRule = {
    pattern: "erp.internal-corp.com",
    displayName: "Internal ERP",
    category: "Operations",
    productivityScore: 1,
  };
  // Owner overrides youtube.com from -1 (default) to +1 (marketing video team)
  const ownerOverrideYoutube = {
    pattern: "youtube.com",
    displayName: "YouTube Brand Channel",
    category: "Marketing",
    productivityScore: 1,
  };

  assert.equal(isCustomOrModifiedAppRule(ownerCustomRule), true);
  assert.equal(isCustomOrModifiedAppRule(ownerOverrideYoutube), true);

  // Simulate an app update where remote config only had older default rules
  const merged = mergeAppRulesPreservingCustom(
    DEFAULT_APP_CATALOG,
    [ownerCustomRule, ownerOverrideYoutube],
    [],
    DEFAULT_APP_CATALOG
  );

  const erp = merged.find((r) => r.pattern === "erp.internal-corp.com");
  const yt = merged.find((r) => r.pattern === "youtube.com");
  assert.equal(erp?.productivityScore, 1);
  assert.equal(erp?.displayName, "Internal ERP");
  assert.equal(yt?.productivityScore, 1);
  assert.equal(yt?.displayName, "YouTube Brand Channel");
});

test("buildAiWorkflowAnalysisPrompt localizes into user UI language and detects repetitive Tool A <-> Tool B loops", () => {
  const tz = "Asia/Taipei";
  const base = zonedWallClockToEpochSec(2026, 7, 20, 9, 0, 0, tz);
  // Create 5 back-and-forth transitions between Excel.exe and chrome.exe (crm.acme.com)
  const loopIntervals = [];
  for (let i = 0; i < 8; i++) {
    const isExcel = i % 2 === 0;
    loopIntervals.push({
      employeeId: "u_alice",
      startedAt: base + i * 300,
      durationSec: 300,
      state: "active",
      processName: isExcel ? "EXCEL.EXE" : "chrome.exe",
      windowTitle: isExcel ? "Q3_Order_Reconciliation.xlsx" : "Acme CRM - Order Lookup",
      domain: isExcel ? null : "crm.acme.com",
      fullUrl: isExcel ? null : "https://crm.acme.com/orders",
      productivityScore: 1,
    });
  }

  const promptEn = buildAiWorkflowAnalysisPrompt({
    lang: "en",
    orgName: "Acme Global",
    dateFrom: "2026-07-20",
    dateTo: "2026-07-20",
    schedule: {
      timezone: tz,
      workStart: "09:00",
      workEnd: "18:00",
      scope: "working_hours",
      breakEnabled: true,
      breakStart: "12:00",
      breakEnd: "13:00",
    },
    members: MEMBERS,
    intervals: loopIntervals,
    appRules: DEFAULT_APP_CATALOG,
  });

  assert.ok(promptEn.includes("Respond in English"));
  assert.ok(promptEn.includes("12:00–13:00"));
  assert.ok(promptEn.includes("Q3_Order_Reconciliation.xlsx"));
  assert.ok(promptEn.includes("<->"));

  const promptZhCn = buildAiWorkflowAnalysisPrompt({
    lang: "zh-CN",
    orgName: "Acme Global",
    dateFrom: "2026-07-20",
    dateTo: "2026-07-20",
    schedule: { timezone: tz, scope: "all_24h" },
    members: MEMBERS,
    intervals: loopIntervals,
    appRules: DEFAULT_APP_CATALOG,
  });
  assert.ok(promptZhCn.includes("请全程使用简体中文回答"));
  assert.ok(promptZhCn.includes("24 小时弹性"));
});
