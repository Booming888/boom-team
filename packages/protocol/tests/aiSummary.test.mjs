import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkspaceAiDigest,
  detectAiPromptIntent,
  generateDeterministicAiResponse,
  serializeDigestForLlmPrompt,
  sliceIntervalsToEpochWindow,
} from "../dist/index.js";

const MEMBERS = [
  {
    id: "emp_alice",
    employeeCode: "EMP-001",
    email: "alice@acme.com",
    displayName: "Alice Wang",
    role: "owner",
    teamId: "eng",
    joinedAt: 1700000000,
  },
  {
    id: "emp_bob",
    employeeCode: "EMP-002",
    email: "bob@acme.com",
    displayName: "Bob Chen",
    role: "employee",
    teamId: "eng",
    joinedAt: 1700000100,
  },
];

const TEAMS = [{ id: "eng", name: "Engineering" }];
const PROJECTS = [
  {
    id: "proj_core",
    name: "Core Platform",
    billable: true,
    hourlyRate: 120,
    updatedAt: 1700000000,
  },
];

function localEpoch(year, month, day, hour = 0, min = 0, sec = 0) {
  return Math.floor(new Date(year, month - 1, day, hour, min, sec, 0).getTime() / 1000);
}

test("sliceIntervalsToEpochWindow clips straddling intervals accurately for rolling 4h windows", () => {
  const t09 = localEpoch(2026, 12, 17, 9, 0, 0);
  const t10 = localEpoch(2026, 12, 17, 10, 0, 0);
  const t14 = localEpoch(2026, 12, 17, 14, 0, 0);

  const raw = [
    // 09:30 - 10:30 (3600s) straddles 10:00 start -> clipped to 10:00 - 10:30 (1800s)
    {
      employeeId: "emp_alice",
      startedAt: t09 + 1800,
      durationSec: 3600,
      state: "active",
      processName: "Code.exe",
      domain: "github.com",
      productivityScore: 1,
      projectId: "proj_core",
      taskId: null,
      windowTitle: "aiSummary.ts - VS Code",
      idleSec: 20,
    },
    // 13:45 - 14:15 (1800s) straddles 14:00 end -> clipped to 13:45 - 14:00 (900s)
    {
      employeeId: "emp_alice",
      startedAt: t14 - 900,
      durationSec: 1800,
      state: "meeting",
      processName: "zoom.exe",
      domain: "zoom.us",
      productivityScore: 1,
      projectId: "proj_core",
      taskId: null,
      windowTitle: "Sprint Sync",
      idleSec: 0,
    },
  ];

  const sliced = sliceIntervalsToEpochWindow(raw, t10, t14);
  assert.equal(sliced.length, 2);
  assert.equal(sliced[0].startedAt, t10);
  assert.equal(sliced[0].durationSec, 1800);
  assert.equal(sliced[0].idleSec, 10);
  assert.equal(sliced[1].startedAt, t14 - 900);
  assert.equal(sliced[1].durationSec, 900);
});

