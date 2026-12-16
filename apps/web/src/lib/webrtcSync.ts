import {
  ActivityInterval,
  DataChannelMessageSchema,
  fromIntervalTuple,
  ManualTimeRequest,
  PeerPresence,
  ScreenshotMeta,
  SignalingMessageSchema,
} from "@pulselite/protocol";
import { commitDeltaSync, db } from "./db";
import { saveFullScreenshotToOpfs } from "./opfs";

type Listeners = {
  onPeers?: (peers: PeerPresence[]) => void;
  onSyncStatus?: (status: "disconnected" | "connecting" | "connected") => void;
  onDataCommitted?: () => void;
};

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

export class WebRTCSyncManager {
  private ws: WebSocket | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private channels = new Map<string, RTCDataChannel>();
  private chunkBuffers = new Map<
    string,
    { total: number; parts: string[]; resolve: (b64: string) => void }
  >();
  private listeners: Listeners = {};
  private edgePollTimer: ReturnType<typeof setInterval> | null = null;
  private activeHttpConnected = false;

  setListeners(listeners: Listeners): void {
    this.listeners = listeners;
  }

  connect(signalingBaseUrl: string, orgId: string, token: string): void {
    this.disconnect();
    if (!signalingBaseUrl || !orgId || !token) return;

    const cleanBase = signalingBaseUrl.replace(/\/$/, "");
    this.listeners.onSyncStatus?.("connecting");

    // Start reliable HTTPS edge relay polling immediately (works through corporate NAT & without VPN)
    void this.pullEdgeSync(cleanBase, token);
    this.edgePollTimer = setInterval(() => {
      void this.pullEdgeSync(cleanBase, token);
    }, 10_000);

    try {
      const wsUrl = `${cleanBase.replace(/^http/, "ws")}/ws?orgId=${encodeURIComponent(orgId)}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.listeners.onSyncStatus?.("connected");
        ws.send(
          JSON.stringify({
            type: "AUTH_HELLO",
            token,
            clientKind: "web",
          })
        );
      };

      ws.onclose = () => {
        if (!this.activeHttpConnected) {
          this.listeners.onSyncStatus?.("disconnected");
        }
      };

      ws.onerror = () => {
        if (!this.activeHttpConnected) {
          this.listeners.onSyncStatus?.("disconnected");
        }
      };

      ws.onmessage = (evt) => {
        void this.handleWsMessage(String(evt.data));
      };
    } catch {
      // Edge HTTP polling continues smoothly even if WebSocket constructor is blocked
    }
  }

  private async pullEdgeSync(baseUrl: string, token: string): Promise<void> {
    try {
      let loops = 0;
      let committedAny = false;
      let hasMore = true;

      const [wms, memberCount] = await Promise.all([
        db.watermarks.toArray(),
        db.members.count(),
      ]);
      const ivTimestamps = wms.map((w) => w.lastSyncedIntervalAt).filter((n) => n > 0);
      const shotTimestamps = wms.map((w) => w.lastSyncedScreenshotAt).filter((n) => n > 0);
      let cursorSince =
        wms.length >= Math.max(1, memberCount) && ivTimestamps.length === wms.length && ivTimestamps.length > 0
          ? Math.max(0, Math.min(...ivTimestamps) - 180)
          : 0;
      let cursorShotTs =
        wms.length >= Math.max(1, memberCount) && shotTimestamps.length === wms.length && shotTimestamps.length > 0
          ? Math.max(0, Math.min(...shotTimestamps) - 60)
          : 0;

      while (hasMore && loops < 25) {
        loops += 1;
        hasMore = false;

        const res = await fetch(
          `${baseUrl}/api/org/live-sync?since=${cursorSince}&sinceShot=${cursorShotTs}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) break;
        const json = (await res.json()) as {
          ok?: boolean;
          hasMore?: boolean;
          peers?: PeerPresence[];
          intervals?: ActivityInterval[];
          screenshots?: ScreenshotMeta[];
          manualRequests?: ManualTimeRequest[];
        };
        if (!json.ok) break;

        this.activeHttpConnected = true;
        this.listeners.onSyncStatus?.("connected");
        if (json.peers) {
          this.listeners.onPeers?.(json.peers);
        }

        const byEmp = new Map<
          string,
          { ivs: ActivityInterval[]; shots: ScreenshotMeta[]; reqs: ManualTimeRequest[] }
        >();
        const ensure = (id: string) => {
          let bucket = byEmp.get(id);
          if (!bucket) {
            bucket = { ivs: [], shots: [], reqs: [] };
            byEmp.set(id, bucket);
          }
          return bucket;
        };

        for (const iv of json.intervals ?? []) {
          ensure(iv.employeeId).ivs.push(iv);
          if (iv.startedAt > cursorSince) cursorSince = iv.startedAt;
        }
        for (const s of json.screenshots ?? []) {
          ensure(s.employeeId).shots.push(s);
          if (s.capturedAt > cursorShotTs) cursorShotTs = s.capturedAt;
        }
        for (const m of json.manualRequests ?? []) ensure(m.employeeId).reqs.push(m);

        for (const [empId, b] of byEmp.entries()) {
          if (b.ivs.length || b.shots.length || b.reqs.length) {
            await commitDeltaSync(empId, b.ivs, b.shots, b.reqs, "edge");
            committedAny = true;
          }
        }
        hasMore = Boolean(json.hasMore);
      }

