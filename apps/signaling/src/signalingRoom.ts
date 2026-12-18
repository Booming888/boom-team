import { PeerPresence, SignalingMessageSchema } from "@pulselite/protocol";
import { verifyJwt, JwtClaims } from "./auth.js";
import type { Env } from "./env.js";

interface SocketSession {
  ws: WebSocket;
  peerId: string;
  claims: JwtClaims;
  clientKind: "agent" | "web";
  presence: PeerPresence;
}

interface CachedPresenceRow {
  employee_id: string;
  display_name: string;
  role: string;
  team_id: string;
  state: string;
  current_app: string | null;
  current_domain: string | null;
  current_title: string | null;
  current_url: string | null;
  idle_sec: number;
  agent_version: string | null;
  project_id: string | null;
  today_active_sec: number;
  last_seen_at: number;
  persisted_at: number;
}

interface AgentSyncBody {
  claims: JwtClaims;
  payload: {
    presence?: {
      state?: string;
      currentApp?: string | null;
      currentDomain?: string | null;
      currentTitle?: string | null;
      currentUrl?: string | null;
      idleSec?: number;
      agentVersion?: string | null;
      projectId?: string | null;
      todayActiveSec?: number;
    };
    intervals?: Array<
      | [number, number, string, string | null, string | null, number, string | null, string | null]
      | [number, number, string, string | null, string | null, number, string | null, string | null, string | null, string | null, number]
    >;
    thumbnails?: Array<{
      id: string;
      employeeId?: string;
      capturedAt: number;
      activeApp?: string | null;
      activeDomain?: string | null;
      isBlurred?: boolean;
      thumbBase64?: string | null;
    }>;
    manualRequests?: Array<{
      id: string;
      employeeId?: string;
      startAt: number;
      endAt: number;
      projectId?: string | null;
      reason: string;
      status: string;
      reviewedBy?: string | null;
      updatedAt: number;
    }>;
  };
}

const PRUNE_INTERVAL_SEC = 3600; // Prune expired retention rows at most once per hour
const PRESENCE_PERSIST_INTERVAL_SEC = 300; // Persist unchanged presence to SQLite at most once per 5 min (live updates served from RAM)
const ONLINE_WINDOW_SEC = 360; // 6-minute online threshold matching 60s active / 300s idle agent cadence
const LEGACY_FULL_SYNC_COOLDOWN_SEC = 600; // Prevent stale unrefreshed browser tabs from re-scanning since=0 every 10s
const RECENT_INTERVAL_CACHE_LIMIT = 8; // Deduplicate repeated agent pushes in RAM

export class SignalingRoom implements DurableObject {
  private sessions: Map<WebSocket, SocketSession> = new Map();
  private schemaReady = false;

  // In-memory state mirrors to avoid redundant SQLite reads/writes (saves >99% of DO rows_read & rows_written)
  private presenceCache: Map<string, CachedPresenceRow> = new Map();
  private cachedAdminPeersSnapshot: {
    atSec: number;
    peers: PeerPresence[];
    allowedIds: Set<string>;
  } | null = null;
  private recentIntervalHashes: Map<string, Map<number, string>> = new Map();
  private recentShotIds: Set<string> = new Set();
  private legacyFullSyncLastAt: Map<string, number> = new Map();
  private lastIntervalSeq = 0;
  private lastIntervalTs = 0;
  private lastShotSeq = 0;
  private lastShotTs = 0;
  private lastManualSeq = 0;
  private lastManualTs = 0;
  private lastPruneAt = 0;

  private get dataVersion(): number {
    return this.lastIntervalSeq + this.lastShotSeq + this.lastManualSeq;
  }

  constructor(
    private readonly _state: DurableObjectState,
    private readonly env: Env
  ) {}

