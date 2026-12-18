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
const INTERVAL_KV_WRITE_COOLDOWN_SEC = 360; // At most 1 KV write per 6 min for routine heartbeats (<140 writes/day)
const SCREENSHOT_KV_WRITE_COOLDOWN_SEC = 120; // Prioritize persisting new screenshots (<120 writes/day)
const DO_SNAPSHOT_MIRROR_COOLDOWN_SEC = 1800; // Mirror healthy DO presence to KV at most once per 30 min
const KV_QUOTA_BACKOFF_MS = 180_000;
const ONLINE_WINDOW_SEC = 360;
const MAX_FALLBACK_INTERVALS = 3000;
const MAX_FALLBACK_SHOTS = 180;
const MAX_FALLBACK_SHOTS_PER_EMPLOYEE = 36;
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
let kvWriteBlockedUntilMs = 0;
const DO_CIRCUIT_COOLDOWN_MS = 5 * 60 * 1000;

export function isDoCircuitOpen(): boolean {
  return Date.now() < doDurationCircuitOpenUntilMs;
}

export function resetFallbackCircuitsForTest(clearCache = false): void {
  doDurationCircuitOpenUntilMs = 0;
  kvWriteBlockedUntilMs = 0;
  if (clearCache) {
    isolateFallbackCache.clear();
  }
}

