import {
  FeedbackCategory,
  FeedbackItemRecord,
  FeedbackPriority,
  normalizeTrackingPolicy,
  OrgConfig,
  SupportedAppLang,
} from "@pulselite/protocol";
import {
  applyOrgConfigToVault,
  db,
  isOrgConfigFresh,
  markOwnerCustomRulesCloudSynced,
} from "./db";
import { OrgConfigBroadcastResult, webrtcSync } from "./webrtcSync";

export const DIRECT_WORKER_API_URL = "https://pulselite-signaling.bentleyhsh88.workers.dev";
export const FALLBACK_PAGES_API_URL = "https://pulselite-web.pages.dev";
export const BOOMTEAM_PAGES_API_URL = "https://boomteam-web.pages.dev";

export const DEFAULT_API_BASE_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL || DIRECT_WORKER_API_URL;

let stickyFallbackToPages = false;

function resolvePagesProxyOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    const origin = window.location.origin;
    if (
      origin === BOOMTEAM_PAGES_API_URL ||
      origin === FALLBACK_PAGES_API_URL ||
      /^https:\/\/[a-z0-9-]+\.(?:pulselite-web|boomteam-web)\.pages\.dev$/i.test(origin)
    ) {
      return origin;
    }
  }
  return FALLBACK_PAGES_API_URL;
}

export function isHostedOnPagesOrigin(): boolean {
  if (typeof window === "undefined" || !window.location?.origin) return false;
  const origin = window.location.origin;
  return (
    origin === BOOMTEAM_PAGES_API_URL ||
    origin === FALLBACK_PAGES_API_URL ||
    /^https:\/\/[a-z0-9-]+\.(?:pulselite-web|boomteam-web)\.pages\.dev$/i.test(origin)
  );
}

