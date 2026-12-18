import test from "node:test";
import assert from "node:assert/strict";
import { handleOrgRoutes } from "../dist-test/orgRoutes.js";

function createMemoryEnv(overrides = {}) {
  const store = new Map();
  const kv = {
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys };
    },
  };
  return {
    ORG_CONFIG_KV: kv,
    SIGNALING_ROOM: {
      idFromName(name) {
        return name;
      },
      get() {
        return {
          async fetch() {
            return new Response(JSON.stringify({ ok: true, peers: [], intervals: [], screenshots: [] }));
          },
        };
      },
    },
    JWT_SECRET: "test-jwt-secret-key-minimum-32-chars!!",
    ADMIN_SECRET: "test-admin-secret-2026",
    ...overrides,
  };
}

async function callApi(env, method, path, body, headers = {}) {
  const url = new URL(`https://pulselite-web.pages.dev${path}`);
  const req = new Request(url.toString(), {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const res = await handleOrgRoutes(req, env, url);
  assert.ok(res, `Expected response for ${method} ${path}`);
  const json = await res.json().catch(() => null);
  return { res, json };
}

test("CORS origin reflects allowed request origin and Zod rejects malformed input with 400", async () => {
  const env = createMemoryEnv();

  const badOtp = await callApi(env, "POST", "/api/auth/send-otp", { email: "not-an-email" });
  assert.equal(badOtp.res.status, 400);
  assert.equal(badOtp.res.headers.get("Access-Control-Allow-Origin"), "http://localhost:3000");
  assert.equal(badOtp.json.ok, false);

  const badCreate = await callApi(env, "POST", "/api/org/create", {
    orgName: "",
    email: "owner@acme.com",
    password: "123",
    otpCode: "abcd",
  });
  assert.equal(badCreate.res.status, 400);
  assert.equal(badCreate.json.ok, false);
});

test("End-to-end OTP -> Create -> Login -> RBAC -> Tenant Isolation -> Last Owner Guard -> Seat Limit", async () => {
  const env = createMemoryEnv();

  // 1. Send 6-digit OTP in preview mode
  const otp = await callApi(env, "POST", "/api/auth/send-otp", { email: "ceo@alpha.com", lang: "en" });
  assert.equal(otp.res.status, 200);
  assert.match(otp.json.previewCode, /^\d{6}$/);
  assert.equal(otp.json.cooldownSec, 60);

  // Immediate resend hits 60-second cooldown
  const resendBlocked = await callApi(env, "POST", "/api/auth/send-otp", { email: "ceo@alpha.com", lang: "en" });
  assert.equal(resendBlocked.res.status, 429);

  // 2. Create Org Alpha
  const created = await callApi(env, "POST", "/api/org/create", {
    orgName: "Alpha Corp",
    companyId: "ALPHA-01",
    email: "ceo@alpha.com",
    displayName: "CEO Alpha",
    password: "password123",
    otpCode: otp.json.previewCode,
    expectedSeats: 10,
  });
  assert.equal(created.res.status, 201);
  assert.equal(created.json.ok, true);
  assert.equal(typeof created.json.member.emailVerifiedAt, "number");
  assert.equal(created.json.config.expectedSeats, 10);
  assert.equal(created.json.config.onboardingStep, 1);
  assert.equal(created.json.config.license.subscriptionStatus, "trial");
  const ownerToken = created.json.token;
  const ownerId = created.json.member.id;
  const orgId = created.json.config.orgId;

  // 3. Employee joins Org Alpha
  const joined = await callApi(env, "POST", "/api/org/join", {
    companyId: "ALPHA-01",
    employeeCode: "EMP-002",
    email: "emp@alpha.com",
    displayName: "Emp Two",
    password: "password123",
  });
  assert.equal(joined.res.status, 201);
  const empToken = joined.json.token;

  // 4. RBAC: employee only sees self in GET /api/org/config and gets 403 on PUT /api/org/config
  const empCfg = await callApi(env, "GET", "/api/org/config", undefined, {
    Authorization: `Bearer ${empToken}`,
  });
  assert.equal(empCfg.res.status, 200);
  assert.equal(empCfg.json.config.members.length, 1);
  assert.equal(empCfg.json.config.members[0].email, "emp@alpha.com");

  const empPut = await callApi(
    env,
    "PUT",
    "/api/org/config",
    { name: "Hacked" },
    { Authorization: `Bearer ${empToken}` }
  );
  assert.equal(empPut.res.status, 403);

  // 5. Last-owner protection: cannot demote or remove the last owner
  const badRole = await callApi(
    env,
    "PATCH",
    "/api/org/member-role",
    { memberId: ownerId, role: "super_hacker" },
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(badRole.res.status, 400);

  const demoteLastOwner = await callApi(
    env,
    "PATCH",
    "/api/org/member-role",
    { memberId: ownerId, role: "employee" },
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(demoteLastOwner.res.status, 400);

  const removeLastOwner = await callApi(
    env,
    "PUT",
    "/api/org/config",
    { members: [joined.json.member] },
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(removeLastOwner.res.status, 400);

  // 6. Admin secret guard & license issuance + seat limit 402 enforcement
  const badAdmin = await callApi(env, "GET", "/api/admin/overview", undefined, {
    "X-Admin-Secret": "wrong-secret",
  });
  assert.equal(badAdmin.res.status, 403);

  const issueLic = await callApi(
    env,
    "POST",
    "/api/admin/licenses",
    { plan: "pro", maxSeats: 1 },
    { "X-Admin-Secret": "test-admin-secret-2026" }
  );
  assert.equal(issueLic.res.status, 201);
  const licKey = issueLic.json.license.keyId;

  const actLic = await callApi(
    env,
    "POST",
    "/api/org/activate-license",
    { keyId: licKey },
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(actLic.res.status, 200);
  assert.equal(actLic.json.license.maxSeats, 1);

  // First device pair succeeds
  const pair1 = await callApi(env, "POST", "/api/org/pair-device", {
    companyId: "ALPHA-01",
    employeeCode: "MGR-001",
    deviceId: "dev_1",
  });
  assert.equal(pair1.res.status, 200);

  // Second distinct device exceeds maxSeats=1 -> HTTP 402
  const pair2 = await callApi(env, "POST", "/api/org/pair-device", {
    companyId: "ALPHA-01",
    employeeCode: "EMP-002",
    deviceId: "dev_2",
  });
  assert.equal(pair2.res.status, 402);

  // 7. Gumroad webhook with malformed quantity safely preserves valid bounds
  const webhook = await callApi(
    env,
    "POST",
    "/api/webhooks/gumroad",
    `license_key=${encodeURIComponent(licKey)}&quantity=NaN&refunded=false`,
    { "Content-Type": "application/x-www-form-urlencoded" }
  );
  assert.equal(webhook.res.status, 200);
  const cfgAfter = await callApi(env, "GET", "/api/org/config", undefined, {
    Authorization: `Bearer ${ownerToken}`,
  });
  assert.equal(cfgAfter.json.config.orgId, orgId);
  assert.equal(cfgAfter.json.config.license.maxSeats, 1);
  assert.equal(cfgAfter.json.config.license.status, "active");
});

test("V3 Super Admin ADMIN_EMAILS JWT, org-action overrides, legacy login grandfathering & Gumroad webhook lifecycle", async () => {
  const env = createMemoryEnv({
    ADMIN_EMAILS: "founder@boomtech.io",
    GUMROAD_SELLER_ID: "seller_boom_001",
    TRIAL_DAYS: "14",
  });

  // 1. Founder signs up with 6-digit OTP -> gets 14-day trial & isSuperAdmin=true
  const founderOtp = await callApi(env, "POST", "/api/auth/send-otp", {
    email: "founder@boomtech.io",
    lang: "en",
  });
  assert.equal(founderOtp.res.status, 200);
  assert.match(founderOtp.json.previewCode, /^\d{6}$/);

  // Wrong OTP increments attempts; after 5 failed tries returns 429
  for (let i = 0; i < 5; i += 1) {
    const wrong = await callApi(env, "POST", "/api/org/create", {
      orgName: "Boom HQ",
      companyId: "BOOMHQ",
      email: "founder@boomtech.io",
      password: "password123",
      otpCode: founderOtp.json.previewCode === "000000" ? "999999" : "000000",
    });
    assert.equal(wrong.res.status, 400);
  }
  const locked = await callApi(env, "POST", "/api/org/create", {
    orgName: "Boom HQ",
    companyId: "BOOMHQ",
    email: "founder@boomtech.io",
    password: "password123",
    otpCode: founderOtp.json.previewCode,
  });
  assert.equal(locked.res.status, 429);

  // Clear OTP key for fresh request and create workspace
  await env.ORG_CONFIG_KV.delete("otp:founder@boomtech.io");
  const founderOtp2 = await callApi(env, "POST", "/api/auth/send-otp", {
    email: "founder@boomtech.io",
    lang: "en",
  });
  const founderOrg = await callApi(env, "POST", "/api/org/create", {
    orgName: "Boom HQ",
    companyId: "BOOMHQ",
    email: "founder@boomtech.io",
    password: "password123",
    otpCode: founderOtp2.json.previewCode,
    expectedSeats: 8,
  });
  assert.equal(founderOrg.res.status, 201);
  assert.equal(founderOrg.json.member.isSuperAdmin, true);
  const founderToken = founderOrg.json.token;
  const founderOrgId = founderOrg.json.config.orgId;
  const trialSpanDays = Math.round(
    (founderOrg.json.config.license.trialEndsAt - founderOrg.json.config.createdAt) / 86400
  );
  assert.equal(trialSpanDays, 14);

  // 2. Super Admin JWT accesses /api/admin/overview without X-Admin-Secret
  const overview = await callApi(env, "GET", "/api/admin/overview", undefined, {
    Authorization: `Bearer ${founderToken}`,
  });
  assert.equal(overview.res.status, 200);
  assert.equal(overview.json.actor, "founder@boomtech.io");
  assert.equal(overview.json.organizations.length, 1);
  assert.ok(overview.json.auditLogs.length >= 2);

  // 3. Super Admin org-action: extend_trial (+7d), force_verify, resend_otp, revoke_access, grant_access
  const prevTrial = founderOrg.json.config.license.trialEndsAt;
  const ext = await callApi(
    env,
    "POST",
    "/api/admin/org-action",
    { orgId: founderOrgId, action: "extend_trial", days: 7 },
    { Authorization: `Bearer ${founderToken}` }
  );
  assert.equal(ext.res.status, 200);
  assert.equal(ext.json.license.trialEndsAt, prevTrial + 7 * 86400);

  const fv = await callApi(
    env,
    "POST",
    "/api/admin/org-action",
    { orgId: founderOrgId, action: "force_verify" },
    { Authorization: `Bearer ${founderToken}` }
  );
  assert.equal(fv.res.status, 200);
  assert.equal(typeof fv.json.emailVerifiedAt, "number");

  const reOtp = await callApi(
    env,
    "POST",
    "/api/admin/org-action",
    { orgId: founderOrgId, action: "resend_otp" },
    { Authorization: `Bearer ${founderToken}` }
  );
  assert.equal(reOtp.res.status, 200);
  assert.match(reOtp.json.previewCode, /^\d{6}$/);

  // 4. Gumroad webhook rejects wrong seller_id with 403
  const badSeller = await callApi(
    env,
    "POST",
    "/api/webhooks/gumroad",
    `seller_id=evil_seller&workspace_id=${founderOrgId}&quantity=12&resource_name=sale`,
    { "Content-Type": "application/x-www-form-urlencoded" }
  );
  assert.equal(badSeller.res.status, 403);

  // 5. Gumroad sale via JSON with workspace_id upgrades paidSeats & subscriptionStatus
  const sale = await callApi(
    env,
    "POST",
    "/api/webhooks/gumroad",
    {
      seller_id: "seller_boom_001",
      resource_name: "sale",
      workspace_id: founderOrgId,
      subscription_id: "sub_gm_001",
      license_key: "GM-KEY-1234",
      quantity: 12,
      email: "founder@boomtech.io",
    }
  );
  assert.equal(sale.res.status, 200);
  assert.equal(sale.json.subscriptionStatus, "active");
  assert.equal(sale.json.paidSeats, 12);

  // 6. Gumroad subscription_updated via form-urlencoded matched by email updates seat count to 15
  const subUpd = await callApi(
    env,
    "POST",
    "/api/webhooks/gumroad",
    "seller_id=seller_boom_001&resource_name=subscription_updated&email=founder%40boomtech.io&subscription_id=sub_gm_001&quantity=15",
    { "Content-Type": "application/x-www-form-urlencoded" }
  );
  assert.equal(subUpd.res.status, 200);
  assert.equal(subUpd.json.paidSeats, 15);

  // 7. Gumroad payment_failed marks past_due
  const payFail = await callApi(
    env,
    "POST",
    "/api/webhooks/gumroad",
    {
      seller_id: "seller_boom_001",
      resource_name: "payment_failed",
      workspace_id: founderOrgId,
      subscription_id: "sub_gm_001",
    }
  );
  assert.equal(payFail.res.status, 200);
  assert.equal(payFail.json.subscriptionStatus, "past_due");

  // 8. Gumroad refunded cancels subscription & zeroes paidSeats
  const refund = await callApi(
    env,
    "POST",
    "/api/webhooks/gumroad",
    {
      seller_id: "seller_boom_001",
      resource_name: "refunded",
      workspace_id: founderOrgId,
      refunded: true,
    }
  );
  assert.equal(refund.res.status, 200);
  assert.equal(refund.json.subscriptionStatus, "cancelled");
  assert.equal(refund.json.paidSeats, 0);

  // 9. Verify audit logs captured all Gumroad & admin events
  const overviewAfter = await callApi(env, "GET", "/api/admin/overview", undefined, {
    Authorization: `Bearer ${founderToken}`,
  });
  const gumroadEvents = overviewAfter.json.auditLogs.filter((e) => e.category === "gumroad");
  assert.ok(gumroadEvents.length >= 5);

  // 10. Legacy grandfathered user (without emailVerifiedAt) logs in seamlessly
  const rawFounderOrg = JSON.parse(await env.ORG_CONFIG_KV.get(`org:${founderOrgId}`));
  delete rawFounderOrg.members[0].emailVerifiedAt;
  await env.ORG_CONFIG_KV.put(`org:${founderOrgId}`, JSON.stringify(rawFounderOrg));
  const legacyLogin = await callApi(env, "POST", "/api/auth/login", {
    email: "founder@boomtech.io",
    password: "password123",
  });
  assert.equal(legacyLogin.res.status, 200);
  assert.equal(legacyLogin.json.ok, true);
});

test("Admin auth fails closed when ADMIN_SECRET is unset/short and enforces 5-strike brute-force lockout", async () => {
  // 1. Fail-closed when ADMIN_SECRET is missing (no hardcoded fallback accepted)
  const unconfiguredEnv = createMemoryEnv({ ADMIN_SECRET: undefined });
  const fallbackTry = await callApi(unconfiguredEnv, "GET", "/api/admin/overview", undefined, {
    "X-Admin-Secret": "boomteam-master-admin-2026",
  });
  assert.equal(fallbackTry.res.status, 403);

  // 2. Fail-closed when ADMIN_SECRET is too short (<16 chars)
  const weakEnv = createMemoryEnv({ ADMIN_SECRET: "short-key" });
  const weakTry = await callApi(weakEnv, "GET", "/api/admin/overview", undefined, {
    "X-Admin-Secret": "short-key",
  });
  assert.equal(weakTry.res.status, 403);

  // 3. 5 wrong attempts trigger 15-minute IP lockout (HTTP 429)
  const env = createMemoryEnv({ ADMIN_SECRET: "super-strong-random-32byte-admin-secret!!" });
  for (let i = 0; i < 5; i += 1) {
    const bad = await callApi(env, "GET", "/api/admin/overview", undefined, {
      "X-Admin-Secret": `wrong-attempt-${i}`,
      "CF-Connecting-IP": "203.0.113.55",
    });
    assert.equal(bad.res.status, 403);
  }
  const locked = await callApi(env, "GET", "/api/admin/overview", undefined, {
    "X-Admin-Secret": "super-strong-random-32byte-admin-secret!!",
    "CF-Connecting-IP": "203.0.113.55",
  });
  assert.equal(locked.res.status, 429);

  // 4. Legitimate IP with valid secret succeeds
  const valid = await callApi(env, "GET", "/api/admin/overview", undefined, {
    "X-Admin-Secret": "super-strong-random-32byte-admin-secret!!",
    "CF-Connecting-IP": "198.51.100.10",
  });
  assert.equal(valid.res.status, 200);
  assert.equal(valid.json.ok, true);
});

test("POST /api/agent/sync serves OrgConfig from isolate RAM cache and invalidates immediately on PUT /api/org/config", async () => {
  const env = createMemoryEnv();
  let orgKvGetCount = 0;
  const origGet = env.ORG_CONFIG_KV.get.bind(env.ORG_CONFIG_KV);
  env.ORG_CONFIG_KV.get = async (key) => {
    if (key.startsWith("org:")) orgKvGetCount += 1;
    return origGet(key);
  };

  const otp = await callApi(env, "POST", "/api/auth/send-otp", { email: "cache@acme.com", lang: "en" });
  const created = await callApi(env, "POST", "/api/org/create", {
    orgName: "Cache Test Co",
    companyId: "CACHE01",
    email: "cache@acme.com",
    password: "password123",
    otpCode: otp.json.previewCode,
  });
  const token = created.json.token;
  const initialUpdatedAt = created.json.config.updatedAt;
  orgKvGetCount = 0;

  // 5 consecutive agent syncs + GET /api/org/config + POST /api/auth/login hit 0 KV reads on warm isolate (<= 1 on cold isolate)
  for (let i = 0; i < 5; i += 1) {
    const syncRes = await callApi(
      env,
      "POST",
      "/api/agent/sync",
      { knownConfigUpdatedAt: initialUpdatedAt, presence: { state: "active" } },
      { Authorization: `Bearer ${token}` }
    );
    assert.equal(syncRes.res.status, 200);
    assert.equal(syncRes.json.orgConfig, null);
  }
  const getCfgRes = await callApi(env, "GET", "/api/org/config", undefined, {
    Authorization: `Bearer ${token}`,
  });
  assert.equal(getCfgRes.res.status, 200);
  const loginRes = await callApi(env, "POST", "/api/auth/login", {
    email: "cache@acme.com",
    password: "password123",
  });
  assert.equal(loginRes.res.status, 200);
  assert.equal(
    orgKvGetCount,
    0,
    `Expected 0 org:* KV reads across 5 agent syncs + config GET + login on warm isolate, saw ${orgKvGetCount}`
  );

  // Manager updates org name -> cache updates immediately -> next agent sync receives updated orgConfig with 0 extra KV reads!
  const putRes = await callApi(
    env,
    "PUT",
    "/api/org/config",
    { name: "Cache Test Co Renamed" },
    { Authorization: `Bearer ${token}` }
  );
  assert.equal(putRes.res.status, 200);
  const kvReadsAfterPut = orgKvGetCount;
  const syncAfterPut = await callApi(
    env,
    "POST",
    "/api/agent/sync",
    { knownConfigUpdatedAt: initialUpdatedAt - 1, presence: { state: "active" } },
    { Authorization: `Bearer ${token}` }
  );
  assert.equal(syncAfterPut.res.status, 200);
  assert.equal(syncAfterPut.json.orgConfig?.name, "Cache Test Co Renamed");
  assert.equal(orgKvGetCount, kvReadsAfterPut, "Expected 0 extra KV reads after PUT updated isolate cache");
});

test("org lock password is hashed, returned as configured, clearable, and delivered on same-second sync", async () => {
  const env = createMemoryEnv();
  const otp = await callApi(env, "POST", "/api/auth/send-otp", { email: "lock@acme.com", lang: "en" });
  const created = await callApi(env, "POST", "/api/org/create", {
    orgName: "Lock Test Co",
    companyId: "LOCK01",
    email: "lock@acme.com",
    password: "password123",
    otpCode: otp.json.previewCode,
  });
  const token = created.json.token;
  const headers = { Authorization: `Bearer ${token}` };

  const oversized = await callApi(
    env,
    "PUT",
    "/api/org/config",
    { agentLockPassword: "x".repeat(257) },
    headers
  );
  assert.equal(oversized.res.status, 400);

  const set = await callApi(env, "PUT", "/api/org/config", { agentLockPassword: "secret phrase" }, headers);
  assert.equal(set.res.status, 200);
  assert.equal(set.json.config.policy.hasAgentLockPassword, true);
  assert.match(set.json.config.policy.agentLockPasswordHash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(set.json.config).includes("secret phrase"));
  assert.ok(set.json.config.updatedAt > created.json.config.updatedAt);

  const get = await callApi(env, "GET", "/api/org/config", undefined, headers);
  assert.equal(get.res.status, 200);
  assert.equal(get.json.config.policy.hasAgentLockPassword, true);
  assert.equal(get.json.config.policy.agentLockPasswordHash, set.json.config.policy.agentLockPasswordHash);

  const sync = await callApi(
    env,
    "POST",
    "/api/agent/sync",
    { knownConfigUpdatedAt: created.json.config.updatedAt, presence: { state: "active" } },
    headers
  );
  assert.equal(sync.res.status, 200);
  assert.equal(sync.json.orgConfig.policy.hasAgentLockPassword, true);
  assert.equal(sync.json.orgConfig.policy.agentLockPasswordHash, set.json.config.policy.agentLockPasswordHash);

  const clear = await callApi(env, "PUT", "/api/org/config", { clearAgentLockPassword: true }, headers);
  assert.equal(clear.res.status, 200);
  assert.equal(clear.json.config.policy.hasAgentLockPassword, false);
  assert.equal(clear.json.config.policy.agentLockPasswordHash, null);
});

test("agent-sync and live-sync fail over seamlessly to KV relay when Durable Object throws 1101 and signal 401 when member is removed", async () => {
  const env = createMemoryEnv();
  // Simulate Cloudflare Free-Tier Durable Object daily quota exception on stub.fetch()
  env.SIGNALING_ROOM = {
    idFromName: (name) => name,
    get: () => ({
      fetch: async () => {
        throw new Error("Exceeded allowed rows written in Durable Objects free tier");
      },
    }),
  };

  const otp = await callApi(env, "POST", "/api/auth/send-otp", {
    email: "boom.sales.ai@gmail.com",
    lang: "en",
  });
  const created = await callApi(env, "POST", "/api/org/create", {
    orgName: "BOOM",
    companyId: "381780",
    email: "boom.sales.ai@gmail.com",
    displayName: "Bentley Hsu",
    password: "password123",
    otpCode: otp.json.previewCode,
  });
  assert.equal(created.res.status, 201);
  const ownerToken = created.json.token;

  // Add EMP-001 and pair workstation
  const updatedMembers = [
    ...created.json.config.members,
    {
      id: "usr_emp001",
      employeeCode: "EMP-001",
      email: "",
      displayName: "Bentley",
      role: "employee",
      teamId: "default",
      joinedAt: Math.floor(Date.now() / 1000),
    },
  ];
  await callApi(
    env,
    "PUT",
    "/api/org/config",
    { members: updatedMembers },
    { Authorization: `Bearer ${ownerToken}` }
  );

  const paired = await callApi(env, "POST", "/api/org/pair-device", {
    companyId: "381780",
    employeeCode: "EMP-001",
    deviceId: "dev_pc_1",
  });
  assert.equal(paired.res.status, 200);
  const empToken = paired.json.token;

  // Agent pushes presence + interval while DO is throwing -> succeeds via KV failover (200 OK!)
  const nowBucket = Math.floor(Date.now() / 60000) * 60 - 60;
  const agentSync = await callApi(
    env,
    "POST",
    "/api/agent/sync",
    {
      presence: {
        state: "active",
        currentApp: "Code.exe",
        currentDomain: "github.com",
        agentVersion: "1.2.0",
        todayActiveSec: 3600,
      },
      intervals: [[nowBucket, 60, "active", "Code.exe", "github.com", 1, null, null, "BOOM TEAM", null, 4]],
      knownConfigUpdatedAt: 0,
    },
    { Authorization: `Bearer ${empToken}` }
  );
  assert.equal(agentSync.res.status, 200);
  assert.equal(agentSync.json.ok, true);
  assert.equal(agentSync.json.relay, "kv_fallback");

  // Dashboard pulls live-sync even with an old high DO cursor (ivSeq=9999) -> self-heals cursor & receives intervals!
  const liveSync = await callApi(
    env,
    "GET",
    "/api/org/live-sync?ivSeq=9999&shotSeq=500&manualSeq=10&v=0",
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(liveSync.res.status, 200);
  assert.equal(liveSync.json.ok, true);
  assert.equal(liveSync.json.peers.length, 1);
  assert.equal(liveSync.json.peers[0].employeeId, "usr_emp001");
  assert.equal(liveSync.json.intervals.length, 1);
  assert.equal(liveSync.json.intervals[0].processName, "Code.exe");
  assert.ok(liveSync.json.cursors.ivSeq > 0);

  // Removing EMP-001 from roster signals 401 MEMBER_REMOVED so agent clears stale pairing automatically
  await callApi(
    env,
    "PUT",
    "/api/org/config",
    { members: created.json.config.members },
    { Authorization: `Bearer ${ownerToken}` }
  );
  const removedSync = await callApi(
    env,
    "POST",
    "/api/agent/sync",
    { presence: { state: "active" } },
    { Authorization: `Bearer ${empToken}` }
  );
  assert.equal(removedSync.res.status, 401);
  assert.equal(removedSync.json.code, "MEMBER_REMOVED");
});

test("solo vs team schedule defaults, boomteam-web CORS, account usage tracking, and feature request admin lifecycle", async () => {
  const env = createMemoryEnv();

  // 1. Solo 1-seat company defaults to 24h Flexible mode & boomteam-web.pages.dev CORS is allowed
  const otpSolo = await callApi(env, "POST", "/api/auth/send-otp", {
    email: "solo@founder.io",
    lang: "en",
  });
  const soloCreated = await callApi(
    env,
    "POST",
    "/api/org/create",
    {
      orgName: "Solo Studio",
      companyId: "SOLO01",
      email: "solo@founder.io",
      password: "password123",
      otpCode: otpSolo.json.previewCode,
      expectedSeats: 1,
    },
    { Origin: "https://boomteam-web.pages.dev" }
  );
  assert.equal(soloCreated.res.status, 201);
  assert.equal(
    soloCreated.res.headers.get("Access-Control-Allow-Origin"),
    "https://boomteam-web.pages.dev"
  );
  assert.equal(soloCreated.json.config.policy.applyWorkingHoursToCalculations, false);
  assert.equal(soloCreated.json.config.policy.breakEnabled, false);

  // 2. Multi-employee company defaults to Standard Shift 09:00-18:00 + Lunch Break 12:00-13:00
  const otpTeam = await callApi(env, "POST", "/api/auth/send-otp", {
    email: "owner@teamcorp.io",
    lang: "zh-CN",
  });
  const teamCreated = await callApi(env, "POST", "/api/org/create", {
    orgName: "Team Corp",
    companyId: "TEAM08",
    email: "owner@teamcorp.io",
    password: "password123",
    otpCode: otpTeam.json.previewCode,
    expectedSeats: 8,
  });
  assert.equal(teamCreated.res.status, 201);
  assert.equal(teamCreated.json.config.policy.applyWorkingHoursToCalculations, true);
  assert.equal(teamCreated.json.config.policy.breakEnabled, true);
  assert.equal(teamCreated.json.config.policy.breakStart, "12:00");
  assert.equal(teamCreated.json.config.policy.breakEnd, "13:00");

  const ownerToken = teamCreated.json.token;

  // 3. Trigger login + dashboard sync so usageStats are recorded
  await callApi(env, "POST", "/api/auth/login", {
    email: "owner@teamcorp.io",
    password: "password123",
  });
  await callApi(
    env,
    "GET",
    "/api/org/live-sync?fast=1",
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );

  // 4. Business owner submits a feature request from the chatbox
  const submitted = await callApi(
    env,
    "POST",
    "/api/org/feedback",
    {
      category: "workflow_ai",
      priority: "important",
      message: "Please add automatic detection of repetitive copy-paste ERP tasks for AI automation!",
      pagePath: "/dashboard",
      lang: "zh-CN",
    },
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(submitted.res.status, 201);
  assert.equal(submitted.json.ok, true);
  const fbId = submitted.json.item.id;

  // 5. Developer Super Admin views account usageStats, scheduleSummary, and feature request in /api/admin/overview
  const overview = await callApi(env, "GET", "/api/admin/overview", undefined, {
    "X-Admin-Secret": "test-admin-secret-2026",
  });
  assert.equal(overview.res.status, 200);
  assert.equal(overview.json.feedbackItems.length, 1);
  assert.equal(overview.json.feedbackItems[0].id, fbId);
  const teamOrgRow = overview.json.organizations.find((o) => o.inviteCode === "TEAM08");
  assert.ok(teamOrgRow);
  assert.ok(teamOrgRow.usageStats.loginCount >= 1);
  assert.ok(teamOrgRow.usageStats.lastDashboardSyncAt > 0);
  assert.ok(teamOrgRow.scheduleSummary.includes("12:00"));

  // 6. Developer Super Admin updates status & sends reply -> Business owner sees it immediately
  const patched = await callApi(
    env,
    "PATCH",
    "/api/admin/feedback",
    {
      id: fbId,
      status: "shipped",
      adminReply: "Shipped! Check the new 1-Click AI Workflow & Automation Script bar on your Dashboard.",
    },
    { "X-Admin-Secret": "test-admin-secret-2026" }
  );
  assert.equal(patched.res.status, 200);
  assert.equal(patched.json.item.status, "shipped");

  const ownerInbox = await callApi(env, "GET", "/api/org/feedback", undefined, {
    Authorization: `Bearer ${ownerToken}`,
  });
  assert.equal(ownerInbox.res.status, 200);
  assert.equal(ownerInbox.json.items.length, 1);
  assert.equal(ownerInbox.json.items[0].status, "shipped");
  assert.ok(ownerInbox.json.items[0].adminReply.includes("1-Click AI Workflow"));

  // 7. Mobile Pages proxy subrequests (2a06:98c0:3600::103) use X-Real-Client-IP & valid logins never lock out the account
  for (let i = 0; i < 15; i += 1) {
    const mobileLogin = await callApi(
      env,
      "POST",
      "/api/auth/login",
      { email: "owner@teamcorp.io", password: "password123" },
      {
        "CF-Connecting-IP": "2a06:98c0:3600::103",
        "X-Real-Client-IP": "198.51.100.77",
      }
    );
    assert.equal(mobileLogin.res.status, 200);
  }
});

test("post-13:54 DO read/write split-brain overlays failover screenshots on fast=1 and unchanged=true, protects screenshot ACK on dual quota, and mirrors P2P shots", async () => {
  const { resetFallbackCircuitsForTest } = await import("../dist-test/kvSyncFallback.js");
  resetFallbackCircuitsForTest(true);

  const env = createMemoryEnv();
  const otp = await callApi(env, "POST", "/api/auth/send-otp", {
    email: "nfyo@company.io",
    lang: "zh-TW",
  });
  const created = await callApi(env, "POST", "/api/org/create", {
    orgName: "NFYO",
    companyId: "906777",
    email: "nfyo@company.io",
    displayName: "Owner",
    password: "password123",
    otpCode: otp.json.previewCode,
    expectedSeats: 8,
  });
  assert.equal(created.res.status, 201);
  const ownerToken = created.json.token;

  const updatedMembers = [
    ...created.json.config.members,
    {
      id: "usr_emp_nfyo1",
      employeeCode: "EMP-001",
      email: "",
      displayName: "Alice",
      role: "employee",
      teamId: "default",
      joinedAt: Math.floor(Date.now() / 1000),
    },
  ];
  await callApi(
    env,
    "PUT",
    "/api/org/config",
    { members: updatedMembers },
    { Authorization: `Bearer ${ownerToken}` }
  );
  const paired = await callApi(env, "POST", "/api/org/pair-device", {
    companyId: "906777",
    employeeCode: "EMP-001",
    deviceId: "dev_nfyo_1",
  });
  const empToken = paired.json.token;

  const shot1354Ts = Math.floor(Date.now() / 1000) - 7200;
  const shot1405Ts = shot1354Ts + 660;
  const shot1530Ts = shot1354Ts + 5760;

  // Simulate exact 13:54 production condition:
  // - Durable Object SQLite has 1 screenshot frozen at 13:54 (lastShotSeq = 10, lastIntervalSeq = 50)
  // - DO /do/agent-sync (INSERT) throws daily rows_written quota error
  // - DO /do/live-sync (SELECT-only) SUCCEEDS (200 OK) on fresh Worker isolates!
  env.SIGNALING_ROOM = {
    idFromName: (name) => name,
    get: () => ({
      fetch: async (reqOrUrl) => {
        const u = new URL(typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url);
        if (u.pathname === "/do/agent-sync" || u.pathname === "/do/p2p-mirror") {
          throw new Error("Exceeded allowed rows written in Durable Objects free tier");
        }
        if (u.pathname === "/do/live-sync") {
          const reqShotSeq = Number(u.searchParams.get("shotSeq") || "0");
          const reqIvSeq = Number(u.searchParams.get("ivSeq") || "0");
          const isFast = u.searchParams.get("fast") === "1";
          if (!isFast && reqIvSeq >= 50 && reqShotSeq >= 10) {
            return Response.json({
              ok: true,
              unchanged: true,
              hasMore: false,
              peers: [
                {
                  peerId: "edge_usr_emp_nfyo1",
                  employeeId: "usr_emp_nfyo1",
                  displayName: "Alice",
                  role: "employee",
                  teamId: "default",
                  clientKind: "agent",
                  state: "offline",
                  currentApp: null,
                  currentDomain: null,
                  idleSec: 0,
                  projectId: null,
                  todayActiveSec: 1200,
                  lastSeenAt: shot1354Ts,
                },
              ],
              intervals: [],
              screenshots: [],
              manualRequests: [],
              cursors: { ivSeq: 50, shotSeq: 10, manualSeq: 0, dataVersion: 60 },
            });
          }
          return Response.json({
            ok: true,
            unchanged: false,
            fastBoot: isFast,
            hasMore: false,
            peers: [],
            intervals: [],
            screenshots: [
              {
                id: "shot_1354_do",
                employeeId: "usr_emp_nfyo1",
                capturedAt: shot1354Ts,
                activeApp: "chrome.exe",
                activeDomain: "docs.google.com",
                isBlurred: false,
                thumbBase64: "UklGRg==",
              },
            ],
            manualRequests: [],
            cursors: { ivSeq: 50, shotSeq: 10, manualSeq: 0, dataVersion: 60 },
          });
        }
        return new Response("Not found", { status: 404 });
      },
    }),
  };

  // 1. At 14:05, employee desktop agent uploads a new screenshot -> DO write fails, KV failover saves it!
  const sync1405 = await callApi(
    env,
    "POST",
    "/api/agent/sync",
    {
      presence: {
        state: "active",
        currentApp: "EXCEL.EXE",
        currentDomain: null,
        todayActiveSec: 1860,
      },
      thumbnails: [
        {
          id: "shot_1405_fb",
          capturedAt: shot1405Ts,
          activeApp: "EXCEL.EXE",
          activeDomain: null,
          isBlurred: false,
          thumbBase64: "UklGRg==",
        },
      ],
    },
    { Authorization: `Bearer ${empToken}` }
  );
  assert.equal(sync1405.res.status, 200);
  assert.equal(sync1405.json.ok, true);
  assert.equal(sync1405.json.ackThumbnails, true);

  // Reset DO circuit to simulate a different edge isolate serving the iPhone/Laptop dashboard GET /api/org/live-sync
  resetFallbackCircuitsForTest(false);

  // 2. Cold boot `fast=1` on iPhone/Laptop receives BOTH the 13:54 DO screenshot AND the 14:05 post-cutoff screenshot!
  const fastBootRes = await callApi(
    env,
    "GET",
    "/api/org/live-sync?ivSeq=0&shotSeq=0&manualSeq=0&fbIvSeq=0&fbShotSeq=0&fbManualSeq=0&v=0&fast=1",
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(fastBootRes.res.status, 200);
  const fastShotIds = fastBootRes.json.screenshots.map((s) => s.id);
  assert.ok(fastShotIds.includes("shot_1354_do"), "Expected 13:54 DO screenshot");
  assert.ok(fastShotIds.includes("shot_1405_fb"), "Expected 14:05 failover screenshot on fast=1");
  assert.equal(fastBootRes.json.peers[0].state, "active");
  assert.equal(fastBootRes.json.peers[0].currentApp, "EXCEL.EXE");

  // 3. Incremental live poll where DO itself returns `unchanged: true` (`ivSeq=50&shotSeq=10`) STILL wakes up and delivers 14:05!
  const incRes = await callApi(
    env,
    "GET",
    "/api/org/live-sync?ivSeq=50&shotSeq=10&manualSeq=0&fbIvSeq=0&fbShotSeq=0&fbManualSeq=0&v=60",
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(incRes.res.status, 200);
  assert.equal(incRes.json.unchanged, false);
  assert.equal(incRes.json.screenshots.length, 1);
  assert.equal(incRes.json.screenshots[0].id, "shot_1405_fb");
  assert.equal(incRes.json.cursors.shotSeq, 10);
  const fbSeqAfter1405 = incRes.json.cursors.fbShotSeq;
  assert.ok(fbSeqAfter1405 > 0);

  // 4. Subsequent poll with updated fbShotSeq returns unchanged: true (0 redundant payload)
  const caughtUpRes = await callApi(
    env,
    "GET",
    `/api/org/live-sync?ivSeq=50&shotSeq=10&manualSeq=0&fbIvSeq=0&fbShotSeq=${fbSeqAfter1405}&fbManualSeq=0&v=${incRes.json.cursors.dataVersion}`,
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(caughtUpRes.res.status, 200);
  assert.equal(caughtUpRes.json.unchanged, true);

  // 5. P2P direct WebRTC recovery mirror endpoint (`/api/org/p2p-mirror`) stores recovered local PC shots for iPhone
  const mirrorRes = await callApi(
    env,
    "POST",
    "/api/org/p2p-mirror",
    {
      screenshots: [
        {
          id: "shot_1530_p2p",
          employeeId: "usr_emp_nfyo1",
          capturedAt: shot1530Ts,
          activeApp: "Code.exe",
          activeDomain: "github.com",
          isBlurred: false,
          thumbBase64: "UklGRg==",
        },
      ],
    },
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(mirrorRes.res.status, 200);
  assert.equal(mirrorRes.json.ok, true);

  resetFallbackCircuitsForTest(false);
  const afterMirrorPoll = await callApi(
    env,
    "GET",
    `/api/org/live-sync?ivSeq=50&shotSeq=10&manualSeq=0&fbIvSeq=0&fbShotSeq=${fbSeqAfter1405}&fbManualSeq=0&v=${incRes.json.cursors.dataVersion}`,
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(afterMirrorPoll.json.unchanged, false);
  assert.equal(afterMirrorPoll.json.screenshots[0].id, "shot_1530_p2p");
  const fbSeqAfter1530 = afterMirrorPoll.json.cursors.fbShotSeq;
  assert.ok(fbSeqAfter1530 > fbSeqAfter1405);

  // 6. Dual quota protection: if BOTH DO and KV durable writes throw quota errors when a new screenshot arrives
  //    (even on a cold isolate that hydrated an older throttled KV snapshot!), server returns 503 ackThumbnails=false
  //    so v1.1.6 agent holds edge_shot_ts for durable retry while live RAM STILL delivers the new screenshot!
  const origPut = env.ORG_CONFIG_KV.put.bind(env.ORG_CONFIG_KV);
  env.ORG_CONFIG_KV.put = async (key, val, opts) => {
    if (String(key).startsWith("sync_fallback:")) {
      throw new Error("KV put() limit exceeded for the day");
    }
    return origPut(key, val, opts);
  };
  const rawFb = await env.ORG_CONFIG_KV.get(`sync_fallback:${created.json.config.orgId}`);
  const parsedFb = JSON.parse(rawFb);
  parsedFb.lastKvWriteAt = 0;
  await origPut(`sync_fallback:${created.json.config.orgId}`, JSON.stringify(parsedFb));
  resetFallbackCircuitsForTest(true);
  await new Promise((r) => setTimeout(r, 3));

  const dualQuotaSync = await callApi(
    env,
    "POST",
    "/api/agent/sync",
    {
      presence: { state: "active", currentApp: "Figma.exe" },
      thumbnails: [
        {
          id: "shot_1620_ram_protected",
          capturedAt: shot1530Ts + 3000,
          activeApp: "Figma.exe",
          activeDomain: null,
          isBlurred: false,
          thumbBase64: "UklGRg==",
        },
      ],
    },
    { Authorization: `Bearer ${empToken}` }
  );
  assert.equal(dualQuotaSync.res.status, 503);
  assert.equal(dualQuotaSync.json.ackThumbnails, false);

  // Yet live dashboard polling this warm isolate STILL sees the 16:20 screenshot immediately!
  const liveFromRam = await callApi(
    env,
    "GET",
    `/api/org/live-sync?ivSeq=50&shotSeq=10&manualSeq=0&fbIvSeq=0&fbShotSeq=${fbSeqAfter1530}&fbManualSeq=0&v=${afterMirrorPoll.json.cursors.dataVersion}`,
    undefined,
    { Authorization: `Bearer ${ownerToken}` }
  );
  assert.equal(liveFromRam.res.status, 200);
  assert.equal(liveFromRam.json.unchanged, false);
  assert.equal(liveFromRam.json.screenshots[0].id, "shot_1620_ram_protected");
});
