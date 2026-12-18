import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { SignalingRoom } from "../dist-test/signalingRoom.js";

function createSqliteRoom() {
  const sqlite = new DatabaseSync(":memory:");
  const executedQueries = [];

  const sqlAdapter = {
    exec(query, ...bindings) {
      const trimmed = query.trim();
      executedQueries.push({ query: trimmed, bindings });
      if (bindings.length === 0 && /^(CREATE|ALTER)\b/i.test(trimmed)) {
        sqlite.exec(trimmed);
        return { toArray: () => [] };
      }
      const stmt = sqlite.prepare(trimmed);
      if (/^SELECT\b/i.test(trimmed)) {
        const rows = stmt.all(...bindings);
        return { toArray: () => rows };
      }
      stmt.run(...bindings);
      return { toArray: () => [] };
    },
  };

  const state = { storage: { sql: sqlAdapter } };
  const room = new SignalingRoom(state, { JWT_SECRET: "test-jwt-secret-key-minimum-32-chars!!" });
  return { room, sqlite, executedQueries };
}

async function postAgentSync(room, claims, payload) {
  const res = await room.fetch(
    new Request("https://do/do/agent-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claims, payload }),
    })
  );
  return res.json();
}

async function getLiveSync(room, params) {
  const qs = new URLSearchParams(params);
  const res = await room.fetch(new Request(`https://do/do/live-sync?${qs.toString()}`));
  return res.json();
}

