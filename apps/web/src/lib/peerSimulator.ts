import {
  ActivityInterval,
  DEFAULT_APP_CATALOG,
  ManualTimeRequest,
  OrgConfig,
  OrgMember,
  PeerPresence,
  Project,
  ScreenshotMeta,
  TaskItem,
  TrackingPolicySchema,
} from "@pulselite/protocol";
import { applyOrgConfigToVault, commitDeltaSync, db } from "./db";
import { saveFullScreenshotToOpfs } from "./opfs";

const SIM_STORAGE_KEY = "pulselite_virtual_sim_enabled";

const SIM_EMPLOYEES: OrgMember[] = [
  { id: "sim_alice", employeeCode: "EMP-001", email: "alice@example.com", displayName: "Alice Wang", role: "owner", teamId: "eng", joinedAt: 1700000000 },
  { id: "sim_bob", employeeCode: "EMP-002", email: "bob@example.com", displayName: "Bob Chen", role: "employee", teamId: "eng", joinedAt: 1700000100 },
  { id: "sim_chloe", employeeCode: "EMP-003", email: "chloe@example.com", displayName: "Chloe Lin", role: "team_manager", teamId: "design", joinedAt: 1700000200 },
  { id: "sim_david", employeeCode: "EMP-004", email: "david@example.com", displayName: "David Park", role: "employee", teamId: "design", joinedAt: 1700000300 },
  { id: "sim_elena", employeeCode: "EMP-005", email: "elena@example.com", displayName: "Elena Cruz", role: "employee", teamId: "eng", joinedAt: 1700000400 },
];

const SIM_PROJECTS: Project[] = [
  { id: "proj_core", name: "PulseLite Core Platform", billable: true, hourlyRate: 120, autoMatchPattern: "*.github.com|VS Code", updatedAt: 1700000000 },
  { id: "proj_brand", name: "Insightful Design System", billable: true, hourlyRate: 95, autoMatchPattern: "*.figma.com|Figma", updatedAt: 1700000000 },
  { id: "proj_ops", name: "Sales & Client Demos", billable: false, hourlyRate: 0, autoMatchPattern: "*.zoom.us|Salesforce", updatedAt: 1700000000 },
];

const SIM_TASKS: TaskItem[] = [
  { id: "task_rtc", projectId: "proj_core", title: "WebRTC Delta Sync Engine", status: "open" },
  { id: "task_ui", projectId: "proj_brand", title: "24h ECharts Timeline Component", status: "open" },
  { id: "task_demo", projectId: "proj_ops", title: "Q4 Customer Onboarding", status: "open" },
];

function renderWebpDataUrl(
  width: number,
  height: number,
  title: string,
  subtitle: string,
  accentHex: string,
  blurPx: number
): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);
  if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;

  // Mock desktop window chrome
  ctx.fillStyle = "#0F172A";
  ctx.fillRect(0, 0, width, Math.round(height * 0.14));
  ctx.fillStyle = accentHex;
  ctx.fillRect(16, Math.round(height * 0.2), Math.round(width * 0.28), Math.round(height * 0.65));
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(Math.round(width * 0.34), Math.round(height * 0.2), Math.round(width * 0.6), Math.round(height * 0.65));
  ctx.fillStyle = "#334155";
  ctx.font = `bold ${Math.max(12, Math.round(width * 0.032))}px sans-serif`;
  ctx.fillText(title, Math.round(width * 0.37), Math.round(height * 0.36));
  ctx.fillStyle = "#64748B";
  ctx.font = `${Math.max(10, Math.round(width * 0.024))}px monospace`;
  ctx.fillText(subtitle, Math.round(width * 0.37), Math.round(height * 0.48));

  const url = canvas.toDataURL("image/webp", 0.72);
  return url.replace(/^data:image\/webp;base64,/, "");
}

function dayStartEpoch(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.floor(now.getTime() / 1000);
}

export function isSimulatorEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(SIM_STORAGE_KEY) === "1";
}

