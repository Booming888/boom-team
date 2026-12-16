import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDailyBreakdown,
  buildEmployeeHolisticSnapshot,
  buildGumroadCheckoutUrl,
  buildTimesheetRows,
  calculateSubscriptionPricing,
  compareSemver,
  computePeriodDelta,
  computeProcrastinationAlerts,
  DEFAULT_APP_CATALOG,
  escapeCsvCell,
  exportTimesheetCsv,
  exportTimesheetJson,
  findUnclassifiedItems,
  formatHm,
  formatHms,
  formatShortHm,
  getPreviousDateRange,
  isInDateRange,
  isInSelectedDate,
  matchAppRule,
  normalizeEmployeeTimeline,
  parseLocalDateBounds,
  safePct,
  sanitizeInterval,
  scopedMembersForViewer,
  summarizeEmployeeCardMetrics,
  summarizeIntervals,
  validateManualTimeWindow,
} from "../dist/index.js";

const MEMBERS = [
  { id: "u_owner", employeeCode: "MGR-001", email: "ceo@acme.com", displayName: "Owner", role: "owner", teamId: "eng", joinedAt: 1700000000 },
  { id: "u_mgr", employeeCode: "EMP-001", email: "lead@acme.com", displayName: "Lead", role: "team_manager", teamId: "sales", joinedAt: 1700000100 },
  { id: "u_e1", employeeCode: "EMP-002", email: "", displayName: "Alice", role: "employee", teamId: "sales", joinedAt: 1700000200 },
  { id: "u_e2", employeeCode: "EMP-003", email: "bob@acme.com", displayName: "Bob", role: "employee", teamId: "eng", joinedAt: 1700000300 },
];

function localEpoch(year, month, day, hour = 0, min = 0, sec = 0) {
  return Math.floor(new Date(year, month - 1, day, hour, min, sec, 0).getTime() / 1000);
}

test("summarizeIntervals enforces exact additive invariants with zero NaN or double-counting", () => {
  const base = localEpoch(2026, 12, 16, 9, 0, 0);
  const intervals = [
    // 09:00-10:00 Productive (3600s)
    { employeeId: "u_e1", startedAt: base, durationSec: 3600, state: "active", processName: "Code.exe", domain: "github.com", productivityScore: 1, projectId: null, taskId: null, idleSec: 5 },
    // 09:30-10:30 Overlapping Meeting -> only 10:00-10:30 (1800s) should count after trim!
    { employeeId: "u_e1", startedAt: base + 1800, durationSec: 3600, state: "meeting", processName: "zoom.exe", domain: "zoom.us", productivityScore: 1, projectId: null, taskId: null, idleSec: 120 },
    // 11:00-11:30 Idle (1800s) -> 30m offline gap between 10:30 and 11:00
    { employeeId: "u_e1", startedAt: base + 7200, durationSec: 1800, state: "idle", processName: "chrome.exe", domain: "youtube.com", productivityScore: -1, projectId: null, taskId: null, idleSec: 1800 },
    // 11:30-12:00 Unproductive active (1800s)
    { employeeId: "u_e1", startedAt: base + 9000, durationSec: 1800, state: "active", processName: "chrome.exe", domain: "youtube.com", productivityScore: -1, projectId: null, taskId: null, idleSec: 10 },
    // 12:00-12:30 Manual Approved (1800s)
    { employeeId: "u_e1", startedAt: base + 10800, durationSec: 1800, state: "manual_approved", processName: "Manual Entry", domain: null, productivityScore: 1, projectId: null, taskId: null, idleSec: 0 },
    // 12:30-13:00 Neutral (1800s)
    { employeeId: "u_e1", startedAt: base + 12600, durationSec: 1800, state: "active", processName: "explorer.exe", domain: null, productivityScore: 0, projectId: null, taskId: null, idleSec: 0 },
  ];

  const s = summarizeIntervals(intervals);
  assert.equal(s.productiveSec, 3600);
  assert.equal(s.meetingSec, 1800);
  assert.equal(s.idleSec, 1800);
  assert.equal(s.unproductiveSec, 1800);
  assert.equal(s.manualSec, 1800);
  assert.equal(s.neutralSec, 1800);

  // Exact sum invariant
  assert.equal(
    s.totalTrackedSec,
    s.productiveSec + s.meetingSec + s.manualSec + s.neutralSec + s.idleSec + s.unproductiveSec
  );
  assert.equal(s.totalTrackedSec, 12600);
  assert.equal(s.activeWorkedSec, 10800);
  assert.equal(s.focusedWorkSec, 7200);
  // Shift span 09:00 -> 13:00 = 4h = 14400s, offline gap = 1800s (10:30 -> 11:00)
  assert.equal(s.shiftSpanSec, 14400);
  assert.equal(s.offlineGapSec, 1800);
  assert.equal(s.shiftSpanSec, s.totalTrackedSec + s.offlineGapSec);
  // 7200 / 12600 = 57.14% -> 57%
  assert.equal(s.productivityPct, 57);

  // Timesheets and DailyBreakdown MUST produce the exact same numbers as summarizeIntervals!
  const tsRows = buildTimesheetRows([MEMBERS[2]], intervals);
  assert.equal(tsRows[0].totalSec, s.totalTrackedSec);
  assert.equal(tsRows[0].spanSec, s.shiftSpanSec);
  assert.equal(tsRows[0].offlineGapSec, s.offlineGapSec);
  assert.equal(tsRows[0].productivityPct, s.productivityPct);

  const daily = buildDailyBreakdown(intervals);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].totalSec, s.totalTrackedSec);
  assert.equal(daily[0].shiftSpanSec, s.shiftSpanSec);
  assert.equal(daily[0].productivityPct, s.productivityPct);
});

