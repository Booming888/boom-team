import {
  ActivateLicenseReqSchema,
  AdminFeedbackPatchSchema,
  AdminLicenseCreateSchema,
  AdminOrgActionSchema,
  AdminOrgSubPatchSchema,
  AuthLoginReqSchema,
  DEFAULT_APP_CATALOG,
  FeedbackItemRecord,
  FeedbackSubmitReqSchema,
  isCustomOrModifiedAppRule,
  LicenseInfo,
  MemberRolePatchSchema,
  OrgConfig,
  OrgConfigPutSchema,
  OrgConfigSchema,
  OrgCreateReqSchema,
  OrgJoinReqSchema,
  OrgMember,
  OrgUsageStats,
  PairDeviceReqSchema,
  ScreenshotMeta,
  SendOtpReqSchema,
  SubscriptionStatus,
  TrackingPolicy,
  TrackingPolicySchema,
  hashAgentLockPassword,
  normalizeTrackingPolicy,
} from "@pulselite/protocol";
import {
  authenticateRequest,
  hashPassword,
  isEmailInAdminList,
  signJwt,
  verifyPassword,
} from "./auth.js";
import { sendVerificationOtpEmail } from "./email.js";
import { Env, jsonResponse } from "./env.js";
import {
  AgentSyncFallbackPayload,
  handleAgentSyncKvFallback,
  handleLiveSyncKvFallback,
  ingestMirroredScreenshotsFallback,
  isDoCircuitOpen,
  overlayFallbackOnDoLiveSync,
  tripDoCircuitIfQuotaError,
} from "./kvSyncFallback.js";

const OTP_COOLDOWN_SEC = 60;
const OTP_EXPIRY_SEC = 600;
const OTP_MAX_ATTEMPTS = 5;
const AUDIT_LOG_KEY = "audit:events";
const AUDIT_LOG_MAX = 150;
const FEEDBACK_KV_KEY = "feedback:items";
const FEEDBACK_MAX = 400;
const USAGE_FLUSH_COOLDOWN_SEC = 1800;

export interface AuditEventRecord {
  id: string;
  ts: number;
  category: "auth" | "gumroad" | "admin";
  event: string;
  orgId?: string;
  email?: string;
  summary: string;
  meta?: Record<string, string | number | boolean | null>;
}