export function tripDoCircuitIfQuotaError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (/exceeded allowed|quota|free tier|overloaded|rows_written|rows written/i.test(msg)) {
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

/**
 * Generates a wall-clock-anchored monotonic sequence ID (`<= 1.8e12 << Number.MAX_SAFE_INTEGER`)
 * so even a cold Worker isolate hydrating an older throttled KV snapshot always assigns a sequence
 * strictly greater than any cursor a browser received from another edge isolate!
 */
function nextFallbackSeq(prevSeq: number): number {
  return Math.max((Number(prevSeq) || 0) + 1, Date.now());
}

function pruneScreenshotsFairly(shots: SequencedScreenshot[]): SequencedScreenshot[] {
  if (shots.length <= MAX_FALLBACK_SHOTS) {
    const counts = new Map<string, number>();
    let anyOverPerEmp = false;
    for (const s of shots) {
      const c = (counts.get(s.employeeId) ?? 0) + 1;
      counts.set(s.employeeId, c);
      if (c > MAX_FALLBACK_SHOTS_PER_EMPLOYEE) {
        anyOverPerEmp = true;
        break;
      }
    }
    if (!anyOverPerEmp) return shots;
  }

  // Keep newest MAX_FALLBACK_SHOTS_PER_EMPLOYEE per employee first so one busy workstation never evicts teammates
  const newestFirst = [...shots].sort((a, b) => b.capturedAt - a.capturedAt || b.seq - a.seq);
  const perEmpCount = new Map<string, number>();
  const kept: SequencedScreenshot[] = [];
  for (const s of newestFirst) {
    const used = perEmpCount.get(s.employeeId) ?? 0;
    if (used >= MAX_FALLBACK_SHOTS_PER_EMPLOYEE) continue;
    perEmpCount.set(s.employeeId, used + 1);
    kept.push(s);
    if (kept.length >= MAX_FALLBACK_SHOTS) break;
  }
  return kept.sort((a, b) => a.seq - b.seq);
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
      // Preserve fresher in-memory isolate state if this isolate already ingested newer deltas
      if (
        cached &&
        cached.store.ivSeq >= hydrated.ivSeq &&
        cached.store.shotSeq >= hydrated.shotSeq &&
        cached.store.manualSeq >= hydrated.manualSeq
      ) {
        for (const [empId, hydPres] of Object.entries(hydrated.presence)) {
          const curPres = cached.store.presence[empId];
          if (!curPres || hydPres.lastSeenAt > curPres.lastSeenAt) {
            cached.store.presence[empId] = hydPres;
          }
        }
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
  writeKind: "presence" | "interval" | "evidence"
): Promise<{ persisted: boolean; quotaBlocked: boolean }> {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  isolateFallbackCache.set(orgId, { store, loadedAtMs: nowMs });

  if (nowMs < kvWriteBlockedUntilMs) {
    return { persisted: false, quotaBlocked: true };
  }

  const cooldownSec =
    writeKind === "evidence" ? SCREENSHOT_KV_WRITE_COOLDOWN_SEC : INTERVAL_KV_WRITE_COOLDOWN_SEC;

  if (store.lastKvWriteAt > 0 && nowSec - store.lastKvWriteAt < cooldownSec) {
    return { persisted: true, quotaBlocked: false };
  }

  const prevWriteAt = store.lastKvWriteAt;
  store.lastKvWriteAt = nowSec;
  try {
    await env.ORG_CONFIG_KV.put(fallbackKvKey(orgId), JSON.stringify(store), {
      expirationTtl: KV_FALLBACK_TTL_SEC,
    });
    return { persisted: true, quotaBlocked: false };
  } catch {
    store.lastKvWriteAt = prevWriteAt;
    kvWriteBlockedUntilMs = Date.now() + KV_QUOTA_BACKOFF_MS;
    return { persisted: false, quotaBlocked: true };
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

export type AgentSyncFallbackResult =
  | {
      ok: true;
      status: 200;
      syncedAt: number;
      dataVersion: number;
      relay: "kv_fallback";
      ackThumbnails: true;
    }
  | {
      ok: false;
      status: 503;
      transientQuota: true;
      ackThumbnails: false;
      error: string;
      relay: "kv_fallback_ram";
    };

export async function handleAgentSyncKvFallback(
  env: Env,
  claims: JwtClaims,
  payload: AgentSyncFallbackPayload
): Promise<AgentSyncFallbackResult> {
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

  let writeKind: "presence" | "interval" | "evidence" = "presence";
  let hasNewThumbnails = false;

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
      store.ivSeq = nextFallbackSeq(store.ivSeq);
      writeKind = "interval";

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

  const incomingThumbCount = Array.isArray(payload.thumbnails) ? payload.thumbnails.length : 0;
  if (incomingThumbCount > 0 && Array.isArray(payload.thumbnails)) {
    const existingIds = new Set(store.screenshots.map((s) => s.id));
    for (const sh of payload.thumbnails) {
      if (!sh.id) continue;
      hasNewThumbnails = true;
      writeKind = "evidence";
      if (existingIds.has(sh.id)) continue;
      existingIds.add(sh.id);
      store.shotSeq = nextFallbackSeq(store.shotSeq);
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
    store.screenshots = pruneScreenshotsFairly(store.screenshots);
  }

  if (Array.isArray(payload.manualRequests) && payload.manualRequests.length > 0) {
    for (const mr of payload.manualRequests) {
      if (!mr.id) continue;
      store.manualSeq = nextFallbackSeq(store.manualSeq);
      writeKind = "evidence";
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

  const persistRes = await persistFallbackStore(env, claims.orgId, store, writeKind);

  // If BOTH DO SQLite and KV durable writes are temporarily blocked by daily quota AND this batch
  // carried screenshot evidence, keep the screenshot live in isolate RAM for real-time dashboards
  // while returning 503 so desktop agents (including v1.1.6) do NOT advance edge_shot_ts until durable storage commits.
  if (hasNewThumbnails && persistRes.quotaBlocked && !persistRes.persisted) {
    return {
      ok: false,
      status: 503,
      transientQuota: true,
      ackThumbnails: false,
      error: "Cloud durable write quota temporarily saturated; live RAM updated, retry durable commit.",
      relay: "kv_fallback_ram",
    };
  }

  const dataVersion = store.ivSeq + store.shotSeq + store.manualSeq;
  return {
    ok: true,
    status: 200,
    syncedAt: now,
    dataVersion,
    relay: "kv_fallback",
    ackThumbnails: true,
  };
}

export async function ingestMirroredScreenshotsFallback(
  env: Env,
  orgId: string,
  screenshots: ScreenshotMeta[]
): Promise<number> {
  if (screenshots.length === 0) return 0;
  const store = await loadFallbackStore(env, orgId);
  const existingIds = new Set(store.screenshots.map((s) => s.id));
  let added = 0;
  for (const sh of screenshots) {
    if (!sh?.id || !sh.employeeId || existingIds.has(sh.id)) continue;
    existingIds.add(sh.id);
    store.shotSeq = nextFallbackSeq(store.shotSeq);
    added += 1;
    store.screenshots.push({
      id: sh.id,
      employeeId: sh.employeeId,
      capturedAt: Number(sh.capturedAt) || Math.floor(Date.now() / 1000),
      activeApp: sh.activeApp ?? null,
      activeDomain: sh.activeDomain ?? null,
      isBlurred: sh.isBlurred !== false,
      thumbBase64: sh.thumbBase64 ?? undefined,
      seq: store.shotSeq,
    });
  }
  if (added > 0) {
    store.screenshots = pruneScreenshotsFairly(store.screenshots);
    await persistFallbackStore(env, orgId, store, "evidence");
  }
  return added;
}

function selectFastBootScreenshots(
  allVisible: ScreenshotMeta[],
  nowSec: number
): ScreenshotMeta[] {
  if (allVisible.length <= 36) return allVisible;
  const sortedDesc = [...allVisible].sort((a, b) => b.capturedAt - a.capturedAt);
  const recentCutoff = nowSec - 86400;
  const chosen = new Map<string, ScreenshotMeta>();
  const representedEmps = new Set<string>();

  for (const sh of sortedDesc) {
    if (sh.capturedAt >= recentCutoff && chosen.size < 36) {
      chosen.set(sh.id, sh);
      representedEmps.add(sh.employeeId);
    }
  }
  for (const sh of sortedDesc) {
    if (!representedEmps.has(sh.employeeId)) {
      representedEmps.add(sh.employeeId);
      chosen.set(sh.id, sh);
    }
  }
  return Array.from(chosen.values());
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

  const hasExplicitFbParams =
    searchParams.has("fbIvSeq") ||
    searchParams.has("fbShotSeq") ||
    searchParams.has("fbManualSeq");

  const rawIv = Math.max(0, Number(searchParams.get("ivSeq") || "0") || 0);
  const rawShot = Math.max(0, Number(searchParams.get("shotSeq") || "0") || 0);
  const rawManual = Math.max(0, Number(searchParams.get("manualSeq") || "0") || 0);

  let reqFbIvSeq = hasExplicitFbParams
    ? Math.max(0, Number(searchParams.get("fbIvSeq") || "0") || 0)
    : rawIv;
  let reqFbShotSeq = hasExplicitFbParams
    ? Math.max(0, Number(searchParams.get("fbShotSeq") || "0") || 0)
    : rawShot;
  let reqFbManualSeq = hasExplicitFbParams
    ? Math.max(0, Number(searchParams.get("fbManualSeq") || "0") || 0)
    : rawManual;

  if (reqFbIvSeq > store.ivSeq) reqFbIvSeq = 0;
  if (reqFbShotSeq > store.shotSeq) reqFbShotSeq = 0;
  if (reqFbManualSeq > store.manualSeq) reqFbManualSeq = 0;

  const dataVersion = store.ivSeq + store.shotSeq + store.manualSeq;
  const isAllAdmin = claims.role === "owner" || claims.role === "admin";

  const isRecentShotsSweep = searchParams.get("recentShots") === "1";
  if (isRecentShotsSweep) {
    const recentCutoff = now - 36 * 3600;
    const screenshots = store.screenshots
      .filter(
        (s) =>
          s.capturedAt >= recentCutoff && (isAllAdmin || allowedIds.has(s.employeeId))
      )
      .map(({ seq: _seq, ...rest }) => rest);
    return {
      ok: true,
      unchanged: false,
      recentShotsSweep: true,
      recentShotCutoff: recentCutoff,
      hasMore: false,
      relay: "kv_fallback",
      peers,
      intervals: [],
      screenshots,
      manualRequests: [],
      cursors: {
        ivSeq: rawIv,
        shotSeq: rawShot,
        manualSeq: rawManual,
        fbIvSeq: reqFbIvSeq,
        fbShotSeq: store.shotSeq,
        fbManualSeq: reqFbManualSeq,
        dataVersion,
      },
    };
  }

  if (
    reqFbIvSeq >= store.ivSeq &&
    reqFbShotSeq >= store.shotSeq &&
    reqFbManualSeq >= store.manualSeq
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
        ivSeq: hasExplicitFbParams ? rawIv : store.ivSeq,
        shotSeq: hasExplicitFbParams ? rawShot : store.shotSeq,
        manualSeq: hasExplicitFbParams ? rawManual : store.manualSeq,
        fbIvSeq: store.ivSeq,
        fbShotSeq: store.shotSeq,
        fbManualSeq: store.manualSeq,
        dataVersion,
      },
    };
  }

  const intervals: ActivityInterval[] = store.intervals
    .filter((r) => r.seq > reqFbIvSeq && (isAllAdmin || allowedIds.has(r.employeeId)))
    .map(({ seq: _seq, ...rest }) => rest);

  const allMatchingShots: ScreenshotMeta[] = store.screenshots
    .filter((s) => s.seq > reqFbShotSeq && (isAllAdmin || allowedIds.has(s.employeeId)))
    .map(({ seq: _seq, ...rest }) => rest);

  const isFastBoot =
    searchParams.get("fast") === "1" && rawIv === 0 && rawShot === 0 && reqFbShotSeq === 0;
  const screenshots = isFastBoot
    ? selectFastBootScreenshots(allMatchingShots, now)
    : allMatchingShots;
  const truncatedFastShots = isFastBoot && screenshots.length < allMatchingShots.length;

  const manualRequests: ManualTimeRequest[] = store.manualRequests
    .filter((m) => m.seq > reqFbManualSeq && (isAllAdmin || allowedIds.has(m.employeeId)))
    .map(({ seq: _seq, ...rest }) => rest);

  return {
    ok: true,
    unchanged: false,
    ...(isFastBoot ? { fastBoot: true } : {}),
    hasMore: truncatedFastShots,
    relay: "kv_fallback",
    peers,
    intervals,
    screenshots,
    manualRequests,
    cursors: {
      ivSeq: hasExplicitFbParams ? rawIv : store.ivSeq,
      shotSeq: hasExplicitFbParams ? rawShot : truncatedFastShots ? 0 : store.shotSeq,
      manualSeq: hasExplicitFbParams ? rawManual : store.manualSeq,
      fbIvSeq: store.ivSeq,
      fbShotSeq: truncatedFastShots ? 0 : store.shotSeq,
      fbManualSeq: store.manualSeq,
      dataVersion,
    },
  };
}

/**
 * Overlays any failover presence, intervals, screenshots, and manual time requests onto
 * a Durable Object `/do/live-sync` response (including `unchanged === true` and `fast === "1"`!)
 * so DO read/write split-brains (where DO SQLite SELECTs succeed while DO INSERTs failed over to KV/RAM)
 * NEVER hide post-quota screenshots, intervals, or live employee status.
 */
export async function overlayFallbackOnDoLiveSync(
  env: Env,
  claims: JwtClaims,
  searchParams: URLSearchParams,
  doJson: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const store = await loadFallbackStore(env, claims.orgId);
  const nowSec = Math.floor(Date.now() / 1000);

  const canSeeEmployee = (empId: string, teamId: string): boolean => {
    if (claims.role === "owner" || claims.role === "admin") return true;
    if (claims.role === "team_manager") return teamId === claims.teamId;
    return empId === claims.sub;
  };
  const isAllAdmin = claims.role === "owner" || claims.role === "admin";

  const doPeers = Array.isArray(doJson.peers) ? (doJson.peers as PeerPresence[]) : [];
  const doIntervals = Array.isArray(doJson.intervals)
    ? (doJson.intervals as ActivityInterval[])
    : [];
  const doShots = Array.isArray(doJson.screenshots)
    ? (doJson.screenshots as ScreenshotMeta[])
    : [];
  const doManual = Array.isArray(doJson.manualRequests)
    ? (doJson.manualRequests as ManualTimeRequest[])
    : [];

  // 1. Merge live presence: whichever source (DO vs Fallback) saw the employee more recently wins!
  const mergedPeersByEmp = new Map<string, PeerPresence>();
  const allowedIds = new Set<string>();
  let updatedPresenceMirror = false;

  for (const p of doPeers) {
    if (!p?.employeeId) continue;
    mergedPeersByEmp.set(p.employeeId, p);
    allowedIds.add(p.employeeId);
    const prev = store.presence[p.employeeId];
    if (!prev || p.lastSeenAt > prev.lastSeenAt) {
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
      updatedPresenceMirror = true;
    }
  }

  for (const p of Object.values(store.presence)) {
    if (!canSeeEmployee(p.employeeId, p.teamId)) continue;
    allowedIds.add(p.employeeId);
    const existing = mergedPeersByEmp.get(p.employeeId);
    if (!existing || p.lastSeenAt >= existing.lastSeenAt) {
      const isOnline = nowSec - p.lastSeenAt <= ONLINE_WINDOW_SEC;
      mergedPeersByEmp.set(p.employeeId, {
        peerId: existing?.peerId || `edge_${p.employeeId}`,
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
        agentVersion: p.agentVersion ?? existing?.agentVersion ?? null,
        projectId: p.projectId,
        todayActiveSec: Math.max(p.todayActiveSec, existing?.todayActiveSec ?? 0),
        lastSeenAt: p.lastSeenAt,
      });
    }
  }

  isolateFallbackCache.set(claims.orgId, { store, loadedAtMs: Date.now() });
  if (
    updatedPresenceMirror &&
    Date.now() >= kvWriteBlockedUntilMs &&
    nowSec - store.lastKvWriteAt >= DO_SNAPSHOT_MIRROR_COOLDOWN_SEC
  ) {
    store.lastKvWriteAt = nowSec;
    try {
      await env.ORG_CONFIG_KV.put(fallbackKvKey(claims.orgId), JSON.stringify(store), {
        expirationTtl: KV_FALLBACK_TTL_SEC,
      });
    } catch {
      kvWriteBlockedUntilMs = Date.now() + KV_QUOTA_BACKOFF_MS;
    }
  }

  const doCursors =
    doJson.cursors && typeof doJson.cursors === "object"
      ? (doJson.cursors as Record<string, unknown>)
      : {};
  const doIvSeq = Number(doCursors.ivSeq ?? 0) || 0;
  const doShotSeq = Number(doCursors.shotSeq ?? 0) || 0;
  const doManualSeq = Number(doCursors.manualSeq ?? 0) || 0;
  const doDataVersion = Number(doCursors.dataVersion ?? 0) || 0;
  const fbDataVersion = store.ivSeq + store.shotSeq + store.manualSeq;
  const compositeDataVersion = doDataVersion > 0 ? doDataVersion + fbDataVersion : fbDataVersion;

  // 2. Check independent failover sequence cursors (fbIvSeq, fbShotSeq, fbManualSeq)
  const hasExplicitFbParams =
    searchParams.has("fbIvSeq") ||
    searchParams.has("fbShotSeq") ||
    searchParams.has("fbManualSeq");
  const clientV = Number(searchParams.get("v") || "0") || 0;
  const isColdReq =
    (Number(searchParams.get("ivSeq") || "0") || 0) === 0 &&
    (Number(searchParams.get("shotSeq") || "0") || 0) === 0;

  let reqFbIvSeq = hasExplicitFbParams
    ? Math.max(0, Number(searchParams.get("fbIvSeq") || "0") || 0)
    : isColdReq || clientV !== compositeDataVersion
      ? 0
      : store.ivSeq;
  let reqFbShotSeq = hasExplicitFbParams
    ? Math.max(0, Number(searchParams.get("fbShotSeq") || "0") || 0)
    : isColdReq || clientV !== compositeDataVersion
      ? 0
      : store.shotSeq;
  let reqFbManualSeq = hasExplicitFbParams
    ? Math.max(0, Number(searchParams.get("fbManualSeq") || "0") || 0)
    : isColdReq || clientV !== compositeDataVersion
      ? 0
      : store.manualSeq;

  if (reqFbIvSeq > store.ivSeq) reqFbIvSeq = 0;
  if (reqFbShotSeq > store.shotSeq) reqFbShotSeq = 0;
  if (reqFbManualSeq > store.manualSeq) reqFbManualSeq = 0;

  const hasFbDelta =
    reqFbIvSeq < store.ivSeq ||
    reqFbShotSeq < store.shotSeq ||
    reqFbManualSeq < store.manualSeq;

  const mergedPeers = Array.from(mergedPeersByEmp.values());

  const isRecentShotsSweep = searchParams.get("recentShots") === "1";
  if (isRecentShotsSweep) {
    const cutoff =
      typeof doJson.recentShotCutoff === "number" && doJson.recentShotCutoff > 0
        ? doJson.recentShotCutoff
        : nowSec - 36 * 3600;
    const doShotIds = new Set(doShots.map((s) => s.id));
    const extraSweepShots: ScreenshotMeta[] = store.screenshots
      .filter(
        (s) =>
          s.capturedAt >= cutoff &&
          (isAllAdmin || allowedIds.has(s.employeeId)) &&
          !doShotIds.has(s.id)
      )
      .map(({ seq: _seq, ...rest }) => rest);
    return {
      ...doJson,
      unchanged: false,
      peers: mergedPeers,
      screenshots: [...doShots, ...extraSweepShots],
      cursors: {
        ...doCursors,
        ivSeq: doIvSeq,
        shotSeq: doShotSeq,
        manualSeq: doManualSeq,
        fbIvSeq: reqFbIvSeq,
        fbShotSeq: store.shotSeq,
        fbManualSeq: reqFbManualSeq,
        dataVersion: compositeDataVersion,
      },
    };
  }

  if (!hasFbDelta) {
    return {
      ...doJson,
      peers: mergedPeers,
      cursors: {
        ...doCursors,
        ivSeq: doIvSeq,
        shotSeq: doShotSeq,
        manualSeq: doManualSeq,
        fbIvSeq: store.ivSeq,
        fbShotSeq: store.shotSeq,
        fbManualSeq: store.manualSeq,
        dataVersion: compositeDataVersion,
      },
    };
  }

  const doIvKeys = new Set(doIntervals.map((iv) => `${iv.employeeId}:${iv.startedAt}`));
  const extraIntervals: ActivityInterval[] = store.intervals
    .filter(
      (r) =>
        r.seq > reqFbIvSeq &&
        (isAllAdmin || allowedIds.has(r.employeeId)) &&
        !doIvKeys.has(`${r.employeeId}:${r.startedAt}`)
    )
    .map(({ seq: _seq, ...rest }) => rest);

  const doShotIds = new Set(doShots.map((s) => s.id));
  const allExtraShots: ScreenshotMeta[] = store.screenshots
    .filter(
      (s) =>
        s.seq > reqFbShotSeq &&
        (isAllAdmin || allowedIds.has(s.employeeId)) &&
        !doShotIds.has(s.id)
    )
    .map(({ seq: _seq, ...rest }) => rest);

  const isFastBoot = searchParams.get("fast") === "1" && isColdReq;
  const combinedShotsRaw = [...doShots, ...allExtraShots];
  const mergedShots = isFastBoot
    ? selectFastBootScreenshots(combinedShotsRaw, nowSec)
    : combinedShotsRaw;
  const truncatedFbShots = isFastBoot && mergedShots.length < combinedShotsRaw.length;

  const doManualIds = new Set(doManual.map((m) => m.id));
  const extraManual: ManualTimeRequest[] = store.manualRequests
    .filter(
      (m) =>
        m.seq > reqFbManualSeq &&
        (isAllAdmin || allowedIds.has(m.employeeId)) &&
        !doManualIds.has(m.id)
    )
    .map(({ seq: _seq, ...rest }) => rest);

  const hasAnyPayloadRows =
    !doJson.unchanged ||
    extraIntervals.length > 0 ||
    allExtraShots.length > 0 ||
    extraManual.length > 0;

  return {
    ...doJson,
    unchanged: !hasAnyPayloadRows && !hasFbDelta,
    hasMore: Boolean(doJson.hasMore) || truncatedFbShots,
    peers: mergedPeers,
    intervals: [...doIntervals, ...extraIntervals],
    screenshots: mergedShots,
    manualRequests: [...doManual, ...extraManual],
    cursors: {
      ...doCursors,
      ivSeq: doIvSeq,
      shotSeq: doShotSeq,
      manualSeq: doManualSeq,
      fbIvSeq: store.ivSeq,
      fbShotSeq: truncatedFbShots ? 0 : store.shotSeq,
      fbManualSeq: store.manualSeq,
      dataVersion: Boolean(doJson.hasMore) || truncatedFbShots ? 0 : compositeDataVersion,
    },
  };
}
