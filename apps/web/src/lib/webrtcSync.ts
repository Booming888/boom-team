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
import { resolveApiBaseUrl, smartEdgeFetch } from "./orgApi";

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
  iceServers: [
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun.l.google.com:19302" },
  ],
};

const EDGE_POLL_INTERVAL_MS = 15_000;
const VISIBILITY_DEBOUNCE_MS = 4_000;
const MAX_BACKOFF_MS = 180_000;
const P2P_BURST_DURATION_MS = 25_000;
const P2P_BURST_COOLDOWN_MS = 60_000;
const P2P_GAP_HEAL_COOLDOWN_MS = 6 * 3600 * 1000;

interface EdgeSyncCursor {
  ivSeq: number;
  shotSeq: number;
  manualSeq: number;
  fbIvSeq: number;
  fbShotSeq: number;
  fbManualSeq: number;
  dataVersion: number;
}

function emptyCursor(): EdgeSyncCursor {
  return {
    ivSeq: 0,
    shotSeq: 0,
    manualSeq: 0,
    fbIvSeq: 0,
    fbShotSeq: 0,
    fbManualSeq: 0,
    dataVersion: 0,
  };
}

function clampSeq(val: unknown): number {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
}

function edgeCursorStorageKey(orgId: string): string {
  return `boomteam_edge_cursor_v2:${orgId}`;
}

function p2pGapHealStorageKey(orgId: string, employeeId: string): string {
  return `boomteam_p2p_gap48h_v1:${orgId}:${employeeId}`;
}

