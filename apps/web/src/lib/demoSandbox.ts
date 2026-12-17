import {
  AppRule,
  DEFAULT_APP_CATALOG,
  ManualTimeRequest,
  OrgMember,
  PeerPresence,
  Project,
  ScreenshotMeta,
  TaskItem,
  TrackingPolicySchema,
} from "@pulselite/protocol";
import { StoredInterval, SyncWatermark, WorkspaceSession } from "./db";
import { LATEST_AGENT_VERSION } from "./agentRelease";

export const DEMO_MODE_KEY = "boomteam_isolated_demo_v2";
export const DEMO_LOCK_HASH_KEY = "boomteam_demo_agent_lock_hash";

export function persistDemoLockHash(hash: string | null | undefined): void {
  if (typeof localStorage === "undefined") return;
  const clean = typeof hash === "string" ? hash.trim() : "";
  if (clean) localStorage.setItem(DEMO_LOCK_HASH_KEY, clean);
  else localStorage.removeItem(DEMO_LOCK_HASH_KEY);
}

export function readDemoLockHash(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const v = localStorage.getItem(DEMO_LOCK_HASH_KEY)?.trim();
    return v || null;
  } catch {
    return null;
  }
}

export interface DemoSandboxData {
  session: WorkspaceSession;
  members: OrgMember[];
  peers: PeerPresence[];
  intervals: StoredInterval[];
  screenshots: ScreenshotMeta[];
  fullScreenshots: Map<string, string>;
  manualRequests: ManualTimeRequest[];
  projects: Project[];
  tasks: TaskItem[];
  appRules: AppRule[];
  watermarks: SyncWatermark[];
}

const DEMO_MEMBERS: OrgMember[] = [
  { id: "sim_alice", employeeCode: "EMP-001", email: "alice@boomdemo.com", displayName: "Alice Wang", role: "owner", teamId: "eng", deviceId: "dev_demo_1", joinedAt: 1730000000, isSuperAdmin: false },
  { id: "sim_bob", employeeCode: "EMP-002", email: "bob@boomdemo.com", displayName: "Bob Chen", role: "employee", teamId: "eng", deviceId: "dev_demo_2", joinedAt: 1730000100, isSuperAdmin: false },
  { id: "sim_chloe", employeeCode: "EMP-003", email: "chloe@boomdemo.com", displayName: "Chloe Lin", role: "team_manager", teamId: "design", deviceId: "dev_demo_3", joinedAt: 1730000200, isSuperAdmin: false },
  { id: "sim_david", employeeCode: "EMP-004", email: "david@boomdemo.com", displayName: "David Park", role: "employee", teamId: "design", deviceId: "dev_demo_4", joinedAt: 1730000300, isSuperAdmin: false },
  { id: "sim_elena", employeeCode: "EMP-005", email: "elena@boomdemo.com", displayName: "Elena Cruz", role: "employee", teamId: "sales", deviceId: "dev_demo_5", joinedAt: 1730000400, isSuperAdmin: false },
];

const DEMO_PROJECTS: Project[] = [
  { id: "proj_core", name: "BOOM TEAM Core Platform", billable: true, hourlyRate: 120, autoMatchPattern: "*.github.com|Code.exe", updatedAt: 1730000000 },
  { id: "proj_brand", name: "Product Design System", billable: true, hourlyRate: 95, autoMatchPattern: "*.figma.com|Figma.exe", updatedAt: 1730000000 },
  { id: "proj_ops", name: "Enterprise Sales & Onboarding", billable: false, hourlyRate: 0, autoMatchPattern: "*.zoom.us|Salesforce", updatedAt: 1730000000 },
];

const DEMO_TASKS: TaskItem[] = [
  { id: "task_rtc", projectId: "proj_core", title: "Live Telemetry Sync Pipeline", status: "open" },
  { id: "task_ui", projectId: "proj_brand", title: "24h Chronological Timeline UI", status: "open" },
  { id: "task_demo", projectId: "proj_ops", title: "Q4 Client Onboarding Rollout", status: "open" },
];

