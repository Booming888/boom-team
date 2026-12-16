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

export class SignalingRoom implements DurableObject {
  private sessions: Map<WebSocket, SocketSession> = new Map();
  private schemaReady = false;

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
        PRIMARY KEY (employee_id, started_at)
      );
      CREATE TABLE IF NOT EXISTS synced_screenshots (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        captured_at INTEGER NOT NULL,
        active_app TEXT,
        active_domain TEXT,
        is_blurred INTEGER NOT NULL DEFAULT 1,
        thumb_base64 TEXT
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
        updated_at INTEGER NOT NULL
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
    ];
    for (const m of migrations) {
      try {
        sql.exec(m);
      } catch {
        // Column already exists on upgraded schema
      }
    }
    this.schemaReady = true;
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
        claims.sub,
        claims.displayName,
        claims.role,
        claims.teamId,
        pres.state || "active",
        pres.currentApp ?? null,
        pres.currentDomain ?? null,
        pres.currentTitle ?? null,
        pres.currentUrl ?? null,
        Number(pres.idleSec ?? 0),
        pres.agentVersion ?? null,
        pres.projectId ?? null,
        Number(pres.todayActiveSec ?? 0),
        now
      );

      for (const iv of payload.intervals ?? []) {
        sql.exec(
          `INSERT INTO synced_intervals (
             employee_id, started_at, duration_sec, state, process_name, domain, productivity_score, project_id, task_id, window_title, full_url, idle_sec
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
             idle_sec = excluded.idle_sec`,
          claims.sub,
          iv[0],
          iv[1],
          iv[2],
          iv[3],
          iv[4],
          iv[5],
          iv[6],
          iv[7],
          iv[8] ?? null,
          iv[9] ?? null,
          Number(iv[10] ?? 0)
        );
      }

      for (const sh of payload.thumbnails ?? []) {
        sql.exec(
          `INSERT OR REPLACE INTO synced_screenshots (
             id, employee_id, captured_at, active_app, active_domain, is_blurred, thumb_base64
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          sh.id,
          claims.sub,
          sh.capturedAt,
          sh.activeApp ?? null,
          sh.activeDomain ?? null,
          sh.isBlurred === false ? 0 : 1,
          sh.thumbBase64 ?? null
        );
      }

      for (const mr of payload.manualRequests ?? []) {
        sql.exec(
          `INSERT OR REPLACE INTO synced_manual (
             id, employee_id, start_at, end_at, project_id, reason, status, reviewed_by, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          mr.id,
          claims.sub,
          mr.startAt,
          mr.endAt,
          mr.projectId ?? null,
          mr.reason,
          mr.status,
          mr.reviewedBy ?? null,
          mr.updatedAt
        );
      }

      // Keep 35-day intervals cache; keep DO screenshot buffer to 7 days & <=200 thumbnails/employee
      const cutoff = now - 35 * 86400;
      const shotCutoff = now - 7 * 86400;
      sql.exec("DELETE FROM synced_intervals WHERE started_at < ?", cutoff);
      sql.exec("DELETE FROM synced_screenshots WHERE captured_at < ?", shotCutoff);
      sql.exec(
        `DELETE FROM synced_screenshots
         WHERE employee_id = ? AND id NOT IN (
           SELECT id FROM synced_screenshots WHERE employee_id = ? ORDER BY captured_at DESC LIMIT 200
         )`,
        claims.sub,
        claims.sub
      );

      this.broadcastPeerLists();
      return Response.json({ ok: true, syncedAt: now });
    }

    if (url.pathname === "/do/live-sync" && req.method === "GET") {
      this.ensureSchema();
      const since = Number(url.searchParams.get("since") || "0");
      const sinceShot = Number(url.searchParams.get("sinceShot") || "0");
      const viewerSub = url.searchParams.get("sub") || "";
      const viewerRole = url.searchParams.get("role") || "employee";
      const viewerTeam = url.searchParams.get("teamId") || "";
      const sql = this._state.storage.sql;
      const now = Math.floor(Date.now() / 1000);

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

      const scopedPresence = presenceRows.filter((p) => {
        if (viewerRole === "owner" || viewerRole === "admin") return true;
        if (viewerRole === "team_manager") return p.team_id === viewerTeam;
        return p.employee_id === viewerSub;
      });

      const allowedIds = new Set(scopedPresence.map((p) => p.employee_id));
      const peers: PeerPresence[] = scopedPresence.map((p) => ({
        peerId: `edge_${p.employee_id}`,
        employeeId: p.employee_id,
        displayName: p.display_name,
        role: p.role as PeerPresence["role"],
        teamId: p.team_id,
        clientKind: "agent",
        state:
          now - p.last_seen_at <= 90
            ? (p.state as PeerPresence["state"])
            : "offline",
        currentApp: now - p.last_seen_at <= 90 ? p.current_app : null,
        currentDomain: now - p.last_seen_at <= 90 ? p.current_domain : null,
        currentTitle: now - p.last_seen_at <= 90 ? p.current_title : null,
        currentUrl: now - p.last_seen_at <= 90 ? p.current_url : null,
        idleSec: now - p.last_seen_at <= 90 ? Number(p.idle_sec ?? 0) : 0,
        agentVersion: p.agent_version ?? null,
        projectId: p.project_id,
        todayActiveSec: p.today_active_sec,
        lastSeenAt: p.last_seen_at,
      }));

      const rawIntervals = sql
        .exec(
          "SELECT employee_id, started_at, duration_sec, state, process_name, domain, window_title, full_url, idle_sec, productivity_score, project_id, task_id FROM synced_intervals WHERE started_at > ? ORDER BY started_at ASC LIMIT 2001",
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

      const hasMore = rawIntervals.length > 2000;
      const slicedIntervals = hasMore ? rawIntervals.slice(0, 2000) : rawIntervals;

      const intervals = slicedIntervals
        .filter((r) => allowedIds.has(r.employee_id) || viewerRole === "owner" || viewerRole === "admin")
        .map((r) => ({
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
        }));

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

      const hasMoreShots = rawShots.length > 80;
      const slicedShots = hasMoreShots ? rawShots.slice(0, 80) : rawShots;

      const screenshots = slicedShots
        .filter((s) => allowedIds.has(s.employee_id) || viewerRole === "owner" || viewerRole === "admin")
        .map((s) => ({
          id: s.id,
          employeeId: s.employee_id,
          capturedAt: s.captured_at,
          activeApp: s.active_app,
          activeDomain: s.active_domain,
          isBlurred: s.is_blurred !== 0,
          thumbBase64: s.thumb_base64 ?? undefined,
        }));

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

      const manualRequests = rawManual
        .filter((m) => allowedIds.has(m.employee_id) || viewerRole === "owner" || viewerRole === "admin")
        .map((m) => ({
          id: m.id,
          employeeId: m.employee_id,
          startAt: m.start_at,
          endAt: m.end_at,
          projectId: m.project_id,
          reason: m.reason,
          status: m.status,
          reviewedBy: m.reviewed_by,
          updatedAt: m.updated_at,
        }));

      return Response.json({
        ok: true,
        hasMore: hasMore || hasMoreShots,
        peers,
        intervals,
        screenshots,
        manualRequests,
      });
    }

    if (req.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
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

    return new Response(null, { status: 101, webSocket: client });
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
    const allAgents = Array.from(this.sessions.values())
      .filter((s) => s.clientKind === "agent")
      .map((s) => s.presence);

    if (viewer.claims.role === "owner" || viewer.claims.role === "admin") {
      return allAgents;
    }
    if (viewer.claims.role === "team_manager") {
      return allAgents.filter((p) => p.teamId === viewer.claims.teamId);
    }
    return allAgents.filter((p) => p.employeeId === viewer.claims.sub);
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
