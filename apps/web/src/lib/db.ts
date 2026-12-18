import Dexie, { Table } from "dexie";
import {
  ActivityInterval,
  AppRule,
  DEFAULT_APP_CATALOG,
  hashAgentLockPassword,
  LicenseInfo,
  ManualTimeRequest,
  normalizeTrackingPolicy,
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
  expectedSeats?: number;
  onboardingStep?: number;
  onboardingCompletedAt?: number | null;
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

let dbMutationEpoch = 0;

export function getDbMutationEpoch(): number {
  return dbMutationEpoch;
}

export function bumpDbMutationEpoch(): void {
  dbMutationEpoch += 1;
}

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
        let minStart = Number.POSITIVE_INFINITY;
        let maxStart = 0;
        const dedupedByStart = new Map<number, ActivityInterval>();
        for (const rawItem of intervals) {
          const matched = matchAppRule(rawItem.processName, rawItem.domain, rules);
          const item = matched
            ? { ...rawItem, productivityScore: matched.productivityScore }
            : rawItem;
          dedupedByStart.set(item.startedAt, item);
          if (item.startedAt < minStart) minStart = item.startedAt;
          if (item.startedAt > maxStart) maxStart = item.startedAt;
          if (item.startedAt > maxIntervalAt) maxIntervalAt = item.startedAt;
        }

        const existingRows =
          minStart <= maxStart
            ? await db.intervals
                .where("[employeeId+startedAt]")
                .between([employeeId, minStart], [employeeId, maxStart], true, true)
                .toArray()
            : [];
        const existingPkByStart = new Map<number, number>();
        for (const row of existingRows) {
          if (row.pk !== undefined) {
            existingPkByStart.set(row.startedAt, row.pk);
          }
        }

        const toPut: StoredInterval[] = [];
        const toAdd: ActivityInterval[] = [];
        for (const [startTs, item] of dedupedByStart.entries()) {
          const pk = existingPkByStart.get(startTs);
          if (pk !== undefined) {
            toPut.push({ ...item, pk });
          } else {
            toAdd.push(item);
          }
        }
        if (toPut.length > 0) {
          await db.intervals.bulkPut(toPut);
        }
        if (toAdd.length > 0) {
          await db.intervals.bulkAdd(toAdd);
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

  bumpDbMutationEpoch();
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
        expectedSeats: config.expectedSeats ?? Math.max(5, config.members.length),
        onboardingStep: config.onboardingStep ?? (config.setupCompleted ? 4 : 1),
        onboardingCompletedAt: config.onboardingCompletedAt ?? null,
        rulesVersion: config.rulesVersion ?? 1,
        license: config.license,
        token,
        signalingUrl,
        currentUser,
        policy: normalizeTrackingPolicy(config.policy),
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
  bumpDbMutationEpoch();
}

export {
  COMMON_COMPANY_TIMEZONES,
  buildDailyBreakdown,
  buildEmployeeHolisticSnapshot,
  buildGumroadCheckoutUrl,
  buildTimesheetRows,
  buildWorkspaceAiDigest,
  calculateSubscriptionPricing,
  compareSemver,
  computePeriodDelta,
  computeProcrastinationAlerts,
  computeScheduledShiftHours,
  computeScheduledShiftSeconds,
  detectAiPromptIntent,
  detectLocalTimeZone,
  escapeCsvCell,
  exportTimesheetCsv,
  exportTimesheetJson,
  findUnclassifiedItems,
  formatHm,
  formatHms,
  formatLocalDateIso,
  formatShortHm,
  generateDeterministicAiResponse,
  getPreviousDateRange,
  getTimeZoneOffsetLabel,
  isInDateRange,
  isInSelectedDate,
  isValidIanaTimeZone,
  matchAppRule,
  minutesToHm,
  normalizeEmployeeTimeline,
  offsetCalendarDateIso,
  parseHmToMinutes,
  parseLocalDateBounds,
  partitionIntervalsByWorkSchedule,
  resolveEffectiveTimeZone,
  resolveSummaryWindow,
  safePct,
  sanitizeInterval,
  scopedMembersForViewer,
  serializeDigestForLlmPrompt,
  sliceIntervalsToEpochWindow,
  summarizeEmployeeCardMetrics,
  summarizeIntervals,
  validateManualTimeWindow,
  zonedWallClockToEpochSec,
} from "@pulselite/protocol";
export type {
  AiLang,
  AiQuestionTopic,
  AiResolvedWindow,
  AiSummaryHorizon,
  BuildWorkspaceAiDigestInput,
  CardTopActivity,
  CompanyTimeZoneOption,
  DailyBreakdownRow,
  DetectedPromptIntent,
  EmployeeAiDigest,
  EmployeeCardMetrics,
  EmployeeHolisticSnapshot,
  EmployeePhaseDigest,
  EmployeeWorkItemDigest,
  GumroadCheckoutParams,
  IntervalSummary,
  MiniTimelineBlock,
  PartitionedScheduleIntervals,
  PendingClaimAiDigest,
  PeriodDelta,
  ProcrastinationAlert,
  ProjectAiDigest,
  RawIntervalLike,
  SanitizedInterval,
  SparklineDayPoint,
  SubscriptionPricing,
  TimelineVisualCategory,
  TimesheetRow,
  UnclassifiedItem,
  WorkingHoursCalcScope,
  WorkScheduleOptions,
  WorkspaceAiDigest,
} from "@pulselite/protocol";

import { matchAppRule } from "@pulselite/protocol";

export async function reclassifyAllStoredIntervals(
  overrideRules?: AppRule[]
): Promise<{ updatedCount: number }> {
  const rules = overrideRules ?? (await db.appRules.toArray());
  let updatedCount = 0;
  await db.transaction("rw", db.intervals, async () => {
    const all = await db.intervals.toArray();
    const toUpdate: StoredInterval[] = [];
    for (const iv of all) {
      const matched = matchAppRule(iv.processName, iv.domain, rules);
      const nextScore: ProductivityScore = matched ? matched.productivityScore : iv.productivityScore;
      if (iv.pk !== undefined && nextScore !== iv.productivityScore) {
        toUpdate.push({ ...iv, productivityScore: nextScore });
        updatedCount += 1;
      }
    }
    if (toUpdate.length > 0) {
      await db.intervals.bulkPut(toUpdate);
    }
  });
  if (updatedCount > 0) {
    bumpDbMutationEpoch();
  }
  return { updatedCount };
}

export { hashAgentLockPassword, normalizeTrackingPolicy };