function renderMockWebpBase64(
  width: number,
  height: number,
  title: string,
  subtitle: string,
  accentHex: string
): string {
  if (typeof document === "undefined") return "";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    ctx.fillStyle = "#F8F9FC";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#09090B";
    ctx.fillRect(0, 0, width, Math.round(height * 0.14));
    ctx.fillStyle = accentHex;
    ctx.fillRect(16, Math.round(height * 0.2), Math.round(width * 0.26), Math.round(height * 0.68));
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(Math.round(width * 0.32), Math.round(height * 0.2), Math.round(width * 0.62), Math.round(height * 0.68));
    ctx.fillStyle = "#09090B";
    ctx.font = `bold ${Math.max(12, Math.round(width * 0.032))}px sans-serif`;
    ctx.fillText(title, Math.round(width * 0.35), Math.round(height * 0.38));
    ctx.fillStyle = "#52525B";
    ctx.font = `${Math.max(10, Math.round(width * 0.024))}px monospace`;
    ctx.fillText(subtitle, Math.round(width * 0.35), Math.round(height * 0.52));

    const url = canvas.toDataURL("image/webp", 0.72);
    return url.replace(/^data:image\/webp;base64,/, "");
  } catch {
    return "";
  }
}

function localDayStartEpoch(dayOffset = 0): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  return Math.floor(d.getTime() / 1000);
}

let cachedSandbox: DemoSandboxData | null = null;

export function isDemoSandboxPersisted(): boolean {
  if (typeof localStorage === "undefined") return false;
  return (
    localStorage.getItem(DEMO_MODE_KEY) === "1" ||
    localStorage.getItem("pulselite_virtual_sim_enabled") === "1"
  );
}

export function setDemoSandboxPersisted(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  if (enabled) {
    localStorage.setItem(DEMO_MODE_KEY, "1");
    localStorage.removeItem("pulselite_virtual_sim_enabled");
  } else {
    localStorage.removeItem(DEMO_MODE_KEY);
    localStorage.removeItem("pulselite_virtual_sim_enabled");
  }
}

