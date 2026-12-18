"use client";

import { useEffect, useState } from "react";

export const LATEST_AGENT_VERSION = "1.2.1";
export const GITHUB_REPO_SLUG = "Booming888/boom-team";

export interface AgentReleaseAssets {
  version: string;
  tag: string;
  windowsUrl: string;
  windowsFile: string;
  macUrl: string;
  macFile: string;
  linuxUrl: string;
  linuxFile: string;
}

export function buildReleaseAssetsForVersion(version: string): AgentReleaseAssets {
  const cleanVer = version.replace(/^agent-v/, "").replace(/^v/, "").trim() || LATEST_AGENT_VERSION;
  const tag = `agent-v${cleanVer}`;
  const base = `https://github.com/${GITHUB_REPO_SLUG}/releases/download/${tag}`;
  const winFile = `BOOM-TEAM_${cleanVer}_x64-setup.exe`;
  const macFile = `BOOM-TEAM_${cleanVer}_universal.dmg`;
  const linFile = `BOOM-TEAM_${cleanVer}_amd64.AppImage`;
  return {
    version: cleanVer,
    tag,
    windowsUrl: `${base}/${winFile}`,
    windowsFile: winFile,
    macUrl: `${base}/${macFile}`,
    macFile,
    linuxUrl: `${base}/${linFile}`,
    linuxFile: linFile,
  };
}

export const DEFAULT_AGENT_RELEASE: AgentReleaseAssets =
  buildReleaseAssetsForVersion(LATEST_AGENT_VERSION);

const SESSION_CACHE_KEY = "boomteam_latest_release_v1";
const CACHE_TTL_MS = 15 * 60 * 1000;

let cachedRelease: { data: AgentReleaseAssets; fetchedAt: number } | null = null;
let inflightPromise: Promise<AgentReleaseAssets> | null = null;

interface GithubReleaseApiAsset {
  name?: string;
  browser_download_url?: string;
}

interface GithubReleaseApiJson {
  tag_name?: string;
  assets?: GithubReleaseApiAsset[];
}

function readSessionCache(): AgentReleaseAssets | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data?: AgentReleaseAssets; fetchedAt?: number };
    if (
      parsed.data &&
      typeof parsed.fetchedAt === "number" &&
      Date.now() - parsed.fetchedAt < CACHE_TTL_MS
    ) {
      cachedRelease = { data: parsed.data, fetchedAt: parsed.fetchedAt };
      return parsed.data;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export async function fetchLiveAgentRelease(): Promise<AgentReleaseAssets> {
  if (cachedRelease && Date.now() - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return cachedRelease.data;
  }
  const fromSession = readSessionCache();
  if (fromSession) return fromSession;

  if (inflightPromise) return inflightPromise;

  // Use CORS-enabled GitHub Releases API (`Access-Control-Allow-Origin: *`) in browsers with 4s timeout
  inflightPromise = (async () => {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 4000) : null;
    try {
      const res = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`,
        {
          headers: { Accept: "application/vnd.github+json" },
          signal: controller?.signal,
        }
      );
      if (res.ok) {
        const json = (await res.json()) as GithubReleaseApiJson;
        const tag = json.tag_name || "";
        const ver = tag.replace(/^agent-v/, "").replace(/^v/, "").trim();
        const assets = Array.isArray(json.assets) ? json.assets : [];
        if (ver && assets.length > 0) {
          const fallback = buildReleaseAssetsForVersion(ver);
          const win = assets.find((a) => (a.name || "").endsWith("x64-setup.exe"));
          const mac = assets.find((a) => (a.name || "").endsWith(".dmg"));
          const lin = assets.find((a) => (a.name || "").endsWith(".AppImage"));
          const resolved: AgentReleaseAssets = {
            version: ver,
            tag: tag || `agent-v${ver}`,
            windowsUrl: win?.browser_download_url || fallback.windowsUrl,
            windowsFile: win?.name || fallback.windowsFile,
            macUrl: mac?.browser_download_url || fallback.macUrl,
            macFile: mac?.name || fallback.macFile,
            linuxUrl: lin?.browser_download_url || fallback.linuxUrl,
            linuxFile: lin?.name || fallback.linuxFile,
          };
          const record = { data: resolved, fetchedAt: Date.now() };
          cachedRelease = record;
          try {
            sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(record));
          } catch {
            // Ignore storage limits
          }
          return resolved;
        }
      }
    } catch {
      // Keep compile-time default on offline or timed-out networks
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      inflightPromise = null;
    }
    return DEFAULT_AGENT_RELEASE;
  })();

  return inflightPromise;
}

export function useLatestAgentRelease(enabled = true): AgentReleaseAssets {
  const [release, setRelease] = useState<AgentReleaseAssets>(
    cachedRelease?.data ?? DEFAULT_AGENT_RELEASE
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchLiveAgentRelease().then((live) => {
      if (!cancelled) {
        setRelease(live);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return release;
}
