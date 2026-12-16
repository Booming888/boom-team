import Dexie, { Table } from "dexie";
import {
  ActivityInterval,
  AppRule,
  DEFAULT_APP_CATALOG,
  ManualTimeRequest,
  OrgConfig,
  OrgMember,
  Project,
  ScreenshotMeta,
  TaskItem,
  Team,
  TrackingPolicy,
} from "@pulselite/protocol";

export interface StoredInterval extends ActivityInterval {
  pk?: number;
}

export interface SyncWatermark {
  employeeId: string;
  lastSyncedIntervalAt: number;
  lastSyncedScreenshotAt: number;
  lastSeenOnlineAt: number;
  syncSource: "webrtc" | "drive" | "simulator" | "cached";
}

export interface WorkspaceSession {
  key: "active";
  orgId: string;
  orgName: string;
  inviteCode: string;
  setupCompleted?: boolean;
  token: string;
  signalingUrl: string;
  currentUser: OrgMember;
  policy: TrackingPolicy;
  teams?: Team[];
}

class PulseLiteManagerVault extends Dexie {
  intervals!: Table<StoredInterval, number>;
  screenshots!: Table<ScreenshotMeta, string>;
  manualRequests!: Table<ManualTimeRequest, string>;
  watermarks!: Table<SyncWatermark, string>;
  projects!: Table<Project, string>;
  tasks!: Table<TaskItem, string>;
  appRules!: Table<AppRule, string>;
  members!: Table<OrgMember, string>;
  sessions!: Table<WorkspaceSession, string>;

  constructor() {
    super("pulselite_manager_vault");
    this.version(1).stores({
      intervals: "++pk, [employeeId+startedAt], employeeId, startedAt, projectId",
      screenshots: "id, [employeeId+capturedAt], employeeId, capturedAt",
      manualRequests: "id, employeeId, status, startAt",
      watermarks: "employeeId",
      projects: "id, name",
      tasks: "id, projectId",
      appRules: "pattern, category",
      members: "id, teamId, role, email",
      sessions: "key",
    });
  }
}

export const db = new PulseLiteManagerVault();

export async function commitDeltaSync(
  employeeId: string,
  intervals: ActivityInterval[],
  screenshots: ScreenshotMeta[],
  manualRequests: ManualTimeRequest[],
  syncSource: SyncWatermark["syncSource"] = "webrtc"
): Promise<{ maxIntervalAt: number; maxScreenshotAt: number }> {
  let maxIntervalAt = 0;
  let maxScreenshotAt = 0;

  await db.transaction(
    "rw",
    db.intervals,
    db.screenshots,
    db.manualRequests,
    db.watermarks,
    async () => {
      if (intervals.length > 0) {
        for (const item of intervals) {
          const existing = await db.intervals
            .where("[employeeId+startedAt]")
            .equals([item.employeeId, item.startedAt])
            .first();
          if (existing?.pk !== undefined) {
            await db.intervals.update(existing.pk, item);
          } else {
            await db.intervals.add(item);
          }
          if (item.startedAt > maxIntervalAt) maxIntervalAt = item.startedAt;
        }
      }

      if (screenshots.length > 0) {
        await db.screenshots.bulkPut(screenshots);
        for (const s of screenshots) {
          if (s.capturedAt > maxScreenshotAt) maxScreenshotAt = s.capturedAt;
        }
      }

      if (manualRequests.length > 0) {
        await db.manualRequests.bulkPut(manualRequests);
      }

      const prev = await db.watermarks.get(employeeId);
      const nextIntervalAt = Math.max(prev?.lastSyncedIntervalAt ?? 0, maxIntervalAt);
      const nextShotAt = Math.max(prev?.lastSyncedScreenshotAt ?? 0, maxScreenshotAt);
      await db.watermarks.put({
        employeeId,
        lastSyncedIntervalAt: nextIntervalAt,
        lastSyncedScreenshotAt: nextShotAt,
        lastSeenOnlineAt: Math.floor(Date.now() / 1000),
        syncSource,
      });
      maxIntervalAt = nextIntervalAt;
      maxScreenshotAt = nextShotAt;
    }
  );

  return { maxIntervalAt, maxScreenshotAt };
}

