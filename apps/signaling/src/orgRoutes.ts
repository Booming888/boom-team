import {
  ActivateLicenseReqSchema,
  AdminLicenseCreateSchema,
  AdminOrgSubPatchSchema,
  AuthLoginReqSchema,
  DEFAULT_APP_CATALOG,
  LicenseInfo,
  MemberRolePatchSchema,
  OrgConfig,
  OrgConfigPutSchema,
  OrgConfigSchema,
  OrgCreateReqSchema,
  OrgJoinReqSchema,
  OrgMember,
  PairDeviceReqSchema,
  SendOtpReqSchema,
  TrackingPolicySchema,
} from "@pulselite/protocol";
import { authenticateRequest, hashPassword, signJwt, verifyPassword } from "./auth.js";
import { Env, jsonResponse } from "./env.js";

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

function isMasterAdmin(req: Request, env: Env): boolean {
  const expected = env.ADMIN_SECRET || "boomteam-master-admin-2026";
  const provided = req.headers.get("X-Admin-Secret") || "";
  return constantTimeEqual(provided, expected);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function clientIp(req: Request): string {
  return (
    req.headers.get("CF-Connecting-IP") ||
    req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

async function checkRateLimit(
  env: Env,
  scope: string,
  ip: string,
  limit: number,
  windowSec: number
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
  await env.ORG_CONFIG_KV.put(bucket, JSON.stringify({ count: count + 1, resetAt }), {
    expirationTtl: Math.max(60, resetAt - now),
  });
  return true;
}

interface StoredOtpRecord {
  email: string;
  salt: string;
  codeHash: string;
  attempts: number;
  sentAt: number;
  expiresAt: number;
}

function otpKvKey(email: string): string {
  return `otp:${email.trim().toLowerCase()}`;
}

function randomFourDigitOtp(): string {
  const num = crypto.getRandomValues(new Uint32Array(1))[0] % 9000;
  return String(1000 + num);
}

async function sendOtpEmail(
  env: Env,
  toEmail: string,
  code: string,
  lang: string
): Promise<{ delivered: boolean; provider: "resend" | "preview" }> {
  if (!env.RESEND_API_KEY) {
    return { delivered: false, provider: "preview" };
  }
  const fromEmail = env.RESEND_FROM_EMAIL || "BOOM TEAM <onboarding@resend.dev>";
  const subject =
    lang === "zh-CN"
      ? `【BOOM TEAM】您的 4 位邮箱验证码：${code}`
      : lang === "zh-TW"
        ? `【BOOM TEAM】您的 4 位信箱驗證碼：${code}`
        : `Your BOOM TEAM 4-digit verification code: ${code}`;

  const heading =
    lang === "zh-CN"
      ? "验证您的公司管理员邮箱"
      : lang === "zh-TW"
        ? "驗證您的公司管理員信箱"
        : "Verify your Company Admin Email";
  const bodyNote =
    lang === "zh-CN"
      ? "请输入以下 4 位验证码以完成 BOOM TEAM 公司账号创建（10 分钟内有效）："
      : lang === "zh-TW"
        ? "請輸入以下 4 位驗證碼以完成 BOOM TEAM 公司帳號建立（10 分鐘內有效）："
        : "Enter this 4-digit code to finish creating your BOOM TEAM company workspace (valid for 10 minutes):";

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:16px;background:#ffffff;">
      <div style="font-weight:900;font-size:16px;color:#09090b;">BOOM TEAM <span style="color:#ff6600;">by BOOM TECH</span></div>
      <h2 style="font-size:18px;color:#09090b;margin:16px 0 8px;">${heading}</h2>
      <p style="font-size:13px;color:#52525b;line-height:1.6;">${bodyNote}</p>
      <div style="margin:20px 0;padding:16px;text-align:center;background:#09090b;color:#ff6600;font-size:32px;font-weight:900;letter-spacing:10px;border-radius:12px;font-family:monospace;">
        ${code}
      </div>
      <p style="font-size:11px;color:#a1a1aa;">If you did not request this code, you can safely ignore this email.</p>
    </div>
  `;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject,
      html,
    }),
  });
  return { delivered: res.ok, provider: "resend" };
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

export async function handleOrgRoutes(req: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  const ip = clientIp(req);
  const respond = (body: unknown, status = 200, extraHeaders: Record<string, string> = {}) =>
    jsonResponse(body, status, extraHeaders, req);

  if (path === "/api/auth/send-otp" && req.method === "POST") {
    const allowed = await checkRateLimit(env, "otp_send", ip, 8, 600);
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
      if (now - prev.sentAt < 45) {
        return respond(
          { ok: false, error: `Please wait ${45 - (now - prev.sentAt)}s before requesting another code.` },
          429
        );
      }
    }

    const code = randomFourDigitOtp();
    const salt = shortId("otp");
    const codeHash = await sha256Hex(`${salt}:${code}`);
    const rec: StoredOtpRecord = {
      email,
      salt,
      codeHash,
      attempts: 0,
      sentAt: now,
      expiresAt: now + 600,
    };
    await env.ORG_CONFIG_KV.put(otpKvKey(email), JSON.stringify(rec), { expirationTtl: 600 });

    const delivery = await sendOtpEmail(env, email, code, lang);
    return respond({
      ok: true,
      delivery: delivery.provider,
      emailDelivered: delivery.delivered,
      cooldownSec: 45,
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
    if (otpRec.expiresAt < nowOtp) {
      await env.ORG_CONFIG_KV.delete(otpKvKey(email));
      return respond({ ok: false, error: "Verification code expired. Please request a new code." }, 400);
    }
    if (otpRec.attempts >= 5) {
      return respond({ ok: false, error: "Too many incorrect codes. Please request a new code." }, 429);
    }
    const expectedHash = await sha256Hex(`${otpRec.salt}:${otpCode}`);
    if (!constantTimeEqual(expectedHash, otpRec.codeHash)) {
      otpRec.attempts += 1;
      await env.ORG_CONFIG_KV.put(otpKvKey(email), JSON.stringify(otpRec), {
        expirationTtl: Math.max(60, otpRec.expiresAt - nowOtp),
      });
      return respond({ ok: false, error: "Incorrect 4-digit verification code." }, 400);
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

    const owner: OrgMember = {
      id: memberId,
      employeeCode: "MGR-001",
      email,
      displayName,
      role: "owner",
      teamId: "default",
      joinedAt: now,
    };

    const config: OrgConfig = {
      orgId,
      name: orgName,
      inviteCode,
      setupCompleted: false,
      rulesVersion: 1,
      license: {
        keyId: "",
        plan: "free",
        status: "active",
        maxSeats: 25,
        expiresAt: now + 7 * 86400, // 7-day free trial; billing starts Day 8 via Gumroad
        activatedAt: now,
      },
      policy: TrackingPolicySchema.parse({}),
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

    const token = await signJwt(
      {
        sub: memberId,
        orgId,
        email,
        displayName,
        role: "owner",
        teamId: "default",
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
    };

    config.members.push(member);
    config.updatedAt = now;

    const { salt, hash } = await hashPassword(password);
    const authRec: StoredAuthRecord = { email, orgId, memberId, salt, passwordHash: hash };

    await Promise.all([
      env.ORG_CONFIG_KV.put(orgKvKey(orgId), JSON.stringify(config)),
      env.ORG_CONFIG_KV.put(userKvKey(email), JSON.stringify(authRec)),
    ]);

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
    const allowed = await checkRateLimit(env, "login", ip, 12, 600);
    if (!allowed) {
      return respond({ ok: false, error: "Too many login attempts. Please wait 10 minutes." }, 429);
    }
    const parsedBody = AuthLoginReqSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: "Invalid email or password." }, 400);
    }
    const { email, password } = parsedBody.data;

    const rawUser = await env.ORG_CONFIG_KV.get(userKvKey(email));
    if (!rawUser) {
      return respond({ ok: false, error: "Invalid email or password." }, 401);
    }
    const authRec = JSON.parse(rawUser) as StoredAuthRecord;
    const valid = await verifyPassword(password, authRec.salt, authRec.passwordHash);
    if (!valid) {
      return respond({ ok: false, error: "Invalid email or password." }, 401);
    }

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(authRec.orgId));
    if (!rawOrg) {
      return respond({ ok: false, error: "Organization not found." }, 404);
    }
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
    const member = config.members.find((m) => m.id === authRec.memberId);
    if (!member) {
      return respond({ ok: false, error: "Member removed from workspace." }, 403);
    }

    const token = await signJwt(
      {
        sub: member.id,
        orgId: config.orgId,
        email: member.email,
        displayName: member.displayName,
        role: member.role,
        teamId: member.teamId,
      },
      env
    );

    return respond({ ok: true, token, member, config });
  }

  if (path === "/api/org/pair-device" && req.method === "POST") {
    const allowed = await checkRateLimit(env, "pair_device", ip, 25, 600);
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
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));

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

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return respond({ ok: false, error: "Organization not found" }, 404);
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));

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
    const current = OrgConfigSchema.parse(JSON.parse(rawOrg));

    const parsedBody = OrgConfigPutSchema.safeParse(await req.json().catch(() => null));
    if (!parsedBody.success) {
      return respond({ ok: false, error: formatZodError(parsedBody.error) }, 400);
    }
    const body = parsedBody.data;

    if (body.members && !body.members.some((m) => m.role === "owner")) {
      return respond({ ok: false, error: "Workspace must retain at least one owner." }, 400);
    }

    const validated = OrgConfigSchema.safeParse({
      ...current,
      name: body.name ?? current.name,
      setupCompleted: body.setupCompleted ?? current.setupCompleted,
      rulesVersion: body.rulesVersion ?? current.rulesVersion ?? 1,
      policy: body.policy ?? current.policy,
      teams: body.teams ?? current.teams,
      members: body.members ?? current.members,
      projects: body.projects ?? current.projects,
      tasks: body.tasks ?? current.tasks,
      appRules: body.appRules ?? current.appRules,
      updatedAt: Math.floor(Date.now() / 1000),
    });
    if (!validated.success) {
      return respond({ ok: false, error: formatZodError(validated.error) }, 400);
    }
    const nextConfig = validated.data;

    await env.ORG_CONFIG_KV.put(orgKvKey(claims.orgId), JSON.stringify(nextConfig));
    return respond({ ok: true, config: nextConfig });
  }

  if (path === "/api/agent/sync" && req.method === "POST") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);

    const payload = (await req.json().catch(() => ({}))) as {
      knownConfigUpdatedAt?: number;
      [key: string]: unknown;
    };

    const roomId = env.SIGNALING_ROOM.idFromName(claims.orgId);
    const stub = env.SIGNALING_ROOM.get(roomId);
    const doResp = await stub.fetch("https://do/do/agent-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claims, payload }),
    });
    const doJson = (await doResp.json().catch(() => ({ ok: false }))) as Record<string, unknown>;

    // Return updated orgConfig if manager edited policy/rules/projects since last agent fetch
    let orgConfig: OrgConfig | null = null;
    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (rawOrg) {
      const parsed = OrgConfigSchema.parse(JSON.parse(rawOrg));
      if (parsed.updatedAt > Number(payload.knownConfigUpdatedAt ?? 0)) {
        orgConfig = parsed;
      }
    }

    return respond({ ...doJson, ok: Boolean(doJson.ok), orgConfig });
  }

  if (path === "/api/org/live-sync" && req.method === "GET") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return respond({ ok: false, error: "Unauthorized" }, 401);

    const since = url.searchParams.get("since") || "0";
    const sinceShot = url.searchParams.get("sinceShot") || "0";
    const roomId = env.SIGNALING_ROOM.idFromName(claims.orgId);
    const stub = env.SIGNALING_ROOM.get(roomId);
    const doUrl = `https://do/do/live-sync?since=${encodeURIComponent(since)}&sinceShot=${encodeURIComponent(sinceShot)}&sub=${encodeURIComponent(claims.sub)}&role=${encodeURIComponent(claims.role)}&teamId=${encodeURIComponent(claims.teamId)}`;
    const doResp = await stub.fetch(doUrl);
    const doJson = await doResp.json();
    return respond(doJson);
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
        maxSeats: clampSeatQuantity(lic.maxSeats, 25),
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
          maxSeats,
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
    }
    return respond({ ok: true, license: config.license, config });
  }

  if (path === "/api/webhooks/gumroad" && req.method === "POST") {
    const rawBody = await req.text();
    const params = new URLSearchParams(rawBody);
    const productId = params.get("product_id") || "";
    const keyId = (params.get("license_key") || "").trim().toUpperCase();
    if (!keyId || (env.GUMROAD_PRODUCT_ID && productId !== env.GUMROAD_PRODUCT_ID)) {
      return respond({ ok: false, error: "Ignored" }, 200);
    }
    const rawLic = await env.ORG_CONFIG_KV.get(licenseKvKey(keyId));
    if (!rawLic) return respond({ ok: true, status: "unassigned" });
    const lic = JSON.parse(rawLic) as IssuedLicenseRecord;
    const refunded = params.get("refunded") === "true" || params.get("chargebacked") === "true";
    const ended = Boolean(params.get("ended_at") || params.get("subscription_ended_at"));
    const qty = clampSeatQuantity(params.get("quantity"), lic.maxSeats || 1);
    lic.maxSeats = qty;
    lic.status = refunded || ended ? "revoked" : "active";
    await env.ORG_CONFIG_KV.put(licenseKvKey(keyId), JSON.stringify(lic));
    if (lic.assignedOrgId) {
      const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(lic.assignedOrgId));
      if (rawOrg) {
        const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
        if (config.license) {
          config.license.maxSeats = qty;
          config.license.status = refunded || ended ? "suspended" : "active";
          config.updatedAt = Math.floor(Date.now() / 1000);
          await env.ORG_CONFIG_KV.put(orgKvKey(config.orgId), JSON.stringify(config));
        }
      }
    }
    return respond({ ok: true });
  }

  // Master Developer Admin Routes
  if (path.startsWith("/api/admin/")) {
    const allowed = await checkRateLimit(env, "admin", ip, 40, 600);
    if (!allowed) {
      return respond({ ok: false, error: "Too many admin requests." }, 429);
    }
    if (!isMasterAdmin(req, env)) {
      return respond({ ok: false, error: "Invalid Master Admin secret." }, 403);
    }

    if (path === "/api/admin/overview" && req.method === "GET") {
      const [orgList, licList] = await Promise.all([
        env.ORG_CONFIG_KV.list({ prefix: "org:" }),
        env.ORG_CONFIG_KV.list({ prefix: "license:" }),
      ]);

      const orgValues = await Promise.all(
        orgList.keys.map((k) => env.ORG_CONFIG_KV.get(k.name))
      );
      const licValues = await Promise.all(
        licList.keys.map((k) => env.ORG_CONFIG_KV.get(k.name))
      );

      const organizations = orgValues
        .filter((v): v is string => Boolean(v))
        .map((raw) => {
          const c = OrgConfigSchema.parse(JSON.parse(raw));
          const pairedDevices = c.members.filter((m) => Boolean(m.deviceId)).length;
          return {
            orgId: c.orgId,
            name: c.name,
            inviteCode: c.inviteCode,
            setupCompleted: Boolean(c.setupCompleted),
            rulesVersion: c.rulesVersion ?? 1,
            rulesCount: c.appRules.length,
            memberCount: c.members.length,
            pairedDeviceCount: pairedDevices,
            ownerEmail: c.members.find((m) => m.role === "owner")?.email || "",
            license: c.license ?? {
              keyId: "",
              plan: "free",
              status: "active",
              maxSeats: 100,
              expiresAt: null,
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

      return respond({ ok: true, organizations, licenses });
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
      const cur = config.license ?? {
        keyId: "",
        plan: "free",
        status: "active",
        maxSeats: 100,
        expiresAt: null,
      };
      config.license = {
        ...cur,
        plan: body.plan ?? cur.plan,
        status: body.status ?? cur.status,
        maxSeats: body.maxSeats !== undefined ? clampSeatQuantity(body.maxSeats, cur.maxSeats) : cur.maxSeats,
        keyId: body.keyId !== undefined ? body.keyId : cur.keyId,
        activatedAt: cur.activatedAt ?? Math.floor(Date.now() / 1000),
      };
      config.updatedAt = Math.floor(Date.now() / 1000);
      await env.ORG_CONFIG_KV.put(orgKvKey(config.orgId), JSON.stringify(config));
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
    return respond({ ok: true, member: target });
  }

  return null;
}
