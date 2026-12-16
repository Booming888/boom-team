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

  // 1. Send OTP in preview mode
  const otp = await callApi(env, "POST", "/api/auth/send-otp", { email: "ceo@alpha.com", lang: "en" });
  assert.equal(otp.res.status, 200);
  assert.match(otp.json.previewCode, /^\d{4}$/);

  // 2. Create Org Alpha
  const created = await callApi(env, "POST", "/api/org/create", {
    orgName: "Alpha Corp",
    companyId: "ALPHA-01",
    email: "ceo@alpha.com",
    displayName: "CEO Alpha",
    password: "password123",
    otpCode: otp.json.previewCode,
  });
  assert.equal(created.res.status, 201);
  assert.equal(created.json.ok, true);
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