test("sanitizeInterval and summarizeIntervals safely ignore legacy/null/corrupted/NaN rows", () => {
  assert.equal(sanitizeInterval(null), null);
  assert.equal(sanitizeInterval({ employeeId: "", startedAt: 1700000000, durationSec: 60 }), null);
  assert.equal(sanitizeInterval({ employeeId: "u1", startedAt: Number.NaN, durationSec: 60 }), null);
  assert.equal(sanitizeInterval({ employeeId: "u1", startedAt: 1700000000, durationSec: -30 }), null);
  assert.equal(sanitizeInterval({ employeeId: "u1", startedAt: 1700000000, durationSec: Number.POSITIVE_INFINITY }), null);

  // Legacy 8-tuple row missing windowTitle, fullUrl, idleSec, with unknown legacy state string
  const legacyClean = sanitizeInterval({
    employeeId: "u_e1",
    startedAt: 1700000000,
    durationSec: 120,
    state: "legacy_working",
    productivityScore: 99,
  });
  assert.ok(legacyClean);
  assert.equal(legacyClean.state, "active");
  assert.equal(legacyClean.productivityScore, 1);
  assert.equal(legacyClean.idleSec, 0);

  // Zero-data range produces exact zeros (no NaN / Infinity)
  const empty = summarizeIntervals([]);
  assert.equal(empty.totalTrackedSec, 0);
  assert.equal(empty.productivityPct, 0);
  assert.equal(empty.activeInputPct, 0);
  assert.equal(formatHms(Number.NaN), "00:00:00");
  assert.equal(formatHms(-100), "00:00:00");
  assert.equal(formatHm(0), "--:--");
  assert.equal(safePct(50, 0), 0);
});

test("same-timestamp collision prioritizes manual_approved > meeting > active > idle", () => {
  const ts = localEpoch(2026, 12, 16, 10, 0, 0);
  const merged = normalizeEmployeeTimeline([
    { employeeId: "u_e1", startedAt: ts, durationSec: 600, state: "idle", productivityScore: 0 },
    { employeeId: "u_e1", startedAt: ts, durationSec: 600, state: "manual_approved", productivityScore: 1 },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].state, "manual_approved");
});