      if (committedAny) {
        this.listeners.onDataCommitted?.();
      }
    } catch {
      // Transient network hiccup; retry on next poll interval
    }
  }

  disconnect(): void {
    if (this.edgePollTimer) {
      clearInterval(this.edgePollTimer);
      this.edgePollTimer = null;
    }
    this.activeHttpConnected = false;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    for (const ch of this.channels.values()) {
      ch.close();
    }
    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.channels.clear();
    this.peers.clear();
    this.listeners.onSyncStatus?.("disconnected");
  }

  private async handleWsMessage(raw: string): Promise<void> {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = SignalingMessageSchema.safeParse(json);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.type === "PEER_LIST") {
      this.listeners.onPeers?.(msg.peers);
      for (const peer of msg.peers) {
        if (!this.peers.has(peer.peerId)) {
          void this.initiatePeerConnection(peer);
        }
      }
      return;
    }

    if (msg.type === "RTC_SIGNAL" && msg.fromPeerId) {
      const pc = this.peers.get(msg.fromPeerId);
      if (!pc) return;
      if (msg.signalType === "answer") {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit));
      } else if (msg.signalType === "ice") {
        await pc.addIceCandidate(new RTCIceCandidate(msg.payload as RTCIceCandidateInit));
      }
    }
  }

  private async initiatePeerConnection(peer: PeerPresence): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pc = new RTCPeerConnection(ICE_CONFIG);
    this.peers.set(peer.peerId, pc);

    const dc = pc.createDataChannel("pulselite-sync", { ordered: true });
    this.channels.set(peer.peerId, dc);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: "RTC_SIGNAL",
            targetPeerId: peer.peerId,
            signalType: "ice",
            payload: ev.candidate.toJSON(),
          })
        );
      }
    };

    dc.onopen = () => {
      void this.requestDeltas(dc, peer.employeeId);
    };

    dc.onmessage = (ev) => {
      void this.handleDataChannelMessage(dc, String(ev.data));
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.ws.send(
      JSON.stringify({
        type: "RTC_SIGNAL",
        targetPeerId: peer.peerId,
        signalType: "offer",
        payload: offer,
      })
    );
  }

  private async requestDeltas(dc: RTCDataChannel, employeeId: string): Promise<void> {
    const watermark = await db.watermarks.get(employeeId);
    dc.send(
      JSON.stringify({
        reqId: crypto.randomUUID(),
        action: "SYNC_DELTAS_REQ",
        sinceTimestamp: watermark?.lastSyncedIntervalAt ?? 0,
        includeThumbnails: true,
      })
    );
  }

  private async handleDataChannelMessage(dc: RTCDataChannel, raw: string): Promise<void> {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = DataChannelMessageSchema.safeParse(json);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.action === "SYNC_DELTAS_RES") {
      const intervals = msg.intervals.map((t) => fromIntervalTuple(msg.employeeId, t));
      const { maxIntervalAt } = await commitDeltaSync(
        msg.employeeId,
        intervals,
        msg.thumbnails,
        msg.manualRequests,
        "webrtc"
      );
      this.listeners.onDataCommitted?.();

      // Two-Phase ACK: only notify agent after atomic IndexedDB commit succeeds
      dc.send(
        JSON.stringify({
          reqId: msg.reqId,
          action: "SYNC_ACK",
          committedThroughTimestamp: maxIntervalAt,
        })
      );

      if (msg.hasMore) {
        await this.requestDeltas(dc, msg.employeeId);
      }
      return;
    }

    if (msg.action === "FETCH_FULL_SCREENSHOT_RES") {
      const entry = this.chunkBuffers.get(msg.screenshotId);
      if (!entry) return;
      entry.parts[msg.chunkIndex] = msg.data;
      if (entry.parts.filter((p) => p !== undefined).length === entry.total) {
        const joined = entry.parts.join("");
        this.chunkBuffers.delete(msg.screenshotId);
        await saveFullScreenshotToOpfs(msg.screenshotId, joined);
        entry.resolve(`data:image/webp;base64,${joined}`);
      }
    }
  }

  requestFullScreenshot(peerId: string, screenshotId: string): Promise<string | null> {
    const dc = this.channels.get(peerId);
    if (!dc || dc.readyState !== "open") return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.chunkBuffers.delete(screenshotId);
        resolve(null);
      }, 15_000);
      this.chunkBuffers.set(screenshotId, {
        total: 1,
        parts: [],
        resolve: (dataUrl) => {
          clearTimeout(timer);
          resolve(dataUrl);
        },
      });
      dc.send(
        JSON.stringify({
          reqId: crypto.randomUUID(),
          action: "FETCH_FULL_SCREENSHOT_REQ",
          screenshotId,
        })
      );
    });
  }

  async broadcastOrgConfig(): Promise<void> {
    const [session, projects, tasks, appRules, decisions] = await Promise.all([
      db.sessions.get("active"),
      db.projects.toArray(),
      db.tasks.toArray(),
      db.appRules.toArray(),
      db.manualRequests.where("status").anyOf(["approved", "rejected"]).toArray(),
    ]);
    if (!session) return;

    const payload = JSON.stringify({
      reqId: crypto.randomUUID(),
      action: "PUSH_ORG_CONFIG",
      policy: session.policy,
      projects,
      tasks,
      appRules,
      manualDecisions: decisions.map((d) => ({
        id: d.id,
        status: d.status as "approved" | "rejected",
        reviewedBy: d.reviewedBy ?? session.currentUser.displayName,
      })),
    });

    for (const dc of this.channels.values()) {
      if (dc.readyState === "open") {
        dc.send(payload);
      }
    }
  }
}

export const webrtcSync = new WebRTCSyncManager();