async function readFeedbackItems(env: Env): Promise<FeedbackItemRecord[]> {
  const raw = await env.ORG_CONFIG_KV.get(FEEDBACK_KV_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as FeedbackItemRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeFeedbackItems(env: Env, items: FeedbackItemRecord[]): Promise<void> {
  await env.ORG_CONFIG_KV.put(FEEDBACK_KV_KEY, JSON.stringify(items.slice(0, FEEDBACK_MAX)));
}

function usageKvKey(orgId: string): string {
  return `usage:${orgId}`;
}

const isolateUsageCache = new WeakMap<
  KVNamespace,
  Map<string, { stats: OrgUsageStats; lastFlushedAt: number }>
>();

function getUsageMap(env: Env): Map<string, { stats: OrgUsageStats; lastFlushedAt: number }> {
  let map = isolateUsageCache.get(env.ORG_CONFIG_KV);
  if (!map) {
    map = new Map();
    isolateUsageCache.set(env.ORG_CONFIG_KV, map);
  }
  return map;
}

function recordOrgUsageActivity(
  env: Env,
  orgId: string,
  kind: "login" | "dashboard_sync" | "agent_sync",
  ctx?: ExecutionContext,
  forceFlush = false
): void {
  if (!orgId) return;
  const now = Math.floor(Date.now() / 1000);
  const map = getUsageMap(env);
  let entry = map.get(orgId);
  if (!entry) {
    entry = {
      stats: {
        loginCount: 0,
        lastLoginAt: null,
        lastDashboardSyncAt: null,
        lastAgentSyncAt: null,
        agentSyncCount: 0,
      },
      lastFlushedAt: 0,
    };
    map.set(orgId, entry);
  }

  if (kind === "login") {
    entry.stats.loginCount = (entry.stats.loginCount ?? 0) + 1;
    entry.stats.lastLoginAt = now;
  } else if (kind === "dashboard_sync") {
    entry.stats.lastDashboardSyncAt = now;
  } else if (kind === "agent_sync") {
    entry.stats.agentSyncCount = (entry.stats.agentSyncCount ?? 0) + 1;
    entry.stats.lastAgentSyncAt = now;
  }

  if (!forceFlush && now - entry.lastFlushedAt < USAGE_FLUSH_COOLDOWN_SEC) {
    return;
  }
  entry.lastFlushedAt = now;
  const snapshot = { ...entry.stats };

  const flushTask = (async () => {
    try {
      const existingRaw = await env.ORG_CONFIG_KV.get(usageKvKey(orgId));
      let merged: OrgUsageStats = snapshot;
      if (existingRaw) {
        const prev = JSON.parse(existingRaw) as Partial<OrgUsageStats>;
        merged = {
          loginCount: Math.max(snapshot.loginCount ?? 0, (prev.loginCount ?? 0) + (kind === "login" ? 1 : 0)),
          lastLoginAt: Math.max(snapshot.lastLoginAt ?? 0, prev.lastLoginAt ?? 0) || null,
          lastDashboardSyncAt:
            Math.max(snapshot.lastDashboardSyncAt ?? 0, prev.lastDashboardSyncAt ?? 0) || null,
          lastAgentSyncAt: Math.max(snapshot.lastAgentSyncAt ?? 0, prev.lastAgentSyncAt ?? 0) || null,
          agentSyncCount: Math.max(
            snapshot.agentSyncCount ?? 0,
            (prev.agentSyncCount ?? 0) + (kind === "agent_sync" ? 1 : 0)
          ),
        };
        entry.stats = merged;
      }
      await env.ORG_CONFIG_KV.put(usageKvKey(orgId), JSON.stringify(merged));
    } catch {
      // Ignore transient KV write limits
    }
  })();

  if (ctx) {
    ctx.waitUntil(flushTask);
  }
}

function getTrialDays(env: Env): number {
  const n = Number(env.TRIAL_DAYS);
  if (!Number.isFinite(n) || n < 1) return 7;
  return Math.min(365, Math.floor(n));
}

async function readAuditEvents(env: Env): Promise<AuditEventRecord[]> {
  const raw = await env.ORG_CONFIG_KV.get(AUDIT_LOG_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as AuditEventRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function appendAuditEvent(
  env: Env,
  entry: Omit<AuditEventRecord, "id" | "ts">
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const existing = await readAuditEvents(env);
  const next: AuditEventRecord = {
    id: shortId("evt"),
    ts: now,
    ...entry,
  };
  const updated = [next, ...existing].slice(0, AUDIT_LOG_MAX);
  await env.ORG_CONFIG_KV.put(AUDIT_LOG_KEY, JSON.stringify(updated));
}

function clampSeatQuantity(raw: unknown, fallback = 1): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return Math.max(1, Math.floor(fallback));
  return Math.min(10000, Math.floor(n));
}

function formatZodError(err: { issues: Array<{ path: Array<string | number>; message: string }> }): string {
  const first = err.issues[0];
  if (!first) return "Invalid request payload.";
  const path = first.path.length ? `${first.path.join(".")}: ` : "";
  return `${path}${first.message}`;
}

async function resolvePolicyForPut(
  current: TrackingPolicy,
  body: {
    policy?: TrackingPolicy;
    agentLockPassword?: string;
    clearAgentLockPassword?: boolean;
  }
): Promise<TrackingPolicy> {
  let next = normalizeTrackingPolicy(body.policy ?? current);
  if (body.clearAgentLockPassword) {
    next = normalizeTrackingPolicy({
      ...next,
      agentLockPasswordHash: null,
      hasAgentLockPassword: false,
    });
  } else if (body.agentLockPassword && body.agentLockPassword.trim()) {
    const hash = await hashAgentLockPassword(body.agentLockPassword.trim());
    next = normalizeTrackingPolicy({
      ...next,
      agentLockPasswordHash: hash || null,
      hasAgentLockPassword: Boolean(hash),
    });
  }
  return TrackingPolicySchema.parse(next);
}

function withNormalizedPolicy(config: OrgConfig): OrgConfig {
  return {
    ...config,
    policy: normalizeTrackingPolicy(TrackingPolicySchema.parse(config.policy ?? {})),
  };
}

interface StoredAuthRecord {
  email: string;
  orgId: string;
  memberId: string;
  salt: string;
  passwordHash: string;
}

interface IssuedLicenseRecord {
  keyId: string;
  plan: "free" | "pro" | "enterprise";
  maxSeats: number;
  status: "unused" | "active" | "revoked";
  assignedOrgId: string | null;
  assignedOrgName: string | null;
  gumroadOrderId?: string;
  note?: string;
  createdAt: number;
  expiresAt: number | null;
}

function licenseKvKey(keyId: string): string {
  return `license:${keyId.trim().toUpperCase()}`;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const ADMIN_SECRET_MIN_LEN = 16;
const ADMIN_FAIL_LIMIT = 5;
const ADMIN_FAIL_WINDOW_SEC = 900; // 15-minute brute-force lockout

async function isMasterAdmin(req: Request, env: Env): Promise<boolean> {
  const expected = env.ADMIN_SECRET?.trim() || "";
  if (expected.length < ADMIN_SECRET_MIN_LEN) {
    // Fail closed: never allow a hardcoded or weak fallback secret.
    return false;
  }
  const provided = req.headers.get("X-Admin-Secret")?.trim() || "";
  if (!provided) return false;
  // Compare fixed-length SHA-256 digests in constant time to prevent length/timing leaks.
  const [providedHash, expectedHash] = await Promise.all([
    sha256Hex(`admin-secret:${provided}`),
    sha256Hex(`admin-secret:${expected}`),
  ]);
  return constantTimeEqual(providedHash, expectedHash);
}

async function authorizeSuperAdmin(
  req: Request,
  env: Env
): Promise<{ authorized: boolean; actor: string }> {
  if (await isMasterAdmin(req, env)) {
    return { authorized: true, actor: "master_secret" };
  }
  const claims = await authenticateRequest(req, env);
  if (!claims) return { authorized: false, actor: "" };
  if (claims.isSuperAdmin || isEmailInAdminList(claims.email, env)) {
    return { authorized: true, actor: claims.email };
  }
  const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
  if (rawOrg) {
    try {
      const org = OrgConfigSchema.parse(JSON.parse(rawOrg));
      const member = org.members.find((m) => m.id === claims.sub);
      if (member?.isSuperAdmin) {
        return { authorized: true, actor: member.email || claims.email };
      }
    } catch {
      // ignore malformed org
    }
  }
  return { authorized: false, actor: "" };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function clientIp(req: Request): string {
  const cfIp = req.headers.get("CF-Connecting-IP")?.trim() || "";
  // Cloudflare Pages -> Workers subrequests replace CF-Connecting-IP with 2a06:98c0:3600::103;
  // recover the real mobile/desktop visitor IP forwarded by our Pages Function proxy.
  if (!cfIp || cfIp.startsWith("2a06:98c0:")) {
    const forwardedVisitor = req.headers.get("X-Real-Client-IP")?.trim();
    if (forwardedVisitor) return forwardedVisitor;
  }
  return (
    cfIp ||
    req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

async function checkRateLimit(
  env: Env,
  scope: string,
  ip: string,
  limit: number,
  windowSec: number,
  ctx?: ExecutionContext
): Promise<boolean> {
  const bucket = `rl:${scope}:${ip}`;
  const raw = await env.ORG_CONFIG_KV.get(bucket);
  const now = Math.floor(Date.now() / 1000);
  let count = 0;
  let resetAt = now + windowSec;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { count: number; resetAt: number };
      if (parsed.resetAt > now) {
        count = parsed.count;
        resetAt = parsed.resetAt;
      }
    } catch {
      // ignore corrupted bucket
    }
  }
  if (count >= limit) return false;
  const nextCount = count + 1;
  const putPromise = env.ORG_CONFIG_KV.put(
    bucket,
    JSON.stringify({ count: nextCount, resetAt }),
    {
      expirationTtl: Math.max(60, resetAt - now),
    }
  );
  if (ctx && nextCount < limit) {
    ctx.waitUntil(putPromise);
  } else {
    await putPromise;
  }
  return true;
}

interface StoredOtpRecord {
  email: string;
  salt: string;
  verification_code_hash: string;
  verification_attempts: number;
  sentAt: number;
  verification_expires_at: number;
  // Legacy field compatibility for in-flight OTPs during rollout
  codeHash?: string;
  attempts?: number;
  expiresAt?: number;
}

function otpKvKey(email: string): string {
  return `otp:${email.trim().toLowerCase()}`;
}

function randomSixDigitOtp(): string {
  const num = crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
  return String(100000 + num);
}

function deriveSubscriptionStatus(lic: LicenseInfo | undefined): SubscriptionStatus {
  if (!lic) return "trial";
  if (lic.subscriptionStatus) return lic.subscriptionStatus;
  if (lic.status === "suspended") return "cancelled";
  return lic.plan === "free" ? "trial" : "active";
}

function parseGumroadPayload(rawBody: string, contentType: string): Record<string, string> {
  const out: Record<string, string> = {};
  const isJson =
    contentType.toLowerCase().includes("application/json") ||
    rawBody.trim().startsWith("{");
  if (isJson) {
    try {
      const parsed = JSON.parse(rawBody) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v !== null && typeof v === "object" && !Array.isArray(v)) {
          for (const [nk, nv] of Object.entries(v as Record<string, unknown>)) {
            if (nv !== null && nv !== undefined) {
              out[`${k}[${nk}]`] = String(nv);
              if (!(nk in out)) out[nk] = String(nv);
            }
          }
        } else if (v !== null && v !== undefined) {
          out[k] = String(v);
        }
      }
      return out;
    } catch {
      // Fallback to form-urlencoded below
    }
  }
  const params = new URLSearchParams(rawBody);
  params.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function randomLicenseKey(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const randSeg = () => {
    const arr = crypto.getRandomValues(new Uint8Array(4));
    return Array.from(arr).map((n) => chars[n % chars.length]).join("");
  };
  return `BOOM-${randSeg()}-${randSeg()}-${randSeg()}`;
}

function orgKvKey(orgId: string): string {
  return `org:${orgId}`;
}

const ORG_CONFIG_CACHE_TTL_SEC = 120;
const orgConfigCacheByKv = new WeakMap<
  KVNamespace,
  Map<string, { config: OrgConfig; cachedAt: number }>
>();

function getOrgCacheMap(env: Env): Map<string, { config: OrgConfig; cachedAt: number }> {
  let map = orgConfigCacheByKv.get(env.ORG_CONFIG_KV);
  if (!map) {
    map = new Map();
    orgConfigCacheByKv.set(env.ORG_CONFIG_KV, map);
  }
  return map;
}

function setCachedOrgConfig(env: Env, config: OrgConfig): void {
  const map = getOrgCacheMap(env);
  map.set(config.orgId, { config, cachedAt: Math.floor(Date.now() / 1000) });
  if (map.size > 200) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

async function getCachedOrgConfig(env: Env, orgId: string): Promise<OrgConfig | null> {
  const now = Math.floor(Date.now() / 1000);
  const map = getOrgCacheMap(env);
  const hit = map.get(orgId);
  if (hit && now - hit.cachedAt < ORG_CONFIG_CACHE_TTL_SEC) {
    return hit.config;
  }
  const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(orgId));
  if (!rawOrg) return null;
  const parsed = withNormalizedPolicy(OrgConfigSchema.parse(JSON.parse(rawOrg)));
  setCachedOrgConfig(env, parsed);
  return parsed;
}

function inviteKvKey(inviteCode: string): string {
  return `invite:${inviteCode.trim().toUpperCase()}`;
}

function normalizeCompanyId(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-");
}

function isValidCompanyId(code: string): boolean {
  return /^[A-Z0-9_-]{3,24}$/.test(code);
}

function userKvKey(email: string): string {
  return `user:${email.trim().toLowerCase()}`;
}

function randomInviteCode(): string {
  const num = crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
  return String(100000 + num);
}

function shortId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

export async function handleOrgRoutes(
  req: Request,
  env: Env,
  url: URL,
  ctx?: ExecutionContext
): Promise<Response | null> {
  const path = url.pathname;
  const ip = clientIp(req);
  const respond = (body: unknown, status = 200, extraHeaders: Record<string, string> = {}) =>
    jsonResponse(body, status, extraHeaders, req);

  if (path === "/api/auth/send-otp" && req.method === "POST") {
    const allowed = await checkRateLimit(env, "otp_send", ip, 8, 600, ctx);
    if (!allowed) {
      return respond({ ok: false, error: "Too many OTP requests. Please wait a few minutes." }, 429);
    }
    const parsedBody = SendOtpReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: "Please enter a valid email address." }, 400);
    }
    const { email, lang } = parsedBody.data;

    const now = Math.floor(Date.now() / 1000);
    const existingOtpRaw = await env.ORG_CONFIG_KV.get(otpKvKey(email));
    if (existingOtpRaw) {
      const prev = JSON.parse(existingOtpRaw) as StoredOtpRecord;
      if (now - prev.sentAt < OTP_COOLDOWN_SEC) {
        return respond(
          {
            ok: false,
            error: `Please wait ${OTP_COOLDOWN_SEC - (now - prev.sentAt)}s before requesting another code.`,
          },
          429
        );
      }
    }

    const code = randomSixDigitOtp();
    const salt = shortId("otp");
    const codeHash = await sha256Hex(`${salt}:${code}`);
    const rec: StoredOtpRecord = {
      email,
      salt,
      verification_code_hash: codeHash,
      verification_attempts: 0,
      sentAt: now,
      verification_expires_at: now + OTP_EXPIRY_SEC,
    };
    await env.ORG_CONFIG_KV.put(otpKvKey(email), JSON.stringify(rec), {
      expirationTtl: OTP_EXPIRY_SEC,
    });

    const delivery = await sendVerificationOtpEmail(env, email, code, lang);
    await appendAuditEvent(env, {
      category: "auth",
      event: "otp_sent",
      email,
      summary: `6-digit OTP issued via ${delivery.provider} (${delivery.delivered ? "delivered" : "preview/fallback"})`,
      meta: { provider: delivery.provider, delivered: delivery.delivered },
    });

    return respond({
      ok: true,
      delivery: delivery.provider,
      emailDelivered: delivery.delivered,
      cooldownSec: OTP_COOLDOWN_SEC,
      ...(delivery.provider === "preview" ? { previewCode: code } : {}),
    });
  }

  if (path === "/api/org/create" && req.method === "POST") {
    const allowed = await checkRateLimit(env, "org_create", ip, 10, 600);
    if (!allowed) {
      return respond({ ok: false, error: "Too many signup attempts. Please try again later." }, 429);
    }
    const parsedBody = OrgCreateReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const { orgName, email, password, otpCode } = parsedBody.data;
    const displayName = (parsedBody.data.displayName || email.split("@")[0] || "Owner").trim();
    const requestedCompanyId = normalizeCompanyId(parsedBody.data.companyId || parsedBody.data.inviteCode || "");
    const inviteCode = requestedCompanyId || randomInviteCode();

    if (!isValidCompanyId(inviteCode)) {
      return respond(
        { ok: false, error: "Company ID must be 3-24 characters using letters, numbers, dashes, or underscores." },
        400
      );
    }

    const rawOtp = await env.ORG_CONFIG_KV.get(otpKvKey(email));
    if (!rawOtp) {
      return respond(
        { ok: false, error: "Verification code expired or not requested. Click 'Send Code' first." },
        400
      );
    }
    const otpRec = JSON.parse(rawOtp) as StoredOtpRecord;
    const nowOtp = Math.floor(Date.now() / 1000);
    const otpExpiresAt = otpRec.verification_expires_at ?? otpRec.expiresAt ?? 0;
    const otpAttempts = otpRec.verification_attempts ?? otpRec.attempts ?? 0;
    const storedHash = otpRec.verification_code_hash ?? otpRec.codeHash ?? "";

    if (otpExpiresAt < nowOtp) {
      await env.ORG_CONFIG_KV.delete(otpKvKey(email));
      return respond({ ok: false, error: "Verification code expired. Please request a new code." }, 400);
    }
    if (otpAttempts >= OTP_MAX_ATTEMPTS) {
      return respond({ ok: false, error: "Too many incorrect codes. Please request a new code." }, 429);
    }
    const expectedHash = await sha256Hex(`${otpRec.salt}:${otpCode}`);
    if (!constantTimeEqual(expectedHash, storedHash)) {
      const nextRec: StoredOtpRecord = {
        email: otpRec.email,
        salt: otpRec.salt,
        verification_code_hash: storedHash,
        verification_attempts: otpAttempts + 1,
        sentAt: otpRec.sentAt,
        verification_expires_at: otpExpiresAt,
      };
      await env.ORG_CONFIG_KV.put(otpKvKey(email), JSON.stringify(nextRec), {
        expirationTtl: Math.max(60, otpExpiresAt - nowOtp),
      });
      await appendAuditEvent(env, {
        category: "auth",
        event: "otp_failed",
        email,
        summary: `Invalid 6-digit OTP attempt (${nextRec.verification_attempts}/${OTP_MAX_ATTEMPTS})`,
      });
      return respond({ ok: false, error: "Incorrect 6-digit verification code." }, 400);
    }
    await env.ORG_CONFIG_KV.delete(otpKvKey(email));

    const [existingUser, existingCompany] = await Promise.all([
      env.ORG_CONFIG_KV.get(userKvKey(email)),
      env.ORG_CONFIG_KV.get(inviteKvKey(inviteCode)),
    ]);
    if (existingUser) {
      return respond({ ok: false, error: "An account with this email already exists." }, 409);
    }
    if (existingCompany) {
      return respond({ ok: false, error: `Company ID "${inviteCode}" is already taken. Please choose another.` }, 409);
    }

    const orgId = shortId("org");
    const memberId = shortId("usr");
    const now = Math.floor(Date.now() / 1000);
    const trialDays = getTrialDays(env);
    const trialEndsAt = now + trialDays * 86400;
    const expectedSeats = clampSeatQuantity(parsedBody.data.expectedSeats, 5);
    const isSuperAdmin = isEmailInAdminList(email, env);

    const owner: OrgMember = {
      id: memberId,
      employeeCode: "MGR-001",
      email,
      displayName,
      role: "owner",
      teamId: "default",
      joinedAt: now,
      emailVerifiedAt: now,
      isSuperAdmin,
    };

    const config: OrgConfig = {
      orgId,
      name: orgName,
      inviteCode,
      setupCompleted: false,
      expectedSeats,
      onboardingStep: 1,
      onboardingCompletedAt: null,
      rulesVersion: 1,
      license: {
        keyId: "",
        plan: "free",
        status: "active",
        subscriptionStatus: "trial",
        maxSeats: Math.max(25, expectedSeats),
        paidSeats: 0,
        trialEndsAt,
        expiresAt: trialEndsAt,
        activatedAt: now,
      },
      policy: TrackingPolicySchema.parse(
        expectedSeats <= 1
          ? { applyWorkingHoursToCalculations: false, breakEnabled: false }
          : {
              applyWorkingHoursToCalculations: true,
              breakEnabled: true,
              breakStart: "12:00",
              breakEnd: "13:00",
            }
      ),
      teams: [{ id: "default", name: "Core Team" }],
      members: [owner],
      projects: [
        {
          id: "proj_general",
          name: "General Operations",
          billable: true,
          hourlyRate: 75,
          updatedAt: now,
        },
      ],
      tasks: [
        {
          id: "task_daily",
          projectId: "proj_general",
          title: "Daily Execution",
          status: "open",
        },
      ],
      appRules: DEFAULT_APP_CATALOG,
      updatedAt: now,
      createdAt: now,
    };

    const { salt, hash } = await hashPassword(password);
    const authRec: StoredAuthRecord = {
      email,
      orgId,
      memberId,
      salt,
      passwordHash: hash,
    };

    await Promise.all([
      env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config)),
      env.ORG_CONFIG_KV.put(inviteKvKey(inviteCode), orgId),
      env.ORG_CONFIG_KV.put(userKvKey(email), JSON.stringify(authRec)),
    ]);
    setCachedOrgConfig(env, withNormalizedPolicy(config));

    await appendAuditEvent(env, {
      category: "auth",
      event: "org_created",
      orgId,
      email,
      summary: `Workspace "${orgName}" (${inviteCode}) verified via 6-digit OTP; ${trialDays}-day trial started`,
      meta: { expectedSeats, trialDays },
    });

    const token = await signJwt(
      {
        sub: memberId,
        orgId,
        email,
        displayName,
        role: "owner",
        teamId: "default",
        ...(isSuperAdmin ? { isSuperAdmin: true } : {}),
      },
      env
    );

    return respond({ ok: true, token, member: owner, config }, 201);
  }

  if (path === "/api/org/join" && req.method === "POST") {
    const parsedBody = OrgJoinReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const inviteCode = normalizeCompanyId(parsedBody.data.companyId || parsedBody.data.inviteCode || "");
    const { email, password } = parsedBody.data;
    const requestedEmpCode = (parsedBody.data.employeeCode || "").trim().toUpperCase();
    const displayName = (parsedBody.data.displayName || email.split("@")[0] || "Employee").trim();

    if (!isValidCompanyId(inviteCode)) {
      return respond(
        { ok: false, error: "Company ID, email, and password (>=6 chars) required." },
        400
      );
    }

    const orgId = await env.ORG_CONFIG_KV.get(inviteKvKey(inviteCode));
    if (!orgId) {
      return respond({ ok: false, error: "Invalid Company ID." }, 404);
    }

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(orgId));
    if (!rawOrg) {
      return respond({ ok: false, error: "Organization config missing." }, 404);
    }
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));

    const existingUser = await env.ORG_CONFIG_KV.get(userKvKey(email));
    if (existingUser) {
      return respond({ ok: false, error: "Email already registered; please sign in." }, 409);
    }

    const memberId = shortId("usr");
    const now = Math.floor(Date.now() / 1000);
    const nextNum = config.members.length + 1;
    const member: OrgMember = {
      id: memberId,
      employeeCode: requestedEmpCode || `EMP-${String(nextNum).padStart(3, "0")}`,
      email,
      displayName,
      role: "employee",
      teamId: config.teams[0]?.id || "default",
      joinedAt: now,
      isSuperAdmin: false,
    };

    config.members.push(member);
    config.updatedAt = now;

    const { salt, hash } = await hashPassword(password);
    const authRec: StoredAuthRecord = { email, orgId, memberId, salt, passwordHash: hash };

    await Promise.all([
      env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config)),
      env.ORG_CONFIG_KV.put(userKvKey(email), JSON.stringify(authRec)),
    ]);
    setCachedOrgConfig(env, withNormalizedPolicy(config));

    const token = await signJwt(
      {
        sub: memberId,
        orgId,
        email,
        displayName,
        role: member.role,
        teamId: member.teamId,
      },
      env
    );

    return respond({ ok: true, token, member, config }, 201);
  }

  if (path === "/api/auth/login" && req.method === "POST") {
    const parsedBody = AuthLoginReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: "Invalid email or password." }, 400);
    }
    const { email, password } = parsedBody.data;

    // Rate-limit failed logins per (IP + email) so shared mobile carrier CGNAT IPs or retries never block valid sign-ins
    const loginFailScope = `login_fail:${email}`;
    const failBucketKey = `rl:${loginFailScope}:${ip}`;
    const rawFailBucket = await env.ORG_CONFIG_KV.get(failBucketKey);
    if (rawFailBucket) {
      try {
        const parsedBucket = JSON.parse(rawFailBucket) as { count: number; resetAt: number };
        if (parsedBucket.resetAt > Math.floor(Date.now() / 1000) && parsedBucket.count >= 12) {
          return respond({ ok: false, error: "Too many failed login attempts. Please wait 10 minutes." }, 429);
        }
      } catch {
        // Ignore malformed bucket
      }
    }

    const rawUser = await env.ORG_CONFIG_KV.get(userKvKey(email));
    if (!rawUser) {
      await checkRateLimit(env, loginFailScope, ip, 12, 600, ctx);
      return respond({ ok: false, error: "Invalid email or password." }, 401);
    }
    const authRec = JSON.parse(rawUser) as StoredAuthRecord;
    const [valid, config] = await Promise.all([
      verifyPassword(password, authRec.salt, authRec.passwordHash),
      getCachedOrgConfig(env, authRec.orgId),
    ]);
    if (!valid) {
      await checkRateLimit(env, loginFailScope, ip, 12, 600, ctx);
      return respond({ ok: false, error: "Invalid email or password." }, 401);
    }
    if (rawFailBucket && ctx) {
      ctx.waitUntil(env.ORG_CONFIG_KV.delete(failBucketKey));
    }

    if (!config) {
      return respond({ ok: false, error: "Organization not found." }, 404);
    }
    const member = config.members.find((m) => m.id === authRec.memberId);
    if (!member) {
      return respond({ ok: false, error: "Member removed from workspace." }, 403);
    }

    // Legacy accounts without emailVerifiedAt (undefined) are grandfathered seamlessly.
    const isSuperAdmin = Boolean(member.isSuperAdmin || isEmailInAdminList(member.email, env));
    const responseMember: OrgMember = isSuperAdmin ? { ...member, isSuperAdmin: true } : member;

    const token = await signJwt(
      {
        sub: member.id,
        orgId: config.orgId,
        email: member.email,
        displayName: member.displayName,
        role: member.role,
        teamId: member.teamId,
        ...(isSuperAdmin ? { isSuperAdmin: true } : {}),
      },
      env
    );

    recordOrgUsageActivity(env, config.orgId, "login", ctx, true);
    return respond({ ok: true, token, member: responseMember, config });
  }

  if (path === "/api/org/pair-device" && req.method === "POST") {
    const allowed = await checkRateLimit(env, "pair_device", ip, 25, 600, ctx);
    if (!allowed) {
      return respond({ ok: false, error: "Too many pairing attempts. Please wait." }, 429);
    }
    const parsedBody = PairDeviceReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const inviteCode = normalizeCompanyId(parsedBody.data.companyId || parsedBody.data.inviteCode || "");
    const rawIdentifier = String(
      parsedBody.data.employeeCode || parsedBody.data.identifier || parsedBody.data.email || ""
    ).trim();
    const lowerId = rawIdentifier.toLowerCase();
    const upperId = rawIdentifier.toUpperCase();
    const deviceId = String(parsedBody.data.deviceId || shortId("dev")).trim();

    if (!isValidCompanyId(inviteCode) || !rawIdentifier) {
      return respond(
        { ok: false, error: "Company ID and Employee ID are required." },
        400
      );
    }

    const orgId = await env.ORG_CONFIG_KV.get(inviteKvKey(inviteCode));
    if (!orgId) {
      return respond({ ok: false, error: `Company ID "${inviteCode}" not found.` }, 404);
    }
    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(orgId));
    if (!rawOrg) {
      return respond({ ok: false, error: "Organization missing." }, 404);
    }
    const config = withNormalizedPolicy(OrgConfigSchema.parse(JSON.parse(rawOrg)));

    const member = config.members.find(
      (m) =>
        (m.employeeCode && m.employeeCode.trim().toUpperCase() === upperId) ||
        m.id === rawIdentifier ||
        (m.email && m.email.trim().toLowerCase() === lowerId)
    );

    if (!member) {
      return respond(
        {
          ok: false,
          error: `Employee ID "${rawIdentifier}" was not found in company ${inviteCode}. Ask your manager to add this Employee ID in Team & Employees first.`,
        },
        404
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const maxSeats = config.license?.maxSeats ?? 25;
    const pairedOtherSeats = config.members.filter(
      (m) => m.id !== member.id && Boolean(m.deviceId)
    ).length;
    if (!member.deviceId && pairedOtherSeats >= maxSeats) {
      return respond(
        {
          ok: false,
          error: `Seat limit reached (${pairedOtherSeats}/${maxSeats} employee seats used). Ask your manager to increase seats in Subscription & Billing.`,
        },
        402
      );
    }
    member.deviceId = deviceId;
    config.updatedAt = now;
    await env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config));
    setCachedOrgConfig(env, config);

    const token = await signJwt(
      {
        sub: member.id,
        orgId: config.orgId,
        email: member.email || `${member.employeeCode || member.id}@local.pulselite`,
        displayName: member.displayName,
        role: member.role,
        teamId: member.teamId,
      },
      env,
      60 * 60 * 24 * 30
    );

    return respond({ ok: true, token, member, config });
  }

  if (path === "/api/org/config" && req.method === "GET") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);

    const config = await getCachedOrgConfig(env, claims.orgId);
    if (!config) return respond({ ok: false, error: "Organization not found" }, 404);

    // Scope returned members strictly according to RBAC
    const scopedConfig: OrgConfig = {
      ...config,
      members:
        claims.role === "owner" || claims.role === "admin"
          ? config.members
          : claims.role === "team_manager"
            ? config.members.filter((m) => m.teamId === claims.teamId)
            : config.members.filter((m) => m.id === claims.sub),
    };

    return respond({ ok: true, config: scopedConfig });
  }

  if (path === "/api/org/config" && req.method === "PUT") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);
    if (claims.role !== "owner" && claims.role !== "admin") {
      return respond({ ok: false, error: "Only owners and admins can update global workspace config." }, 403);
    }

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return respond({ ok: false, error: "Organization not found" }, 404);
    const current = withNormalizedPolicy(OrgConfigSchema.parse(JSON.parse(rawOrg)));

    const parsedBody = OrgConfigPutSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const body = parsedBody.data;

    if (body.members && !body.members.some((m) => m.role === "owner")) {
      return respond({ ok: false, error: "Workspace must retain at least one owner." }, 400);
    }

    const nextPolicy = await resolvePolicyForPut(current.policy, body);

    const validated = OrgConfigSchema.safeParse({
      ...current,
      name: body.name ?? current.name,
      setupCompleted: body.setupCompleted ?? current.setupCompleted,
      expectedSeats: body.expectedSeats ?? current.expectedSeats,
      onboardingStep: body.onboardingStep ?? current.onboardingStep,
      onboardingCompletedAt:
        body.onboardingCompletedAt !== undefined
          ? body.onboardingCompletedAt
          : current.onboardingCompletedAt,
      rulesVersion: body.rulesVersion ?? current.rulesVersion ?? 1,
      policy: nextPolicy,
      teams: body.teams ?? current.teams,
      members: body.members ?? current.members,
      projects: body.projects ?? current.projects,
      tasks: body.tasks ?? current.tasks,
      appRules: body.appRules ?? current.appRules,
      // Agent sync uses updatedAt as a strict version cursor; never reuse a timestamp.
      updatedAt: Math.max(Math.floor(Date.now() / 1000), current.updatedAt + 1),
    });
    if (!validated.success) {
      return respond({ ok: false, error: formatZodError(validated.error) }, 400);
    }
    const nextConfig = withNormalizedPolicy(validated.data);

    await env.ORG_CONFIG_KV.put(orgKvKey(claims.orgId), JSON.stringify(nextConfig));
    setCachedOrgConfig(env, nextConfig);
    return respond({ ok: true, config: nextConfig });
  }

  if (path === "/api/agent/sync" && req.method === "POST") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);

    const cachedOrg = await getCachedOrgConfig(env, claims.orgId);
    if (cachedOrg && !cachedOrg.members.some((m) => m.id === claims.sub)) {
      return respond(
        {
          ok: false,
          code: "MEMBER_REMOVED",
          error: "This Employee ID was removed or reset. Please re-pair your workstation.",
        },
        401
      );
    }

    const payload = (await req.json().catch(() => ({}))) as AgentSyncFallbackPayload & {
      knownConfigUpdatedAt?: number;
      [key: string]: unknown;
    };

    let doJson: Record<string, unknown> | null = null;
    if (!isDoCircuitOpen()) {
      try {
        const roomId = env.SIGNALING_ROOM.idFromName(claims.orgId);
        const stub = env.SIGNALING_ROOM.get(roomId);
        const doResp = await stub.fetch("https://do/do/agent-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ claims, payload }),
        });
        if (doResp.ok) {
          const parsed = (await doResp.json().catch(() => null)) as Record<string, unknown> | null;
          if (parsed && parsed.ok) {
            doJson = parsed;
          }
        }
      } catch (doErr) {
        tripDoCircuitIfQuotaError(doErr);
      }
    }

    let responseStatus = 200;
    if (!doJson) {
      const fbResult = await handleAgentSyncKvFallback(env, claims, payload);
      responseStatus = fbResult.status;
      doJson = fbResult;
    } else if (doJson.sqlPersisted === false) {
      // Singleton DO accepted the payload into global RAM while SQLite disk writes were paused:
      // mirror to Cloudflare KV for durable cross-hibernation backup, and protect edge_shot_ts if KV is also quota-blocked.
      const fbBackup = await handleAgentSyncKvFallback(env, claims, payload);
      if (!fbBackup.ok) {
        responseStatus = fbBackup.status;
        doJson = { ...doJson, ...fbBackup };
      }
    }

    recordOrgUsageActivity(env, claims.orgId, "agent_sync", ctx);
    // Return updated orgConfig using isolate RAM cache (saves >95% of Cloudflare KV reads on agent heartbeats)
    let orgConfig: OrgConfig | null = null;
    if (cachedOrg && cachedOrg.updatedAt > Number(payload.knownConfigUpdatedAt ?? 0)) {
      orgConfig = cachedOrg;
    }

    return respond({ ...doJson, ok: Boolean(doJson.ok), orgConfig }, responseStatus);
  }

  if (path === "/api/org/p2p-mirror" && req.method === "POST") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);

    const cachedOrg = await getCachedOrgConfig(env, claims.orgId);
    const allowedEmpIds = new Set<string>();
    if (cachedOrg) {
      for (const m of cachedOrg.members) {
        if (
          claims.role === "owner" ||
          claims.role === "admin" ||
          (claims.role === "team_manager" && m.teamId === claims.teamId) ||
          m.id === claims.sub
        ) {
          allowedEmpIds.add(m.id);
        }
      }
    } else {
      allowedEmpIds.add(claims.sub);
    }

    const body = (await req.json().catch(() => ({}))) as { screenshots?: unknown[] };
    const rawList = Array.isArray(body.screenshots) ? body.screenshots.slice(0, 40) : [];
    const validShots: ScreenshotMeta[] = [];
    for (const item of rawList) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      const employeeId = typeof rec.employeeId === "string" ? rec.employeeId.trim() : "";
      const capturedAt = Number(rec.capturedAt ?? 0);
      if (!id || !employeeId || !Number.isFinite(capturedAt) || capturedAt <= 0) continue;
      if (
        claims.role !== "owner" &&
        claims.role !== "admin" &&
        !allowedEmpIds.has(employeeId)
      ) {
        continue;
      }
      validShots.push({
        id,
        employeeId,
        capturedAt: Math.floor(capturedAt),
        activeApp: typeof rec.activeApp === "string" ? rec.activeApp : null,
        activeDomain: typeof rec.activeDomain === "string" ? rec.activeDomain : null,
        isBlurred: rec.isBlurred !== false,
        thumbBase64: typeof rec.thumbBase64 === "string" ? rec.thumbBase64 : undefined,
      });
    }

    if (validShots.length === 0) {
      return respond({ ok: true, mirrored: 0 });
    }

    let wroteToDoSql = false;
    if (!isDoCircuitOpen()) {
      try {
        const roomId = env.SIGNALING_ROOM.idFromName(claims.orgId);
        const stub = env.SIGNALING_ROOM.get(roomId);
        const doResp = await stub.fetch("https://do/do/p2p-mirror", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ screenshots: validShots }),
        });
        if (doResp.ok) {
          const parsed = (await doResp.json().catch(() => null)) as Record<string, unknown> | null;
          wroteToDoSql = Boolean(parsed?.ok && parsed?.sqlPersisted !== false);
        }
      } catch (doErr) {
        tripDoCircuitIfQuotaError(doErr);
      }
    }

    const fbAdded = wroteToDoSql
      ? 0
      : await ingestMirroredScreenshotsFallback(env, claims.orgId, validShots);
    return respond({
      ok: true,
      mirrored: validShots.length,
      relay: wroteToDoSql ? "do" : "kv_fallback",
      fbAdded,
    });
  }

  if (path === "/api/org/live-sync" && req.method === "GET") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);
    recordOrgUsageActivity(env, claims.orgId, "dashboard_sync", ctx);

    const doParams = new URLSearchParams({
      since: url.searchParams.get("since") || "0",
      sinceShot: url.searchParams.get("sinceShot") || "0",
      sub: claims.sub,
      role: claims.role,
      teamId: claims.teamId,
    });
    for (const key of ["ivSeq", "shotSeq", "manualSeq", "v", "fast", "recentShots", "beforeShotTs"]) {
      const val = url.searchParams.get(key);
      if (val !== null) doParams.set(key, val);
    }

    if (!isDoCircuitOpen()) {
      try {
        const roomId = env.SIGNALING_ROOM.idFromName(claims.orgId);
        const stub = env.SIGNALING_ROOM.get(roomId);
        const doResp = await stub.fetch(`https://do/do/live-sync?${doParams.toString()}`);
        if (doResp.ok) {
          const doJson = (await doResp.json().catch(() => null)) as Record<string, unknown> | null;
          if (doJson && doJson.ok) {
            // ALWAYS overlay failover RAM/KV deltas (even when DO reports unchanged: true or fast=1)
            // so post-quota screenshots, intervals, and live presence are never hidden by DO read/write split-brain.
            const merged = await overlayFallbackOnDoLiveSync(
              env,
              claims,
              url.searchParams,
              doJson
            );
            return respond(merged);
          }
        }
      } catch (doErr) {
        tripDoCircuitIfQuotaError(doErr);
      }
    }

    const fallbackJson = await handleLiveSyncKvFallback(env, claims, url.searchParams);
    return respond(fallbackJson);
  }

  if (path === "/api/org/feedback" && req.method === "GET") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);
    const allItems = await readFeedbackItems(env);
    const orgItems = allItems
      .filter((f) => f.orgId === claims.orgId)
      .sort((a, b) => b.createdAt - a.createdAt);
    return respond({ ok: true, items: orgItems });
  }

  if (path === "/api/org/feedback" && req.method === "POST") {
    const allowed = await checkRateLimit(env, "org_feedback", ip, 20, 600, ctx);
    if (!allowed) {
      return respond({ ok: false, error: "Too many submissions. Please wait a moment." }, 429);
    }
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);

    const parsedBody = FeedbackSubmitReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const org = await getCachedOrgConfig(env, claims.orgId);
    const now = Math.floor(Date.now() / 1000);

    const item: FeedbackItemRecord = {
      id: shortId("fbk"),
      orgId: claims.orgId,
      orgName: org?.name || "Workspace",
      inviteCode: org?.inviteCode || "",
      plan: org?.license?.plan ?? "free",
      memberCount: org?.members.length ?? 1,
      authorId: claims.sub,
      authorName: claims.displayName,
      authorEmail: claims.email,
      authorRole: claims.role,
      category: parsedBody.data.category,
      priority: parsedBody.data.priority,
      message: parsedBody.data.message,
      pagePath: parsedBody.data.pagePath,
      lang: parsedBody.data.lang,
      status: "new",
      adminReply: null,
      repliedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const existing = await readFeedbackItems(env);
    await writeFeedbackItems(env, [item, ...existing]);
    await appendAuditEvent(env, {
      category: "admin",
      event: "feedback_submitted",
      orgId: claims.orgId,
      email: claims.email,
      summary: `[${item.category.toUpperCase()}] ${item.orgName} (${claims.displayName}): "${item.message.slice(0, 90)}"`,
      meta: { priority: item.priority, feedbackId: item.id },
    });
    return respond({ ok: true, item }, 201);
  }

  if (path === "/api/org/activate-license" && req.method === "POST") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);
    if (claims.role !== "owner" && claims.role !== "admin") {
      return respond({ ok: false, error: "Only owners/admins can activate subscription keys." }, 403);
    }

    const parsedBody = ActivateLicenseReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: "License key (金鑰ID) is required." }, 400);
    }
    const keyId = parsedBody.data.keyId.trim().toUpperCase();

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return respond({ ok: false, error: "Organization not found." }, 404);
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));

    const now = Math.floor(Date.now() / 1000);
    let nextLicense: LicenseInfo | null = null;

    const rawLic = await env.ORG_CONFIG_KV.get(licenseKvKey(keyId));
    if (rawLic) {
      const lic = JSON.parse(rawLic) as IssuedLicenseRecord;
      if (lic.status === "revoked") {
        return respond({ ok: false, error: "This license key has been revoked." }, 403);
      }
      if (lic.assignedOrgId && lic.assignedOrgId !== config.orgId) {
        return respond(
          { ok: false, error: "This license key is already bound to another company." },
          409
        );
      }
      lic.status = "active";
      lic.assignedOrgId = config.orgId;
      lic.assignedOrgName = config.name;
      await env.ORG_CONFIG_KV.put(licenseKvKey(keyId), JSON.stringify(lic));

      nextLicense = {
        keyId: lic.keyId,
        plan: lic.plan,
        status: "active",
        subscriptionStatus: lic.plan === "free" ? "trial" : "active",
        maxSeats: clampSeatQuantity(lic.maxSeats, 25),
        paidSeats: lic.plan === "free" ? 0 : clampSeatQuantity(lic.maxSeats, 25),
        expiresAt: lic.expiresAt,
        activatedAt: now,
      };
    } else if (env.GUMROAD_PRODUCT_ID) {
      const form = new URLSearchParams();
      form.set("product_id", env.GUMROAD_PRODUCT_ID);
      form.set("license_key", keyId);
      form.set("increment_uses_count", "false");
      const gmRes = await fetch("https://api.gumroad.com/v2/licenses/verify", {
        method: "POST",
        body: form,
      });
      const gmJson = (await gmRes.json().catch(() => ({}))) as {
        success?: boolean;
        purchase?: {
          refunded?: boolean;
          chargebacked?: boolean;
          subscription_ended_at?: string | null;
          subscription_cancelled_at?: string | null;
          subscription_failed_at?: string | null;
          quantity?: number;
          variants?: string;
        };
      };
      const subEnded = Boolean(
        gmJson.purchase?.subscription_ended_at || gmJson.purchase?.subscription_failed_at
      );
      if (
        gmRes.ok &&
        gmJson.success &&
        !gmJson.purchase?.refunded &&
        !gmJson.purchase?.chargebacked &&
        !subEnded
      ) {
        const variantStr = (gmJson.purchase?.variants || "").toLowerCase();
        const qty = clampSeatQuantity(gmJson.purchase?.quantity, 1);
        const plan: "pro" | "enterprise" =
          variantStr.includes("enterprise") || variantStr.includes("insights") || variantStr.includes("intelligence")
            ? "enterprise"
            : "pro";
        const maxSeats = variantStr.includes("enterprise") ? Math.max(qty, 50) : qty;
        const rec: IssuedLicenseRecord = {
          keyId,
          plan,
          maxSeats,
          status: "active",
          assignedOrgId: config.orgId,
          assignedOrgName: config.name,
          createdAt: now,
          expiresAt: null,
        };
        await env.ORG_CONFIG_KV.put(licenseKvKey(keyId), JSON.stringify(rec));
        nextLicense = {
          keyId,
          plan,
          status: "active",
          subscriptionStatus: "active",
          maxSeats,
          paidSeats: maxSeats,
          expiresAt: null,
          activatedAt: now,
        };
      }
    }

    if (!nextLicense) {
      return respond(
        { ok: false, error: `Invalid or unrecognized license key "${keyId}".` },
        404
      );
    }

    config.license = nextLicense;
    config.updatedAt = now;
    await env.ORG_CONFIG_KV.put(orgKvKey(config.orgId), JSON.stringify(config));
    setCachedOrgConfig(env, config);
    return respond({ ok: true, license: nextLicense, config });
  }

  if (path === "/api/org/refresh-license" && req.method === "POST") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);
    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return respond({ ok: false, error: "Organization not found." }, 404);
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
    const keyId = config.license?.keyId?.trim().toUpperCase();
    if (!keyId || !env.GUMROAD_PRODUCT_ID) {
      return respond({ ok: true, license: config.license });
    }
    const form = new URLSearchParams();
    form.set("product_id", env.GUMROAD_PRODUCT_ID);
    form.set("license_key", keyId);
    form.set("increment_uses_count", "false");
    const gmRes = await fetch("https://api.gumroad.com/v2/licenses/verify", {
      method: "POST",
      body: form,
    });
    const gmJson = (await gmRes.json().catch(() => ({}))) as {
      success?: boolean;
      purchase?: {
        refunded?: boolean;
        chargebacked?: boolean;
        subscription_ended_at?: string | null;
        subscription_failed_at?: string | null;
        quantity?: number;
        variants?: string;
      };
    };
    const now = Math.floor(Date.now() / 1000);
    if (gmRes.ok && gmJson.success && gmJson.purchase) {
      const subEnded = Boolean(
        gmJson.purchase.refunded ||
          gmJson.purchase.chargebacked ||
          gmJson.purchase.subscription_ended_at ||
          gmJson.purchase.subscription_failed_at
      );
      const qty = clampSeatQuantity(gmJson.purchase.quantity, 1);
      const variantStr = (gmJson.purchase.variants || "").toLowerCase();
      const plan: "pro" | "enterprise" =
        variantStr.includes("enterprise") || variantStr.includes("insights") || variantStr.includes("intelligence")
          ? "enterprise"
          : "pro";
      config.license = {
        keyId,
        plan,
        status: subEnded ? "suspended" : "active",
        maxSeats: variantStr.includes("enterprise") ? Math.max(qty, 50) : qty,
        expiresAt: null,
        activatedAt: config.license?.activatedAt ?? now,
      };
      config.updatedAt = now;
      await env.ORG_CONFIG_KV.put(orgKvKey(config.orgId), JSON.stringify(config));
      setCachedOrgConfig(env, withNormalizedPolicy(config));
    }
    return respond({ ok: true, license: config.license, config });
  }

  if (path === "/api/webhooks/gumroad" && req.method === "POST") {
    const rawBody = await req.text();
    const payload = parseGumroadPayload(rawBody, req.headers.get("Content-Type") || "");
    const now = Math.floor(Date.now() / 1000);

    const sellerId = (payload["seller_id"] || "").trim();
    if (env.GUMROAD_SELLER_ID && !constantTimeEqual(sellerId, env.GUMROAD_SELLER_ID)) {
      await appendAuditEvent(env, {
        category: "gumroad",
        event: "webhook_rejected_seller",
        summary: `Rejected Gumroad webhook: seller_id mismatch`,
        meta: { providedSellerId: sellerId || "missing" },
      });
      return respond({ ok: false, error: "Invalid Gumroad seller_id." }, 403);
    }

    const productId = (payload["product_id"] || "").trim();
    if (env.GUMROAD_PRODUCT_ID && productId && productId !== env.GUMROAD_PRODUCT_ID) {
      await appendAuditEvent(env, {
        category: "gumroad",
        event: "webhook_ignored_product",
        summary: `Ignored Gumroad webhook for unrelated product_id ${productId}`,
      });
      return respond({ ok: false, error: "Ignored product_id" }, 200);
    }

    const keyId = (payload["license_key"] || "").trim().toUpperCase();
    const buyerEmail = (payload["email"] || payload["purchaser_email"] || "").trim().toLowerCase();
    const workspaceHint = (
      payload["workspace_id"] ||
      payload["url_params[workspace_id]"] ||
      payload["custom_fields[workspace_id]"] ||
      payload["org_id"] ||
      ""
    ).trim();
    const subscriptionId = (payload["subscription_id"] || "").trim();
    const resourceName = (payload["resource_name"] || payload["event"] || "").trim().toLowerCase();
    const variantStr = (payload["variants"] || payload["tier"] || "").toLowerCase();

    const isRefunded =
      payload["refunded"] === "true" ||
      payload["chargebacked"] === "true" ||
      resourceName === "refund" ||
      resourceName === "refunded" ||
      resourceName === "dispute" ||
      resourceName === "chargeback";
    const isPaymentFailed =
      resourceName === "payment_failed" ||
      resourceName === "subscription_failed" ||
      Boolean(payload["subscription_failed_at"]);
    const isEnded =
      resourceName === "subscription_ended" ||
      Boolean(payload["ended_at"] || payload["subscription_ended_at"]);
    const isCancelled =
      resourceName === "subscription_cancelled" ||
      payload["cancelled"] === "true" ||
      Boolean(payload["subscription_cancelled_at"]);

    // 3-tier workspace matching: workspace_id -> license_key -> buyer email
    let targetOrgId: string | null = null;
    if (workspaceHint) {
      const directOrg = await env.ORG_CONFIG_KV.get(orgKvKey(workspaceHint));
      if (directOrg) {
        targetOrgId = workspaceHint;
      } else {
        const mappedOrgId = await env.ORG_CONFIG_KV.get(inviteKvKey(workspaceHint));
        if (mappedOrgId) targetOrgId = mappedOrgId;
      }
    }

    let existingLic: IssuedLicenseRecord | null = null;
    if (keyId) {
      const rawLic = await env.ORG_CONFIG_KV.get(licenseKvKey(keyId));
      if (rawLic) {
        existingLic = JSON.parse(rawLic) as IssuedLicenseRecord;
        if (!targetOrgId && existingLic.assignedOrgId) {
          targetOrgId = existingLic.assignedOrgId;
        }
      }
    }

    if (!targetOrgId && buyerEmail) {
      const rawUser = await env.ORG_CONFIG_KV.get(userKvKey(buyerEmail));
      if (rawUser) {
        try {
          const authRec = JSON.parse(rawUser) as StoredAuthRecord;
          if (authRec.orgId) targetOrgId = authRec.orgId;
        } catch {
          // ignore malformed user record
        }
      }
    }

    const eventLabel =
      resourceName ||
      (isRefunded
        ? "refunded"
        : isPaymentFailed
          ? "payment_failed"
          : isEnded
            ? "subscription_ended"
            : isCancelled
              ? "subscription_cancelled"
              : "sale");

    if (!targetOrgId && !existingLic) {
      await appendAuditEvent(env, {
        category: "gumroad",
        event: eventLabel,
        email: buyerEmail || undefined,
        summary: `Unmatched Gumroad webhook (${eventLabel}) — no matching workspace_id, license_key, or email`,
        meta: {
          workspaceHint: workspaceHint || null,
          keyId: keyId || null,
          subscriptionId: subscriptionId || null,
        },
      });
      return respond({ ok: true, status: "unassigned" });
    }

    let fallbackSeats = existingLic?.maxSeats || 1;
    let targetOrg: OrgConfig | null = null;
    if (targetOrgId) {
      const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(targetOrgId));
      if (rawOrg) {
        targetOrg = OrgConfigSchema.parse(JSON.parse(rawOrg));
        fallbackSeats = targetOrg.license?.paidSeats || targetOrg.license?.maxSeats || fallbackSeats;
      }
    }

    const qty = clampSeatQuantity(payload["quantity"], fallbackSeats);
    const plan: "pro" | "enterprise" =
      variantStr.includes("enterprise") || variantStr.includes("intelligence")
        ? "enterprise"
        : "pro";

    let nextSubStatus: SubscriptionStatus = "active";
    let nextLicenseStatus: "active" | "suspended" = "active";
    let nextPaidSeats = qty;

    if (isRefunded || isEnded) {
      nextSubStatus = "cancelled";
      nextLicenseStatus = "suspended";
      nextPaidSeats = 0;
    } else if (isPaymentFailed) {
      nextSubStatus = "past_due";
      nextLicenseStatus = "suspended";
    } else if (isCancelled) {
      nextSubStatus = "cancelled";
      nextLicenseStatus = "suspended";
      nextPaidSeats = 0;
    }

    if (keyId) {
      const updatedLic: IssuedLicenseRecord = existingLic
        ? {
            ...existingLic,
            maxSeats: qty,
            status: nextLicenseStatus === "suspended" ? "revoked" : "active",
            assignedOrgId: targetOrg?.orgId ?? existingLic.assignedOrgId,
            assignedOrgName: targetOrg?.name ?? existingLic.assignedOrgName,
            gumroadOrderId: payload["sale_id"] || subscriptionId || existingLic.gumroadOrderId,
          }
        : {
            keyId,
            plan,
            maxSeats: qty,
            status: nextLicenseStatus === "suspended" ? "revoked" : "active",
            assignedOrgId: targetOrg?.orgId ?? null,
            assignedOrgName: targetOrg?.name ?? null,
            gumroadOrderId: payload["sale_id"] || subscriptionId || undefined,
            createdAt: now,
            expiresAt: null,
          };
      await env.ORG_CONFIG_KV.put(licenseKvKey(keyId), JSON.stringify(updatedLic));
    }

    if (targetOrg) {
      const cur = targetOrg.license;
      targetOrg.license = {
        keyId: keyId || cur?.keyId || "",
        plan: nextLicenseStatus === "active" ? plan : (cur?.plan ?? plan),
        status: nextLicenseStatus,
        subscriptionStatus: nextSubStatus,
        maxSeats: nextPaidSeats > 0 ? nextPaidSeats : (cur?.maxSeats ?? qty),
        paidSeats: nextPaidSeats,
        trialEndsAt: cur?.trialEndsAt ?? null,
        gumroadSubscriptionId: subscriptionId || cur?.gumroadSubscriptionId || undefined,
        expiresAt: nextLicenseStatus === "active" ? null : (cur?.expiresAt ?? now),
        activatedAt: cur?.activatedAt ?? now,
      };
      targetOrg.updatedAt = now;
      await env.ORG_CONFIG_KV.put(orgKvKey(targetOrg.orgId), JSON.stringify(targetOrg));
      setCachedOrgConfig(env, targetOrg);
    }

    await appendAuditEvent(env, {
      category: "gumroad",
      event: eventLabel,
      orgId: targetOrg?.orgId,
      email: buyerEmail || undefined,
      summary: `Gumroad ${eventLabel} processed -> status=${nextSubStatus}, paidSeats=${nextPaidSeats}`,
      meta: {
        keyId: keyId || null,
        subscriptionId: subscriptionId || null,
        paidSeats: nextPaidSeats,
      },
    });

    return respond({
      ok: true,
      event: eventLabel,
      orgId: targetOrg?.orgId ?? null,
      subscriptionStatus: nextSubStatus,
      paidSeats: nextPaidSeats,
    });
  }

  // Super Admin Control Panel Routes (Dual-gated: Cloudflare ADMIN_SECRET OR ADMIN_EMAILS/isSuperAdmin JWT)
  if (path.startsWith("/api/admin/")) {
    const allowed = await checkRateLimit(env, "admin", ip, 60, 600);
    if (!allowed) {
      return respond({ ok: false, error: "Too many admin requests." }, 429);
    }
    const failBucket = `rl:admin_fail:${ip}`;
    const rawFail = await env.ORG_CONFIG_KV.get(failBucket);
    const nowFailCheck = Math.floor(Date.now() / 1000);
    if (rawFail) {
      try {
        const parsedFail = JSON.parse(rawFail) as { count: number; resetAt: number };
        if (parsedFail.resetAt > nowFailCheck && parsedFail.count >= ADMIN_FAIL_LIMIT) {
          return respond(
            { ok: false, error: "Too many failed admin login attempts. Temporarily locked for 15 minutes." },
            429
          );
        }
      } catch {
        // ignore corrupted lockout record
      }
    }

    const adminAuth = await authorizeSuperAdmin(req, env);
    if (!adminAuth.authorized) {
      await checkRateLimit(env, "admin_fail", ip, ADMIN_FAIL_LIMIT, ADMIN_FAIL_WINDOW_SEC);
      await appendAuditEvent(env, {
        category: "admin",
        event: "admin_auth_failed",
        summary: `Rejected unauthorized /api/admin request from IP ${ip}`,
      });
      return respond({ ok: false, error: "Super Admin access required." }, 403);
    }
    if (rawFail) {
      await env.ORG_CONFIG_KV.delete(failBucket);
    }

    if (path === "/api/admin/overview" && req.method === "GET") {
      const [orgList, licList, usageList, auditLogs, feedbackItems] = await Promise.all([
        env.ORG_CONFIG_KV.list({ prefix: "org:" }),
        env.ORG_CONFIG_KV.list({ prefix: "license:" }),
        env.ORG_CONFIG_KV.list({ prefix: "usage:" }),
        readAuditEvents(env),
        readFeedbackItems(env),
      ]);

      const [orgValues, licValues, usageEntries] = await Promise.all([
        Promise.all(orgList.keys.map((k) => env.ORG_CONFIG_KV.get(k.name))),
        Promise.all(licList.keys.map((k) => env.ORG_CONFIG_KV.get(k.name))),
        Promise.all(
          usageList.keys.map(async (k) => ({
            orgId: k.name.slice("usage:".length),
            raw: await env.ORG_CONFIG_KV.get(k.name),
          }))
        ),
      ]);

      const usageByOrgId = new Map<string, OrgUsageStats>();
      for (const u of usageEntries) {
        if (!u.raw) continue;
        try {
          usageByOrgId.set(u.orgId, JSON.parse(u.raw) as OrgUsageStats);
        } catch {
          // Ignore malformed usage blob
        }
      }
      // Overlay fresher in-memory isolate usage stats if available
      const liveUsageMap = getUsageMap(env);
      for (const [oId, entry] of liveUsageMap.entries()) {
        const kvU = usageByOrgId.get(oId);
        usageByOrgId.set(oId, {
          loginCount: Math.max(entry.stats.loginCount ?? 0, kvU?.loginCount ?? 0),
          lastLoginAt: Math.max(entry.stats.lastLoginAt ?? 0, kvU?.lastLoginAt ?? 0) || null,
          lastDashboardSyncAt:
            Math.max(entry.stats.lastDashboardSyncAt ?? 0, kvU?.lastDashboardSyncAt ?? 0) || null,
          lastAgentSyncAt:
            Math.max(entry.stats.lastAgentSyncAt ?? 0, kvU?.lastAgentSyncAt ?? 0) || null,
          agentSyncCount: Math.max(entry.stats.agentSyncCount ?? 0, kvU?.agentSyncCount ?? 0),
        });
      }

      const feedbackCountByOrg = new Map<string, number>();
      for (const f of feedbackItems) {
        feedbackCountByOrg.set(f.orgId, (feedbackCountByOrg.get(f.orgId) ?? 0) + 1);
      }

      const organizations = orgValues
        .filter((v): v is string => Boolean(v))
        .map((raw) => {
          const c = withNormalizedPolicy(OrgConfigSchema.parse(JSON.parse(raw)));
          const pairedDevices = c.members.filter((m) => Boolean(m.deviceId)).length;
          const owner = c.members.find((m) => m.role === "owner") ?? c.members[0];
          const lic = c.license ?? {
            keyId: "",
            plan: "free" as const,
            status: "active" as const,
            maxSeats: 25,
            expiresAt: null,
          };
          const subscriptionStatus = deriveSubscriptionStatus(lic);
          const trialEndsAt = lic.trialEndsAt ?? (lic.plan === "free" ? lic.expiresAt : null);
          const paidSeats = lic.paidSeats ?? (lic.plan !== "free" && lic.status === "active" ? lic.maxSeats : 0);
          const pol = c.policy;
          const scheduleSummary = !pol.applyWorkingHoursToCalculations
            ? `24h Flexible${pol.timezone ? ` · ${pol.timezone}` : ""}`
            : `${pol.workStart}–${pol.workEnd}${
                pol.breakEnabled ? ` (Lunch ${pol.breakStart}–${pol.breakEnd})` : ""
              }${pol.timezone ? ` · ${pol.timezone}` : ""}`;
          const customRulesCount = c.appRules.filter((r) => isCustomOrModifiedAppRule(r)).length;
          const usageStats: OrgUsageStats = usageByOrgId.get(c.orgId) ?? {
            loginCount: 0,
            lastLoginAt: null,
            lastDashboardSyncAt: null,
            lastAgentSyncAt: null,
            agentSyncCount: 0,
          };

          return {
            orgId: c.orgId,
            name: c.name,
            inviteCode: c.inviteCode,
            setupCompleted: Boolean(c.setupCompleted),
            expectedSeats: c.expectedSeats ?? c.members.length,
            onboardingStep: c.onboardingStep ?? (c.setupCompleted ? 4 : 1),
            onboardingCompletedAt: c.onboardingCompletedAt ?? null,
            rulesVersion: c.rulesVersion ?? 1,
            rulesCount: c.appRules.length,
            customRulesCount,
            scheduleSummary,
            feedbackCount: feedbackCountByOrg.get(c.orgId) ?? 0,
            usageStats,
            memberCount: c.members.length,
            pairedDeviceCount: pairedDevices,
            ownerEmail: owner?.email || "",
            ownerName: owner?.displayName || "",
            emailVerified: owner ? owner.emailVerifiedAt !== null : true,
            emailVerifiedAt: owner?.emailVerifiedAt ?? null,
            license: {
              ...lic,
              subscriptionStatus,
              trialEndsAt,
              paidSeats,
              gumroadSubscriptionId: lic.gumroadSubscriptionId ?? null,
            },
            createdAt: c.createdAt ?? c.updatedAt,
            updatedAt: c.updatedAt,
          };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt);

      const licenses = licValues
        .filter((v): v is string => Boolean(v))
        .map((raw) => JSON.parse(raw) as IssuedLicenseRecord)
        .sort((a, b) => b.createdAt - a.createdAt);

      return respond({
        ok: true,
        actor: adminAuth.actor,
        organizations,
        licenses,
        auditLogs,
        feedbackItems,
      });
    }

    if (path === "/api/admin/feedback" && req.method === "PATCH") {
      const parsedBody = AdminFeedbackPatchSchema.safeParse(await req.json().catch(() => null));
      if (!parsedBody.success) {
        return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
      }
      const { id, status, adminReply } = parsedBody.data;
      const items = await readFeedbackItems(env);
      const target = items.find((f) => f.id === id);
      if (!target) {
        return respond({ ok: false, error: "Feedback item not found" }, 404);
      }
      const now = Math.floor(Date.now() / 1000);
      if (status) target.status = status;
      if (adminReply !== undefined) {
        target.adminReply = adminReply && adminReply.trim() ? adminReply.trim() : null;
        target.repliedAt = target.adminReply ? now : null;
      }
      target.updatedAt = now;
      await writeFeedbackItems(env, items);
      await appendAuditEvent(env, {
        category: "admin",
        event: "feedback_updated",
        orgId: target.orgId,
        summary: `${adminAuth.actor} updated feedback ${target.id} (${target.orgName}) -> status=${target.status}`,
      });
      return respond({ ok: true, item: target });
    }

    if (path === "/api/admin/feedback" && req.method === "DELETE") {
      const id = url.searchParams.get("id")?.trim() || "";
      if (!id) return respond({ ok: false, error: "id required" }, 400);
      const items = await readFeedbackItems(env);
      const filtered = items.filter((f) => f.id !== id);
      await writeFeedbackItems(env, filtered);
      return respond({ ok: true, deleted: id });
    }

    if (path === "/api/admin/org-action" && req.method === "POST") {
      const parsedBody = AdminOrgActionSchema.safeParse(await req.json().catch(() => null));
      if (!parsedBody.success) {
        return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
      }
      const { orgId, action, days } = parsedBody.data;
      const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(orgId));
      if (!rawOrg) return respond({ ok: false, error: "Organization not found" }, 404);
      const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
      const now = Math.floor(Date.now() / 1000);
      const owner = config.members.find((m) => m.role === "owner") ?? config.members[0];
      const curLic: LicenseInfo = config.license ?? {
        keyId: "",
        plan: "free",
        status: "active",
        subscriptionStatus: "trial",
        maxSeats: 25,
        paidSeats: 0,
        expiresAt: now + getTrialDays(env) * 86400,
        trialEndsAt: now + getTrialDays(env) * 86400,
        activatedAt: now,
      };

      if (action === "extend_trial") {
        const base = Math.max(now, curLic.trialEndsAt ?? curLic.expiresAt ?? now);
        const nextTrialEnd = base + days * 86400;
        config.license = {
          ...curLic,
          status: "active",
          subscriptionStatus: curLic.plan === "free" ? "trial" : "active",
          trialEndsAt: nextTrialEnd,
          expiresAt: curLic.plan === "free" ? nextTrialEnd : curLic.expiresAt,
        };
        config.updatedAt = now;
        await env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config));
        setCachedOrgConfig(env, withNormalizedPolicy(config));
        await appendAuditEvent(env, {
          category: "admin",
          event: "extend_trial",
          orgId,
          email: owner?.email,
          summary: `${adminAuth.actor} extended trial by +${days} days for ${config.name}`,
          meta: { days, trialEndsAt: nextTrialEnd },
        });
        return respond({ ok: true, orgId, action, license: config.license });
      }

      if (action === "force_verify") {
        if (!owner) return respond({ ok: false, error: "Workspace owner not found." }, 404);
        owner.emailVerifiedAt = now;
        config.updatedAt = now;
        await env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config));
        setCachedOrgConfig(env, withNormalizedPolicy(config));
        await appendAuditEvent(env, {
          category: "admin",
          event: "force_verify",
          orgId,
          email: owner.email,
          summary: `${adminAuth.actor} force-verified ${owner.email}`,
        });
        return respond({ ok: true, orgId, action, emailVerifiedAt: now });
      }

      if (action === "resend_otp") {
        if (!owner?.email) {
          return respond({ ok: false, error: "Workspace owner email not found." }, 404);
        }
        const code = randomSixDigitOtp();
        const salt = shortId("otp");
        const codeHash = await sha256Hex(`${salt}:${code}`);
        const rec: StoredOtpRecord = {
          email: owner.email,
          salt,
          verification_code_hash: codeHash,
          verification_attempts: 0,
          sentAt: now,
          verification_expires_at: now + OTP_EXPIRY_SEC,
        };
        await env.ORG_CONFIG_KV.put(otpKvKey(owner.email), JSON.stringify(rec), {
          expirationTtl: OTP_EXPIRY_SEC,
        });
        const delivery = await sendVerificationOtpEmail(env, owner.email, code, "en");
        await appendAuditEvent(env, {
          category: "admin",
          event: "resend_otp",
          orgId,
          email: owner.email,
          summary: `${adminAuth.actor} resent 6-digit OTP to ${owner.email} via ${delivery.provider}`,
        });
        return respond({
          ok: true,
          orgId,
          action,
          delivery: delivery.provider,
          ...(delivery.provider === "preview" ? { previewCode: code } : {}),
        });
      }

      if (action === "grant_access") {
        const seats = Math.max(curLic.maxSeats || 25, config.expectedSeats || 5);
        config.license = {
          ...curLic,
          plan: curLic.plan === "free" ? "pro" : curLic.plan,
          status: "active",
          subscriptionStatus: "active",
          maxSeats: seats,
          paidSeats: seats,
          expiresAt: null,
          activatedAt: curLic.activatedAt ?? now,
        };
        config.updatedAt = now;
        await env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config));
        setCachedOrgConfig(env, withNormalizedPolicy(config));
        await appendAuditEvent(env, {
          category: "admin",
          event: "grant_access",
          orgId,
          email: owner?.email,
          summary: `${adminAuth.actor} granted active access (${seats} seats) to ${config.name}`,
        });
        return respond({ ok: true, orgId, action, license: config.license });
      }

      if (action === "revoke_access") {
        config.license = {
          ...curLic,
          status: "suspended",
          subscriptionStatus: "cancelled",
        };
        config.updatedAt = now;
        await env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config));
        setCachedOrgConfig(env, withNormalizedPolicy(config));
        await appendAuditEvent(env, {
          category: "admin",
          event: "revoke_access",
          orgId,
          email: owner?.email,
          summary: `${adminAuth.actor} revoked access for ${config.name}`,
        });
        return respond({ ok: true, orgId, action, license: config.license });
      }
    }

    if (path === "/api/admin/licenses" && req.method === "POST") {
      const parsedBody = AdminLicenseCreateSchema.safeParse(await req.json().catch(() => null));
      if (!parsedBody.success) {
        return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
      }
      const body = parsedBody.data;
      const keyId = (body.keyId || "").trim().toUpperCase() || randomLicenseKey();
      const now = Math.floor(Date.now() / 1000);
      const expiresAt =
        body.daysValid && body.daysValid > 0 ? now + body.daysValid * 86400 : null;

      const record: IssuedLicenseRecord = {
        keyId,
        plan: body.plan,
        maxSeats: clampSeatQuantity(body.maxSeats, 25),
        status: "unused",
        assignedOrgId: null,
        assignedOrgName: null,
        gumroadOrderId: body.gumroadOrderId || undefined,
        note: body.note || undefined,
        createdAt: now,
        expiresAt,
      };
      await env.ORG_CONFIG_KV.put(licenseKvKey(keyId), JSON.stringify(record));
      await appendAuditEvent(env, {
        category: "admin",
        event: "license_issued",
        summary: `${adminAuth.actor} issued license ${keyId} (${record.plan}, ${record.maxSeats} seats)`,
      });
      return respond({ ok: true, license: record }, 201);
    }

    if (path === "/api/admin/licenses" && req.method === "DELETE") {
      const keyId = url.searchParams.get("keyId")?.trim().toUpperCase() || "";
      if (!keyId) return respond({ ok: false, error: "keyId required" }, 400);
      const rawLic = await env.ORG_CONFIG_KV.get(licenseKvKey(keyId));
      if (rawLic) {
        const lic = JSON.parse(rawLic) as IssuedLicenseRecord;
        lic.status = "revoked";
        await env.ORG_CONFIG_KV.put(licenseKvKey(keyId), JSON.stringify(lic));
      }
      await appendAuditEvent(env, {
        category: "admin",
        event: "license_revoked",
        summary: `${adminAuth.actor} revoked license ${keyId}`,
      });
      return respond({ ok: true, revoked: keyId });
    }

    if (path === "/api/admin/org-subscription" && req.method === "PATCH") {
      const parsedBody = AdminOrgSubPatchSchema.safeParse(await req.json().catch(() => null));
      if (!parsedBody.success) {
        return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
      }
      const body = parsedBody.data;
      const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(body.orgId));
      if (!rawOrg) return respond({ ok: false, error: "Organization not found" }, 404);
      const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
      const now = Math.floor(Date.now() / 1000);
      const cur = config.license ?? {
        keyId: "",
        plan: "free" as const,
        status: "active" as const,
        maxSeats: 25,
        expiresAt: null,
      };
      const nextMaxSeats =
        body.maxSeats !== undefined ? clampSeatQuantity(body.maxSeats, cur.maxSeats) : cur.maxSeats;
      const nextPlan = body.plan ?? cur.plan;
      const nextStatus = body.status ?? cur.status;
      const nextSubStatus =
        body.subscriptionStatus ??
        (nextStatus === "suspended"
          ? "cancelled"
          : nextPlan === "free"
            ? "trial"
            : "active");
      config.license = {
        ...cur,
        plan: nextPlan,
        status: nextStatus,
        subscriptionStatus: nextSubStatus,
        maxSeats: nextMaxSeats,
        paidSeats:
          body.paidSeats !== undefined
            ? body.paidSeats
            : nextPlan !== "free" && nextStatus === "active"
              ? nextMaxSeats
              : (cur.paidSeats ?? 0),
        trialEndsAt:
          body.trialEndsAt !== undefined ? body.trialEndsAt : cur.trialEndsAt,
        expiresAt:
          body.trialEndsAt !== undefined && nextPlan === "free"
            ? body.trialEndsAt
            : cur.expiresAt,
        keyId: body.keyId !== undefined ? body.keyId : cur.keyId,
        activatedAt: cur.activatedAt ?? now,
      };
      config.updatedAt = now;
      await env.ORG_CONFIG_KV.put(orgKvKey(config.orgId), JSON.stringify(config));
      setCachedOrgConfig(env, withNormalizedPolicy(config));
      await appendAuditEvent(env, {
        category: "admin",
        event: "org_subscription_patched",
        orgId: config.orgId,
        summary: `${adminAuth.actor} updated ${config.name}: plan=${config.license.plan}, status=${config.license.subscriptionStatus}, maxSeats=${config.license.maxSeats}`,
      });
      return respond({ ok: true, orgId: config.orgId, license: config.license });
    }
  }

  if (path === "/api/org/member-role" && req.method === "PATCH") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);
    if (claims.role !== "owner" && claims.role !== "admin") {
      return respond({ ok: false, error: "RBAC violation: insufficient privileges." }, 403);
    }
    const parsedBody = MemberRolePatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const body = parsedBody.data;
    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return respond({ ok: false, error: "Organization not found" }, 404);
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
    const target = config.members.find((m) => m.id === body.memberId);
    if (!target) return respond({ ok: false, error: "Member not found" }, 404);
    if (body.role && target.role === "owner" && body.role !== "owner") {
      const ownerCount = config.members.filter((m) => m.role === "owner").length;
      if (ownerCount <= 1) {
        return respond({ ok: false, error: "Workspace must retain at least one owner." }, 400);
      }
    }
    if (body.role) target.role = body.role;
    if (body.teamId) target.teamId = body.teamId;
    config.updatedAt = Math.floor(Date.now() / 1000);
    await env.ORG_CONFIG_KV.put(orgKvKey(claims.orgId), JSON.stringify(config));
    setCachedOrgConfig(env, config);
    return respond({ ok: true, member: target });
  }

  return null;
}