export function resolveApiBaseUrl(signalingUrl?: string | null): string {
  const raw = (signalingUrl || "").trim().replace(/\/$/, "");
  if (raw && (raw.startsWith("http://localhost:") || raw.startsWith("http://127.0.0.1:"))) {
    return raw;
  }
  // When running on pulselite-web.pages.dev or boomteam-web.pages.dev, ALWAYS prefer same-origin
  // so iPhone / iPad / mobile carriers reuse the open HTTP/2/3 TLS socket with 0 DNS, 0 CORS preflight,
  // and 0 *.workers.dev mobile ISP blackholes.
  if (isHostedOnPagesOrigin() || stickyFallbackToPages) {
    return resolvePagesProxyOrigin();
  }
  return DIRECT_WORKER_API_URL;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  if (init?.signal || typeof AbortController === "undefined") {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Same-origin primary edge fetch when hosted on Cloudflare Pages (`pulselite-web.pages.dev` or
 * `boomteam-web.pages.dev`) so mobile phones never block on `*.workers.dev` or pay CORS preflight
 * round-trips, with automatic bounded-timeout failover across edge origins.
 */
export async function smartEdgeFetch(
  pathAndQuery: string,
  init?: RequestInit,
  explicitBaseUrl?: string | null
): Promise<{ res: Response; baseUrl: string }> {
  const path = pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`;
  const rawExplicit = (explicitBaseUrl || "").trim().replace(/\/$/, "");
  const isLocal =
    rawExplicit.startsWith("http://localhost:") || rawExplicit.startsWith("http://127.0.0.1:");

  if (isLocal) {
    const res = await fetchWithTimeout(`${rawExplicit}${path}`, init, 12_000);
    return { res, baseUrl: rawExplicit };
  }

  // Hosted on Cloudflare Pages: use same-origin `/api/*` first for ALL endpoints (login, live-sync, config)
  if (isHostedOnPagesOrigin()) {
    const sameOrigin = resolvePagesProxyOrigin();
    try {
      const res = await fetchWithTimeout(`${sameOrigin}${path}`, init, 9_000);
      return { res, baseUrl: sameOrigin };
    } catch {
      const res = await fetchWithTimeout(`${DIRECT_WORKER_API_URL}${path}`, init, 6_000);
      return { res, baseUrl: DIRECT_WORKER_API_URL };
    }
  }

  const primary = resolveApiBaseUrl(explicitBaseUrl);
  try {
    const res = await fetchWithTimeout(`${primary}${path}`, init, 3_800);
    return { res, baseUrl: primary };
  } catch (err) {
    const fallbackOrigin = resolvePagesProxyOrigin();
    if (primary !== fallbackOrigin) {
      stickyFallbackToPages = true;
      const res = await fetchWithTimeout(`${fallbackOrigin}${path}`, init, 9_000);
      return { res, baseUrl: fallbackOrigin };
    }
    throw err;
  }
}

export async function pullRemoteOrgConfig(options?: {
  force?: boolean;
}): Promise<OrgConfig | null> {
  if (!options?.force && isOrgConfigFresh(45_000)) {
    return null;
  }
  const session = await db.sessions.get("active");
  if (!session?.token || session.token === "sim-jwt-token") {
    return null;
  }
  const { res, baseUrl } = await smartEdgeFetch(
    "/api/org/config",
    {
      headers: { Authorization: `Bearer ${session.token}` },
    },
    session.signalingUrl
  );
  if (!res.ok) return null;
  const json = (await res.json()) as { ok?: boolean; config?: OrgConfig };
  if (!json.ok || !json.config) return null;
  const latestSelf =
    json.config.members.find((m) => m.id === session.currentUser.id) ?? session.currentUser;
  await applyOrgConfigToVault(json.config, session.token, latestSelf, baseUrl);
  return json.config;
}

export async function pushCurrentVaultConfigToRemote(options?: {
  agentLockPassword?: string | null;
  clearAgentLockPassword?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  config?: OrgConfig;
  agentPush?: OrgConfigBroadcastResult;
}> {
  const [session, members, projects, tasks, appRules] = await Promise.all([
    db.sessions.get("active"),
    db.members.toArray(),
    db.projects.toArray(),
    db.tasks.toArray(),
    db.appRules.toArray(),
  ]);
  if (!session) return { ok: false, error: "No active session" };

  const normalizedPolicy = normalizeTrackingPolicy(session.policy);

  // Also notify any currently connected WebRTC agents (include latest policy hash)
  if (
    !session.policy.agentLockPasswordHash ||
    session.policy.hasAgentLockPassword !== normalizedPolicy.hasAgentLockPassword
  ) {
    await db.sessions.update("active", { policy: normalizedPolicy });
  }

  if (!session.token || session.token === "sim-jwt-token") {
    return { ok: false, error: "No authenticated cloud session is available" };
  }

  try {
    const { res, baseUrl } = await smartEdgeFetch(
      "/api/org/config",
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          name: session.orgName,
          setupCompleted: session.setupCompleted ?? false,
          expectedSeats: session.expectedSeats ?? Math.max(5, members.length),
          onboardingStep: session.onboardingStep ?? (session.setupCompleted ? 4 : 1),
          onboardingCompletedAt: session.onboardingCompletedAt ?? null,
          rulesVersion: session.rulesVersion ?? 1,
          policy: normalizedPolicy,
          ...(options?.clearAgentLockPassword ? { clearAgentLockPassword: true } : {}),
          ...(options?.agentLockPassword ? { agentLockPassword: options.agentLockPassword } : {}),
          teams: session.teams ?? [{ id: "default", name: "Core Team" }],
          members,
          projects,
          tasks,
          appRules,
        }),
      },
      session.signalingUrl
    );
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      config?: OrgConfig;
    };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    if (json.config) {
      markOwnerCustomRulesCloudSynced(session.orgId);
      const latestSelf =
        json.config.members.find((m) => m.id === session.currentUser.id) ?? session.currentUser;
      await applyOrgConfigToVault(json.config, session.token, latestSelf, baseUrl);
    }
    const agentPush = await webrtcSync.broadcastOrgConfig(
      Boolean(options?.agentLockPassword || options?.clearAgentLockPassword)
    );
    return { ok: true, config: json.config, agentPush };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

export async function fetchWorkspaceFeedback(): Promise<FeedbackItemRecord[]> {
  const session = await db.sessions.get("active");
  if (!session?.token || session.token === "sim-jwt-token") {
    return [];
  }
  try {
    const { res } = await smartEdgeFetch(
      "/api/org/feedback",
      { headers: { Authorization: `Bearer ${session.token}` } },
      session.signalingUrl
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { ok?: boolean; items?: FeedbackItemRecord[] };
    return json.ok && Array.isArray(json.items) ? json.items : [];
  } catch {
    return [];
  }
}

export async function submitWorkspaceFeedback(payload: {
  category: FeedbackCategory;
  priority: FeedbackPriority;
  message: string;
  pagePath?: string;
  lang?: SupportedAppLang;
}): Promise<{ ok: boolean; item?: FeedbackItemRecord; error?: string }> {
  const session = await db.sessions.get("active");
  if (!session?.token || session.token === "sim-jwt-token") {
    return { ok: false, error: "Sign in to your company workspace to send feedback to the product team." };
  }
  try {
    const { res } = await smartEdgeFetch(
      "/api/org/feedback",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify(payload),
      },
      session.signalingUrl
    );
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      item?: FeedbackItemRecord;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.item) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    return { ok: true, item: json.item };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}
