import {
  ActivityInterval,
  DataChannelMessageSchema,
  fromIntervalTuple,
  ManualTimeRequest,
  PeerPresence,
  ScreenshotMeta,
  SignalingMessageSchema,
} from "@pulselite/protocol";
import { commitBatchDeltaSync, commitDeltaSync, db, EmployeeDeltaBatch } from "./db";
import { saveFullScreenshotToOpfs } from "./opfs";
import { smartEdgeFetch } from "./orgApi";

type Listeners = {
  onPeers?: (peers: PeerPresence[]) => void;
  onSyncStatus?: (status: "disconnected" | "connecting" | "connected") => void;
  onDataCommitted?: () => void;
};

export interface OrgConfigBroadcastResult {
  sent: number;
  applied: number;
  failed: number;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

const EDGE_POLL_INTERVAL_MS = 15_000;
const VISIBILITY_DEBOUNCE_MS = 4_000;
const MAX_BACKOFF_MS = 180_000;

interface EdgeSyncCursor {
  ivSeq: number;
  shotSeq: number;
  manualSeq: number;
  dataVersion: number;
}

function edgeCursorStorageKey(orgId: string): string {
  return `boomteam_edge_cursor_v1:${orgId}`;
}

function loadEdgeCursor(orgId: string): EdgeSyncCursor {
  if (typeof localStorage === "undefined") {
    return { ivSeq: 0, shotSeq: 0, manualSeq: 0, dataVersion: 0 };
  }
  try {
    const raw = localStorage.getItem(edgeCursorStorageKey(orgId));
    if (!raw) return { ivSeq: 0, shotSeq: 0, manualSeq: 0, dataVersion: 0 };
    const parsed = JSON.parse(raw) as Partial<EdgeSyncCursor>;
    return {
      ivSeq: Number.isFinite(parsed.ivSeq) && (parsed.ivSeq ?? 0) > 0 ? Math.floor(parsed.ivSeq!) : 0,
      shotSeq: Number.isFinite(parsed.shotSeq) && (parsed.shotSeq ?? 0) > 0 ? Math.floor(parsed.shotSeq!) : 0,
      manualSeq: Number.isFinite(parsed.manualSeq) && (parsed.manualSeq ?? 0) > 0 ? Math.floor(parsed.manualSeq!) : 0,
      dataVersion: Number.isFinite(parsed.dataVersion) && (parsed.dataVersion ?? 0) > 0 ? Math.floor(parsed.dataVersion!) : 0,
    };
  } catch {
    return { ivSeq: 0, shotSeq: 0, manualSeq: 0, dataVersion: 0 };
  }
}

function saveEdgeCursor(orgId: string, cursor: EdgeSyncCursor): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(edgeCursorStorageKey(orgId), JSON.stringify(cursor));
  } catch {
    // Ignore storage quota errors
  }
}

export class WebRTCSyncManager {
  private ws: WebSocket | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private channels = new Map<string, RTCDataChannel>();
  private chunkBuffers = new Map<
    string,
    { total: number; parts: string[]; resolve: (b64: string) => void }
  >();
  private orgConfigAcks = new Map<
    string,
    { resolve: (ok: boolean) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private listeners: Listeners = {};
  private edgePollTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityListener: (() => void) | null = null;
  private activeHttpConnected = false;
  private edgeSyncInFlight = false;
  private currentOrgId = "";
  private currentBaseUrl = "";
  private currentToken = "";
  private lastPollFinishedAt = 0;
  private backoffMs = 0;
  private nextAllowedPollAt = 0;

  setListeners(listeners: Listeners): void {
    this.listeners = listeners;
  }

  connect(signalingBaseUrl: string, orgId: string, token: string): void {
    this.disconnect();
    if (!signalingBaseUrl || !orgId || !token) return;

    const cleanBase = signalingBaseUrl.replace(/\/$/, "");
    this.currentOrgId = orgId;
    this.currentBaseUrl = cleanBase;
    this.currentToken = token;
    this.backoffMs = 0;
    this.nextAllowedPollAt = 0;
    this.listeners.onSyncStatus?.("connecting");

    // Start reliable HTTPS monotonic-cursor polling immediately (paused when tab is hidden; lets DO hibernate cleanly)
    void this.pullEdgeSync(cleanBase, orgId, token, true);
    this.edgePollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (Date.now() < this.nextAllowedPollAt) return;
      void this.pullEdgeSync(cleanBase, orgId, token, false);
    }, EDGE_POLL_INTERVAL_MS);

