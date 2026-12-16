import { fromIntervalTuple, IntervalTuple, ManualTimeRequest, ScreenshotMeta } from "@pulselite/protocol";
import { commitDeltaSync } from "./db";

const DRIVE_STORAGE_KEY = "pulselite_byos_drive_config";

export interface DriveByosConfig {
  clientId: string;
  folderId: string;
  accessToken: string;
  connectedEmail: string;
  lastPulledAt: number;
}

export function getDriveByosConfig(): DriveByosConfig | null {
  if (typeof localStorage === "undefined") return null;
  const raw = localStorage.getItem(DRIVE_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DriveByosConfig;
  } catch {
    return null;
  }
}

export function saveDriveByosConfig(cfg: DriveByosConfig): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(DRIVE_STORAGE_KEY, JSON.stringify(cfg));
}

export function disconnectDriveByos(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(DRIVE_STORAGE_KEY);
}

export function buildGoogleOAuthUrl(clientId: string, redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "token",
    scope: "https://www.googleapis.com/auth/drive.file",
    include_granted_scopes: "true",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface DriveBundlePayload {
  employeeId: string;
  intervals: IntervalTuple[];
  thumbnails: ScreenshotMeta[];
  manualRequests: ManualTimeRequest[];
}

export async function pullDriveBundlesIntoDexie(
  cfg: DriveByosConfig
): Promise<{ filesPulled: number; intervalsImported: number }> {
  if (!cfg.accessToken || !cfg.folderId) {
    return { filesPulled: 0, intervalsImported: 0 };
  }
  const q = encodeURIComponent(`'${cfg.folderId}' in parents and trashed = false and name contains '.sync'`);
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)`,
    { headers: { Authorization: `Bearer ${cfg.accessToken}` } }
  );
  if (!listRes.ok) {
    throw new Error(`Google Drive API returned HTTP ${listRes.status}`);
  }
  const listJson = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
  const files = listJson.files ?? [];
  let intervalsImported = 0;

  for (const f of files) {
    const dlRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`,
      { headers: { Authorization: `Bearer ${cfg.accessToken}` } }
    );
    if (!dlRes.ok) continue;
    const bundle = (await dlRes.json()) as DriveBundlePayload;
    if (!bundle.employeeId || !Array.isArray(bundle.intervals)) continue;
    const rows = bundle.intervals.map((t) => fromIntervalTuple(bundle.employeeId, t));
    await commitDeltaSync(
      bundle.employeeId,
      rows,
      bundle.thumbnails ?? [],
      bundle.manualRequests ?? [],
      "drive"
    );
    intervalsImported += rows.length;
  }

  saveDriveByosConfig({ ...cfg, lastPulledAt: Math.floor(Date.now() / 1000) });
  return { filesPulled: files.length, intervalsImported };
}