test("local date boundaries are exact at midnight and compute previous ranges properly", () => {
  const bounds = parseLocalDateBounds("2026-12-16");
  assert.ok(bounds);
  assert.equal(isInSelectedDate(bounds.startSec - 1, "2026-12-16"), false);
  assert.equal(isInSelectedDate(bounds.startSec, "2026-12-16"), true);
  assert.equal(isInSelectedDate(bounds.endExclusiveSec - 1, "2026-12-16"), true);
  assert.equal(isInSelectedDate(bounds.endExclusiveSec, "2026-12-16"), false);

  // Invalid date string safely rejected
  assert.equal(parseLocalDateBounds("2026-02-31"), null);

  // Reversed from/to still matches inclusively
  assert.equal(isInDateRange(bounds.startSec + 3600, "2026-12-17", "2026-12-15"), true);

  // Previous date range calculation
  assert.deepEqual(getPreviousDateRange("2026-12-16", "2026-12-16"), {
    from: "2026-12-15",
    to: "2026-12-15",
    daySpan: 1,
  });
  assert.deepEqual(getPreviousDateRange("2026-12-10", "2026-12-16"), {
    from: "2026-12-03",
    to: "2026-12-09",
    daySpan: 7,
  });
});

test("CSV export neutralizes spreadsheet formula injection and JSON export preserves schema", () => {
  assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), `"'=CMD|' /C calc'!A0"`);
  assert.equal(escapeCsvCell("+SUM(A1:A2)"), `"'+SUM(A1:A2)"`);
  const rows = buildTimesheetRows(
    [{ ...MEMBERS[2], displayName: "=HYPERLINK(\"evil\")" }],
    []
  );
  const csv = exportTimesheetCsv(rows, "2026-12-16");
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes(`"'=HYPERLINK(""evil"")"`));

  const jsonParsed = JSON.parse(exportTimesheetJson(rows, "2026-12-16"));
  assert.equal(jsonParsed.schema, "boomteam-timesheets-v2");
  assert.equal(jsonParsed.rowCount, 1);
});

test("SemVer, pricing, manual time validation, RBAC scoping, and procrastination alerts work accurately", () => {
  assert.equal(compareSemver("1.10.0", "1.2.0"), 1);
  assert.equal(compareSemver("1.1.4", "1.0.9"), 1);
  assert.equal(compareSemver("v1.1.4", "1.1.4"), 0);
  assert.equal(compareSemver("1.0.8", "1.1.4"), -1);

  const monthly = calculateSubscriptionPricing(10, "monthly");
  assert.equal(monthly.monthlyTotal, 100);
  assert.equal(monthly.annualSavingsVsMonthly, 0);

  const annual = calculateSubscriptionPricing(10, "annual");
  assert.equal(annual.monthlyTotal, 80);
  assert.equal(annual.annualBilledTotal, 960);
  assert.equal(annual.annualSavingsVsMonthly, 240);
  assert.equal(annual.savingsPct, 20);
  assert.equal(calculateSubscriptionPricing(Number.NaN, "monthly").seatCount, 1);

  assert.equal(validateManualTimeWindow(1000, 900).ok, false);
  assert.equal(validateManualTimeWindow(1000, 1030).ok, false);
  assert.deepEqual(validateManualTimeWindow(1000, 2800), { ok: true, durationSec: 1800 });

  assert.equal(scopedMembersForViewer(MEMBERS, MEMBERS[0]).length, 4);
  assert.equal(scopedMembersForViewer(MEMBERS, MEMBERS[1]).length, 2);
  assert.equal(scopedMembersForViewer(MEMBERS, MEMBERS[2]).length, 1);

  const base = localEpoch(2026, 12, 16, 14, 0, 0);
  const alerts = computeProcrastinationAlerts(MEMBERS, [
    { employeeId: "u_e2", startedAt: base, durationSec: 2000, state: "active", processName: "chrome.exe", domain: "youtube.com", productivityScore: -1 },
  ]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].risk, "high");
  assert.equal(alerts[0].topDistractions[0].name, "youtube.com");

  const unmatched = findUnclassifiedItems(
    [{ employeeId: "u_e2", startedAt: base, durationSec: 300, state: "active", processName: "proprietary-erp.exe", domain: "erp.internal.local", productivityScore: 0 }],
    DEFAULT_APP_CATALOG
  );
  assert.equal(unmatched.length, 1);
  assert.equal(unmatched[0].identifier, "erp.internal.local");

  assert.ok(matchAppRule("chrome.exe", "sub.github.com", [{ pattern: "*.github.com", displayName: "GitHub", category: "Dev", productivityScore: 1 }]));
  assert.deepEqual(computePeriodDelta(80, 60), { delta: 20, pctChange: 33, direction: "up" });
  assert.deepEqual(computePeriodDelta(50, 0), { delta: 50, pctChange: null, direction: "up" });
});

