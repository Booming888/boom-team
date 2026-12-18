import { normalizeTrackingPolicy, OrgConfig } from "@pulselite/protocol";
import { applyOrgConfigToVault, db, isOrgConfigFresh } from "./db";
import { OrgConfigBroadcastResult, webrtcSync } from "./webrtcSync";

export const DIRECT_WORKER_API_URL = "https://pulselite-signaling.bentleyhsh88.workers.dev";
export const FALLBACK_PAGES_API_URL = "https://pulselite-web.pages.dev";

export const DEFAULT_API_BASE_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL || DIRECT_WORKER_API_URL;

let stickyFallbackToPages = false;

export function resolveApiBaseUrl(signalingUrl?: string | null): string {
  const raw = (signalingUrl || "").trim().replace(/\/$/, "");
  if (raw && (raw.startsWith("http://localhost:") || raw.startsWith("http://127.0.0.1:"))) {
    return raw;
  }
  if (stickyFallbackToPages) {
    return FALLBACK_PAGES_API_URL;
  }
  return DIRECT_WORKER_API_URL;
}

/**
 * Direct 1-hop edge fetch (`pulselite-signaling.bentleyhsh88.workers.dev`) that eliminates
 * the Cloudflare Pages Function middleman hop (-150 ms TTFB & 50% lower Worker quota under load),
 * while automatically failing over to same-origin Pages Functions (`pulselite-web.pages.dev`)
 * if a regional ISP blocks `*.workers.dev`.
 */
export async function smartEdgeFetch(
  pathAndQuery: string,
  init?: RequestInit,
  explicitBaseUrl?: string | null
): Promise<{ res: Response; baseUrl: string }> {
  const path = pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`;
  const primary = resolveApiBaseUrl(explicitBaseUrl);
  const isLocal =
    primary.startsWith("http://localhost:") || primary.startsWith("http://127.0.0.1:");

  try {
    const res = await fetch(`${primary}${path}`, init);
    return { res, baseUrl: primary };
  } catch (err) {
    if (!isLocal && primary !== FALLBACK_PAGES_API_URL) {
      stickyFallbackToPages = true;
      const res = await fetch(`${FALLBACK_PAGES_API_URL}${path}`, init);
      return { res, baseUrl: FALLBACK_PAGES_API_URL };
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
