import Dexie, { Table } from "dexie";
import {
  ActivityInterval,
  AppRule,
  DEFAULT_APP_CATALOG,
  hashAgentLockPassword,
  isCustomOrModifiedAppRule,
  LicenseInfo,
  ManualTimeRequest,
  mergeAppRulesPreservingCustom,
  normalizeAppRulePattern,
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
let lastVaultConfigAppliedAtMs = 0;

const FAST_BOOT_STORAGE_KEY = "boomteam_fast_boot_v1";
const SESSION_BACKUP_STORAGE_KEY = "boomteam_active_session_v1";
const CUSTOM_RULES_JOURNAL_PREFIX = "boomteam_custom_rules_journal_v1:";

export interface OwnerCustomRulesJournal {
  overrides: AppRule[];
  deletedPatterns: string[];
  hasPendingCloudSync: boolean;
  updatedAt: number;
}

export function readOwnerCustomRulesJournal(orgId: string): OwnerCustomRulesJournal {
  const empty: OwnerCustomRulesJournal = {
    overrides: [],
    deletedPatterns: [],
    hasPendingCloudSync: false,
    updatedAt: 0,
  };
  if (!orgId || typeof localStorage === "undefined") return empty;
  try {
    const raw = localStorage.getItem(`${CUSTOM_RULES_JOURNAL_PREFIX}${orgId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<OwnerCustomRulesJournal>;
    return {
      overrides: Array.isArray(parsed.overrides) ? parsed.overrides : [],
      deletedPatterns: Array.isArray(parsed.deletedPatterns) ? parsed.deletedPatterns : [],
      hasPendingCloudSync: Boolean(parsed.hasPendingCloudSync),
      updatedAt: Number(parsed.updatedAt ?? 0),
    };
  } catch {
    return empty;
  }
}

function writeOwnerCustomRulesJournal(orgId: string, journal: OwnerCustomRulesJournal): void {
  if (!orgId || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(`${CUSTOM_RULES_JOURNAL_PREFIX}${orgId}`, JSON.stringify(journal));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordOwnerCustomRulesBatch(orgId: string, rules: ReadonlyArray<AppRule>): void {
  if (!orgId || rules.length === 0) return;
  const current = readOwnerCustomRulesJournal(orgId);
  const byPat = new Map<string, AppRule>(
    current.overrides.map((r) => [normalizeAppRulePattern(r.pattern), r])
  );
  const deletedSet = new Set(current.deletedPatterns.map((p) => normalizeAppRulePattern(p)));
  for (const r of rules) {
    const pat = normalizeAppRulePattern(r.pattern);
    if (!pat) continue;
    deletedSet.delete(pat);
    byPat.set(pat, { ...r, pattern: pat });
  }
  writeOwnerCustomRulesJournal(orgId, {
    overrides: Array.from(byPat.values()),
    deletedPatterns: Array.from(deletedSet),
    hasPendingCloudSync: true,
    updatedAt: Date.now(),
  });
}

export function recordOwnerDeletedRule(orgId: string, pattern: string): void {
  const pat = normalizeAppRulePattern(pattern);
  if (!orgId || !pat) return;
  const current = readOwnerCustomRulesJournal(orgId);
  const nextOverrides = current.overrides.filter(
    (r) => normalizeAppRulePattern(r.pattern) !== pat
  );
  const deletedSet = new Set(current.deletedPatterns.map((p) => normalizeAppRulePattern(p)));
  deletedSet.add(pat);
  writeOwnerCustomRulesJournal(orgId, {
    overrides: nextOverrides,
    deletedPatterns: Array.from(deletedSet),
    hasPendingCloudSync: true,
    updatedAt: Date.now(),
  });
}

export function markOwnerCustomRulesCloudSynced(orgId: string): void {
  if (!orgId) return;
  const current = readOwnerCustomRulesJournal(orgId);
  if (!current.hasPendingCloudSync) return;
  writeOwnerCustomRulesJournal(orgId, {
    ...current,
    hasPendingCloudSync: false,
    updatedAt: Date.now(),
  });
}

export interface FastBootSnapshot {
  session: WorkspaceSession;
  members: OrgMember[];
  savedAt: number;
}

export function getDbMutationEpoch(): number {
  return dbMutationEpoch;
}

export function bumpDbMutationEpoch(): void {
  dbMutationEpoch += 1;
}

export function markOrgConfigSynced(): void {
  lastVaultConfigAppliedAtMs = Date.now();
}

export function resetOrgConfigFreshness(): void {
  lastVaultConfigAppliedAtMs = 0;
}

export function isOrgConfigFresh(ttlMs = 45_000): boolean {
  return lastVaultConfigAppliedAtMs > 0 && Date.now() - lastVaultConfigAppliedAtMs < ttlMs;
}

export function writeFastBootSnapshot(
  session: WorkspaceSession,
  members: OrgMember[]
): void {
  if (typeof localStorage === "undefined") return;
  if (!session?.orgId || session.token === "sim-jwt-token") return;
  try {
    const safeSnapshot: FastBootSnapshot = {
      session: { ...session, token: "" },
      members,
      savedAt: Date.now(),
    };
    localStorage.setItem(FAST_BOOT_STORAGE_KEY, JSON.stringify(safeSnapshot));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function readFastBootSnapshot(): {
  session: WorkspaceSession;
  members: OrgMember[];
} | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(FAST_BOOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FastBootSnapshot>;
    if (
      !parsed?.session ||
      typeof parsed.session.orgId !== "string" ||
      !parsed.session.orgId ||
      !parsed.session.currentUser ||
      !Array.isArray(parsed.members)
    ) {
      return null;
    }
    return {
      session: {
        ...parsed.session,
        policy: normalizeTrackingPolicy(parsed.session.policy),
      },
      members: parsed.members,
    };
  } catch {
    return null;
  }
}

export function writeSessionStorageBackup(
  session: WorkspaceSession,
  members: OrgMember[]
): void {
  if (typeof sessionStorage === "undefined") return;
  if (!session?.orgId || !session?.token || session.token === "sim-jwt-token") return;
  try {
    sessionStorage.setItem(
      SESSION_BACKUP_STORAGE_KEY,
      JSON.stringify({ session, members, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function readSessionStorageBackup(): {
  session: WorkspaceSession;
  members: OrgMember[];
} | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FastBootSnapshot>;
    if (
      !parsed?.session?.orgId ||
      !parsed?.session?.token ||
      !parsed.session.currentUser ||
      !Array.isArray(parsed.members)
    ) {
      return null;
    }
    return {
      session: {
        ...parsed.session,
        policy: normalizeTrackingPolicy(parsed.session.policy),
      },
      members: parsed.members,
    };
  } catch {
    return null;
  }
}

export function clearFastBootSnapshot(): void {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(FAST_BOOT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(SESSION_BACKUP_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export interface EmployeeDeltaBatch {
  employeeId: string;
  intervals: ActivityInterval[];
  screenshots: ScreenshotMeta[];
  manualRequests: ManualTimeRequest[];
}

export async function commitBatchDeltaSync(
  batches: EmployeeDeltaBatch[],
  syncSource: SyncWatermark["syncSource"] = "edge"
): Promise<{ maxIntervalAt: number; maxScreenshotAt: number }> {
  const nonEmpty = batches.filter(
    (b) => b.intervals.length > 0 || b.screenshots.length > 0 || b.manualRequests.length > 0
  );
  if (nonEmpty.length === 0) {
    return { maxIntervalAt: 0, maxScreenshotAt: 0 };
  }

  let globalMaxIntervalAt = 0;
  let globalMaxScreenshotAt = 0;

  await db.transaction(
    "rw",
    db.intervals,
    db.screenshots,
    db.manualRequests,
    db.watermarks,
    db.appRules,
    async () => {
      const rules = await db.appRules.toArray();
      const nowSec = Math.floor(Date.now() / 1000);
      const allToPut: StoredInterval[] = [];
      const allToAdd: ActivityInterval[] = [];
      const allScreenshots: ScreenshotMeta[] = [];
      const allManualRequests: ManualTimeRequest[] = [];
      const watermarkUpdates: SyncWatermark[] = [];

      const existingWatermarks = await db.watermarks.bulkGet(
        nonEmpty.map((b) => b.employeeId)
      );

      for (let idx = 0; idx < nonEmpty.length; idx++) {
        const { employeeId, intervals, screenshots, manualRequests } = nonEmpty[idx]!;
        let empMaxIntervalAt = 0;
        let empMaxShotAt = 0;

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
            if (item.startedAt > empMaxIntervalAt) empMaxIntervalAt = item.startedAt;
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

          for (const [startTs, item] of dedupedByStart.entries()) {
            const pk = existingPkByStart.get(startTs);
            if (pk !== undefined) {
              allToPut.push({ ...item, pk });
            } else {
              allToAdd.push(item);
            }
          }
        }

        if (screenshots.length > 0) {
          for (const s of screenshots) {
            allScreenshots.push(s);
            if (s.capturedAt > empMaxShotAt) empMaxShotAt = s.capturedAt;
          }
        }

        if (manualRequests.length > 0) {
          for (const mr of manualRequests) {
            allManualRequests.push(mr);
          }
        }

        const prevWm = existingWatermarks[idx];
        const nextIntervalAt = Math.max(prevWm?.lastSyncedIntervalAt ?? 0, empMaxIntervalAt);
        const nextShotAt = Math.max(prevWm?.lastSyncedScreenshotAt ?? 0, empMaxShotAt);
        watermarkUpdates.push({
          employeeId,
          lastSyncedIntervalAt: nextIntervalAt,
          lastSyncedScreenshotAt: nextShotAt,
          lastSeenOnlineAt: nowSec,
          syncSource,
        });
        if (nextIntervalAt > globalMaxIntervalAt) globalMaxIntervalAt = nextIntervalAt;
        if (nextShotAt > globalMaxScreenshotAt) globalMaxScreenshotAt = nextShotAt;
      }

      if (allToPut.length > 0) {
        await db.intervals.bulkPut(allToPut);
      }
      if (allToAdd.length > 0) {
        await db.intervals.bulkAdd(allToAdd);
      }
      if (allScreenshots.length > 0) {
        await db.screenshots.bulkPut(allScreenshots);
      }
      if (allManualRequests.length > 0) {
        await db.manualRequests.bulkPut(allManualRequests);
      }
      if (watermarkUpdates.length > 0) {
        await db.watermarks.bulkPut(watermarkUpdates);
      }
    }
  );

  bumpDbMutationEpoch();
  return { maxIntervalAt: globalMaxIntervalAt, maxScreenshotAt: globalMaxScreenshotAt };
}

export async function commitDeltaSync(
  employeeId: string,
  intervals: ActivityInterval[],
  screenshots: ScreenshotMeta[],
  manualRequests: ManualTimeRequest[],
  syncSource: SyncWatermark["syncSource"] = "webrtc"
): Promise<{ maxIntervalAt: number; maxScreenshotAt: number }> {
  return commitBatchDeltaSync(
    [{ employeeId, intervals, screenshots, manualRequests }],
    syncSource
  );
}

export function buildWorkspaceSessionFromOrgConfig(
  config: OrgConfig,
  token: string,
  currentUser: OrgMember,
  signalingUrl: string
): WorkspaceSession {
  return {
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
  };
}

export async function applyOrgConfigToVault(
  config: OrgConfig,
  token: string,
  currentUser: OrgMember,
  signalingUrl: string
): Promise<WorkspaceSession> {
  if (token !== "sim-jwt-token" && typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem("pulselite_sim_enabled");
      localStorage.removeItem("boomteam_sim_enabled");
      localStorage.removeItem("pulselite_virtual_sim_enabled");
      localStorage.removeItem("boomteam_isolated_demo_v2");
    } catch {
      // Ignore storage errors
    }
  }
  const journal =
    token !== "sim-jwt-token"
      ? readOwnerCustomRulesJournal(config.orgId)
      : { overrides: [], deletedPatterns: [], hasPendingCloudSync: false, updatedAt: 0 };
  const nextRules = mergeAppRulesPreservingCustom(
    config.appRules.length > 0 ? config.appRules : DEFAULT_APP_CATALOG,
    journal.overrides,
    journal.deletedPatterns,
    DEFAULT_APP_CATALOG
  );
  const nextSession = buildWorkspaceSessionFromOrgConfig(
    config,
    token,
    currentUser,
    signalingUrl
  );

  // Persist tab-scoped session backup + fast-boot snapshot immediately BEFORE IndexedDB so
  // mobile Safari Private Mode, WeChat/LINE WebViews, or suspended WebKit IDB processes never block login!
  writeSessionStorageBackup(nextSession, config.members);
  writeFastBootSnapshot(nextSession, config.members);

  const idbWrite = db.transaction(
    "rw",
    db.sessions,
    db.members,
    db.projects,
    db.tasks,
    db.appRules,
    async () => {
      const [prevSession, existingRulesCount] = await Promise.all([
        db.sessions.get("active"),
        db.appRules.count(),
      ]);
      await db.sessions.put(nextSession);
      await db.members.clear();
      await db.members.bulkPut(config.members);
      await db.projects.clear();
      await db.projects.bulkPut(config.projects);
      await db.tasks.clear();
      await db.tasks.bulkPut(config.tasks);

      const skipAppRulesRewrite =
        !journal.hasPendingCloudSync &&
        journal.overrides.length === 0 &&
        prevSession?.orgId === config.orgId &&
        (prevSession?.rulesVersion ?? 1) === (config.rulesVersion ?? 1) &&
        existingRulesCount === nextRules.length;

      if (!skipAppRulesRewrite) {
        await db.appRules.clear();
        await db.appRules.bulkPut(nextRules);
      }
    }
  );

  // Bound IndexedDB write to 2.5s on mobile so a hung WebKit IDB transaction never traps the user on /login
  await Promise.race([
    idbWrite.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);

  markOrgConfigSynced();
  bumpDbMutationEpoch();
  return nextSession;
}

export {
  COMMON_COMPANY_TIMEZONES,
  buildAiWorkflowAnalysisPrompt,
  buildDailyBreakdown,
  buildEmployeeHolisticSnapshot,
  buildGumroadCheckoutUrl,
  buildTimesheetRows,
  buildWorkspaceAiDigest,
  calculateSubscriptionPricing,
  compareSemver,
  computePeriodDelta,
  computeProcrastinationAlerts,
  computeScheduledBreakOverlapMinutes,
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
  isCustomOrModifiedAppRule,
  isInDateRange,
  isInSelectedDate,
  isValidIanaTimeZone,
  matchAppRule,
  mergeAppRulesPreservingCustom,
  minutesToHm,
  normalizeAppRulePattern,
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
  BuildAiWorkflowPromptInput,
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
  FeedbackCategory,
  FeedbackItemRecord,
  FeedbackPriority,
  FeedbackStatus,
  GumroadCheckoutParams,
  IntervalSummary,
  MiniTimelineBlock,
  OrgUsageStats,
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
