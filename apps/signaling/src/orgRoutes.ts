import {
  DEFAULT_APP_CATALOG,
  OrgConfig,
  OrgConfigSchema,
  OrgMember,
  Role,
  TrackingPolicySchema,
} from "@pulselite/protocol";
import { authenticateRequest, hashPassword, signJwt, verifyPassword } from "./auth.js";
import { Env, jsonResponse } from "./env.js";

interface StoredAuthRecord {
  email: string;
  orgId: string;
  memberId: string;
  salt: string;
  passwordHash: string;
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

  if (path === "/api/org/create" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const orgName = String(body.orgName || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const displayName = String(body.displayName || email.split("@")[0] || "Owner").trim();
    const password = String(body.password || "");
    const requestedCompanyId = normalizeCompanyId(body.companyId || body.inviteCode || "");
    const inviteCode = requestedCompanyId || randomInviteCode();

    if (!orgName || !email || password.length < 6) {
      return jsonResponse(
        { ok: false, error: "Company name, valid email, and password (>=6 chars) are required." },
        400
      );
    }
    if (!isValidCompanyId(inviteCode)) {
      return jsonResponse(
        { ok: false, error: "Company ID must be 3-24 characters using letters, numbers, dashes, or underscores." },
        400
      );
    }

    const [existingUser, existingCompany] = await Promise.all([
      env.ORG_CONFIG_KV.get(userKvKey(email)),
      env.ORG_CONFIG_KV.get(inviteKvKey(inviteCode)),
    ]);
    if (existingUser) {
      return jsonResponse({ ok: false, error: "An account with this email already exists." }, 409);
    }
    if (existingCompany) {
      return jsonResponse({ ok: false, error: `Company ID "${inviteCode}" is already taken. Please choose another.` }, 409);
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

    return jsonResponse({ ok: true, token, member: owner, config }, 201);
  }

  if (path === "/api/org/join" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const inviteCode = normalizeCompanyId(body.companyId || body.inviteCode || "");
    const email = String(body.email || "").trim().toLowerCase();
    const requestedEmpCode = String(body.employeeCode || "").trim().toUpperCase();
    const displayName = String(body.displayName || email.split("@")[0] || "Employee").trim();
    const password = String(body.password || "");

    if (!isValidCompanyId(inviteCode) || !email || password.length < 6) {
      return jsonResponse(
        { ok: false, error: "Company ID, email, and password (>=6 chars) required." },
        400
      );
    }

    const orgId = await env.ORG_CONFIG_KV.get(inviteKvKey(inviteCode));
    if (!orgId) {
      return jsonResponse({ ok: false, error: "Invalid Company ID." }, 404);
    }

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(orgId));
    if (!rawOrg) {
      return jsonResponse({ ok: false, error: "Organization config missing." }, 404);
    }
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));

    const existingUser = await env.ORG_CONFIG_KV.get(userKvKey(email));
    if (existingUser) {
      return jsonResponse({ ok: false, error: "Email already registered; please sign in." }, 409);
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

    return jsonResponse({ ok: true, token, member, config }, 201);
  }

  if (path === "/api/auth/login" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    const rawUser = await env.ORG_CONFIG_KV.get(userKvKey(email));
    if (!rawUser) {
      return jsonResponse({ ok: false, error: "Invalid email or password." }, 401);
    }
    const authRec = JSON.parse(rawUser) as StoredAuthRecord;
    const valid = await verifyPassword(password, authRec.salt, authRec.passwordHash);
    if (!valid) {
      return jsonResponse({ ok: false, error: "Invalid email or password." }, 401);
    }

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(authRec.orgId));
    if (!rawOrg) {
      return jsonResponse({ ok: false, error: "Organization not found." }, 404);
    }
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
    const member = config.members.find((m) => m.id === authRec.memberId);
    if (!member) {
      return jsonResponse({ ok: false, error: "Member removed from workspace." }, 403);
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

    return jsonResponse({ ok: true, token, member, config });
  }

