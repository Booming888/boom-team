import Dexie, { Table } from "dexie";
import {
  ActivityInterval,
  AppRule,
  DEFAULT_APP_CATALOG,
  LicenseInfo,
  ManualTimeRequest,
  OrgConfig,
  OrgMember,
  ProductivityScore,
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
  syncSource: "webrtc" | "edge" | "drive" | "simulator" | "cached";
}

export interface WorkspaceSession {
  key: "active";
  orgId: string;
  orgName: string;
  inviteCode: string;
  setupCompleted?: boolean;
  rulesVersion?: number;
  license?: LicenseInfo;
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
    db.appRules,
    async () => {
      const rules = await db.appRules.toArray();
      if (intervals.length > 0) {
        for (const rawItem of intervals) {
          const matched = matchAppRule(rawItem.processName, rawItem.domain, rules);
          const item = matched ? { ...rawItem, productivityScore: matched.productivityScore } : rawItem;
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
  if (token !== "sim-jwt-token" && typeof localStorage !== "undefined") {
    localStorage.removeItem("pulselite_sim_enabled");
    localStorage.removeItem("boomteam_sim_enabled");
  }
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
        rulesVersion: config.rulesVersion ?? 1,
        license: config.license,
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
  spanSec: number;
  offlineGapSec: number;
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

    const byDay = new Map<string, { first: number; last: number }>();
    for (const iv of list) {
      const d = new Date(iv.startedAt * 1000);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const cur = byDay.get(key);
      const end = iv.startedAt + iv.durationSec;
      if (!cur) byDay.set(key, { first: iv.startedAt, last: end });
      else {
        cur.first = Math.min(cur.first, iv.startedAt);
        cur.last = Math.max(cur.last, end);
      }
    }
    let spanSec = 0;
    for (const day of byDay.values()) {
      spanSec += Math.max(0, day.last - day.first);
    }
    const offlineGapSec = Math.max(0, spanSec - totalSec);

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
      spanSec,
      offlineGapSec,
      productivityPct,
    };
  });
}

export function exportTimesheetCsv(rows: TimesheetRow[], dateLabel: string): string {
  const esc = (v: string | number) => {
    const raw = String(v);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };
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

export function isInSelectedDate(epochSec: number, dateIso: string): boolean {
  if (!dateIso) return true;
  const startMs = new Date(`${dateIso}T00:00:00`).getTime();
  if (!Number.isFinite(startMs)) return true;
  const startSec = Math.floor(startMs / 1000);
  return epochSec >= startSec && epochSec < startSec + 86400;
}

export function isInDateRange(epochSec: number, fromIso: string, toIso: string): boolean {
  if (!fromIso && !toIso) return true;
  const f = fromIso || toIso;
  const t = toIso || fromIso;
  const startMs = new Date(`${f}T00:00:00`).getTime();
  const endMs = new Date(`${t}T00:00:00`).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return true;
  const startSec = Math.floor(Math.min(startMs, endMs) / 1000);
  const endExclusive = Math.floor(Math.max(startMs, endMs) / 1000) + 86400;
  return epochSec >= startSec && epochSec < endExclusive;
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
  processName: string | null,
  domain: string | null,
  rules: AppRule[]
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

export async function reclassifyAllStoredIntervals(
  overrideRules?: AppRule[]
): Promise<{ updatedCount: number }> {
  const rules = overrideRules ?? (await db.appRules.toArray());
  let updatedCount = 0;
  await db.transaction("rw", db.intervals, async () => {
    const all = await db.intervals.toArray();
    for (const iv of all) {
      const matched = matchAppRule(iv.processName, iv.domain, rules);
      const nextScore: ProductivityScore = matched ? matched.productivityScore : iv.productivityScore;
      if (iv.pk !== undefined && nextScore !== iv.productivityScore) {
        await db.intervals.update(iv.pk, { productivityScore: nextScore });
        updatedCount += 1;
      }
    }
  });
  return { updatedCount };
}

export interface UnclassifiedItem {
  identifier: string;
  kind: "domain" | "app";
  totalSec: number;
  intervalCount: number;
}

export function findUnclassifiedItems(
  intervals: StoredInterval[],
  rules: AppRule[]
): UnclassifiedItem[] {
  const map = new Map<string, UnclassifiedItem>();
  for (const iv of intervals) {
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

export function computeProcrastinationAlerts(
  members: OrgMember[],
  intervals: StoredInterval[]
): ProcrastinationAlert[] {
  const alerts: ProcrastinationAlert[] = [];
  for (const m of members) {
    const mine = intervals.filter((iv) => iv.employeeId === m.id);
    if (!mine.length) continue;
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
    const sharePct = totalSec > 0 ? Math.round((wasted / totalSec) * 100) : 0;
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
    a.risk === b.risk ? b.unproductiveSec + b.idleSec - (a.unproductiveSec + a.idleSec) : a.risk === "high" ? -1 : 1
  );
}
