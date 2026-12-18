import {
  ActivityInterval,
  ManualTimeRequest,
  PeerPresence,
  ScreenshotMeta,
} from "@pulselite/protocol";
import type { JwtClaims } from "./auth.js";
import type { Env } from "./env.js";

const KV_FALLBACK_TTL_SEC = 7 * 86400;
const KV_READ_CACHE_MS = 20_000;
const PRESENCE_ONLY_WRITE_COOLDOWN_SEC = 90;
const DO_SNAPSHOT_MIRROR_COOLDOWN_SEC = 900; // Mirror healthy DO snapshots to KV at most once per 15 min (<96 KV writes/day)
const ONLINE_WINDOW_SEC = 360;
const MAX_FALLBACK_INTERVALS = 3000;
const MAX_FALLBACK_SHOTS = 60;
const MAX_FALLBACK_MANUAL = 100;

interface StoredFallbackPresence {
  employeeId: string;
  displayName: string;
  role: PeerPresence["role"];
  teamId: string;
  state: PeerPresence["state"];
  currentApp: string | null;
  currentDomain: string | null;
  currentTitle: string | null;
  currentUrl: string | null;
  idleSec: number;
  agentVersion: string | null;
  projectId: string | null;
  todayActiveSec: number;
  lastSeenAt: number;
}

interface SequencedInterval extends ActivityInterval {
  seq: number;
}

interface SequencedScreenshot extends ScreenshotMeta {
  seq: number;
}

interface SequencedManual extends ManualTimeRequest {
  seq: number;
}

interface OrgFallbackStore {
  ivSeq: number;
  shotSeq: number;
  manualSeq: number;
  lastKvWriteAt: number;
  presence: Record<string, StoredFallbackPresence>;
  intervals: SequencedInterval[];
  screenshots: SequencedScreenshot[];
  manualRequests: SequencedManual[];
}

interface IsolateFallbackEntry {
  store: OrgFallbackStore;
  loadedAtMs: number;
}

const isolateFallbackCache = new Map<string, IsolateFallbackEntry>();
let doDurationCircuitOpenUntilMs = 0;
const DO_CIRCUIT_COOLDOWN_MS = 5 * 60 * 1000;

export function isDoCircuitOpen(): boolean {
  return Date.now() < doDurationCircuitOpenUntilMs;
}

export function tripDoCircuitIfQuotaError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (/exceeded allowed|quota|free tier|overloaded/i.test(msg)) {
    doDurationCircuitOpenUntilMs = Date.now() + DO_CIRCUIT_COOLDOWN_MS;
  }
}

function fallbackKvKey(orgId: string): string {
  return `sync_fallback:${orgId}`;
}

function emptyStore(): OrgFallbackStore {
  return {
    ivSeq: 0,
    shotSeq: 0,
    manualSeq: 0,
    lastKvWriteAt: 0,
    presence: {},
    intervals: [],
    screenshots: [],
    manualRequests: [],
  };
}

async function loadFallbackStore(env: Env, orgId: string): Promise<OrgFallbackStore> {
  const nowMs = Date.now();
  const cached = isolateFallbackCache.get(orgId);
  if (cached && nowMs - cached.loadedAtMs < KV_READ_CACHE_MS) {
    return cached.store;
  }

  try {
    const raw = await env.ORG_CONFIG_KV.get(fallbackKvKey(orgId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OrgFallbackStore>;
      const hydrated: OrgFallbackStore = {
        ivSeq: Number(parsed.ivSeq ?? 0) || 0,
        shotSeq: Number(parsed.shotSeq ?? 0) || 0,
        manualSeq: Number(parsed.manualSeq ?? 0) || 0,
        lastKvWriteAt: Number(parsed.lastKvWriteAt ?? 0) || 0,
        presence: parsed.presence && typeof parsed.presence === "object" ? parsed.presence : {},
        intervals: Array.isArray(parsed.intervals) ? parsed.intervals : [],
        screenshots: Array.isArray(parsed.screenshots) ? parsed.screenshots : [],
        manualRequests: Array.isArray(parsed.manualRequests) ? parsed.manualRequests : [],
      };
      // Merge any newer in-memory presence/sequences if isolate already had fresher state
      if (cached && cached.store.ivSeq >= hydrated.ivSeq && cached.store.shotSeq >= hydrated.shotSeq) {
        cached.loadedAtMs = nowMs;
        return cached.store;
      }
      isolateFallbackCache.set(orgId, { store: hydrated, loadedAtMs: nowMs });
      return hydrated;
    }
  } catch {
    // Fall back to isolate RAM store if KV read fails
  }

  const fresh = cached ? cached.store : emptyStore();
  isolateFallbackCache.set(orgId, { store: fresh, loadedAtMs: nowMs });
  return fresh;
}

async function persistFallbackStore(
  env: Env,
  orgId: string,
  store: OrgFallbackStore,
  forceWrite: boolean
): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  isolateFallbackCache.set(orgId, { store, loadedAtMs: Date.now() });
  if (!forceWrite && nowSec - store.lastKvWriteAt < PRESENCE_ONLY_WRITE_COOLDOWN_SEC) {
    return;
  }
  store.lastKvWriteAt = nowSec;
  try {
    await env.ORG_CONFIG_KV.put(fallbackKvKey(orgId), JSON.stringify(store), {
      expirationTtl: KV_FALLBACK_TTL_SEC,
    });
  } catch {
    // Keep serving from isolate RAM even if KV write quota is temporarily saturated
  }
}

