import { invoke } from "@tauri-apps/api/core";
import { DataChannelMessageSchema, SignalingMessageSchema } from "@pulselite/protocol";

interface SyncDeltasPayload {
  employeeId: string;
  hasMore: boolean;
  intervals: unknown[];
  thumbnails: unknown[];
  manualRequests: unknown[];
}

interface AgentCredentials {
  orgId: string;
  token: string;
  signalingUrl: string;
  state: string;
  currentApp: string | null;
  currentDomain: string | null;
  projectId: string | null;
  todayActiveSec: number;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

class AgentSyncWorker {
  private ws: WebSocket | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private reconnectDelayMs = 30_000;

  async start(): Promise<void> {
    await this.connectLoop();
    setInterval(() => void this.sendPresencePing(), 120_000);
  }

  private scheduleReconnect(): void {
    const wait = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(300_000, this.reconnectDelayMs * 2);
    setTimeout(() => void this.connectLoop(), wait);
  }

  private async connectLoop(): Promise<void> {
    try {
      const creds = await invoke<AgentCredentials>("get_sync_credentials");
      if (!creds.orgId || !creds.token || !creds.signalingUrl) {
        setTimeout(() => void this.connectLoop(), 15_000);
        return;
      }

      const baseSigUrl = creds.signalingUrl.includes(".workers.dev")
        ? "https://pulselite-web.pages.dev"
        : creds.signalingUrl;
      const wsUrl = `${baseSigUrl.replace(/^http/, "ws").replace(/\/$/, "")}/ws?orgId=${encodeURIComponent(creds.orgId)}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectDelayMs = 30_000;
        ws.send(
          JSON.stringify({
            type: "AUTH_HELLO",
            token: creds.token,
            clientKind: "agent",
            currentApp: creds.currentApp,
            currentDomain: creds.currentDomain,
          })
        );
      };

      ws.onmessage = (ev) => {
        void this.handleWsMessage(String(ev.data));
      };

      ws.onclose = () => {
        this.ws = null;
        this.scheduleReconnect();
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private async sendPresencePing(): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      const creds = await invoke<AgentCredentials>("get_sync_credentials");
      this.ws.send(
        JSON.stringify({
          type: "PRESENCE_PING",
          state: creds.state,
          currentApp: creds.currentApp,
          currentDomain: creds.currentDomain,
          projectId: creds.projectId,
          todayActiveSec: creds.todayActiveSec,
        })
      );
    } catch {
      // Ignore transient IPC error during shutdown
    }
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

    if (msg.type === "RTC_SIGNAL" && msg.fromPeerId) {
      let pc = this.peers.get(msg.fromPeerId);
      if (!pc && msg.signalType === "offer") {
        pc = this.createAnswerPeer(msg.fromPeerId);
      }
      if (!pc) return;

      if (msg.signalType === "offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.ws?.send(
          JSON.stringify({
            type: "RTC_SIGNAL",
            targetPeerId: msg.fromPeerId,
            signalType: "answer",
            payload: answer,
          })
        );
      } else if (msg.signalType === "ice") {
        await pc.addIceCandidate(new RTCIceCandidate(msg.payload as RTCIceCandidateInit));
      }
    }
  }

  private createAnswerPeer(remotePeerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection(ICE_CONFIG);
    this.peers.set(remotePeerId, pc);

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            type: "RTC_SIGNAL",
            targetPeerId: remotePeerId,
            signalType: "ice",
            payload: ev.candidate.toJSON(),
          })
        );
      }
    };

    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      dc.onmessage = (msgEv) => {
        void this.handleDataChannel(dc, String(msgEv.data));
      };
    };

    return pc;
  }

  private async handleDataChannel(dc: RTCDataChannel, raw: string): Promise<void> {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = DataChannelMessageSchema.safeParse(json);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.action === "SYNC_DELTAS_REQ") {
      const deltas = await invoke<SyncDeltasPayload>("get_sync_deltas", {
        sinceTimestamp: msg.sinceTimestamp,
        includeThumbnails: msg.includeThumbnails,
      });
      dc.send(
        JSON.stringify({
          reqId: msg.reqId,
          action: "SYNC_DELTAS_RES",
          employeeId: deltas.employeeId,
          hasMore: deltas.hasMore,
          intervals: deltas.intervals,
          thumbnails: deltas.thumbnails,
          manualRequests: deltas.manualRequests,
        })
      );
      return;
    }

    if (msg.action === "SYNC_ACK") {
      await invoke("mark_synced_through", {
        timestamp: msg.committedThroughTimestamp,
      });
      return;
    }

    if (msg.action === "FETCH_FULL_SCREENSHOT_REQ") {
      const fullB64 = await invoke<string>("get_full_screenshot", {
        screenshotId: msg.screenshotId,
      });
      const chunkSize = 24_000;
      const totalChunks = Math.max(1, Math.ceil(fullB64.length / chunkSize));
      for (let i = 0; i < totalChunks; i++) {
        dc.send(
          JSON.stringify({
            reqId: msg.reqId,
            action: "FETCH_FULL_SCREENSHOT_RES",
            screenshotId: msg.screenshotId,
            chunkIndex: i,
            totalChunks,
            data: fullB64.slice(i * chunkSize, (i + 1) * chunkSize),
            mimeType: "image/webp",
          })
        );
      }
      return;
    }

    if (msg.action === "PUSH_ORG_CONFIG") {
      try {
        await invoke("apply_org_config", { configPayload: msg });
        dc.send(JSON.stringify({ reqId: msg.reqId, action: "PUSH_ORG_CONFIG_ACK", ok: true }));
      } catch (error) {
        dc.send(
          JSON.stringify({
            reqId: msg.reqId,
            action: "PUSH_ORG_CONFIG_ACK",
            ok: false,
            error: String(error),
          })
        );
      }
    }
  }
}

const worker = new AgentSyncWorker();
void worker.start();