export async function seedVirtualPeersIntoVault(): Promise<PeerPresence[]> {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(SIM_STORAGE_KEY, "1");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const midnight = dayStartEpoch();
  const simConfig: OrgConfig = {
    orgId: "org_sim_acme",
    name: "Sample Workspace (Demo)",
    inviteCode: "DEMO-100",
    setupCompleted: true,
    rulesVersion: 1,
    policy: TrackingPolicySchema.parse({
      mode: "visible",
      idleThresholdSec: 300,
      screenshotIntervalSec: 600,
      blurEnabled: false,
      retentionDays: 90,
    }),
    teams: [
      { id: "eng", name: "Engineering" },
      { id: "design", name: "Design & Ops" },
    ],
    members: SIM_EMPLOYEES,
    projects: SIM_PROJECTS,
    tasks: SIM_TASKS,
    appRules: DEFAULT_APP_CATALOG,
    updatedAt: nowSec,
  };

  await applyOrgConfigToVault(simConfig, "sim-jwt-token", SIM_EMPLOYEES[0], "");

  const patterns: Array<{
    emp: OrgMember;
    slots: Array<{ startHr: number; endHr: number; state: ActivityInterval["state"]; proc: string; dom: string | null; score: 1 | 0 | -1; proj: string | null; task: string | null }>;
    liveState: PeerPresence["state"];
    liveApp: string;
    liveDom: string | null;
  }> = [
    {
      emp: SIM_EMPLOYEES[0],
      liveState: "active",
      liveApp: "Code.exe",
      liveDom: "github.com",
      slots: [
        { startHr: 9, endHr: 11, state: "active", proc: "Code.exe", dom: "github.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 11, endHr: 12, state: "meeting", proc: "zoom.exe", dom: "zoom.us", score: 1, proj: "proj_ops", task: "task_demo" },
        { startHr: 13, endHr: 16, state: "active", proc: "Code.exe", dom: "github.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 16, endHr: 17, state: "active", proc: "chrome.exe", dom: "docs.google.com", score: 1, proj: "proj_core", task: "task_rtc" },
      ],
    },
    {
      emp: SIM_EMPLOYEES[1],
      liveState: "idle",
      liveApp: "chrome.exe",
      liveDom: "youtube.com",
      slots: [
        { startHr: 9, endHr: 11, state: "active", proc: "Code.exe", dom: "stackoverflow.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 11, endHr: 12, state: "idle", proc: "chrome.exe", dom: "youtube.com", score: -1, proj: null, task: null },
        { startHr: 13, endHr: 15, state: "active", proc: "chrome.exe", dom: "youtube.com", score: -1, proj: null, task: null },
        { startHr: 15, endHr: 17, state: "active", proc: "Code.exe", dom: "github.com", score: 1, proj: "proj_core", task: "task_rtc" },
      ],
    },
    {
      emp: SIM_EMPLOYEES[2],
      liveState: "meeting",
      liveApp: "chrome.exe",
      liveDom: "meet.google.com",
      slots: [
        { startHr: 9, endHr: 12, state: "active", proc: "Figma.exe", dom: "figma.com", score: 1, proj: "proj_brand", task: "task_ui" },
        { startHr: 13, endHr: 15, state: "meeting", proc: "chrome.exe", dom: "meet.google.com", score: 1, proj: "proj_brand", task: "task_ui" },
        { startHr: 15, endHr: 17, state: "active", proc: "notion.exe", dom: "notion.so", score: 1, proj: "proj_brand", task: "task_ui" },
      ],
    },
    {
      emp: SIM_EMPLOYEES[3],
      liveState: "active",
      liveApp: "Figma.exe",
      liveDom: "figma.com",
      slots: [
        { startHr: 10, endHr: 12, state: "active", proc: "Figma.exe", dom: "figma.com", score: 1, proj: "proj_brand", task: "task_ui" },
        { startHr: 14, endHr: 16, state: "active", proc: "chrome.exe", dom: "dribbble.com", score: 1, proj: "proj_brand", task: "task_ui" },
      ],
    },
    {
      emp: SIM_EMPLOYEES[4],
      liveState: "active",
      liveApp: "Code.exe",
      liveDom: "vercel.com",
      slots: [
        { startHr: 9, endHr: 12, state: "active", proc: "Code.exe", dom: "vercel.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 13, endHr: 15, state: "active", proc: "windowsterminal.exe", dom: "dash.cloudflare.com", score: 1, proj: "proj_core", task: "task_rtc" },
        { startHr: 15, endHr: 16, state: "active", proc: "custom-quoter.exe", dom: "erp.internal.local", score: 0, proj: "proj_core", task: "task_rtc" },
      ],
    },
  ];

  const presences: PeerPresence[] = [];

  for (const p of patterns) {
    const intervals: ActivityInterval[] = [];
    for (const dayOffset of [0, -1, -3]) {
      const dayMidnight = midnight + dayOffset * 86400;
      for (const slot of p.slots) {
        if (dayOffset !== 0 && slot.startHr > 13) continue;
        for (let m = slot.startHr * 60; m < slot.endHr * 60; m += 5) {
          const ts = dayMidnight + m * 60;
          const title =
            slot.proc === "Code.exe"
              ? "syncEngine.ts - Visual Studio Code"
              : slot.proc === "Figma.exe"
                ? "BOOM TEAM System UI v2 - Figma"
                : slot.dom === "youtube.com"
                  ? "YouTube - Music Mix 2026"
                  : slot.proc === "custom-quoter.exe"
                    ? "Q4_Client_Quote_Final.xlsx - ERP Quoter"
                    : `${slot.proc}${slot.dom ? ` - ${slot.dom}` : ""}`;
          intervals.push({
            employeeId: p.emp.id,
            startedAt: ts,
            durationSec: 300,
            state: slot.state,
            processName: slot.proc,
            domain: slot.dom,
            windowTitle: title,
            fullUrl: slot.dom ? `https://${slot.dom}/workspace` : null,
            idleSec: slot.state === "idle" ? 420 : 8,
            productivityScore: slot.score,
            projectId: slot.proj,
            taskId: slot.task,
          });
        }
      }
    }

    const shots: ScreenshotMeta[] = [];
    const accent = p.emp.id === "sim_bob" ? "#F43F5E" : "#4F46E5";
    for (let idx = 0; idx < 3; idx++) {
      const capAt = midnight + (10 + idx * 2) * 3600 + 900;
      const shotId = `${p.emp.id}_shot_${idx}`;
      const thumbB64 = renderWebpDataUrl(320, 180, `${p.emp.displayName} · ${p.liveApp}`, p.liveDom ?? "Desktop", accent, 0);
      const fullB64 = renderWebpDataUrl(1280, 720, `${p.emp.displayName} · Full Proof #${idx + 1}`, `${p.liveApp} (${p.liveDom ?? "Local"})`, accent, 0);
      await saveFullScreenshotToOpfs(shotId, fullB64);
      shots.push({
        id: shotId,
        employeeId: p.emp.id,
        capturedAt: capAt,
        activeApp: p.liveApp,
        activeDomain: p.liveDom,
        isBlurred: false,
        thumbBase64: thumbB64,
      });
    }

    const manualReqs: ManualTimeRequest[] =
      p.emp.id === "sim_bob" || p.emp.id === "sim_david"
        ? [
            {
              id: `man_${p.emp.id}_1`,
              employeeId: p.emp.id,
              startAt: midnight + 12 * 3600 + 1800,
              endAt: midnight + 13 * 3600,
              projectId: "proj_ops",
              reason: "Client phone call while away from keyboard",
              status: "pending",
              reviewedBy: null,
              updatedAt: nowSec,
            },
          ]
        : [];

    await commitDeltaSync(p.emp.id, intervals, shots, manualReqs, "simulator");

    const activeSec = intervals.filter((i) => i.state !== "idle").reduce((acc, i) => acc + i.durationSec, 0);
    presences.push({
      peerId: `sim_peer_${p.emp.id}`,
      employeeId: p.emp.id,
      displayName: p.emp.displayName,
      role: p.emp.role,
      teamId: p.emp.teamId,
      clientKind: "simulator",
      state: p.liveState,
      currentApp: p.liveApp,
      currentDomain: p.liveDom,
      idleSec: p.liveState === "idle" ? 420 : 8,
      agentVersion: "1.0.9",
      projectId: p.slots[0]?.proj ?? null,
      todayActiveSec: activeSec,
      lastSeenAt: nowSec,
    });
  }

  return presences;
}

export async function disableVirtualSimulator(): Promise<void> {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(SIM_STORAGE_KEY);
  }
  await db.transaction("rw", db.intervals, db.screenshots, db.manualRequests, db.watermarks, async () => {
    for (const m of SIM_EMPLOYEES) {
      await db.intervals.where("employeeId").equals(m.id).delete();
      await db.screenshots.where("employeeId").equals(m.id).delete();
      await db.manualRequests.where("employeeId").equals(m.id).delete();
      await db.watermarks.delete(m.id);
    }
  });
}

export function getSimulatedLivePeers(): PeerPresence[] {
  const nowSec = Math.floor(Date.now() / 1000);
  return [
    { peerId: "sim_peer_sim_alice", employeeId: "sim_alice", displayName: "Alice Wang", role: "owner", teamId: "eng", clientKind: "simulator", state: "active", currentApp: "Code.exe", currentDomain: "github.com", projectId: "proj_core", todayActiveSec: 21600, lastSeenAt: nowSec },
    { peerId: "sim_peer_sim_bob", employeeId: "sim_bob", displayName: "Bob Chen", role: "employee", teamId: "eng", clientKind: "simulator", state: "idle", currentApp: "chrome.exe", currentDomain: "youtube.com", projectId: null, todayActiveSec: 14400, lastSeenAt: nowSec },
    { peerId: "sim_peer_sim_chloe", employeeId: "sim_chloe", displayName: "Chloe Lin", role: "team_manager", teamId: "design", clientKind: "simulator", state: "meeting", currentApp: "chrome.exe", currentDomain: "meet.google.com", projectId: "proj_brand", todayActiveSec: 25200, lastSeenAt: nowSec },
    { peerId: "sim_peer_sim_david", employeeId: "sim_david", displayName: "David Park", role: "employee", teamId: "design", clientKind: "simulator", state: "active", currentApp: "Figma.exe", currentDomain: "figma.com", projectId: "proj_brand", todayActiveSec: 14400, lastSeenAt: nowSec },
    { peerId: "sim_peer_sim_elena", employeeId: "sim_elena", displayName: "Elena Cruz", role: "employee", teamId: "eng", clientKind: "simulator", state: "active", currentApp: "Code.exe", currentDomain: "vercel.com", projectId: "proj_core", todayActiveSec: 21600, lastSeenAt: nowSec },
  ];
}