export interface AgentSyncFallbackPayload {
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
    | [
        number,
        number,
        string,
        string | null,
        string | null,
        number,
        string | null,
        string | null,
        string | null,
        string | null,
        number,
      ]
  >;
  thumbnails?: Array<{
    id: string;
    capturedAt: number;
    activeApp?: string | null;
    activeDomain?: string | null;
    isBlurred?: boolean;
    thumbBase64?: string | null;
  }>;
  manualRequests?: Array<{
    id: string;
    startAt: number;
    endAt: number;
    projectId?: string | null;
    reason: string;
    status: "pending" | "approved" | "rejected";
    reviewedBy?: string | null;
    updatedAt: number;
  }>;
}

export async function handleAgentSyncKvFallback(
  env: Env,
  claims: JwtClaims,
  payload: AgentSyncFallbackPayload
): Promise<{ ok: true; syncedAt: number; dataVersion: number; relay: "kv_fallback" }> {
  const store = await loadFallbackStore(env, claims.orgId);
  const now = Math.floor(Date.now() / 1000);
  const pres = payload.presence ?? {};
  const prevPres = store.presence[claims.sub];

  const validState =
    pres.state === "active" ||
    pres.state === "meeting" ||
    pres.state === "idle" ||
    pres.state === "paused" ||
    pres.state === "offline"
      ? pres.state
      : "active";

  store.presence[claims.sub] = {
    employeeId: claims.sub,
    displayName: claims.displayName,
    role: claims.role,
    teamId: claims.teamId,
    state: validState,
    currentApp: pres.currentApp ?? null,
    currentDomain: pres.currentDomain ?? null,
    currentTitle: pres.currentTitle ?? null,
    currentUrl: pres.currentUrl ?? null,
    idleSec: Number(pres.idleSec ?? 0),
    agentVersion: pres.agentVersion ?? prevPres?.agentVersion ?? null,
    projectId: pres.projectId ?? null,
    todayActiveSec: Number(pres.todayActiveSec ?? 0),
    lastSeenAt: now,
  };

  let hasTelemetryDelta = !prevPres || prevPres.state !== validState;

  if (Array.isArray(payload.intervals) && payload.intervals.length > 0) {
    const byKey = new Map<string, number>();
    store.intervals.forEach((row, idx) => {
      byKey.set(`${row.employeeId}:${row.startedAt}`, idx);
    });

    for (const iv of payload.intervals) {
      const startedAt = Number(iv[0]);
      const durationSec = Math.max(1, Math.min(86400, Number(iv[1]) || 60));
      if (!Number.isFinite(startedAt) || startedAt <= 0) continue;
      const st =
        iv[2] === "meeting" || iv[2] === "idle" || iv[2] === "manual_approved"
          ? iv[2]
          : "active";
      const rawScore = Number(iv[5]);
      const score: 1 | 0 | -1 = rawScore > 0 ? 1 : rawScore < 0 ? -1 : 0;
      store.ivSeq += 1;
      hasTelemetryDelta = true;

      const entry: SequencedInterval = {
        employeeId: claims.sub,
        startedAt,
        durationSec,
        state: st,
        processName: iv[3] ?? null,
        domain: iv[4] ?? null,
        productivityScore: score,
        projectId: iv[6] ?? null,
        taskId: iv[7] ?? null,
        windowTitle: iv[8] ?? null,
        fullUrl: iv[9] ?? null,
        idleSec: Math.max(0, Number(iv[10] ?? 0) || 0),
        seq: store.ivSeq,
      };

      const key = `${claims.sub}:${startedAt}`;
      const existingIdx = byKey.get(key);
      if (existingIdx !== undefined) {
        store.intervals[existingIdx] = entry;
      } else {
        byKey.set(key, store.intervals.length);
        store.intervals.push(entry);
      }
    }

    if (store.intervals.length > MAX_FALLBACK_INTERVALS) {
      store.intervals = store.intervals.slice(-MAX_FALLBACK_INTERVALS);
    }
  }

  if (Array.isArray(payload.thumbnails) && payload.thumbnails.length > 0) {
    const existingIds = new Set(store.screenshots.map((s) => s.id));
    for (const sh of payload.thumbnails) {
      if (!sh.id || existingIds.has(sh.id)) continue;
      existingIds.add(sh.id);
      store.shotSeq += 1;
      hasTelemetryDelta = true;
      store.screenshots.push({
        id: sh.id,
        employeeId: claims.sub,
        capturedAt: Number(sh.capturedAt) || now,
        activeApp: sh.activeApp ?? null,
        activeDomain: sh.activeDomain ?? null,
        isBlurred: sh.isBlurred !== false,
        thumbBase64: sh.thumbBase64 ?? undefined,
        seq: store.shotSeq,
      });
    }
    if (store.screenshots.length > MAX_FALLBACK_SHOTS) {
      store.screenshots = store.screenshots.slice(-MAX_FALLBACK_SHOTS);
    }
  }

  if (Array.isArray(payload.manualRequests) && payload.manualRequests.length > 0) {
    for (const mr of payload.manualRequests) {
      if (!mr.id) continue;
      store.manualSeq += 1;
      hasTelemetryDelta = true;
      const nextReq: SequencedManual = {
        id: mr.id,
        employeeId: claims.sub,
        startAt: Number(mr.startAt) || now,
        endAt: Number(mr.endAt) || now,
        projectId: mr.projectId ?? null,
        reason: mr.reason || "Offline work",
        status:
          mr.status === "approved" || mr.status === "rejected" ? mr.status : "pending",
        reviewedBy: mr.reviewedBy ?? null,
        updatedAt: Number(mr.updatedAt) || now,
        seq: store.manualSeq,
      };
      const idx = store.manualRequests.findIndex((x) => x.id === mr.id);
      if (idx >= 0) store.manualRequests[idx] = nextReq;
      else store.manualRequests.push(nextReq);
    }
    if (store.manualRequests.length > MAX_FALLBACK_MANUAL) {
      store.manualRequests = store.manualRequests.slice(-MAX_FALLBACK_MANUAL);
    }
  }

  await persistFallbackStore(env, claims.orgId, store, hasTelemetryDelta);
  const dataVersion = store.ivSeq + store.shotSeq + store.manualSeq;
  return { ok: true, syncedAt: now, dataVersion, relay: "kv_fallback" };
}

