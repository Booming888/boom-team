import { z } from "zod";

export const RoleSchema = z.enum(["owner", "admin", "team_manager", "employee"]);
export type Role = z.infer<typeof RoleSchema>;

export const IntervalStateSchema = z.enum([
  "active",
  "meeting",
  "idle",
  "manual_approved",
]);
export type IntervalState = z.infer<typeof IntervalStateSchema>;

export const ProductivityScoreSchema = z.union([
  z.literal(1),
  z.literal(0),
  z.literal(-1),
]);
export type ProductivityScore = z.infer<typeof ProductivityScoreSchema>;

export const AGENT_LOCK_HASH_PREFIX = "boomteam-agent-lock-v1:";

const validIanaTimeZoneCache = new Map<string, boolean>();

export function isValidIanaTimeZone(tz: string | null | undefined): boolean {
  if (!tz || typeof tz !== "string") return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const cached = validIanaTimeZoneCache.get(trimmed);
  if (cached !== undefined) return cached;
  let valid = false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    valid = true;
  } catch {
    valid = false;
  }
  if (validIanaTimeZoneCache.size > 512) {
    validIanaTimeZoneCache.clear();
  }
  validIanaTimeZoneCache.set(trimmed, valid);
  return valid;
}

export function normalizeWorkHm(raw: string | null | undefined, fallback: string, allow24End = false): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (allow24End && (trimmed === "24:00" || trimmed === "23:59")) {
    return trimmed === "24:00" ? "24:00" : "23:59";
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm)) return fallback;
  if (allow24End && hh === 24 && mm === 0) return "24:00";
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5] as const;

export const TrackingPolicySchema = z.object({
  mode: z.enum(["visible", "silent"]).default("silent"),
  idleThresholdSec: z.number().int().min(60).max(3600).default(300),
  screenshotIntervalSec: z.number().int().min(0).max(3600).default(900),
  blurEnabled: z.boolean().default(false),
  retentionDays: z.number().int().min(7).max(365).default(90),
  /** Company IANA timezone (e.g. "Asia/Taipei", "America/New_York"). Empty string = auto local timezone until saved. */
  timezone: z.string().max(64).optional().default(""),
  workStart: z.string().default("09:00"),
  workEnd: z.string().default("18:00"),
  /** Optional scheduled lunch / break window excluded from net working-hours calculations & idle alerts. */
  breakEnabled: z.boolean().optional().default(false),
  breakStart: z.string().optional().default("12:00"),
  breakEnd: z.string().optional().default("13:00"),
  /** Scheduled active workdays (0 = Sun .. 6 = Sat), defaulting to Mon–Fri. */
  workDays: z.array(z.number().int().min(0).max(6)).optional().default([1, 2, 3, 4, 5]),
  /** When true, productivity %, target hours, and distraction alerts scope to [workStart, workEnd] while 24h tracking stays active. */
  applyWorkingHoursToCalculations: z.boolean().optional().default(true),
  /** SHA-256 hex of `${AGENT_LOCK_HASH_PREFIX}${password}` — never store plaintext */
  agentLockPasswordHash: z.string().nullable().optional().default(null),
  /** Dashboard flag: true when a lock hash is configured */
  hasAgentLockPassword: z.boolean().optional().default(false),
});
export type TrackingPolicy = z.infer<typeof TrackingPolicySchema>;

/** Keep hash, boolean flag, timezone, and working-hours schedule normalized and valid. */
export function normalizeTrackingPolicy(policy: TrackingPolicy): TrackingPolicy {
  const hash =
    typeof policy.agentLockPasswordHash === "string" && policy.agentLockPasswordHash.trim()
      ? policy.agentLockPasswordHash.trim()
      : null;
  const rawTz = typeof policy.timezone === "string" ? policy.timezone.trim() : "";
  const timezone = rawTz && isValidIanaTimeZone(rawTz) ? rawTz : "";
  const workStart = normalizeWorkHm(policy.workStart, "09:00", false);
  let workEnd = normalizeWorkHm(policy.workEnd, "18:00", true);
  if (workStart === workEnd) {
    workEnd = workStart === "09:00" ? "18:00" : "24:00";
  }
  const breakStart = normalizeWorkHm(policy.breakStart, "12:00", false);
  let breakEnd = normalizeWorkHm(policy.breakEnd, "13:00", true);
  if (breakStart === breakEnd) {
    breakEnd = breakStart === "12:00" ? "13:00" : "24:00";
  }
  const rawDays = Array.isArray(policy.workDays)
    ? Array.from(
        new Set(
          policy.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        )
      ).sort((a, b) => a - b)
    : [];
  const workDays = rawDays.length > 0 ? rawDays : [...DEFAULT_WORK_DAYS];

  return {
    ...policy,
    timezone,
    workStart,
    workEnd,
    breakEnabled: Boolean(policy.breakEnabled),
    breakStart,
    breakEnd,
    workDays,
    applyWorkingHoursToCalculations: policy.applyWorkingHoursToCalculations ?? true,
    agentLockPasswordHash: hash,
    hasAgentLockPassword: Boolean(hash),
  };
}