test("SignalingRoom creates indexes, avoids full scans, deduplicates repeated intervals, and serves unchanged polls with 0 SQL queries", async () => {
  const { room, sqlite, executedQueries } = createSqliteRoom();
  const now = Math.floor(Date.now() / 1000);

  const empA = { sub: "emp_a", orgId: "org_1", email: "a@co.com", displayName: "Alice", role: "employee", teamId: "sales", iat: now, exp: now + 3600 };
  const empB = { sub: "emp_b", orgId: "org_1", email: "b@co.com", displayName: "Bob", role: "employee", teamId: "sales", iat: now, exp: now + 3600 };

  // 1. Employee A pushes 18:00 interval + screenshot
  await postAgentSync(room, empA, {
    presence: { state: "active", currentApp: "Code.exe", todayActiveSec: 3600 },
    intervals: [[now - 60, 60, "active", "Code.exe", "github.com", 1, null, null, "main.ts", null, 0]],
    thumbnails: [{ id: "shot_a_1", capturedAt: now - 60, activeApp: "Code.exe", activeDomain: "github.com", isBlurred: false, thumbBase64: "AAA" }],
  });

  // Verify SQLite uses indexes (no SCAN synced_intervals / SCAN synced_screenshots)
  const planIv = sqlite
    .prepare("EXPLAIN QUERY PLAN SELECT * FROM synced_intervals WHERE sync_seq > 0 ORDER BY sync_seq ASC LIMIT 501")
    .all()
    .map((r) => r.detail)
    .join(" | ");
  assert.match(planIv, /USING INDEX idx_intervals_sync_seq/i);

  const planPrune = sqlite
    .prepare("EXPLAIN QUERY PLAN DELETE FROM synced_intervals WHERE started_at < 100")
    .all()
    .map((r) => r.detail)
    .join(" | ");
  assert.match(planPrune, /USING INDEX idx_intervals_started_at/i);

  const planShotCap = sqlite
    .prepare("EXPLAIN QUERY PLAN SELECT captured_at FROM synced_screenshots WHERE employee_id = 'emp_a' ORDER BY captured_at DESC LIMIT 1 OFFSET 200")
    .all()
    .map((r) => r.detail)
    .join(" | ");
  assert.match(planShotCap, /USING.*INDEX idx_shots_emp_captured/i);

  // 2. Manager performs initial monotonic live-sync
  const firstPull = await getLiveSync(room, {
    ivSeq: "0",
    shotSeq: "0",
    manualSeq: "0",
    v: "0",
    sub: "owner_1",
    role: "owner",
    teamId: "default",
  });
  assert.equal(firstPull.ok, true);
  assert.equal(firstPull.unchanged, false);
  assert.equal(firstPull.intervals.length, 1);
  assert.equal(firstPull.screenshots.length, 1);
  assert.equal(firstPull.peers.length, 1);
  const { ivSeq, shotSeq, manualSeq, dataVersion } = firstPull.cursors;
  assert.ok(ivSeq >= 1 && shotSeq >= 1 && dataVersion >= 2);

  // 3. Repeated unchanged manager poll MUST execute 0 SQLite queries (0 rows_read!)
  const qCountBeforeIdlePoll = executedQueries.length;
  const idlePull = await getLiveSync(room, {
    ivSeq: String(ivSeq),
    shotSeq: String(shotSeq),
    manualSeq: String(manualSeq),
    v: String(dataVersion),
    sub: "owner_1",
    role: "owner",
    teamId: "default",
  });
  assert.equal(idlePull.ok, true);
  assert.equal(idlePull.unchanged, true);
  assert.equal(idlePull.peers.length, 1);
  assert.equal(executedQueries.length, qCountBeforeIdlePoll, "Unchanged live-sync poll must run 0 SQL queries");

  // 4. Duplicate 15s agent heartbeat (same presence + same interval + same thumbnail) MUST execute 0 SQLite queries!
  const qCountBeforeDupSync = executedQueries.length;
  await postAgentSync(room, empA, {
    presence: { state: "active", currentApp: "Code.exe", todayActiveSec: 3600 },
    intervals: [[now - 60, 60, "active", "Code.exe", "github.com", 1, null, null, "main.ts", null, 0]],
    thumbnails: [{ id: "shot_a_1", capturedAt: now - 60, activeApp: "Code.exe", activeDomain: "github.com", isBlurred: false, thumbBase64: "AAA" }],
  });
  assert.equal(executedQueries.length, qCountBeforeDupSync, "Duplicate agent sync within 60s must run 0 SQL queries");

  // 5. Out-of-order Employee B wakes up later and uploads older 15:00 interval + screenshot
  // Monotonic sync_seq ensures manager catches 100% of Employee B's older data WITHOUT re-reading Employee A!
  await postAgentSync(room, empB, {
    presence: { state: "active", currentApp: "EXCEL.EXE", todayActiveSec: 1800 },
    intervals: [[now - 10800, 60, "active", "EXCEL.EXE", null, 1, null, null, "Q4.xlsx", null, 0]],
    thumbnails: [{ id: "shot_b_old", capturedAt: now - 10800, activeApp: "EXCEL.EXE", activeDomain: null, isBlurred: false, thumbBase64: "BBB" }],
  });

  const deltaPull = await getLiveSync(room, {
    ivSeq: String(ivSeq),
    shotSeq: String(shotSeq),
    manualSeq: String(manualSeq),
    v: String(dataVersion),
    sub: "owner_1",
    role: "owner",
    teamId: "default",
  });
  assert.equal(deltaPull.unchanged, false);
  assert.equal(deltaPull.intervals.length, 1);
  assert.equal(deltaPull.intervals[0].employeeId, "emp_b");
  assert.equal(deltaPull.screenshots.length, 1);
  assert.equal(deltaPull.screenshots[0].id, "shot_b_old");
  assert.equal(deltaPull.peers.length, 2);

  // 6. Verify cold-start single-column MAX() queries use COVERING INDEX (zero full table scan)
  const planMaxSeq = sqlite
    .prepare("EXPLAIN QUERY PLAN SELECT COALESCE(MAX(sync_seq), 0) AS v FROM synced_intervals")
    .all()
    .map((r) => r.detail)
    .join(" | ");
  assert.match(planMaxSeq, /USING COVERING INDEX idx_intervals_sync_seq/i);

  const planMaxTs = sqlite
    .prepare("EXPLAIN QUERY PLAN SELECT COALESCE(MAX(started_at), 0) AS v FROM synced_intervals")
    .all()
    .map((r) => r.detail)
    .join(" | ");
  assert.match(planMaxTs, /USING COVERING INDEX idx_intervals_started_at/i);

  // 7. Ticking todayActiveSec + changing window title MUST execute 0 SQLite writes while immediately updating RAM peers
  const qCountBeforeTick = executedQueries.length;
  await postAgentSync(room, empA, {
    presence: {
      state: "active",
      currentApp: "Code.exe",
      currentTitle: "signalingRoom.ts — VS Code",
      todayActiveSec: 3660,
    },
    intervals: [],
    thumbnails: [],
  });
  assert.equal(
    executedQueries.length,
    qCountBeforeTick,
    "Ticking todayActiveSec/title within 5 min must run 0 SQLite writes"
  );
  const ramPeerCheck = await getLiveSync(room, {
    ivSeq: String(deltaPull.cursors.ivSeq),
    shotSeq: String(deltaPull.cursors.shotSeq),
    manualSeq: String(deltaPull.cursors.manualSeq),
    sub: "owner_1",
    role: "owner",
    teamId: "default",
  });
  assert.equal(ramPeerCheck.unchanged, true);
  const alicePeer = ramPeerCheck.peers.find((p) => p.employeeId === "emp_a");
  assert.equal(alicePeer.todayActiveSec, 3660);
  assert.equal(alicePeer.currentTitle, "signalingRoom.ts — VS Code");

  // 8. Exact cursor tuple check prevents lossy dataVersion sum collision
  // DO currently has lastIntervalSeq=2, lastShotSeq=2 (sum=4). Passing ivSeq=4, shotSeq=0, v=4 MUST still return shots!
  const collisionCheck = await getLiveSync(room, {
    ivSeq: "4",
    shotSeq: "0",
    manualSeq: "0",
    v: String(deltaPull.cursors.dataVersion),
    sub: "owner_1",
    role: "owner",
    teamId: "default",
  });
  assert.equal(collisionCheck.unchanged, false);
  assert.equal(collisionCheck.screenshots.length, 2);

  // 9. Stale legacy browser sending since=0&sinceShot=0 repeatedly is cooled down to 0 SQLite queries
  const firstLegacy = await getLiveSync(room, {
    since: "0",
    sinceShot: "0",
    sub: "legacy_owner",
    role: "owner",
    teamId: "default",
  });
  assert.equal(firstLegacy.intervals.length, 2);
  const qCountBeforeSecondLegacy = executedQueries.length;
  const secondLegacy = await getLiveSync(room, {
    since: "0",
    sinceShot: "0",
    sub: "legacy_owner",
    role: "owner",
    teamId: "default",
  });
  assert.equal(secondLegacy.unchanged, true);
  assert.equal(secondLegacy.peers.length, 2);
  assert.equal(
    executedQueries.length,
    qCountBeforeSecondLegacy,
    "Repeated legacy since=0 poll within cooldown must execute 0 SQL queries"
  );

  // 10. Mobile/new-device fast=1 instant boot returns newest intervals + ONLY latest 1 screenshot per employee while keeping 0-cursors for backfill
  await postAgentSync(room, empA, {
    presence: { state: "active", currentApp: "Code.exe", todayActiveSec: 3900 },
    intervals: [[now - 20, 60, "active", "Code.exe", "github.com", 1, null, null, "fast.ts", null, 0]],
    thumbnails: [
      { id: "shot_a_newer", capturedAt: now - 20, activeApp: "Code.exe", activeDomain: "github.com", isBlurred: false, thumbBase64: "AAA_NEW" },
    ],
  });
  const fastPull = await getLiveSync(room, {
    ivSeq: "0",
    shotSeq: "0",
    manualSeq: "0",
    fast: "1",
    sub: "mobile_owner",
    role: "owner",
    teamId: "default",
  });
  assert.equal(fastPull.ok, true);
  assert.equal(fastPull.fastBoot, true);
  assert.equal(fastPull.hasMore, true);
  assert.equal(fastPull.cursors.ivSeq, 0);
  assert.equal(fastPull.cursors.shotSeq, 0);
  // emp_a has 2 recent 24h screenshots ("shot_a_newer", "shot_a_1") and emp_b has 1 older cover ("shot_b_old") -> fastBoot delivers today's newest 24h timeline + cover per employee (3 total, newest first!)
  assert.equal(fastPull.screenshots.length, 3);
  const empAShot = fastPull.screenshots.find((s) => s.employeeId === "emp_a");
  assert.equal(empAShot?.id, "shot_a_newer");

  // 11. Singleton SignalingRoom catches SQLite rows_written quota errors without crashing, serves new screenshots
  //     from singleton RAM to both laptop & phone (recentShots=1 and incremental), and auto-flushes to SQLite when quota reopens
  const origExec = room._state.storage.sql.exec.bind(room._state.storage.sql);
  let blockWrites = true;
  room._state.storage.sql.exec = (query, ...bindings) => {
    if (blockWrites && /^\s*(INSERT|UPDATE|DELETE)\b/i.test(query)) {
      throw new Error("Exceeded allowed rows written in Durable Objects free tier");
    }
    return origExec(query, ...bindings);
  };

  const preQuotaCursor = deltaPull.cursors.shotSeq + 1; // after shot_a_newer
  const quotaSyncResp = await room.fetch(
    new Request("https://do/do/agent-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        claims: empA,
        payload: {
          presence: { state: "active", currentApp: "EXCEL.EXE", todayActiveSec: 4200 },
          thumbnails: [
            {
              id: "shot_a_singleton_ram",
              capturedAt: now - 5,
              activeApp: "EXCEL.EXE",
              activeDomain: null,
              isBlurred: false,
              thumbBase64: "RAM_B64",
            },
          ],
        },
      }),
    })
  );
  assert.equal(quotaSyncResp.status, 200);
  const quotaSyncJson = await quotaSyncResp.json();
  assert.equal(quotaSyncJson.ok, true);
  assert.equal(quotaSyncJson.sqlPersisted, false);

  // Phone/Laptop priority 36h sweep (`recentShots=1`) immediately sees `shot_a_singleton_ram` + SQLite screenshots!
  const sweepPull = await getLiveSync(room, {
    recentShots: "1",
    ivSeq: "0",
    shotSeq: "0",
    sub: "mobile_owner",
    role: "owner",
    teamId: "default",
  });
  assert.equal(sweepPull.ok, true);
  assert.equal(sweepPull.recentShotsSweep, true);
  assert.ok(sweepPull.screenshots.some((s) => s.id === "shot_a_singleton_ram"));

  // Incremental live poll ALSO receives `shot_a_singleton_ram` from singleton RAM!
  const incRamPull = await getLiveSync(room, {
    ivSeq: String(deltaPull.cursors.ivSeq + 1),
    shotSeq: String(preQuotaCursor),
    manualSeq: String(deltaPull.cursors.manualSeq),
    sub: "laptop_owner",
    role: "owner",
    teamId: "default",
  });
  assert.equal(incRamPull.unchanged, false);
  assert.ok(incRamPull.screenshots.some((s) => s.id === "shot_a_singleton_ram"));

  // Reopen SQLite writes & expire pause timer -> next sync automatically flushes `shot_a_singleton_ram` to SQLite disk!
  blockWrites = false;
  room.sqlWritePausedUntilMs = 0;
  const flushResp = await postAgentSync(room, empA, {
    presence: { state: "active", currentApp: "EXCEL.EXE", todayActiveSec: 4260 },
  });
  assert.equal(flushResp.sqlPersisted, true);
  const persistedInSql = origExec(
    "SELECT id FROM synced_screenshots WHERE id = 'shot_a_singleton_ram'"
  ).toArray();
  assert.equal(persistedInSql.length, 1);
});