export async function handleLiveSyncKvFallback(
  env: Env,
  claims: JwtClaims,
  searchParams: URLSearchParams
) {
  const store = await loadFallbackStore(env, claims.orgId);
  const now = Math.floor(Date.now() / 1000);

  const canSeeEmployee = (empId: string, teamId: string): boolean => {
    if (claims.role === "owner" || claims.role === "admin") return true;
    if (claims.role === "team_manager") return teamId === claims.teamId;
    return empId === claims.sub;
  };

  const allowedIds = new Set<string>();
  const peers: PeerPresence[] = [];
  for (const p of Object.values(store.presence)) {
    if (!canSeeEmployee(p.employeeId, p.teamId)) continue;
    allowedIds.add(p.employeeId);
    const isOnline = now - p.lastSeenAt <= ONLINE_WINDOW_SEC;
    peers.push({
      peerId: `edge_${p.employeeId}`,
      employeeId: p.employeeId,
      displayName: p.displayName,
      role: p.role,
      teamId: p.teamId,
      clientKind: "agent",
      state: isOnline ? p.state : "offline",
      currentApp: isOnline ? p.currentApp : null,
      currentDomain: isOnline ? p.currentDomain : null,
      currentTitle: isOnline ? p.currentTitle : null,
      currentUrl: isOnline ? p.currentUrl : null,
      idleSec: isOnline ? p.idleSec : 0,
      agentVersion: p.agentVersion,
      projectId: p.projectId,
      todayActiveSec: p.todayActiveSec,
      lastSeenAt: p.lastSeenAt,
    });
  }

  let reqIvSeq = Math.max(0, Number(searchParams.get("ivSeq") || "0") || 0);
  let reqShotSeq = Math.max(0, Number(searchParams.get("shotSeq") || "0") || 0);
  let reqManualSeq = Math.max(0, Number(searchParams.get("manualSeq") || "0") || 0);

  // Self-heal cursor epoch if client previously held a higher Durable Object sequence number
  if (reqIvSeq > store.ivSeq) reqIvSeq = 0;
  if (reqShotSeq > store.shotSeq) reqShotSeq = 0;
  if (reqManualSeq > store.manualSeq) reqManualSeq = 0;

  const dataVersion = store.ivSeq + store.shotSeq + store.manualSeq;
  const isAllAdmin = claims.role === "owner" || claims.role === "admin";

  if (
    reqIvSeq >= store.ivSeq &&
    reqShotSeq >= store.shotSeq &&
    reqManualSeq >= store.manualSeq
  ) {
    return {
      ok: true,
      unchanged: true,
      hasMore: false,
      relay: "kv_fallback",
      peers,
      intervals: [],
      screenshots: [],
      manualRequests: [],
      cursors: {
        ivSeq: store.ivSeq,
        shotSeq: store.shotSeq,
        manualSeq: store.manualSeq,
        dataVersion,
      },
    };
  }

  const intervals: ActivityInterval[] = store.intervals
    .filter((r) => r.seq > reqIvSeq && (isAllAdmin || allowedIds.has(r.employeeId)))
    .map(({ seq: _seq, ...rest }) => rest);

  let screenshots: ScreenshotMeta[] = store.screenshots
    .filter((s) => s.seq > reqShotSeq && (isAllAdmin || allowedIds.has(s.employeeId)))
    .map(({ seq: _seq, ...rest }) => rest);

  const isFastBoot = searchParams.get("fast") === "1" && reqIvSeq === 0 && reqShotSeq === 0;
  if (isFastBoot && screenshots.length > 0) {
    const latestByEmp = new Map<string, ScreenshotMeta>();
    for (const sh of screenshots) {
      const prev = latestByEmp.get(sh.employeeId);
      if (!prev || sh.capturedAt >= prev.capturedAt) {
        latestByEmp.set(sh.employeeId, sh);
      }
    }
    screenshots = Array.from(latestByEmp.values());
  }

  const manualRequests: ManualTimeRequest[] = store.manualRequests
    .filter((m) => m.seq > reqManualSeq && (isAllAdmin || allowedIds.has(m.employeeId)))
    .map(({ seq: _seq, ...rest }) => rest);

  return {
    ok: true,
    unchanged: false,
    ...(isFastBoot ? { fastBoot: true } : {}),
    hasMore: isFastBoot && store.shotSeq > screenshots.length,
    relay: "kv_fallback",
    peers,
    intervals,
    screenshots,
    manualRequests,
    cursors: {
      ivSeq: store.ivSeq,
      shotSeq: isFastBoot && store.shotSeq > screenshots.length ? 0 : store.shotSeq,
      manualSeq: store.manualSeq,
      dataVersion,
    },
  };
}