test("buildWorkspaceAiDigest computes exact 4h, daily, and weekly summaries with off-hours shift fallback", () => {
  const day1 = localEpoch(2026, 12, 16, 0, 0, 0);
  const day2 = localEpoch(2026, 12, 17, 0, 0, 0);

  const intervals = [
    // Day 1: Alice 2h productive
    {
      employeeId: "emp_alice",
      startedAt: day1 + 9 * 3600,
      durationSec: 7200,
      state: "active",
      processName: "Code.exe",
      domain: "github.com",
      productivityScore: 1,
      projectId: "proj_core",
      taskId: null,
      windowTitle: "Backend Engine",
      idleSec: 0,
    },
    // Day 2: Alice 10:00-13:00 productive (3h) + 14:00-16:00 meeting (2h)
    {
      employeeId: "emp_alice",
      startedAt: day2 + 10 * 3600,
      durationSec: 3 * 3600,
      state: "active",
      processName: "Code.exe",
      domain: "github.com",
      productivityScore: 1,
      projectId: "proj_core",
      taskId: null,
      windowTitle: "Dashboard Analytics",
      idleSec: 10,
    },
    {
      employeeId: "emp_alice",
      startedAt: day2 + 14 * 3600,
      durationSec: 2 * 3600,
      state: "meeting",
      processName: "zoom.exe",
      domain: "zoom.us",
      productivityScore: 1,
      projectId: "proj_core",
      taskId: null,
      windowTitle: "Architecture Review",
      idleSec: 0,
    },
    // Day 2: Bob 13:00-14:00 distraction (1h YouTube) + 14:00-15:00 idle (1h)
    {
      employeeId: "emp_bob",
      startedAt: day2 + 13 * 3600,
      durationSec: 3600,
      state: "active",
      processName: "chrome.exe",
      domain: "youtube.com",
      productivityScore: -1,
      projectId: null,
      taskId: null,
      windowTitle: "YouTube Gaming",
      idleSec: 0,
    },
    {
      employeeId: "emp_bob",
      startedAt: day2 + 14 * 3600,
      durationSec: 3600,
      state: "idle",
      processName: "chrome.exe",
      domain: "youtube.com",
      productivityScore: -1,
      projectId: null,
      taskId: null,
      windowTitle: "YouTube Gaming",
      idleSec: 3600,
    },
  ];

  // 1. Live 4-hour summary during shift at 16:00 on Day 2 -> window [12:00, 16:00)
  const digest4h = buildWorkspaceAiDigest({
    orgName: "Acme Engineering",
    horizon: "4h",
    nowSec: day2 + 16 * 3600,
    anchorDateIso: "2026-12-17",
    members: MEMBERS,
    teams: TEAMS,
    projects: PROJECTS,
    intervals,
  });

  assert.equal(digest4h.window.usedRecentShiftFallback, false);
  // Alice in [12:00, 16:00): 12:00-13:00 (1h) + 14:00-16:00 (2h) = 3h (10800s)
  // Bob in [12:00, 16:00): 13:00-14:00 (1h) + 14:00-15:00 (1h) = 2h (7200s)
  assert.equal(digest4h.teamSummary.totalTrackedSec, 18000);
  assert.equal(digest4h.alerts.length, 1);
  assert.equal(digest4h.alerts[0].employeeId, "emp_bob");
  assert.equal(digest4h.alerts[0].risk, "high");

  const alice4h = digest4h.employees.find((e) => e.employeeId === "emp_alice");
  assert.ok(alice4h);
  assert.equal(alice4h.totalTrackedSec, 10800);
  assert.equal(alice4h.whatTheyDid.length, 2);

  // 2. Off-hours 4h check at 23:00 on Day 2 -> falls back to latest active 4h block [12:00, 16:00)
  const digestOffHours = buildWorkspaceAiDigest({
    orgName: "Acme Engineering",
    horizon: "4h",
    nowSec: day2 + 23 * 3600,
    anchorDateIso: "2026-12-17",
    members: MEMBERS,
    teams: TEAMS,
    intervals,
  });
  assert.equal(digestOffHours.window.usedRecentShiftFallback, true);
  assert.equal(digestOffHours.teamSummary.totalTrackedSec, 18000);

  // 3. Daily summary for 2026-12-17 -> Alice 5h + Bob 2h = 7h (25200s)
  const digestDaily = buildWorkspaceAiDigest({
    orgName: "Acme Engineering",
    horizon: "daily",
    nowSec: day2 + 18 * 3600,
    anchorDateIso: "2026-12-17",
    members: MEMBERS,
    teams: TEAMS,
    projects: PROJECTS,
    intervals,
  });
  assert.equal(digestDaily.teamSummary.totalTrackedSec, 25200);
  assert.equal(digestDaily.previousTeamSummary.totalTrackedSec, 7200); // Day 1 had 2h

  // 4. Weekly summary -> Day 1 (2h) + Day 2 (7h) = 9h (32400s), 2 dailyTrend rows
  const digestWeekly = buildWorkspaceAiDigest({
    orgName: "Acme Engineering",
    horizon: "weekly",
    nowSec: day2 + 18 * 3600,
    anchorDateIso: "2026-12-17",
    members: MEMBERS,
    teams: TEAMS,
    projects: PROJECTS,
    intervals,
  });
  assert.equal(digestWeekly.teamSummary.totalTrackedSec, 32400);
  assert.equal(digestWeekly.dailyTrend.length, 2);

  // 5. LLM prompt serialization & deterministic fallback response
  const promptPayload = serializeDigestForLlmPrompt(digestDaily, "en");
  assert.ok(promptPayload.contextBlock.includes("Alice Wang"));
  assert.ok(promptPayload.contextBlock.includes("Dashboard Analytics"));

  const mdEn = generateDeterministicAiResponse(
    digestDaily,
    "Summarize daily productivity and what everyone has been doing",
    "en",
    MEMBERS
  );
  assert.ok(mdEn.includes("Alice Wang"));
  assert.ok(mdEn.includes("Bob Chen"));
  assert.ok(!mdEn.includes("NaN"));

  const mdZh = generateDeterministicAiResponse(digestWeekly, "总结本周全员效率", "zh-CN", MEMBERS);
  assert.ok(mdZh.includes("Alice Wang"));
  assert.ok(mdZh.includes("每日工时与效率趋势"));
});

test("detectAiPromptIntent recognizes 4h, daily, weekly, yesterday, employee names, and Chinese queries", () => {
  assert.equal(
    detectAiPromptIntent("What did everyone do in the last 4 hours?", MEMBERS).horizonOverride,
    "4h"
  );
  assert.equal(detectAiPromptIntent("总结过去4小时工作内容", MEMBERS).horizonOverride, "4h");
  assert.equal(
    detectAiPromptIntent("Give me a weekly team summary", MEMBERS).horizonOverride,
    "weekly"
  );
  assert.equal(detectAiPromptIntent("本周大家都在做什么项目", MEMBERS).horizonOverride, "weekly");
  assert.equal(detectAiPromptIntent("What did Bob work on yesterday?", MEMBERS).horizonOverride, "yesterday");
  assert.equal(
    detectAiPromptIntent("What did Bob work on yesterday?", MEMBERS).matchedEmployeeId,
    "emp_bob"
  );
  assert.equal(
    detectAiPromptIntent("Who had high idle or distraction alerts today?", MEMBERS).topic,
    "distractions"
  );
});