test("buildGumroadCheckoutUrl injects wanted, clamped quantity, email, and workspace_id", () => {
  const url = buildGumroadCheckoutUrl({
    productUrl: "https://gumroad.com/l/boom-team",
    quantity: 12,
    email: "owner@nfyo.com",
    workspaceId: "org_123456",
  });
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("wanted"), "true");
  assert.equal(parsed.searchParams.get("quantity"), "12");
  assert.equal(parsed.searchParams.get("email"), "owner@nfyo.com");
  assert.equal(parsed.searchParams.get("workspace_id"), "org_123456");

  // Clamps NaN/negative seats safely to 1
  const fallback = new URL(
    buildGumroadCheckoutUrl({
      productUrl: "https://gumroad.com/l/boom-team",
      quantity: Number.NaN,
    })
  );
  assert.equal(fallback.searchParams.get("quantity"), "1");
  assert.equal(fallback.searchParams.get("wanted"), "true");
});

test("formatShortHm and summarizeEmployeeCardMetrics produce exact Mon-Sun sparkline & stacked bar totals", () => {
  assert.equal(formatShortHm(0), "0h 00m");
  assert.equal(formatShortHm(2700), "0h 45m");
  assert.equal(formatShortHm(24120), "6h 42m");
  assert.equal(formatShortHm(Number.NaN), "0h 00m");

  // 2026-12-16 is a Wednesday -> Mon=2026-12-14, Tue=2026-12-15, Wed=2026-12-16, ..., Sun=2026-12-20
  const mon9am = localEpoch(2026, 12, 14, 9, 0, 0);
  const wed9am = localEpoch(2026, 12, 16, 9, 0, 0);
  const empIntervals = [
    // Monday: 2h productive
    { employeeId: "u_e1", startedAt: mon9am, durationSec: 7200, state: "active", processName: "Code.exe", domain: "github.com", productivityScore: 1 },
    // Wednesday (anchor date): 1h productive + 30m neutral + 30m unproductive + 30m idle = 2.5h total (9000s)
    { employeeId: "u_e1", startedAt: wed9am, durationSec: 3600, state: "active", processName: "Code.exe", domain: "github.com", productivityScore: 1 },
    { employeeId: "u_e1", startedAt: wed9am + 3600, durationSec: 1800, state: "active", processName: "explorer.exe", domain: null, productivityScore: 0 },
    { employeeId: "u_e1", startedAt: wed9am + 5400, durationSec: 1800, state: "active", processName: "chrome.exe", domain: "youtube.com", productivityScore: -1 },
    { employeeId: "u_e1", startedAt: wed9am + 7200, durationSec: 1800, state: "idle", processName: "chrome.exe", domain: "youtube.com", productivityScore: -1 },
  ];
  const metrics = summarizeEmployeeCardMetrics(empIntervals, "2026-12-16");

  assert.equal(metrics.dailySec, 9000);
  assert.equal(metrics.weeklySec, 16200);
  assert.equal(metrics.dailyFormatted, "2h 30m");
  assert.equal(metrics.weeklyFormatted, "4h 30m");
  assert.equal(metrics.sparkline.length, 7);
  assert.equal(metrics.sparkline[0].dayLabel, "Mon");
  assert.equal(metrics.sparkline[0].sec, 7200);
  assert.equal(metrics.sparkline[2].dayLabel, "Wed");
  assert.equal(metrics.sparkline[2].sec, 9000);
  assert.equal(metrics.sparkline[2].isAnchorDay, true);
  assert.equal(metrics.sparkline[6].dayLabel, "Sun");

  assert.equal(metrics.productiveSec, 3600);
  assert.equal(metrics.neutralSec, 1800);
  assert.equal(metrics.unproductiveSec, 1800);
  assert.equal(metrics.idleSec, 1800);
  // Focused productive = 3600 / 9000 = 40%
  assert.equal(metrics.utilizationPct, 40);
  assert.equal(
    metrics.productivePct + metrics.neutralPct + metrics.unproductivePct + metrics.idlePct,
    100
  );

  // Zero-activity employee produces safe 0s with 7 Mon-Sun bins and zero NaN
  const emptyCard = summarizeEmployeeCardMetrics([], "2026-12-16");
  assert.equal(emptyCard.dailySec, 0);
  assert.equal(emptyCard.weeklySec, 0);
  assert.equal(emptyCard.utilizationPct, 0);
  assert.equal(emptyCard.sparkline.length, 7);
});