function loadEdgeCursor(orgId: string): EdgeSyncCursor {
  if (typeof localStorage === "undefined") {
    return emptyCursor();
  }
  try {
    const raw = localStorage.getItem(edgeCursorStorageKey(orgId));
    if (!raw) return emptyCursor();
    const parsed = JSON.parse(raw) as Partial<EdgeSyncCursor>;
    return {
      ivSeq: clampSeq(parsed.ivSeq),
      shotSeq: clampSeq(parsed.shotSeq),
      manualSeq: clampSeq(parsed.manualSeq),
      fbIvSeq: clampSeq(parsed.fbIvSeq),
      fbShotSeq: clampSeq(parsed.fbShotSeq),
      fbManualSeq: clampSeq(parsed.fbManualSeq),
      dataVersion: clampSeq(parsed.dataVersion),
    };
  } catch {
    return emptyCursor();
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
  private p2pCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private lastP2pBurstAt = 0;
  private peers = new Map<string, RTCPeerConnection>();
  private channels = new Map<string, RTCDataChannel>();
  private empToPeerId = new Map<string, string>();
  private p2pPagesByEmp = new Map<string, number>();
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
  private edgeSyncInFlight = false;
  private currentOrgId = "";
  private currentBaseUrl = "";
  private currentToken = "";
  private lastPollFinishedAt = 0;
  private backoffMs = 0;
  private nextAllowedPollAt = 0;
  private latestEdgePeers: PeerPresence[] = [];

  setListeners(listeners: Listeners): void {
    this.listeners = listeners;
  }

  connect(signalingBaseUrl: string, orgId: string, token: string): void {
    this.disconnect();
    if (!signalingBaseUrl || !orgId || !token) return;

    const cleanBase = resolveApiBaseUrl(signalingBaseUrl).replace(/\/$/, "");
    this.currentOrgId = orgId;
    this.currentBaseUrl = cleanBase;
    this.currentToken = token;
    this.backoffMs = 0;
    this.nextAllowedPollAt = 0;
    this.listeners.onSyncStatus?.("connecting");

    // Start reliable same-origin HTTPS dual-cursor polling immediately, then run a short 22s P2P burst if online agents exist
    void this.pullEdgeSync(cleanBase, orgId, token, true).then(() => {
      if (this.currentOrgId === orgId && this.hasOnlineAgents()) {
        this.triggerP2pDeltaBurst(false);
      }
    });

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

  private hasOnlineAgents(): boolean {
    return this.latestEdgePeers.some((p) => p.state !== "offline");
  }

  async syncNow(): Promise<void> {
    if (!this.currentBaseUrl || !this.currentOrgId || !this.currentToken) return;
    this.nextAllowedPollAt = 0;
    await this.pullEdgeSync(this.currentBaseUrl, this.currentOrgId, this.currentToken, true);
    this.triggerP2pDeltaBurst(true);
  }

  /**
   * Opens a short-lived (22s) same-origin WebSocket signaling session to pull any direct local
   * screenshots/intervals from online desktop agents over WebRTC DataChannel (`get_sync_deltas`),
   * then automatically closes the socket so the Cloudflare Durable Object hibernates cleanly.
   */
  triggerP2pDeltaBurst(force = false): void {
    if (typeof window === "undefined" || typeof WebSocket === "undefined" || typeof RTCPeerConnection === "undefined") {
      return;
    }
    if (!this.currentOrgId || !this.currentToken) return;
    const now = Date.now();
    if (!force && now - this.lastP2pBurstAt < P2P_BURST_COOLDOWN_MS) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.scheduleP2pAutoClose();
      return;
    }

    this.lastP2pBurstAt = now;
    this.p2pPagesByEmp.clear();

    const sigBase = resolveApiBaseUrl(this.currentBaseUrl).replace(/\/$/, "");
    const wsBase = sigBase.replace(/^http/i, "ws");
    const wsUrl = `${wsBase}/ws?orgId=${encodeURIComponent(this.currentOrgId)}`;
    const token = this.currentToken;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      this.scheduleP2pAutoClose();

      ws.onopen = () => {
        if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        ws.send(
          JSON.stringify({
            type: "AUTH_HELLO",
            token,
            clientKind: "web",
          })
        );
      };

      ws.onmessage = (ev) => {
        void this.handleWsMessage(String(ev.data));
      };

      ws.onerror = () => {
        this.closeP2pBurst();
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
      };
    } catch {
      this.closeP2pBurst();
    }
  }

  private scheduleP2pAutoClose(durationMs = P2P_BURST_DURATION_MS): void {
    if (this.p2pCloseTimer) {
      clearTimeout(this.p2pCloseTimer);
    }
    this.p2pCloseTimer = setTimeout(() => {
      if (this.chunkBuffers.size === 0 && this.orgConfigAcks.size === 0) {
        this.closeP2pBurst();
      } else {
        this.scheduleP2pAutoClose(10_000);
      }
    }, durationMs);
  }

  private closeP2pBurst(): void {
    if (this.p2pCloseTimer) {
      clearTimeout(this.p2pCloseTimer);
      this.p2pCloseTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    for (const ch of this.channels.values()) {
      try {
        ch.close();
      } catch {
        // Ignore close error
      }
    }
    for (const pc of this.peers.values()) {
      try {
        pc.close();
      } catch {
        // Ignore close error
      }
    }
    this.channels.clear();
    this.peers.clear();
    this.empToPeerId.clear();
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
      if (cursor.ivSeq > 0 || cursor.fbIvSeq > 0) {
        const localCount = await db.intervals.count();
        if (localCount === 0) {
          cursor = emptyCursor();
        }
      }

      const useFastBootFirst =
        cursor.ivSeq === 0 &&
        cursor.shotSeq === 0 &&
        cursor.fbIvSeq === 0 &&
        cursor.fbShotSeq === 0;
      let recentShotCutoff = 0;

      while (hasMore && loops < 30) {
        loops += 1;
        hasMore = false;

        const qs = new URLSearchParams({
          ivSeq: String(cursor.ivSeq),
          shotSeq: String(cursor.shotSeq),
          manualSeq: String(cursor.manualSeq),
          fbIvSeq: String(cursor.fbIvSeq),
          fbShotSeq: String(cursor.fbShotSeq),
          fbManualSeq: String(cursor.fbManualSeq),
          v: String(cursor.dataVersion),
        });
        if (useFastBootFirst && loops === 1) {
          qs.set("fast", "1");
        } else if (recentShotCutoff > 0 && cursor.shotSeq >= 0) {
          qs.set("beforeShotTs", String(recentShotCutoff));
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

        this.listeners.onSyncStatus?.("connected");
        if (json.peers) {
          this.latestEdgePeers = json.peers;
          this.listeners.onPeers?.(json.peers);
        }

        if (json.unchanged) {
          if (json.cursors) {
            cursor = {
              ivSeq: json.cursors.ivSeq !== undefined ? clampSeq(json.cursors.ivSeq) : cursor.ivSeq,
              shotSeq: json.cursors.shotSeq !== undefined ? clampSeq(json.cursors.shotSeq) : cursor.shotSeq,
              manualSeq: json.cursors.manualSeq !== undefined ? clampSeq(json.cursors.manualSeq) : cursor.manualSeq,
              fbIvSeq: json.cursors.fbIvSeq !== undefined ? clampSeq(json.cursors.fbIvSeq) : cursor.fbIvSeq,
              fbShotSeq: json.cursors.fbShotSeq !== undefined ? clampSeq(json.cursors.fbShotSeq) : cursor.fbShotSeq,
              fbManualSeq: json.cursors.fbManualSeq !== undefined ? clampSeq(json.cursors.fbManualSeq) : cursor.fbManualSeq,
              dataVersion: clampSeq(json.cursors.dataVersion),
            };
            if (this.currentOrgId === orgId) {
              saveEdgeCursor(orgId, cursor);
            }
          }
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
            ivSeq: json.cursors.ivSeq !== undefined ? clampSeq(json.cursors.ivSeq) : cursor.ivSeq,
            shotSeq:
              json.cursors.shotSeq !== undefined ? clampSeq(json.cursors.shotSeq) : cursor.shotSeq,
            manualSeq:
              json.cursors.manualSeq !== undefined
                ? clampSeq(json.cursors.manualSeq)
                : cursor.manualSeq,
            fbIvSeq:
              json.cursors.fbIvSeq !== undefined ? clampSeq(json.cursors.fbIvSeq) : cursor.fbIvSeq,
            fbShotSeq:
              json.cursors.fbShotSeq !== undefined
                ? clampSeq(json.cursors.fbShotSeq)
                : cursor.fbShotSeq,
            fbManualSeq:
              json.cursors.fbManualSeq !== undefined
                ? clampSeq(json.cursors.fbManualSeq)
                : cursor.fbManualSeq,
            dataVersion: clampSeq(json.cursors.dataVersion),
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

        // Right after fast=1 first paint, fetch ALL screenshots from the last 36 hours in 1 single priority sweep
        // so both Phone and Laptop immediately display the full workday gallery before multi-day history backfill!
        if (useFastBootFirst && loops === 1) {
          try {
            const sweepQs = new URLSearchParams({
              recentShots: "1",
              ivSeq: String(cursor.ivSeq),
              shotSeq: String(cursor.shotSeq),
              manualSeq: String(cursor.manualSeq),
              fbIvSeq: String(cursor.fbIvSeq),
              fbShotSeq: String(cursor.fbShotSeq),
              fbManualSeq: String(cursor.fbManualSeq),
            });
            const { res: sweepRes } = await smartEdgeFetch(
              `/api/org/live-sync?${sweepQs.toString()}`,
              { headers: { Authorization: `Bearer ${token}` } },
              baseUrl
            );
            if (sweepRes.ok) {
              const sweepJson = (await sweepRes.json()) as {
                ok?: boolean;
                recentShotCutoff?: number;
                screenshots?: ScreenshotMeta[];
                cursors?: Partial<EdgeSyncCursor>;
              };
              if (sweepJson.ok) {
                if (typeof sweepJson.recentShotCutoff === "number" && sweepJson.recentShotCutoff > 0) {
                  recentShotCutoff = sweepJson.recentShotCutoff;
                }
                if (Array.isArray(sweepJson.screenshots) && sweepJson.screenshots.length > 0) {
                  const sweepByEmp = new Map<string, ScreenshotMeta[]>();
                  for (const sh of sweepJson.screenshots) {
                    const arr = sweepByEmp.get(sh.employeeId) ?? [];
                    arr.push(sh);
                    sweepByEmp.set(sh.employeeId, arr);
                  }
                  const sweepBatches: EmployeeDeltaBatch[] = [];
                  for (const [empId, shots] of sweepByEmp.entries()) {
                    sweepBatches.push({
                      employeeId: empId,
                      intervals: [],
                      screenshots: shots,
                      manualRequests: [],
                    });
                  }
                  await commitBatchDeltaSync(sweepBatches, "edge");
                  committedAny = true;
                  this.listeners.onDataCommitted?.();
                }
                if (sweepJson.cursors?.fbShotSeq !== undefined) {
                  cursor = {
                    ...cursor,
                    fbShotSeq: clampSeq(sweepJson.cursors.fbShotSeq),
                  };
                  if (this.currentOrgId === orgId) {
                    saveEdgeCursor(orgId, cursor);
                  }
                }
              }
            }
          } catch {
            // Continue normal sequence backfill even if priority sweep experiences a transient hiccup
          }
        }

        if (hasMore) {
          const yieldMs = useFastBootFirst && loops === 1 ? 80 : 0;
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
    this.latestEdgePeers = [];
    this.closeP2pBurst();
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
      for (const peer of msg.peers) {
        if (peer.clientKind !== "agent") continue;
        this.empToPeerId.set(peer.employeeId, peer.peerId);
        if (!this.peers.has(peer.peerId)) {
          void this.initiatePeerConnection(peer);
        }
      }
      return;
    }

    if (msg.type === "RTC_SIGNAL" && msg.fromPeerId) {
      const pc = this.peers.get(msg.fromPeerId);
      if (!pc) return;
      try {
        if (msg.signalType === "answer") {
          await pc.setRemoteDescription(
            new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit)
          );
        } else if (msg.signalType === "ice") {
          await pc.addIceCandidate(new RTCIceCandidate(msg.payload as RTCIceCandidateInit));
        }
      } catch {
        // Ignore stale ICE/SDP race during short P2P burst teardown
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

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: "RTC_SIGNAL",
            targetPeerId: peer.peerId,
            signalType: "offer",
            payload: offer,
          })
        );
      }
    } catch {
      // Ignore transient WebRTC negotiation failure
    }
  }

  private async requestDeltas(
    dc: RTCDataChannel,
    employeeId: string,
    overrideSinceTs?: number
  ): Promise<void> {
    if (dc.readyState !== "open") return;
    let sinceTimestamp = overrideSinceTs;
    if (sinceTimestamp === undefined) {
      const nowSec = Math.floor(Date.now() / 1000);
      const twoDaysAgo = Math.max(0, nowSec - 48 * 3600);
      let needsFull48hGapSweep = true;
      if (typeof localStorage !== "undefined" && this.currentOrgId) {
        try {
          const lastSweepMs = Number(
            localStorage.getItem(p2pGapHealStorageKey(this.currentOrgId, employeeId)) || "0"
          );
          if (lastSweepMs > 0 && Date.now() - lastSweepMs < P2P_GAP_HEAL_COOLDOWN_MS) {
            needsFull48hGapSweep = false;
          }
        } catch {
          // Ignore storage read errors
        }
      }

      if (needsFull48hGapSweep) {
        // Scan full 48h local workstation vault.db (`screenshots` + `activity_intervals`) so even if a newer
        // capture advanced lastSyncedScreenshotAt, any afternoon gap captures are recovered & mirrored to cloud!
        sinceTimestamp = twoDaysAgo;
      } else {
        const watermark = await db.watermarks.get(employeeId);
        const ivAt = watermark?.lastSyncedIntervalAt ?? 0;
        const shotAt = watermark?.lastSyncedScreenshotAt ?? 0;
        if (ivAt > 0 && shotAt > 0) {
          sinceTimestamp = Math.min(ivAt, shotAt);
        } else if (shotAt > 0) {
          sinceTimestamp = shotAt;
        } else {
          sinceTimestamp = twoDaysAgo;
        }
      }
    }

    try {
      dc.send(
        JSON.stringify({
          reqId: crypto.randomUUID(),
          action: "SYNC_DELTAS_REQ",
          sinceTimestamp,
          includeThumbnails: true,
        })
      );
    } catch {
      // DataChannel closed mid-send
    }
  }

  private async mirrorRecoveredShotsToCloud(shots: ScreenshotMeta[]): Promise<void> {
    if (shots.length === 0 || !this.currentToken || !this.currentBaseUrl) return;
    const token = this.currentToken;
    const baseUrl = this.currentBaseUrl;
    const chunkSize = 20;
    for (let i = 0; i < shots.length; i += chunkSize) {
      const slice = shots.slice(i, i + chunkSize);
      try {
        await smartEdgeFetch(
          "/api/org/p2p-mirror",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ screenshots: slice }),
          },
          baseUrl
        );
      } catch {
        // Best-effort cloud mirror for mobile/iPhone sync
      }
    }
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
      let newlyRecoveredShots: ScreenshotMeta[] = [];
      if (msg.thumbnails.length > 0) {
        const existing = await db.screenshots.bulkGet(msg.thumbnails.map((s) => s.id));
        newlyRecoveredShots = msg.thumbnails.filter((_, idx) => !existing[idx]);
      }

      const intervals = msg.intervals.map((t) => fromIntervalTuple(msg.employeeId, t));
      const { maxIntervalAt } = await commitDeltaSync(
        msg.employeeId,
        intervals,
        msg.thumbnails,
        msg.manualRequests,
        "webrtc"
      );
      this.listeners.onDataCommitted?.();

      if (newlyRecoveredShots.length > 0) {
        void this.mirrorRecoveredShotsToCloud(newlyRecoveredShots);
      }

      // Two-Phase ACK: only notify agent after atomic IndexedDB commit succeeds
      if (dc.readyState === "open") {
        try {
          dc.send(
            JSON.stringify({
              reqId: msg.reqId,
              action: "SYNC_ACK",
              committedThroughTimestamp: maxIntervalAt,
            })
          );
        } catch {
          // Ignore close race
        }
      }

      const pagesUsed = (this.p2pPagesByEmp.get(msg.employeeId) ?? 0) + 1;
      this.p2pPagesByEmp.set(msg.employeeId, pagesUsed);
      let maxThumbAt = 0;
      for (const th of msg.thumbnails) {
        if (th.capturedAt > maxThumbAt) maxThumbAt = th.capturedAt;
      }
      const hasMoreThumbs = msg.thumbnails.length >= 60 && maxThumbAt > 0;
      const nextSinceTs =
        msg.hasMore && hasMoreThumbs
          ? Math.min(maxIntervalAt || maxThumbAt, maxThumbAt)
          : msg.hasMore
            ? maxIntervalAt
            : hasMoreThumbs
              ? maxThumbAt
              : 0;

      if ((msg.hasMore || hasMoreThumbs) && nextSinceTs > 0 && pagesUsed < 12) {
        await this.requestDeltas(dc, msg.employeeId, nextSinceTs);
      } else if (typeof localStorage !== "undefined" && this.currentOrgId) {
        try {
          localStorage.setItem(
            p2pGapHealStorageKey(this.currentOrgId, msg.employeeId),
            String(Date.now())
          );
        } catch {
          // Ignore storage quota errors
        }
      }
      return;
    }

    if (msg.action === "FETCH_FULL_SCREENSHOT_RES") {
      const entry = this.chunkBuffers.get(msg.screenshotId);
      if (!entry) return;
      entry.total = Math.max(1, msg.totalChunks);
      entry.parts[msg.chunkIndex] = msg.data;
      let received = 0;
      for (let i = 0; i < entry.total; i++) {
        if (entry.parts[i] !== undefined) received += 1;
      }
      if (received === entry.total) {
        const joined = entry.parts.slice(0, entry.total).join("");
        this.chunkBuffers.delete(msg.screenshotId);
        await saveFullScreenshotToOpfs(msg.screenshotId, joined);
        entry.resolve(`data:image/webp;base64,${joined}`);
      }
    }
  }

  private resolveOpenChannel(peerOrEdgeId: string): RTCDataChannel | null {
    const direct = this.channels.get(peerOrEdgeId);
    if (direct && direct.readyState === "open") return direct;
    if (peerOrEdgeId.startsWith("edge_")) {
      const empId = peerOrEdgeId.slice("edge_".length);
      const mappedPeerId = this.empToPeerId.get(empId);
      if (mappedPeerId) {
        const mappedDc = this.channels.get(mappedPeerId);
        if (mappedDc && mappedDc.readyState === "open") return mappedDc;
      }
    }
    return null;
  }

  async requestFullScreenshot(peerId: string, screenshotId: string): Promise<string | null> {
    let dc = this.resolveOpenChannel(peerId);
    if (!dc) {
      this.triggerP2pDeltaBurst(true);
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise<void>((r) => setTimeout(r, 250));
        dc = this.resolveOpenChannel(peerId);
        if (dc) break;
      }
    }
    if (!dc || dc.readyState !== "open") return null;
    const activeDc = dc;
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
      try {
        activeDc.send(
          JSON.stringify({
            reqId: crypto.randomUUID(),
            action: "FETCH_FULL_SCREENSHOT_REQ",
            screenshotId,
          })
        );
      } catch {
        clearTimeout(timer);
        this.chunkBuffers.delete(screenshotId);
        resolve(null);
      }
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
    if (activeChannels.length === 0) {
      return { sent: 0, applied: 0, failed: 0 };
    }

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