    if (typeof document !== "undefined") {
      this.visibilityListener = () => {
        if (document.hidden) return;
        const now = Date.now();
        if (now < this.nextAllowedPollAt) return;
        if (now - this.lastPollFinishedAt < VISIBILITY_DEBOUNCE_MS) return;
        void this.pullEdgeSync(cleanBase, orgId, token, false);
      };
      document.addEventListener("visibilitychange", this.visibilityListener);
    }
  }

  async syncNow(): Promise<void> {
    if (!this.currentBaseUrl || !this.currentOrgId || !this.currentToken) return;
    this.nextAllowedPollAt = 0;
    await this.pullEdgeSync(this.currentBaseUrl, this.currentOrgId, this.currentToken, true);
  }

  private async pullEdgeSync(
    baseUrl: string,
    orgId: string,
    token: string,
    allowWhenHidden: boolean
  ): Promise<void> {
    if (this.edgeSyncInFlight) return;
    if (!allowWhenHidden && typeof document !== "undefined" && document.hidden) return;
    this.edgeSyncInFlight = true;

    try {
      let loops = 0;
      let committedAny = false;
      let notifiedFirstBatch = false;
      let hasMore = true;

      let cursor = loadEdgeCursor(orgId);
      // Self-heal if IndexedDB was cleared while localStorage still held a non-zero cursor
      if (cursor.ivSeq > 0) {
        const localCount = await db.intervals.count();
        if (localCount === 0) {
          cursor = { ivSeq: 0, shotSeq: 0, manualSeq: 0, dataVersion: 0 };
        }
      }

      const useFastBootFirst = cursor.ivSeq === 0 && cursor.shotSeq === 0;

      while (hasMore && loops < 25) {
        loops += 1;
        hasMore = false;

        const qs = new URLSearchParams({
          ivSeq: String(cursor.ivSeq),
          shotSeq: String(cursor.shotSeq),
          manualSeq: String(cursor.manualSeq),
          v: String(cursor.dataVersion),
        });
        if (useFastBootFirst && loops === 1) {
          qs.set("fast", "1");
        }
        const { res } = await smartEdgeFetch(
          `/api/org/live-sync?${qs.toString()}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
          baseUrl
        );
        if (res.status === 429 || res.status >= 500) {
          this.backoffMs = Math.min(
            MAX_BACKOFF_MS,
            this.backoffMs > 0 ? this.backoffMs * 2 : EDGE_POLL_INTERVAL_MS * 2
          );
          this.nextAllowedPollAt = Date.now() + this.backoffMs;
          break;
        }
        if (!res.ok) break;
        this.backoffMs = 0;
        this.nextAllowedPollAt = 0;
        const json = (await res.json()) as {
          ok?: boolean;
          unchanged?: boolean;
          hasMore?: boolean;
          peers?: PeerPresence[];
          intervals?: ActivityInterval[];
          screenshots?: ScreenshotMeta[];
          manualRequests?: ManualTimeRequest[];
          cursors?: Partial<EdgeSyncCursor>;
        };
        if (!json.ok) break;

        this.activeHttpConnected = true;
        this.listeners.onSyncStatus?.("connected");
        if (json.peers) {
          this.listeners.onPeers?.(json.peers);
        }

        if (json.unchanged) {
          break;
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

        for (const iv of json.intervals ?? []) ensure(iv.employeeId).ivs.push(iv);
        for (const s of json.screenshots ?? []) ensure(s.employeeId).shots.push(s);
        for (const m of json.manualRequests ?? []) ensure(m.employeeId).reqs.push(m);

        const batchList: EmployeeDeltaBatch[] = [];
        for (const [empId, b] of byEmp.entries()) {
          if (b.ivs.length || b.shots.length || b.reqs.length) {
            batchList.push({
              employeeId: empId,
              intervals: b.ivs,
              screenshots: b.shots,
              manualRequests: b.reqs,
            });
          }
        }
        if (batchList.length > 0) {
          await commitBatchDeltaSync(batchList, "edge");
          committedAny = true;
        }

        if (json.cursors) {
          cursor = {
            ivSeq:
              json.cursors.ivSeq !== undefined
                ? Math.max(0, Math.floor(Number(json.cursors.ivSeq) || 0))
                : cursor.ivSeq,
            shotSeq:
              json.cursors.shotSeq !== undefined
                ? Math.max(0, Math.floor(Number(json.cursors.shotSeq) || 0))
                : cursor.shotSeq,
            manualSeq:
              json.cursors.manualSeq !== undefined
                ? Math.max(0, Math.floor(Number(json.cursors.manualSeq) || 0))
                : cursor.manualSeq,
            dataVersion: Number(json.cursors.dataVersion ?? 0),
          };
          if (this.currentOrgId === orgId) {
            saveEdgeCursor(orgId, cursor);
          }
        }

        hasMore = Boolean(json.hasMore);

        // Paint the very first telemetry page immediately without waiting for historical backfill pages
        if (committedAny && !notifiedFirstBatch) {
          notifiedFirstBatch = true;
          this.listeners.onDataCommitted?.();
        }
        if (hasMore) {
          // Give mobile/iPad UI 120ms breathing room after fast-boot first paint before background history backfill
          const yieldMs = useFastBootFirst && loops === 1 ? 120 : 0;
          await new Promise<void>((resolve) => setTimeout(resolve, yieldMs));
        }
      }

      if (committedAny && loops > 1) {
        this.listeners.onDataCommitted?.();
      }
    } catch {
      // Transient network hiccup; retry on next poll interval
    } finally {
      this.lastPollFinishedAt = Date.now();
      this.edgeSyncInFlight = false;
    }
  }

  disconnect(): void {
    if (this.edgePollTimer) {
      clearInterval(this.edgePollTimer);
      this.edgePollTimer = null;
    }
    if (this.visibilityListener && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityListener);
      this.visibilityListener = null;
    }
    this.currentOrgId = "";
    this.currentBaseUrl = "";
    this.currentToken = "";
    this.backoffMs = 0;
    this.nextAllowedPollAt = 0;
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

    if (msg.action === "PUSH_ORG_CONFIG_ACK") {
      const pending = this.orgConfigAcks.get(msg.reqId);
      if (pending) {
        clearTimeout(pending.timer);
        this.orgConfigAcks.delete(msg.reqId);
        pending.resolve(msg.ok);
      }
      return;
    }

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

  async broadcastOrgConfig(awaitAcks = false): Promise<OrgConfigBroadcastResult> {
    const [session, projects, tasks, appRules, decisions] = await Promise.all([
      db.sessions.get("active"),
      db.projects.toArray(),
      db.tasks.toArray(),
      db.appRules.toArray(),
      db.manualRequests.where("status").anyOf(["approved", "rejected"]).toArray(),
    ]);
    if (!session) return { sent: 0, applied: 0, failed: 0 };

    const activeChannels = [...this.channels.values()].filter((dc) => dc.readyState === "open");
    const pending = activeChannels.map((dc) => {
      const reqId = crypto.randomUUID();
      const payload = JSON.stringify({
        reqId,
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
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          this.orgConfigAcks.delete(reqId);
          resolve(false);
        }, 8_000);
        this.orgConfigAcks.set(reqId, { resolve, timer });
        try {
          dc.send(payload);
        } catch {
          clearTimeout(timer);
          this.orgConfigAcks.delete(reqId);
          resolve(false);
        }
      });
    });
    if (!awaitAcks) {
      void Promise.all(pending);
      return { sent: pending.length, applied: 0, failed: 0 };
    }
    const results = await Promise.all(pending);
    const applied = results.filter(Boolean).length;
    return { sent: results.length, applied, failed: results.length - applied };
  }
}

export const webrtcSync = new WebRTCSyncManager();