test("buildEmployeeHolisticSnapshot merges 24h mini-timeline blocks, ranks top 3 apps/docs & matches alerts", () => {
  const base = localEpoch(2026, 12, 16, 9, 0, 0);
  const intervals = [
    // Two adjacent productive blocks 09:00-09:30 and 09:30-10:00 -> should merge into 1 block (3600s)
    { employeeId: "u_e1", startedAt: base, durationSec: 1800, state: "active", processName: "Code.exe", domain: "github.com", windowTitle: "analytics.ts — VS Code", productivityScore: 1, idleSec: 5 },
    { employeeId: "u_e1", startedAt: base + 1800, durationSec: 1800, state: "active", processName: "Code.exe", domain: "github.com", windowTitle: "analytics.ts — VS Code", productivityScore: 1, idleSec: 10 },
    // Meeting 10:00-11:00 (3600s)
    { employeeId: "u_e1", startedAt: base + 3600, durationSec: 3600, state: "meeting", processName: "zoom.exe", domain: "zoom.us", windowTitle: "Design Review — Zoom", productivityScore: 1, idleSec: 30 },
    // Distraction 11:00-12:00 (3600s) -> triggers high risk
    { employeeId: "u_e1", startedAt: base + 7200, durationSec: 3600, state: "active", processName: "chrome.exe", domain: "youtube.com", windowTitle: "YouTube — Gaming Mix", productivityScore: -1, idleSec: 5 },
  ];

  const snap = buildEmployeeHolisticSnapshot(intervals, "2026-12-16", "2026-12-16", "2026-12-16");
  assert.equal(snap.rangeTotalSec, 10800);
  assert.equal(snap.focusedOnlySec, 3600);
  assert.equal(snap.meetingSec, 3600);
  assert.equal(snap.unproductiveSec, 3600);
  assert.equal(snap.utilizationPct, 67);
  assert.equal(snap.clockIn, "09:00");
  assert.equal(snap.clockOut, "12:00");
  assert.equal(snap.activeDays, 1);
  assert.equal(snap.riskLevel, "high");

  // Adjacent productive blocks merged -> 3 blocks total (productive, meeting, unproductive)
  assert.equal(snap.timelineBlocks.length, 3);
  assert.equal(snap.timelineBlocks[0].category, "productive");
  assert.equal(snap.timelineBlocks[0].durationSec, 3600);
  assert.equal(snap.timelineBlocks[1].category, "meeting");
  assert.equal(snap.timelineBlocks[2].category, "unproductive");

  // Top 3 activities ranked cleanly
  assert.equal(snap.topActivities.length, 3);
  assert.equal(snap.topActivities[0].durationSec, 3600);

  // Empty employee snapshot is safe (0 NaN)
  const emptySnap = buildEmployeeHolisticSnapshot([], "2026-12-16", "2026-12-16", "2026-12-16");
  assert.equal(emptySnap.rangeTotalSec, 0);
  assert.equal(emptySnap.timelineBlocks.length, 0);
  assert.equal(emptySnap.topActivities.length, 0);
  assert.equal(emptySnap.riskLevel, "none");
  assert.equal(emptySnap.clockIn, "--:--");
});