export function buildDemoSandbox(): DemoSandboxData {
  if (cachedSandbox) return cachedSandbox;

  const nowSec = Math.floor(Date.now() / 1000);
  const persistedLockHash = readDemoLockHash();
  const policy = TrackingPolicySchema.parse({
    mode: "silent",
    idleThresholdSec: 300,
    screenshotIntervalSec: 900,
    blurEnabled: false,
    retentionDays: 90,
    workStart: "09:00",
    workEnd: "18:00",
    agentLockPasswordHash: persistedLockHash,
    hasAgentLockPassword: Boolean(persistedLockHash),
  });

  const session: WorkspaceSession = {
    key: "active",
    orgId: "org_demo_boomteam",
    orgName: "Acme Operations (Sample Demo)",
    inviteCode: "DEMO-100",
    setupCompleted: true,
    rulesVersion: 2,
    license: {
      keyId: "",
      plan: "free",
      status: "active",
      maxSeats: 25,
      expiresAt: nowSec + 6 * 86400 + 18 * 3600,
      activatedAt: nowSec - 6 * 3600,
    },
    token: "demo-sandbox-token",
    signalingUrl: "",
    currentUser: DEMO_MEMBERS[0],
    policy,
    teams: [
      { id: "eng", name: "Engineering" },
      { id: "design", name: "Design & Product" },
      { id: "sales", name: "Sales & Ops" },
    ],
  };

  const patterns: Array<{
    emp: OrgMember;
    liveState: PeerPresence["state"];
    liveApp: string;
    liveDom: string | null;
    liveTitle: string;
    slots: Array<{
      startHr: number;
      endHr: number;
      state: StoredInterval["state"];
      proc: string;
      dom: string | null;
      score: 1 | 0 | -1;
      proj: string | null;
      task: string | null;
    }>;
  }> = [
    {
      emp: DEMO_MEMBERS[0],
      liveState: "active",
      liveApp: "Code.exe",
      liveDom: "github.com",
      liveTitle: "analytics.ts — BOOM TEAM Core",
      slots: [
        { startHr: 9, endHr: 11, state: "active", proc: "Code.exe", dom: "github.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 11, endHr: 12, state: "meeting", proc: "zoom.exe", dom: "zoom.us", score: 1, proj: "proj_ops", task: "task_demo" },
        { startHr: 13, endHr: 16, state: "active", proc: "Code.exe", dom: "github.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 16, endHr: 17, state: "active", proc: "chrome.exe", dom: "docs.google.com", score: 1, proj: "proj_core", task: "task_rtc" },
      ],
    },
    {
      emp: DEMO_MEMBERS[1],
      liveState: "idle",
      liveApp: "chrome.exe",
      liveDom: "youtube.com",
      liveTitle: "YouTube — Top Lo-Fi & Gaming Highlights",
      slots: [
        { startHr: 9, endHr: 11, state: "active", proc: "Code.exe", dom: "stackoverflow.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 11, endHr: 12, state: "idle", proc: "chrome.exe", dom: "youtube.com", score: -1, proj: null, task: null },
        { startHr: 13, endHr: 15, state: "active", proc: "chrome.exe", dom: "youtube.com", score: -1, proj: null, task: null },
        { startHr: 15, endHr: 17, state: "active", proc: "Code.exe", dom: "github.com", score: 1, proj: "proj_core", task: "task_rtc" },
      ],
    },
    {
      emp: DEMO_MEMBERS[2],
      liveState: "meeting",
      liveApp: "chrome.exe",
      liveDom: "meet.google.com",
      liveTitle: "Weekly Product Design Review — Google Meet",
      slots: [
        { startHr: 9, endHr: 12, state: "active", proc: "Figma.exe", dom: "figma.com", score: 1, proj: "proj_brand", task: "task_ui" },
        { startHr: 13, endHr: 15, state: "meeting", proc: "chrome.exe", dom: "meet.google.com", score: 1, proj: "proj_brand", task: "task_ui" },
        { startHr: 15, endHr: 17, state: "active", proc: "notion.exe", dom: "notion.so", score: 1, proj: "proj_brand", task: "task_ui" },
      ],
    },
    {
      emp: DEMO_MEMBERS[3],
      liveState: "active",
      liveApp: "Figma.exe",
      liveDom: "figma.com",
      liveTitle: "BOOM_TEAM_Executive_Console.fig — Figma",
      slots: [
        { startHr: 10, endHr: 12, state: "active", proc: "Figma.exe", dom: "figma.com", score: 1, proj: "proj_brand", task: "task_ui" },
        { startHr: 14, endHr: 16, state: "active", proc: "chrome.exe", dom: "dribbble.com", score: 1, proj: "proj_brand", task: "task_ui" },
      ],
    },
    {
      emp: DEMO_MEMBERS[4],
      liveState: "active",
      liveApp: "EXCEL.EXE",
      liveDom: "erp.internal.local",
      liveTitle: "Q4_Client_Quotes_Final.xlsx — Excel",
      slots: [
        { startHr: 9, endHr: 12, state: "active", proc: "EXCEL.EXE", dom: "docs.google.com", score: 1, proj: "proj_ops", task: "task_demo" },
        { startHr: 13, endHr: 15, state: "active", proc: "chrome.exe", dom: "salesforce.com", score: 1, proj: "proj_ops", task: "task_demo" },
        { startHr: 15, endHr: 16, state: "active", proc: "custom-quoter.exe", dom: "erp.internal.local", score: 0, proj: "proj_ops", task: "task_demo" },
      ],
    },
  ];

  const intervals: StoredInterval[] = [];
  const screenshots: ScreenshotMeta[] = [];
  const fullScreenshots = new Map<string, string>();
  const manualRequests: ManualTimeRequest[] = [];
  const peers: PeerPresence[] = [];
  const watermarks: SyncWatermark[] = [];

  let pkSeq = 1;
  const todayMidnight = localDayStartEpoch(0);

  for (const p of patterns) {
    let todayTotal = 0;

    // Seed full rolling 7-day week (0..-6) + -8d so Mon-Sun sparklines & Period Comparisons are vivid!
    for (const dayOffset of [0, -1, -2, -3, -4, -5, -6, -8]) {
      const dayMidnight = localDayStartEpoch(dayOffset);
      for (const slot of p.slots) {
        // Vary daily hours slightly so sparklines and period-over-period delta show realistic shape
        if (dayOffset === -1 && p.emp.id === "sim_david" && slot.startHr === 14) continue;
        if ((dayOffset === -2 || dayOffset === -4) && slot.startHr > 13) continue;
        if (dayOffset === -5 && p.emp.id !== "sim_alice" && slot.startHr > 11) continue;
        if (dayOffset === -6 && slot.startHr > 10) continue;
        if (dayOffset === -8 && slot.startHr > 13) continue;
        for (let m = slot.startHr * 60; m < slot.endHr * 60; m += 5) {
          const ts = dayMidnight + m * 60;
          const title =
            slot.proc === "Code.exe"
              ? "analytics.ts — Visual Studio Code"
              : slot.proc === "Figma.exe"
                ? "BOOM_TEAM_Design_System.fig — Figma"
                : slot.dom === "youtube.com"
                  ? "YouTube — Music & Gaming Mix 2026"
                  : slot.proc === "custom-quoter.exe"
                    ? "Q4_Client_Quotes_Final.xlsx — Internal ERP"
                    : `${slot.proc}${slot.dom ? ` — ${slot.dom}` : ""}`;
          intervals.push({
            pk: pkSeq++,
            employeeId: p.emp.id,
            startedAt: ts,
            durationSec: 300,
            state: slot.state,
            processName: slot.proc,
            domain: slot.dom,
            windowTitle: title,
            fullUrl: slot.dom ? `https://${slot.dom}/workspace` : null,
            idleSec: slot.state === "idle" ? 420 : 6,
            productivityScore: slot.score,
            projectId: slot.proj,
            taskId: slot.task,
          });
          if (dayOffset === 0) todayTotal += 300;
        }
      }
    }

    const accent = p.emp.id === "sim_bob" ? "#EF4444" : "#FF6600";
    for (let idx = 0; idx < 3; idx++) {
      const capAt = todayMidnight + (10 + idx * 2) * 3600 + 900;
      const shotId = `${p.emp.id}_shot_${idx}`;
      const appLabel = p.emp.id === "sim_bob" && idx === 1 ? "chrome.exe" : p.liveApp;
      const domLabel = p.emp.id === "sim_bob" && idx === 1 ? "youtube.com" : p.liveDom;
      const thumbB64 = renderMockWebpBase64(
        320,
        180,
        `${p.emp.displayName} · ${appLabel}`,
        domLabel ?? "Desktop",
        accent
      );
      const fullB64 = renderMockWebpBase64(
        1280,
        720,
        `${p.emp.displayName} · Capture #${idx + 1}`,
        `${appLabel} (${domLabel ?? "Desktop"})`,
        accent
      );
      if (fullB64) fullScreenshots.set(shotId, `data:image/webp;base64,${fullB64}`);
      screenshots.push({
        id: shotId,
        employeeId: p.emp.id,
        capturedAt: capAt,
        activeApp: appLabel,
        activeDomain: domLabel,
        isBlurred: false,
        thumbBase64: thumbB64,
      });
    }

    if (p.emp.id === "sim_bob" || p.emp.id === "sim_david") {
      manualRequests.push({
        id: `man_${p.emp.id}_1`,
        employeeId: p.emp.id,
        startAt: todayMidnight + 12 * 3600 + 1800,
        endAt: todayMidnight + 13 * 3600,
        projectId: "proj_ops",
        reason: "Client phone consultation away from workstation",
        status: "pending",
        reviewedBy: null,
        updatedAt: nowSec,
      });
    }

    peers.push({
      peerId: `sim_peer_${p.emp.id}`,
      employeeId: p.emp.id,
      displayName: p.emp.displayName,
      role: p.emp.role,
      teamId: p.emp.teamId,
      clientKind: "simulator",
      state: p.liveState,
      currentApp: p.liveApp,
      currentDomain: p.liveDom,
      currentTitle: p.liveTitle,
      currentUrl: p.liveDom ? `https://${p.liveDom}/workspace` : null,
      idleSec: p.liveState === "idle" ? 420 : 6,
      agentVersion: LATEST_AGENT_VERSION,
      projectId: p.slots[0]?.proj ?? null,
      todayActiveSec: todayTotal,
      lastSeenAt: nowSec,
    });

    watermarks.push({
      employeeId: p.emp.id,
      lastSyncedIntervalAt: nowSec,
      lastSyncedScreenshotAt: nowSec,
      lastSeenOnlineAt: nowSec,
      syncSource: "simulator",
    });
  }

  cachedSandbox = {
    session,
    members: [...DEMO_MEMBERS],
    peers,
    intervals,
    screenshots,
    fullScreenshots,
    manualRequests,
    projects: [...DEMO_PROJECTS],
    tasks: [...DEMO_TASKS],
    appRules: [...DEFAULT_APP_CATALOG],
    watermarks,
  };
  return cachedSandbox;
}

export function getDemoFullScreenshot(screenshotId: string): string | null {
  return cachedSandbox?.fullScreenshots.get(screenshotId) ?? null;
}

export function resetDemoSandbox(): void {
  cachedSandbox = null;
  persistDemoLockHash(null);
}