/**
 * Mirrors healthy Durable Object live-sync payloads into the isolate + KV failover cache
 * (throttled to once every 15 minutes for KV writes) AND merges any intervals/screenshots
 * captured during a prior KV failover window so zero data is ever hidden across transitions.
 */
export async function mergeAndMirrorHealthyDoLiveSync(
  env: Env,
  orgId: string,
  doJson: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const store = await loadFallbackStore(env, orgId);
  const nowSec = Math.floor(Date.now() / 1000);

  const doIntervals = Array.isArray(doJson.intervals)
    ? (doJson.intervals as ActivityInterval[])
    : [];
  const doShots = Array.isArray(doJson.screenshots)
    ? (doJson.screenshots as ScreenshotMeta[])
    : [];
  const doManual = Array.isArray(doJson.manualRequests)
    ? (doJson.manualRequests as ManualTimeRequest[])
    : [];
  const doPeers = Array.isArray(doJson.peers) ? (doJson.peers as PeerPresence[]) : [];

  let updatedStore = false;

  for (const p of doPeers) {
    if (!p?.employeeId) continue;
    const prev = store.presence[p.employeeId];
    if (!prev || p.lastSeenAt >= prev.lastSeenAt) {
      store.presence[p.employeeId] = {
        employeeId: p.employeeId,
        displayName: p.displayName,
        role: p.role,
        teamId: p.teamId,
        state: p.state,
        currentApp: p.currentApp ?? null,
        currentDomain: p.currentDomain ?? null,
        currentTitle: p.currentTitle ?? null,
        currentUrl: p.currentUrl ?? null,
        idleSec: Number(p.idleSec ?? 0),
        agentVersion: p.agentVersion ?? null,
        projectId: p.projectId ?? null,
        todayActiveSec: Number(p.todayActiveSec ?? 0),
        lastSeenAt: Number(p.lastSeenAt ?? nowSec),
      };
    }
  }

  if (doIntervals.length > 0) {
    const byKey = new Map<string, number>();
    store.intervals.forEach((row, idx) => {
      byKey.set(`${row.employeeId}:${row.startedAt}`, idx);
    });
    for (const iv of doIntervals) {
      if (!iv?.employeeId || !iv.startedAt) continue;
      const key = `${iv.employeeId}:${iv.startedAt}`;
      if (!byKey.has(key)) {
        store.ivSeq += 1;
        byKey.set(key, store.intervals.length);
        store.intervals.push({ ...iv, seq: store.ivSeq });
        updatedStore = true;
      }
    }
    if (store.intervals.length > MAX_FALLBACK_INTERVALS) {
      store.intervals = store.intervals.slice(-MAX_FALLBACK_INTERVALS);
    }
  }

  if (doShots.length > 0) {
    const seen = new Set(store.screenshots.map((s) => s.id));
    for (const sh of doShots) {
      if (!sh?.id || seen.has(sh.id)) continue;
      seen.add(sh.id);
      store.shotSeq += 1;
      store.screenshots.push({ ...sh, seq: store.shotSeq });
      updatedStore = true;
    }
    if (store.screenshots.length > MAX_FALLBACK_SHOTS) {
      store.screenshots = store.screenshots.slice(-MAX_FALLBACK_SHOTS);
    }
  }

  if (doManual.length > 0) {
    const seenM = new Set(store.manualRequests.map((m) => m.id));
    for (const mr of doManual) {
      if (!mr?.id || seenM.has(mr.id)) continue;
      seenM.add(mr.id);
      store.manualSeq += 1;
      store.manualRequests.push({ ...mr, seq: store.manualSeq });
      updatedStore = true;
    }
    if (store.manualRequests.length > MAX_FALLBACK_MANUAL) {
      store.manualRequests = store.manualRequests.slice(-MAX_FALLBACK_MANUAL);
    }
  }

  isolateFallbackCache.set(orgId, { store, loadedAtMs: Date.now() });
  if (updatedStore && nowSec - store.lastKvWriteAt >= DO_SNAPSHOT_MIRROR_COOLDOWN_SEC) {
    store.lastKvWriteAt = nowSec;
    try {
      await env.ORG_CONFIG_KV.put(fallbackKvKey(orgId), JSON.stringify(store), {
        expirationTtl: KV_FALLBACK_TTL_SEC,
      });
    } catch {
      // Ignore transient KV write limits
    }
  }

  // When client does an initial sync (unchanged === false or ivSeq=0), include any failover-only intervals
  // that arrived while DO was paused so zero minutes of activity are missed.
  if (!doJson.unchanged && store.intervals.length > 0) {
    const doKeys = new Set(doIntervals.map((iv) => `${iv.employeeId}:${iv.startedAt}`));
    const extraIntervals = store.intervals
      .filter((iv) => !doKeys.has(`${iv.employeeId}:${iv.startedAt}`))
      .map(({ seq: _seq, ...rest }) => rest);
    if (extraIntervals.length > 0) {
      return {
        ...doJson,
        intervals: [...doIntervals, ...extraIntervals],
      };
    }
  }

  return doJson;
}
