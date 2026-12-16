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

export class SignalingRoom implements DurableObject {
  private sessions: Map<WebSocket, SocketSession> = new Map();

  constructor(
    private readonly _state: DurableObjectState,
    private readonly env: Env
  ) {}

  async fetch(req: Request): Promise<Response> {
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