  if (path === "/api/org/pair-device" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const inviteCode = normalizeCompanyId(body.companyId || body.inviteCode || "");
    const rawIdentifier = String(body.employeeCode || body.identifier || body.email || "").trim();
    const lowerId = rawIdentifier.toLowerCase();
    const upperId = rawIdentifier.toUpperCase();
    const deviceId = String(body.deviceId || shortId("dev")).trim();

    if (!isValidCompanyId(inviteCode) || !rawIdentifier) {
      return jsonResponse(
        { ok: false, error: "Company ID and Employee ID are required." },
        400
      );
    }

    const orgId = await env.ORG_CONFIG_KV.get(inviteKvKey(inviteCode));
    if (!orgId) {
      return jsonResponse({ ok: false, error: `Company ID "${inviteCode}" not found.` }, 404);
    }
    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(orgId));
    if (!rawOrg) {
      return jsonResponse({ ok: false, error: "Organization missing." }, 404);
    }
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));

    const member = config.members.find(
      (m) =>
        (m.employeeCode && m.employeeCode.trim().toUpperCase() === upperId) ||
        m.id === rawIdentifier ||
        (m.email && m.email.trim().toLowerCase() === lowerId)
    );

    if (!member) {
      return jsonResponse(
        {
          ok: false,
          error: `Employee ID "${rawIdentifier}" was not found in company ${inviteCode}. Ask your manager to add this Employee ID in Team & Employees first.`,
        },
        404
      );
    }

    const now = Math.floor(Date.now() / 1000);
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

    return jsonResponse({ ok: true, token, member, config });
  }

  if (path === "/api/org/config" && req.method === "GET") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return jsonResponse({ ok: false, error: "Unauthorized" }, 401);

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return jsonResponse({ ok: false, error: "Organization not found" }, 404);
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

    return jsonResponse({ ok: true, config: scopedConfig });
  }

  if (path === "/api/org/config" && req.method === "PUT") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
    if (claims.role !== "owner" && claims.role !== "admin") {
      return jsonResponse({ ok: false, error: "Only owners and admins can update global workspace config." }, 403);
    }

    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return jsonResponse({ ok: false, error: "Organization not found" }, 404);
    const current = OrgConfigSchema.parse(JSON.parse(rawOrg));
    const body = (await req.json().catch(() => ({}))) as Partial<OrgConfig>;

    const nextConfig = OrgConfigSchema.parse({
      ...current,
      name: body.name ?? current.name,
      setupCompleted: body.setupCompleted ?? current.setupCompleted,
      policy: body.policy ?? current.policy,
      teams: body.teams ?? current.teams,
      members: body.members ?? current.members,
      projects: body.projects ?? current.projects,
      tasks: body.tasks ?? current.tasks,
      appRules: body.appRules ?? current.appRules,
      updatedAt: Math.floor(Date.now() / 1000),
    });

    await env.ORG_CONFIG_KV.put(orgKvKey(claims.orgId), JSON.stringify(nextConfig));
    return jsonResponse({ ok: true, config: nextConfig });
  }

  if (path === "/api/org/member-role" && req.method === "PATCH") {
    const claims = await authenticateRequest(req, env);
    if (!claims) return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
    if (claims.role !== "owner" && claims.role !== "admin") {
      return jsonResponse({ ok: false, error: "RBAC violation: insufficient privileges." }, 403);
    }
    const body = (await req.json().catch(() => ({}))) as {
      memberId?: string;
      role?: Role;
      teamId?: string;
    };
    const rawOrg = await env.ORG_CONFIG_KV.get(orgKvKey(claims.orgId));
    if (!rawOrg) return jsonResponse({ ok: false, error: "Organization not found" }, 404);
    const config = OrgConfigSchema.parse(JSON.parse(rawOrg));
    const target = config.members.find((m) => m.id === body.memberId);
    if (!target) return jsonResponse({ ok: false, error: "Member not found" }, 404);
    if (body.role) target.role = body.role;
    if (body.teamId) target.teamId = body.teamId;
    config.updatedAt = Math.floor(Date.now() / 1000);
    await env.ORG_CONFIG_KV.put(orgKvKey(claims.orgId), JSON.stringify(config));
    return jsonResponse({ ok: true, member: target });
  }

  return null;
}