/** Browser/Workers-compatible SHA-256 hex helper for the agent lock password. */
export async function hashAgentLockPassword(plain: string): Promise<string> {
  const trimmed = plain.trim();
  if (!trimmed) return "";
  const data = new TextEncoder().encode(`${AGENT_LOCK_HASH_PREFIX}${trimmed}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const AppRuleSchema = z.object({
  pattern: z.string().min(1),
  displayName: z.string().min(1),
  category: z.string().min(1),
  productivityScore: ProductivityScoreSchema,
});
export type AppRule = z.infer<typeof AppRuleSchema>;

/**
 * Normalizes a business owner's pasted URL, domain, wildcard, or desktop executable pattern
 * so pasted full URLs like `https://app.hubspot.com/contacts/123?tab=deals` cleanly become
 * `app.hubspot.com` and match tracked domain intervals reliably.
 */
export function normalizeAppRulePattern(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "";
  let clean = raw.trim().toLowerCase();
  if (!clean) return "";

  if (/^https?:\/\//i.test(clean)) {
    try {
      const parsed = new URL(clean);
      clean = parsed.hostname.toLowerCase();
    } catch {
      clean = clean.replace(/^https?:\/\//i, "").split(/[/?#]/)[0] || clean;
    }
  } else if (
    (clean.includes("/") || clean.includes("?") || clean.includes("#")) &&
    !/\.(exe|app|dmg|msi|bat|cmd|sh)$/i.test(clean)
  ) {
    clean = clean.split(/[/?#]/)[0] || clean;
  }

  // Strip port suffix on domain patterns (e.g. `localhost:3000` -> `localhost` or `crm.company.com:8443` -> `crm.company.com`)
  if (!clean.includes(" ") && !/\.(exe|app)$/i.test(clean)) {
    clean = clean.replace(/:\d+$/, "");
  }

  return clean.trim();
}

export const TeamSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});
export type Team = z.infer<typeof TeamSchema>;

export const OrgMemberSchema = z.object({
  id: z.string().min(1),
  employeeCode: z.string().trim().min(1).max(32).optional(),
  email: z.string().optional().default(""),
  displayName: z.string().min(1),
  role: RoleSchema,
  teamId: z.string().default("default"),
  deviceId: z.string().optional(),
  joinedAt: z.number().int(),
  // Strictly additive V3 fields (legacy members without emailVerifiedAt are grandfathered as verified)
  emailVerifiedAt: z.number().int().nullable().optional(),
  isSuperAdmin: z.boolean().optional().default(false),
});
export type OrgMember = z.infer<typeof OrgMemberSchema>;

export const ProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  billable: z.boolean().default(true),
  hourlyRate: z.number().min(0).default(0),
  autoMatchPattern: z.string().optional(),
  updatedAt: z.number().int(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const TaskItemSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1),
  status: z.enum(["open", "done"]).default("open"),
});
export type TaskItem = z.infer<typeof TaskItemSchema>;

export const SubscriptionStatusSchema = z.enum([
  "trial",
  "active",
  "past_due",
  "cancelled",
]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

export const LicenseInfoSchema = z.object({
  keyId: z.string().optional().default(""),
  plan: z.enum(["free", "pro", "enterprise"]).default("free"),
  status: z.enum(["active", "suspended"]).default("active"),
  maxSeats: z.number().int().min(1).default(100),
  expiresAt: z.number().int().nullable().optional().default(null),
  activatedAt: z.number().int().optional(),
  // Strictly additive V3 subscription fields
  subscriptionStatus: SubscriptionStatusSchema.optional(),
  trialEndsAt: z.number().int().nullable().optional(),
  paidSeats: z.number().int().nonnegative().optional(),
  gumroadSubscriptionId: z.string().nullable().optional(),
});
export type LicenseInfo = z.infer<typeof LicenseInfoSchema>;

export const OrgUsageStatsSchema = z.object({
  loginCount: z.number().int().nonnegative().optional().default(0),
  lastLoginAt: z.number().int().nullable().optional().default(null),
  lastDashboardSyncAt: z.number().int().nullable().optional().default(null),
  lastAgentSyncAt: z.number().int().nullable().optional().default(null),
  agentSyncCount: z.number().int().nonnegative().optional().default(0),
});
export type OrgUsageStats = z.infer<typeof OrgUsageStatsSchema>;

export const OrgConfigSchema = z.object({
  orgId: z.string().min(1),
  name: z.string().min(1),
  inviteCode: z.string().trim().min(3).max(24),
  setupCompleted: z.boolean().optional().default(false),
  // Strictly additive V3 onboarding persistence fields
  expectedSeats: z.number().int().min(1).max(10000).optional().default(5),
  onboardingStep: z.number().int().min(1).max(4).optional().default(1),
  onboardingCompletedAt: z.number().int().nullable().optional(),
  rulesVersion: z.number().int().min(1).optional().default(1),
  license: LicenseInfoSchema.optional(),
  usageStats: OrgUsageStatsSchema.optional(),
  policy: TrackingPolicySchema,
  teams: z.array(TeamSchema),
  members: z.array(OrgMemberSchema),
  projects: z.array(ProjectSchema),
  tasks: z.array(TaskItemSchema),
  appRules: z.array(AppRuleSchema),
  updatedAt: z.number().int(),
  createdAt: z.number().int().optional(),
});
export type OrgConfig = z.infer<typeof OrgConfigSchema>;

export const ActivityIntervalSchema = z.object({
  employeeId: z.string().min(1),
  startedAt: z.number().int(),
  durationSec: z.number().int().min(1).max(86400),
  state: IntervalStateSchema,
  processName: z.string().nullable(),
  domain: z.string().nullable(),
  productivityScore: ProductivityScoreSchema,
  projectId: z.string().nullable(),
  taskId: z.string().nullable(),
  windowTitle: z.string().nullable().optional(),
  fullUrl: z.string().nullable().optional(),
  idleSec: z.number().int().nonnegative().optional(),
});
export type ActivityInterval = z.infer<typeof ActivityIntervalSchema>;

// Compact positional wire tuple (supports legacy 8-tuple or full 11-tuple):
// [startedAt, durationSec, state, processName, domain, productivityScore, projectId, taskId, windowTitle?, fullUrl?, idleSec?]
export const IntervalTuple8Schema = z.tuple([
  z.number().int(),
  z.number().int(),
  IntervalStateSchema,
  z.string().nullable(),
  z.string().nullable(),
  ProductivityScoreSchema,
  z.string().nullable(),
  z.string().nullable(),
]);
export const IntervalTuple11Schema = z.tuple([
  z.number().int(),
  z.number().int(),
  IntervalStateSchema,
  z.string().nullable(),
  z.string().nullable(),
  ProductivityScoreSchema,
  z.string().nullable(),
  z.string().nullable(),
  z.string().nullable(),
  z.string().nullable(),
  z.number().int().nonnegative(),
]);
export const IntervalTupleSchema = z.union([IntervalTuple11Schema, IntervalTuple8Schema]);
export type IntervalTuple = z.infer<typeof IntervalTupleSchema>;

export const ScreenshotMetaSchema = z.object({
  id: z.string().min(1),
  employeeId: z.string().min(1),
  capturedAt: z.number().int(),
  activeApp: z.string().nullable(),
  activeDomain: z.string().nullable(),
  isBlurred: z.boolean(),
  thumbBase64: z.string().optional(),
});
export type ScreenshotMeta = z.infer<typeof ScreenshotMetaSchema>;

export const ManualTimeRequestSchema = z.object({
  id: z.string().min(1),
  employeeId: z.string().min(1),
  startAt: z.number().int(),
  endAt: z.number().int(),
  projectId: z.string().nullable(),
  reason: z.string().min(1),
  status: z.enum(["pending", "approved", "rejected"]),
  reviewedBy: z.string().nullable(),
  updatedAt: z.number().int(),
});
export type ManualTimeRequest = z.infer<typeof ManualTimeRequestSchema>;

export const PeerPresenceSchema = z.object({
  peerId: z.string().min(1),
  employeeId: z.string().min(1),
  displayName: z.string(),
  role: RoleSchema,
  teamId: z.string(),
  clientKind: z.enum(["agent", "web", "simulator"]),
  state: z.enum(["active", "meeting", "idle", "paused", "offline"]),
  currentApp: z.string().nullable(),
  currentDomain: z.string().nullable(),
  currentTitle: z.string().nullable().optional(),
  currentUrl: z.string().nullable().optional(),
  idleSec: z.number().int().nonnegative().optional(),
  agentVersion: z.string().nullable().optional(),
  projectId: z.string().nullable(),
  todayActiveSec: z.number().int().nonnegative(),
  lastSeenAt: z.number().int(),
});
export type PeerPresence = z.infer<typeof PeerPresenceSchema>;