export async function applyOrgConfigToVault(
  config: OrgConfig,
  token: string,
  currentUser: OrgMember,
  signalingUrl: string
): Promise<void> {
  await db.transaction(
    "rw",
    db.sessions,
    db.members,
    db.projects,
    db.tasks,
    db.appRules,
    async () => {
      await db.sessions.put({
        key: "active",
        orgId: config.orgId,
        orgName: config.name,
        inviteCode: config.inviteCode,
        setupCompleted: config.setupCompleted ?? false,
        token,
        signalingUrl,
        currentUser,
        policy: config.policy,
        teams: config.teams,
      });
      await db.members.clear();
      await db.members.bulkPut(config.members);
      await db.projects.clear();
      await db.projects.bulkPut(config.projects);
      await db.tasks.clear();
      await db.tasks.bulkPut(config.tasks);
      await db.appRules.clear();
      await db.appRules.bulkPut(
        config.appRules.length > 0 ? config.appRules : DEFAULT_APP_CATALOG
      );
    }
  );
}

export function scopedMembersForViewer(
  members: OrgMember[],
  viewer: OrgMember | null
): OrgMember[] {
  if (!viewer) return members;
  if (viewer.role === "owner" || viewer.role === "admin") return members;
  if (viewer.role === "team_manager") {
    return members.filter((m) => m.teamId === viewer.teamId);
  }
  return members.filter((m) => m.id === viewer.id);
}

export interface TimesheetRow {
  employeeId: string;
  displayName: string;
  teamId: string;
  clockIn: string;
  clockOut: string;
  totalSec: number;
  productiveSec: number;
  meetingSec: number;
  idleSec: number;
  manualSec: number;
  productivityPct: number;
}

export function formatHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, "0")).join(":");
}

export function formatHm(epochSec: number): string {
  if (!epochSec) return "--:--";
  const d = new Date(epochSec * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function buildTimesheetRows(
  members: OrgMember[],
  intervals: StoredInterval[]
): TimesheetRow[] {
  const byEmp = new Map<string, StoredInterval[]>();
  for (const iv of intervals) {
    const arr = byEmp.get(iv.employeeId) ?? [];
    arr.push(iv);
    byEmp.set(iv.employeeId, arr);
  }

  return members.map((m) => {
    const list = (byEmp.get(m.id) ?? []).sort((a, b) => a.startedAt - b.startedAt);
    let productiveSec = 0;
    let meetingSec = 0;
    let idleSec = 0;
    let manualSec = 0;
    let totalSec = 0;

    for (const iv of list) {
      totalSec += iv.durationSec;
      if (iv.state === "meeting") {
        meetingSec += iv.durationSec;
      } else if (iv.state === "idle") {
        idleSec += iv.durationSec;
      } else if (iv.state === "manual_approved") {
        manualSec += iv.durationSec;
      } else if (iv.productivityScore > 0) {
        productiveSec += iv.durationSec;
      }
    }

    const workTotal = productiveSec + meetingSec + manualSec;
    const productivityPct =
      totalSec > 0 ? Math.min(100, Math.round((workTotal / totalSec) * 100)) : 0;

    return {
      employeeId: m.id,
      displayName: m.displayName,
      teamId: m.teamId,
      clockIn: list.length ? formatHm(list[0].startedAt) : "--:--",
      clockOut: list.length
        ? formatHm(list[list.length - 1].startedAt + list[list.length - 1].durationSec)
        : "--:--",
      totalSec,
      productiveSec,
      meetingSec,
      idleSec,
      manualSec,
      productivityPct,
    };
  });
}

export function exportTimesheetCsv(rows: TimesheetRow[], dateLabel: string): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    "Employee",
    "Team",
    "Date",
    "Clock In",
    "Clock Out",
    "Total Worked",
    "Productive",
    "Meeting",
    "Idle",
    "Manual Approved",
    "Productivity %",
  ].join(",");

  const lines = rows.map((r) =>
    [
      esc(r.displayName),
      esc(r.teamId),
      esc(dateLabel),
      esc(r.clockIn),
      esc(r.clockOut),
      esc(formatHms(r.totalSec)),
      esc(formatHms(r.productiveSec)),
      esc(formatHms(r.meetingSec)),
      esc(formatHms(r.idleSec)),
      esc(formatHms(r.manualSec)),
      esc(`${r.productivityPct}%`),
    ].join(",")
  );

  return "\uFEFF" + [header, ...lines].join("\r\n") + "\r\n";
}
