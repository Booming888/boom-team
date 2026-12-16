import { OrgConfig } from "@pulselite/protocol";
import { applyOrgConfigToVault, db } from "./db";
import { webrtcSync } from "./webrtcSync";

export const DEFAULT_API_BASE_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL || "https://pulselite-web.pages.dev";

export function resolveApiBaseUrl(signalingUrl?: string | null): string {
  const raw = (signalingUrl || DEFAULT_API_BASE_URL).trim();
  const normalized = raw.includes(".workers.dev")
    ? "https://pulselite-web.pages.dev"
    : raw || "https://pulselite-web.pages.dev";
  return normalized.replace(/\/$/, "");
}

export async function pullRemoteOrgConfig(): Promise<OrgConfig | null> {
  const session = await db.sessions.get("active");
  if (!session?.signalingUrl || !session?.token || session.token === "sim-jwt-token") {
    return null;
  }
  const baseUrl = resolveApiBaseUrl(session.signalingUrl);
  const res = await fetch(`${baseUrl}/api/org/config`, {
    headers: { Authorization: `Bearer ${session.token}` },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { ok?: boolean; config?: OrgConfig };
  if (!json.ok || !json.config) return null;
  const latestSelf =
    json.config.members.find((m) => m.id === session.currentUser.id) ?? session.currentUser;
  await applyOrgConfigToVault(json.config, session.token, latestSelf, baseUrl);
  return json.config;
}

export async function pushCurrentVaultConfigToRemote(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const [session, members, projects, tasks, appRules] = await Promise.all([
    db.sessions.get("active"),
    db.members.toArray(),
    db.projects.toArray(),
    db.tasks.toArray(),
    db.appRules.toArray(),
  ]);
  if (!session) return { ok: false, error: "No active session" };

  // Also notify any currently connected WebRTC agents
  await webrtcSync.broadcastOrgConfig();

  if (!session.signalingUrl || !session.token || session.token === "sim-jwt-token") {
    return { ok: true };
  }

  try {
    const baseUrl = resolveApiBaseUrl(session.signalingUrl);
    const res = await fetch(`${baseUrl}/api/org/config`, {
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
        policy: session.policy,
        teams: session.teams ?? [{ id: "default", name: "Core Team" }],
        members,
        projects,
        tasks,
        appRules,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}