  private ensureSchema(): void {
    if (this.schemaReady) return;
    const sql = this._state.storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS presence_cache (
        employee_id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        team_id TEXT NOT NULL,
        state TEXT NOT NULL,
        current_app TEXT,
        current_domain TEXT,
        current_title TEXT,
        current_url TEXT,
        idle_sec INTEGER NOT NULL DEFAULT 0,
        agent_version TEXT,
        project_id TEXT,
        today_active_sec INTEGER NOT NULL DEFAULT 0,
        last_seen_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS synced_intervals (
        employee_id TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        duration_sec INTEGER NOT NULL,
        state TEXT NOT NULL,
        process_name TEXT,
        domain TEXT,
        window_title TEXT,
        full_url TEXT,
        idle_sec INTEGER NOT NULL DEFAULT 0,
        productivity_score INTEGER NOT NULL DEFAULT 0,
        project_id TEXT,
        task_id TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (employee_id, started_at)
      );
      CREATE TABLE IF NOT EXISTS synced_screenshots (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        captured_at INTEGER NOT NULL,
        active_app TEXT,
        active_domain TEXT,
        is_blurred INTEGER NOT NULL DEFAULT 1,
        thumb_base64 TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS synced_manual (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        start_at INTEGER NOT NULL,
        end_at INTEGER NOT NULL,
        project_id TEXT,
        reason TEXT NOT NULL,
        status TEXT NOT NULL,
        reviewed_by TEXT,
        updated_at INTEGER NOT NULL,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );
    `);

    const migrations = [
      "ALTER TABLE presence_cache ADD COLUMN current_title TEXT",
      "ALTER TABLE presence_cache ADD COLUMN current_url TEXT",
      "ALTER TABLE presence_cache ADD COLUMN idle_sec INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE presence_cache ADD COLUMN agent_version TEXT",
      "ALTER TABLE synced_intervals ADD COLUMN window_title TEXT",
      "ALTER TABLE synced_intervals ADD COLUMN full_url TEXT",
      "ALTER TABLE synced_intervals ADD COLUMN idle_sec INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE synced_intervals ADD COLUMN sync_seq INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE synced_screenshots ADD COLUMN sync_seq INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE synced_manual ADD COLUMN sync_seq INTEGER NOT NULL DEFAULT 0",
    ];
    for (const m of migrations) {
      try {
        sql.exec(m);
      } catch {
        // Column already exists on upgraded schema
      }
    }

    // Critical covering indexes: eliminate all full-table scans on live-sync & retention deletes
    sql.exec(`
      CREATE INDEX IF NOT EXISTS idx_intervals_started_at ON synced_intervals(started_at);
      CREATE INDEX IF NOT EXISTS idx_intervals_sync_seq ON synced_intervals(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_shots_captured_at ON synced_screenshots(captured_at);
      CREATE INDEX IF NOT EXISTS idx_shots_sync_seq ON synced_screenshots(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_shots_emp_captured ON synced_screenshots(employee_id, captured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_manual_start_at ON synced_manual(start_at DESC);
      CREATE INDEX IF NOT EXISTS idx_manual_sync_seq ON synced_manual(sync_seq);
    `);

    // One-time backfill of positive monotonic sync_seq for legacy rows (index seek = 0 reads once done)
    if (sql.exec("SELECT 1 FROM synced_intervals WHERE sync_seq = 0 LIMIT 1").toArray().length > 0) {
      sql.exec("UPDATE synced_intervals SET sync_seq = rowid WHERE sync_seq = 0");
    }
    if (sql.exec("SELECT 1 FROM synced_screenshots WHERE sync_seq = 0 LIMIT 1").toArray().length > 0) {
      sql.exec("UPDATE synced_screenshots SET sync_seq = rowid WHERE sync_seq = 0");
    }
    if (sql.exec("SELECT 1 FROM synced_manual WHERE sync_seq = 0 LIMIT 1").toArray().length > 0) {
      sql.exec("UPDATE synced_manual SET sync_seq = rowid WHERE sync_seq = 0");
    }

    // Hydrate lightweight in-memory caches once per DO cold start
    this.presenceCache.clear();
    const presenceRows = sql.exec("SELECT * FROM presence_cache").toArray() as Array<{
      employee_id: string;
      display_name: string;
      role: string;
      team_id: string;
      state: string;
      current_app: string | null;
      current_domain: string | null;
      current_title: string | null;
      current_url: string | null;
      idle_sec: number | null;
      agent_version: string | null;
      project_id: string | null;
      today_active_sec: number;
      last_seen_at: number;
    }>;
    for (const p of presenceRows) {
      this.presenceCache.set(p.employee_id, {
        ...p,
        idle_sec: Number(p.idle_sec ?? 0),
        today_active_sec: Number(p.today_active_sec ?? 0),
        last_seen_at: Number(p.last_seen_at ?? 0),
        persisted_at: Number(p.last_seen_at ?? 0),
      });
    }

    // Separate single-column MAX() queries allow SQLite to use COVERING INDEX leaf seeks (1 row read each, never full SCAN!)
    const ivMaxSeq = sql
      .exec("SELECT COALESCE(MAX(sync_seq), 0) AS v FROM synced_intervals")
      .toArray() as Array<{ v: number }>;
    const ivMaxTs = sql
      .exec("SELECT COALESCE(MAX(started_at), 0) AS v FROM synced_intervals")
      .toArray() as Array<{ v: number }>;
    this.lastIntervalSeq = Number(ivMaxSeq[0]?.v ?? 0);
    this.lastIntervalTs = Number(ivMaxTs[0]?.v ?? 0);

    const shotMaxSeq = sql
      .exec("SELECT COALESCE(MAX(sync_seq), 0) AS v FROM synced_screenshots")
      .toArray() as Array<{ v: number }>;
    const shotMaxTs = sql
      .exec("SELECT COALESCE(MAX(captured_at), 0) AS v FROM synced_screenshots")
      .toArray() as Array<{ v: number }>;
    this.lastShotSeq = Number(shotMaxSeq[0]?.v ?? 0);
    this.lastShotTs = Number(shotMaxTs[0]?.v ?? 0);

    const manMaxSeq = sql
      .exec("SELECT COALESCE(MAX(sync_seq), 0) AS v FROM synced_manual")
      .toArray() as Array<{ v: number }>;
    const manMaxTs = sql
      .exec("SELECT COALESCE(MAX(start_at), 0) AS v FROM synced_manual")
      .toArray() as Array<{ v: number }>;
    this.lastManualSeq = Number(manMaxSeq[0]?.v ?? 0);
    this.lastManualTs = Number(manMaxTs[0]?.v ?? 0);

    this.schemaReady = true;
  }

  private buildPeersForViewer(
    viewerSub: string,
    viewerRole: string,
    viewerTeam: string,
    now: number
  ): { peers: PeerPresence[]; allowedIds: Set<string> } {
    const isAdminOrOwner = viewerRole === "owner" || viewerRole === "admin";
    if (
      isAdminOrOwner &&
      this.cachedAdminPeersSnapshot &&
      now - this.cachedAdminPeersSnapshot.atSec <= 2
    ) {
      return {
        peers: this.cachedAdminPeersSnapshot.peers,
        allowedIds: this.cachedAdminPeersSnapshot.allowedIds,
      };
    }

    const allowedIds = new Set<string>();
    const peers: PeerPresence[] = [];

    for (const p of this.presenceCache.values()) {
      const visible =
        isAdminOrOwner ||
        (viewerRole === "team_manager" ? p.team_id === viewerTeam : p.employee_id === viewerSub);
      if (!visible) continue;

      allowedIds.add(p.employee_id);
      const isOnline = now - p.last_seen_at <= ONLINE_WINDOW_SEC;
      peers.push({
        peerId: `edge_${p.employee_id}`,
        employeeId: p.employee_id,
        displayName: p.display_name,
        role: p.role as PeerPresence["role"],
        teamId: p.team_id,
        clientKind: "agent",
        state: isOnline ? (p.state as PeerPresence["state"]) : "offline",
        currentApp: isOnline ? p.current_app : null,
        currentDomain: isOnline ? p.current_domain : null,
        currentTitle: isOnline ? p.current_title : null,
        currentUrl: isOnline ? p.current_url : null,
        idleSec: isOnline ? p.idle_sec : 0,
        agentVersion: p.agent_version ?? null,
        projectId: p.project_id,
        todayActiveSec: p.today_active_sec,
        lastSeenAt: p.last_seen_at,
      });
    }

    if (isAdminOrOwner) {
      this.cachedAdminPeersSnapshot = { atSec: now, peers, allowedIds };
    }

    return { peers, allowedIds };
  }

  private isDuplicateInterval(employeeId: string, startedAt: number, sig: string): boolean {
    let empMap = this.recentIntervalHashes.get(employeeId);
    if (!empMap) {
      empMap = new Map();
      this.recentIntervalHashes.set(employeeId, empMap);
    }
    if (empMap.get(startedAt) === sig) return true;
    empMap.set(startedAt, sig);
    if (empMap.size > RECENT_INTERVAL_CACHE_LIMIT) {
      const oldestKey = empMap.keys().next().value;
      if (oldestKey !== undefined) empMap.delete(oldestKey);
    }
    return false;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/do/agent-sync" && req.method === "POST") {
      this.ensureSchema();
      const body = (await req.json()) as AgentSyncBody;
      const { claims, payload } = body;
      const now = Math.floor(Date.now() / 1000);
      const sql = this._state.storage.sql;

      const pres = payload.presence ?? {};
      const prevPres = this.presenceCache.get(claims.sub);
      const nextPres: CachedPresenceRow = {
        employee_id: claims.sub,
        display_name: claims.displayName,
        role: claims.role,
        team_id: claims.teamId,
        state: pres.state || "active",
        current_app: pres.currentApp ?? null,
        current_domain: pres.currentDomain ?? null,
        current_title: pres.currentTitle ?? null,
        current_url: pres.currentUrl ?? null,
        idle_sec: Number(pres.idleSec ?? 0),
        agent_version: pres.agentVersion ?? prevPres?.agent_version ?? null,
        project_id: pres.projectId ?? null,
        today_active_sec: Number(pres.todayActiveSec ?? 0),
        last_seen_at: now,
        persisted_at: prevPres?.persisted_at ?? 0,
      };

      // RAM presenceCache always updates immediately (live dashboard sees latest app/title/todayActiveSec at 0 SQL cost).
      // SQLite presence_cache only persists on first sight, state transition, or every 5 minutes to protect rows_written quota.
      const shouldPersistPresence =
        !prevPres ||
        prevPres.state !== nextPres.state ||
        now - prevPres.persisted_at >= PRESENCE_PERSIST_INTERVAL_SEC;

      if (shouldPersistPresence) {
        nextPres.persisted_at = now;
        sql.exec(
          `INSERT INTO presence_cache (
             employee_id, display_name, role, team_id, state, current_app, current_domain, current_title, current_url, idle_sec, agent_version, project_id, today_active_sec, last_seen_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(employee_id) DO UPDATE SET
             display_name = excluded.display_name,
             role = excluded.role,
             team_id = excluded.team_id,
             state = excluded.state,
             current_app = excluded.current_app,
             current_domain = excluded.current_domain,
             current_title = excluded.current_title,
             current_url = excluded.current_url,
             idle_sec = excluded.idle_sec,
             agent_version = COALESCE(excluded.agent_version, presence_cache.agent_version),
             project_id = excluded.project_id,
             today_active_sec = excluded.today_active_sec,
             last_seen_at = excluded.last_seen_at`,
          nextPres.employee_id,
          nextPres.display_name,
          nextPres.role,
          nextPres.team_id,
          nextPres.state,
          nextPres.current_app,
          nextPres.current_domain,
          nextPres.current_title,
          nextPres.current_url,
          nextPres.idle_sec,
          nextPres.agent_version,
          nextPres.project_id,
          nextPres.today_active_sec,
          nextPres.last_seen_at
        );
      }
      this.presenceCache.set(claims.sub, nextPres);
      this.cachedAdminPeersSnapshot = null;

      for (const iv of payload.intervals ?? []) {
        const startedAt = Number(iv[0]);
        const durationSec = Number(iv[1]);
        const idleSec = Number(iv[10] ?? 0);
        const sig = `${durationSec}|${iv[2]}|${iv[3] ?? ""}|${iv[4] ?? ""}|${iv[5]}|${iv[6] ?? ""}|${iv[7] ?? ""}|${iv[8] ?? ""}|${iv[9] ?? ""}|${idleSec}`;
        if (this.isDuplicateInterval(claims.sub, startedAt, sig)) {
          continue;
        }
        this.lastIntervalSeq += 1;
        if (startedAt > this.lastIntervalTs) this.lastIntervalTs = startedAt;

        sql.exec(
          `INSERT INTO synced_intervals (
             employee_id, started_at, duration_sec, state, process_name, domain, productivity_score, project_id, task_id, window_title, full_url, idle_sec, sync_seq
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(employee_id, started_at) DO UPDATE SET
             duration_sec = excluded.duration_sec,
             state = excluded.state,
             process_name = COALESCE(excluded.process_name, synced_intervals.process_name),
             domain = COALESCE(excluded.domain, synced_intervals.domain),
             productivity_score = excluded.productivity_score,
             project_id = COALESCE(excluded.project_id, synced_intervals.project_id),
             task_id = COALESCE(excluded.task_id, synced_intervals.task_id),
             window_title = COALESCE(excluded.window_title, synced_intervals.window_title),
             full_url = COALESCE(excluded.full_url, synced_intervals.full_url),
             idle_sec = excluded.idle_sec,
             sync_seq = excluded.sync_seq`,
          claims.sub,
          startedAt,
          durationSec,
          iv[2],
          iv[3],
          iv[4],
          iv[5],
          iv[6],
          iv[7],
          iv[8] ?? null,
          iv[9] ?? null,
          idleSec,
          this.lastIntervalSeq
        );
      }

      let insertedShots = 0;
      for (const sh of payload.thumbnails ?? []) {
        if (this.recentShotIds.has(sh.id)) continue;
        this.recentShotIds.add(sh.id);
        if (this.recentShotIds.size > 500) {
          const oldestShot = this.recentShotIds.values().next().value;
          if (oldestShot !== undefined) this.recentShotIds.delete(oldestShot);
        }
        this.lastShotSeq += 1;
        if (sh.capturedAt > this.lastShotTs) this.lastShotTs = sh.capturedAt;
        insertedShots += 1;

        sql.exec(
          `INSERT OR REPLACE INTO synced_screenshots (
             id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64, sync_seq
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          sh.id,
          claims.sub,
          sh.capturedAt,
          sh.activeApp ?? null,
          sh.activeDomain ?? null,
          sh.isBlurred === false ? 0 : 1,
          sh.thumbBase64 ?? null,
          this.lastShotSeq
        );
      }

      for (const mr of payload.manualRequests ?? []) {
        this.lastManualSeq += 1;
        if (mr.startAt > this.lastManualTs) this.lastManualTs = mr.startAt;
        sql.exec(
          `INSERT OR REPLACE INTO synced_manual (
             id, employee_id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at, sync_seq
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          mr.id,
          claims.sub,
          mr.startAt,
          mr.endAt,
          mr.projectId ?? null,
          mr.reason,
          mr.status,
          mr.reviewedBy ?? null,
          mr.updatedAt,
          this.lastManualSeq
        );
      }

      // Per-employee 200-thumbnail cap runs ONLY when new thumbnails actually arrived (indexed lookup)
      if (insertedShots > 0) {
        const nth = sql
          .exec(
            "SELECT captured_at FROM synced_screenshots WHERE employee_id = ? ORDER BY captured_at DESC LIMIT 1 OFFSET 200",
            claims.sub
          )
          .toArray() as Array<{ captured_at: number }>;
        if (nth.length > 0) {
          sql.exec(
            "DELETE FROM synced_screenshots WHERE employee_id = ? AND captured_at <= ?",
            claims.sub,
            nth[0].captured_at
          );
        }
      }

      // Time-based retention cleanup runs at most once per hour using indexed started_at/captured_at seeks
      if (now - this.lastPruneAt >= PRUNE_INTERVAL_SEC) {
        this.lastPruneAt = now;
        const cutoff = now - 35 * 86400;
        const shotCutoff = now - 7 * 86400;
        sql.exec("DELETE FROM synced_intervals WHERE started_at < ?", cutoff);
        sql.exec("DELETE FROM synced_screenshots WHERE captured_at < ?", shotCutoff);
      }

      if (this.sessions.size > 0) {
        this.broadcastPeerLists();
      }
      return Response.json({ ok: true, syncedAt: now, dataVersion: this.dataVersion });
    }

    if (url.pathname === "/do/p2p-mirror" && req.method === "POST") {
      this.ensureSchema();
      const body = (await req.json().catch(() => ({}))) as {
        screenshots?: Array<{
          id: string;
          employeeId: string;
          capturedAt: number;
          activeApp?: string | null;
          activeDomain?: string | null;
          isBlurred?: boolean;
          thumbBase64?: string | null;
        }>;
      };
      const sql = this._state.storage.sql;
      let inserted = 0;
      for (const sh of body.screenshots ?? []) {
        if (!sh?.id || !sh.employeeId || this.recentShotIds.has(sh.id)) continue;
        const existing = sql
          .exec("SELECT 1 FROM synced_screenshots WHERE id = ? LIMIT 1", sh.id)
          .toArray();
        if (existing.length > 0) {
          this.recentShotIds.add(sh.id);
          continue;
        }
        this.recentShotIds.add(sh.id);
        if (this.recentShotIds.size > 500) {
          const oldestShot = this.recentShotIds.values().next().value;
          if (oldestShot !== undefined) this.recentShotIds.delete(oldestShot);
        }
        this.lastShotSeq += 1;
        if (sh.capturedAt > this.lastShotTs) this.lastShotTs = sh.capturedAt;
        inserted += 1;
        sql.exec(
          `INSERT INTO synced_screenshots (
             id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64, sync_seq
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          sh.id,
          sh.employeeId,
          sh.capturedAt,
          sh.activeApp ?? null,
          sh.activeDomain ?? null,
          sh.isBlurred === false ? 0 : 1,
          sh.thumbBase64 ?? null,
          this.lastShotSeq
        );
      }
      return Response.json({ ok: true, inserted, dataVersion: this.dataVersion });
    }

    if (url.pathname === "/do/live-sync" && req.method === "GET") {
      this.ensureSchema();
      const viewerSub = url.searchParams.get("sub") || "";
      const viewerRole = url.searchParams.get("role") || "employee";
      const viewerTeam = url.searchParams.get("teamId") || "";
      const now = Math.floor(Date.now() / 1000);

      // Serve live presence directly from RAM (0 SQLite rows_read)
      const { peers, allowedIds } = this.buildPeersForViewer(
        viewerSub,
        viewerRole,
        viewerTeam,
        now
      );

      const hasSeqMode =
        url.searchParams.has("ivSeq") ||
        url.searchParams.has("shotSeq") ||
        url.searchParams.has("manualSeq");
      let nextIvSeq = Math.max(0, Number(url.searchParams.get("ivSeq") || "0") || 0);
      let nextShotSeq = Math.max(0, Number(url.searchParams.get("shotSeq") || "0") || 0);
      let nextManualSeq = Math.max(0, Number(url.searchParams.get("manualSeq") || "0") || 0);

      // Exact monotonic tuple fast-path (collision-free): nothing new since client's cursors -> 0 SQLite rows_read!
      if (
        hasSeqMode &&
        nextIvSeq >= this.lastIntervalSeq &&
        nextShotSeq >= this.lastShotSeq &&
        nextManualSeq >= this.lastManualSeq
      ) {
        return Response.json({
          ok: true,
          unchanged: true,
          hasMore: false,
          peers,
          intervals: [],
          screenshots: [],
          manualRequests: [],
          cursors: {
            ivSeq: this.lastIntervalSeq,
            shotSeq: this.lastShotSeq,
            manualSeq: this.lastManualSeq,
            dataVersion: this.dataVersion,
          },
        });
      }

      const sql = this._state.storage.sql;
      let hasMoreIntervals = false;
      let hasMoreShots = false;

      const intervals: Array<{
        employeeId: string;
        startedAt: number;
        durationSec: number;
        state: string;
        processName: string | null;
        domain: string | null;
        windowTitle: string | null;
        fullUrl: string | null;
        idleSec: number;
        productivityScore: number;
        projectId: string | null;
        taskId: string | null;
      }> = [];

      const screenshots: Array<{
        id: string;
        employeeId: string;
        capturedAt: number;
        activeApp: string | null;
        activeDomain: string | null;
        isBlurred: boolean;
        thumbBase64: string | undefined;
      }> = [];

      const manualRequests: Array<{
        id: string;
        employeeId: string;
        startAt: number;
        endAt: number;
        projectId: string | null;
        reason: string;
        status: string;
        reviewedBy: string | null;
        updatedAt: number;
      }> = [];

      // Mobile & Multi-Device Instant Fast-Boot Mode (`fast=1` on cold load):
      // Delivers newest 48h intervals + ONLY the latest 1 screenshot per employee (<120 KB instead of 2.8 MB)
      // so all KPIs, live activity, and employee card covers paint in <150 ms, while preserving 0-cursors for idle backfill.
      const isFastBoot =
        url.searchParams.get("fast") === "1" && nextIvSeq === 0 && nextShotSeq === 0;
      if (isFastBoot) {
        const recentCutoff = now - 2 * 86400;
        const recentIntervals = sql
          .exec(
            "SELECT employee_id, started_at, duration_sec, state, process_name, domain, window_title, full_url, idle_sec, productivity_score, project_id, task_id FROM synced_intervals WHERE started_at >= ? ORDER BY started_at DESC LIMIT 600",
            recentCutoff
          )
          .toArray() as Array<{
          employee_id: string;
          started_at: number;
          duration_sec: number;
          state: string;
          process_name: string | null;
          domain: string | null;
          window_title: string | null;
          full_url: string | null;
          idle_sec: number | null;
          productivity_score: number;
          project_id: string | null;
          task_id: string | null;
        }>;
        for (const r of recentIntervals) {
          if (allowedIds.has(r.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
            intervals.push({
              employeeId: r.employee_id,
              startedAt: r.started_at,
              durationSec: r.duration_sec,
              state: r.state,
              processName: r.process_name,
              domain: r.domain,
              windowTitle: r.window_title,
              fullUrl: r.full_url,
              idleSec: Number(r.idle_sec ?? 0),
              productivityScore: r.productivity_score,
              projectId: r.project_id,
              taskId: r.task_id,
            });
          }
        }

        // Deliver newest 36 captures from the last 24h immediately (so today's afternoon timeline appears in 1 hop),
        // plus 1 latest cover thumbnail for any visible employee whose last capture was >24h ago.
        const representedEmps = new Set<string>();
        const shotDayCutoff = now - 86400;
        const recentDayShots = sql
          .exec(
            "SELECT id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64 FROM synced_screenshots WHERE captured_at >= ? ORDER BY captured_at DESC LIMIT 36",
            shotDayCutoff
          )
          .toArray() as Array<{
          id: string;
          employee_id: string;
          captured_at: number;
          active_app: string | null;
          active_domain: string | null;
          is_blurred: number;
          thumb_base64: string | null;
        }>;
        for (const s of recentDayShots) {
          if (allowedIds.has(s.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
            representedEmps.add(s.employee_id);
            screenshots.push({
              id: s.id,
              employeeId: s.employee_id,
              capturedAt: s.captured_at,
              activeApp: s.active_app,
              activeDomain: s.active_domain,
              isBlurred: s.is_blurred !== 0,
              thumbBase64: s.thumb_base64 ?? undefined,
            });
          }
        }

        const candidateEmpIds = new Set<string>(allowedIds);
        for (const iv of intervals) candidateEmpIds.add(iv.employeeId);
        for (const empId of candidateEmpIds) {
          if (representedEmps.has(empId)) continue;
          if (!(allowedIds.has(empId) || viewerRole === "owner" || viewerRole === "admin")) {
            continue;
          }
          const latestRow = sql
            .exec(
              "SELECT id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64 FROM synced_screenshots WHERE employee_id = ? ORDER BY captured_at DESC LIMIT 1",
              empId
            )
            .toArray() as Array<{
            id: string;
            employee_id: string;
            captured_at: number;
            active_app: string | null;
            active_domain: string | null;
            is_blurred: number;
            thumb_base64: string | null;
          }>;
          const s = latestRow[0];
          if (s) {
            screenshots.push({
              id: s.id,
              employeeId: s.employee_id,
              capturedAt: s.captured_at,
              activeApp: s.active_app,
              activeDomain: s.active_domain,
              isBlurred: s.is_blurred !== 0,
              thumbBase64: s.thumb_base64 ?? undefined,
            });
          }
        }

        const recentManual = sql
          .exec(
            "SELECT id, employee_id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at FROM synced_manual ORDER BY start_at DESC LIMIT 50"
          )
          .toArray() as Array<{
          id: string;
          employee_id: string;
          start_at: number;
          end_at: number;
          project_id: string | null;
          reason: string;
          status: string;
          reviewed_by: string | null;
          updated_at: number;
        }>;
        for (const m of recentManual) {
          if (allowedIds.has(m.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
            manualRequests.push({
              id: m.id,
              employeeId: m.employee_id,
              startAt: m.start_at,
              endAt: m.end_at,
              projectId: m.project_id,
              reason: m.reason,
              status: m.status,
              reviewedBy: m.reviewed_by,
              updatedAt: m.updated_at,
            });
          }
        }

        return Response.json({
          ok: true,
          unchanged: false,
          fastBoot: true,
          hasMore: this.lastIntervalSeq > 0 || this.lastShotSeq > 0,
          peers,
          intervals,
          screenshots,
          manualRequests,
          cursors: {
            ivSeq: 0,
            shotSeq: 0,
            manualSeq: this.lastManualSeq,
            dataVersion: this.dataVersion,
          },
        });
      }

      if (hasSeqMode) {
        // Monotonic sequence delta sync: never misses out-of-order employee backlogs & never re-reads old rows
        if (nextIvSeq < this.lastIntervalSeq) {
          const rawIntervals = sql
            .exec(
              "SELECT employee_id, started_at, duration_sec, state, process_name, domain, window_title, full_url, idle_sec, productivity_score, project_id, task_id, sync_seq FROM synced_intervals WHERE sync_seq > ? ORDER BY sync_seq ASC LIMIT 1001",
              nextIvSeq
            )
            .toArray() as Array<{
            employee_id: string;
            started_at: number;
            duration_sec: number;
            state: string;
            process_name: string | null;
            domain: string | null;
            window_title: string | null;
            full_url: string | null;
            idle_sec: number | null;
            productivity_score: number;
            project_id: string | null;
            task_id: string | null;
            sync_seq: number;
          }>;
          hasMoreIntervals = rawIntervals.length > 1000;
          const sliced = hasMoreIntervals ? rawIntervals.slice(0, 1000) : rawIntervals;
          for (const r of sliced) {
            if (r.sync_seq > nextIvSeq) nextIvSeq = r.sync_seq;
            if (allowedIds.has(r.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
              intervals.push({
                employeeId: r.employee_id,
                startedAt: r.started_at,
                durationSec: r.duration_sec,
                state: r.state,
                processName: r.process_name,
                domain: r.domain,
                windowTitle: r.window_title,
                fullUrl: r.full_url,
                idleSec: Number(r.idle_sec ?? 0),
                productivityScore: r.productivity_score,
                projectId: r.project_id,
                taskId: r.task_id,
              });
            }
          }
          if (!hasMoreIntervals) nextIvSeq = Math.max(nextIvSeq, this.lastIntervalSeq);
        }

        if (nextShotSeq < this.lastShotSeq) {
          const rawShots = sql
            .exec(
              "SELECT id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64, sync_seq FROM synced_screenshots WHERE sync_seq > ? ORDER BY sync_seq ASC LIMIT 46",
              nextShotSeq
            )
            .toArray() as Array<{
            id: string;
            employee_id: string;
            captured_at: number;
            active_app: string | null;
            active_domain: string | null;
            is_blurred: number;
            thumb_base64: string | null;
            sync_seq: number;
          }>;
          hasMoreShots = rawShots.length > 45;
          const sliced = hasMoreShots ? rawShots.slice(0, 45) : rawShots;
          for (const s of sliced) {
            if (s.sync_seq > nextShotSeq) nextShotSeq = s.sync_seq;
            if (allowedIds.has(s.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
              screenshots.push({
                id: s.id,
                employeeId: s.employee_id,
                capturedAt: s.captured_at,
                activeApp: s.active_app,
                activeDomain: s.active_domain,
                isBlurred: s.is_blurred !== 0,
                thumbBase64: s.thumb_base64 ?? undefined,
              });
            }
          }
          if (!hasMoreShots) nextShotSeq = Math.max(nextShotSeq, this.lastShotSeq);
        }

        if (nextManualSeq < this.lastManualSeq) {
          const rawManual = sql
            .exec(
              "SELECT id, employee_id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at, sync_seq FROM synced_manual WHERE sync_seq > ? ORDER BY sync_seq ASC LIMIT 100",
              nextManualSeq
            )
            .toArray() as Array<{
            id: string;
            employee_id: string;
            start_at: number;
            end_at: number;
            project_id: string | null;
            reason: string;
            status: string;
            reviewed_by: string | null;
            updated_at: number;
            sync_seq: number;
          }>;
          for (const m of rawManual) {
            if (m.sync_seq > nextManualSeq) nextManualSeq = m.sync_seq;
            if (allowedIds.has(m.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
              manualRequests.push({
                id: m.id,
                employeeId: m.employee_id,
                startAt: m.start_at,
                endAt: m.end_at,
                projectId: m.project_id,
                reason: m.reason,
                status: m.status,
                reviewedBy: m.reviewed_by,
                updatedAt: m.updated_at,
              });
            }
          }
          nextManualSeq = Math.max(nextManualSeq, this.lastManualSeq);
        }
      } else {
        // Legacy timestamp cursor mode (backward-compatible for older cached tabs, now index-accelerated & protected)
        const since = Math.max(0, Number(url.searchParams.get("since") || "0") || 0);
        const sinceShot = Math.max(0, Number(url.searchParams.get("sinceShot") || "0") || 0);

        // Guard against stale unrefreshed browser tabs hammering since=0 every 10s
        if (since === 0 && sinceShot === 0) {
          const lastFull = this.legacyFullSyncLastAt.get(viewerSub) ?? 0;
          if (now - lastFull < LEGACY_FULL_SYNC_COOLDOWN_SEC) {
            return Response.json({
              ok: true,
              unchanged: true,
              hasMore: false,
              peers,
              intervals: [],
              screenshots: [],
              manualRequests: [],
              cursors: {
                ivSeq: this.lastIntervalSeq,
                shotSeq: this.lastShotSeq,
                manualSeq: this.lastManualSeq,
                dataVersion: this.dataVersion,
              },
            });
          }
          this.legacyFullSyncLastAt.set(viewerSub, now);
        }

        if (this.lastIntervalTs > since) {
          const rawIntervals = sql
            .exec(
              "SELECT employee_id, started_at, duration_sec, state, process_name, domain, window_title, full_url, idle_sec, productivity_score, project_id, task_id FROM synced_intervals WHERE started_at > ? ORDER BY started_at ASC LIMIT 501",
              since
            )
            .toArray() as Array<{
            employee_id: string;
            started_at: number;
            duration_sec: number;
            state: string;
            process_name: string | null;
            domain: string | null;
            window_title: string | null;
            full_url: string | null;
            idle_sec: number | null;
            productivity_score: number;
            project_id: string | null;
            task_id: string | null;
          }>;
          hasMoreIntervals = rawIntervals.length > 500;
          const sliced = hasMoreIntervals ? rawIntervals.slice(0, 500) : rawIntervals;
          for (const r of sliced) {
            if (allowedIds.has(r.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
              intervals.push({
                employeeId: r.employee_id,
                startedAt: r.started_at,
                durationSec: r.duration_sec,
                state: r.state,
                processName: r.process_name,
                domain: r.domain,
                windowTitle: r.window_title,
                fullUrl: r.full_url,
                idleSec: Number(r.idle_sec ?? 0),
                productivityScore: r.productivity_score,
                projectId: r.project_id,
                taskId: r.task_id,
              });
            }
          }
        }

        if (this.lastShotTs > sinceShot) {
          const rawShots = sql
            .exec(
              "SELECT id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64 FROM synced_screenshots WHERE captured_at > ? ORDER BY captured_at ASC LIMIT 81",
              sinceShot
            )
            .toArray() as Array<{
            id: string;
            employee_id: string;
            captured_at: number;
            active_app: string | null;
            active_domain: string | null;
            is_blurred: number;
            thumb_base64: string | null;
          }>;
          hasMoreShots = rawShots.length > 80;
          const sliced = hasMoreShots ? rawShots.slice(0, 80) : rawShots;
          for (const s of sliced) {
            if (allowedIds.has(s.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
              screenshots.push({
                id: s.id,
                employeeId: s.employee_id,
                capturedAt: s.captured_at,
                activeApp: s.active_app,
                activeDomain: s.active_domain,
                isBlurred: s.is_blurred !== 0,
                thumbBase64: s.thumb_base64 ?? undefined,
              });
            }
          }
        }

        if (this.lastManualSeq > 0 && (since === 0 || this.lastManualTs > since)) {
          const rawManual = sql
            .exec("SELECT * FROM synced_manual ORDER BY start_at DESC LIMIT 100")
            .toArray() as Array<{
            id: string;
            employee_id: string;
            start_at: number;
            end_at: number;
            project_id: string | null;
            reason: string;
            status: string;
            reviewed_by: string | null;
            updated_at: number;
          }>;
          for (const m of rawManual) {
            if (allowedIds.has(m.employee_id) || viewerRole === "owner" || viewerRole === "admin") {
              manualRequests.push({
                id: m.id,
                employeeId: m.employee_id,
                startAt: m.start_at,
                endAt: m.end_at,
                projectId: m.project_id,
                reason: m.reason,
                status: m.status,
                reviewedBy: m.reviewed_by,
                updatedAt: m.updated_at,
              });
            }
          }
        }
      }

      const hasMore = hasMoreIntervals || hasMoreShots;
      return Response.json({
        ok: true,
        unchanged: false,
        hasMore,
        peers,
        intervals,
        screenshots,
        manualRequests,
        cursors: {
          ivSeq: nextIvSeq,
          shotSeq: nextShotSeq,
          manualSeq: nextManualSeq,
          dataVersion: hasMore ? 0 : this.dataVersion,
        },
      });
    }

    if (req.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Use Cloudflare Hibernatable WebSocket API so idle sockets consume 0ms of DO duration quota!
    const hibernatableState = this._state as DurableObjectState & {
      acceptWebSocket?: (ws: WebSocket) => void;
    };
    if (typeof hibernatableState.acceptWebSocket === "function") {
      hibernatableState.acceptWebSocket(server);
    } else {
      server.accept();
      server.addEventListener("message", (event) => {
        void this.onMessage(server, event.data);
      });
      server.addEventListener("close", () => {
        this.onClose(server);
      });
      server.addEventListener("error", () => {
        this.onClose(server);
      });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.rehydrateSocketIfNeeded(ws);
    await this.onMessage(ws, message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.onClose(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.onClose(ws);
  }

  private rehydrateSocketIfNeeded(ws: WebSocket): void {
    if (this.sessions.has(ws)) return;
    const sockWithAtt = ws as WebSocket & { deserializeAttachment?: () => SocketSession["presence"] & { claims?: JwtClaims; clientKind?: "agent" | "web" } | null };
    if (typeof sockWithAtt.deserializeAttachment === "function") {
      const att = sockWithAtt.deserializeAttachment();
      if (att && att.claims && att.clientKind) {
        const { claims, clientKind, ...presence } = att;
        this.sessions.set(ws, {
          ws,
          peerId: presence.peerId,
          claims,
          clientKind,
          presence,
        });
      }
    }
  }

  private async onMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return;
    }

    const parsed = SignalingMessageSchema.safeParse(parsedJson);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.type === "AUTH_HELLO") {
      const claims = await verifyJwt(msg.token, this.env);
      if (!claims) {
        ws.close(4001, "Invalid JWT");
        return;
      }

      const peerId = `${msg.clientKind}_${claims.sub}_${crypto.randomUUID().slice(0, 8)}`;
      const now = Math.floor(Date.now() / 1000);
      const session: SocketSession = {
        ws,
        peerId,
        claims,
        clientKind: msg.clientKind,
        presence: {
          peerId,
          employeeId: claims.sub,
          displayName: claims.displayName,
          role: claims.role,
          teamId: claims.teamId,
          clientKind: msg.clientKind,
          state: msg.clientKind === "agent" ? "active" : "offline",
          currentApp: msg.currentApp ?? null,
          currentDomain: msg.currentDomain ?? null,
          projectId: null,
          todayActiveSec: 0,
          lastSeenAt: now,
        },
      };
      this.sessions.set(ws, session);
      const sockWithAtt = ws as WebSocket & { serializeAttachment?: (v: unknown) => void };
      if (typeof sockWithAtt.serializeAttachment === "function") {
        sockWithAtt.serializeAttachment({
          ...session.presence,
          claims: session.claims,
          clientKind: session.clientKind,
        });
      }
      this.broadcastPeerLists();
      return;
    }

    const sender = this.sessions.get(ws);
    if (!sender) {
      ws.close(4002, "Send AUTH_HELLO first");
      return;
    }

    if (msg.type === "PRESENCE_PING") {
      sender.presence = {
        ...sender.presence,
        state: msg.state,
        currentApp: msg.currentApp,
        currentDomain: msg.currentDomain,
        projectId: msg.projectId,
        todayActiveSec: msg.todayActiveSec,
        lastSeenAt: Math.floor(Date.now() / 1000),
      };
      this.broadcastPeerLists();
      return;
    }

    if (msg.type === "RTC_SIGNAL") {
      const target = Array.from(this.sessions.values()).find(
        (s) => s.peerId === msg.targetPeerId && this.canCommunicate(sender, s)
      );
      if (!target) return;
      try {
        target.ws.send(
          JSON.stringify({
            type: "RTC_SIGNAL",
            fromPeerId: sender.peerId,
            targetPeerId: target.peerId,
            signalType: msg.signalType,
            payload: msg.payload,
          })
        );
      } catch {
        this.onClose(target.ws);
      }
    }
  }

  private onClose(ws: WebSocket): void {
    if (this.sessions.delete(ws)) {
      this.broadcastPeerLists();
    }
  }

  private canCommunicate(a: SocketSession, b: SocketSession): boolean {
    if (a.claims.orgId !== b.claims.orgId) return false;
    if (a.claims.role === "owner" || a.claims.role === "admin") return true;
    if (b.claims.role === "owner" || b.claims.role === "admin") return true;
    if (a.claims.role === "team_manager" && b.claims.teamId === a.claims.teamId) return true;
    if (b.claims.role === "team_manager" && a.claims.teamId === b.claims.teamId) return true;
    return a.claims.sub === b.claims.sub;
  }

  private visiblePeersFor(viewer: SocketSession): PeerPresence[] {
    const now = Math.floor(Date.now() / 1000);
    const merged = new Map<string, PeerPresence>();
    const { peers: cachedPeers } = this.buildPeersForViewer(
      viewer.claims.sub,
      viewer.claims.role,
      viewer.claims.teamId,
      now
    );
    for (const p of cachedPeers) {
      merged.set(p.employeeId, p);
    }

    for (const s of this.sessions.values()) {
      if (s.clientKind !== "agent") continue;
      const allowed =
        viewer.claims.role === "owner" ||
        viewer.claims.role === "admin" ||
        (viewer.claims.role === "team_manager"
          ? s.presence.teamId === viewer.claims.teamId
          : s.presence.employeeId === viewer.claims.sub);
      if (allowed) {
        merged.set(s.presence.employeeId, s.presence);
      }
    }
    return Array.from(merged.values());
  }

  private broadcastPeerLists(): void {
    for (const session of this.sessions.values()) {
      if (session.clientKind !== "web") continue;
      const peers = this.visiblePeersFor(session);
      try {
        session.ws.send(JSON.stringify({ type: "PEER_LIST", peers }));
      } catch {
        this.onClose(session.ws);
      }
    }
  }
}
