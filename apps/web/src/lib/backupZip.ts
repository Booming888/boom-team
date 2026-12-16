import JSZip from "jszip";
import { db } from "./db";

export async function exportWorkspaceBackupZip(): Promise<Blob> {
  const zip = new JSZip();
  const [intervals, screenshots, manualRequests, watermarks, projects, tasks, appRules, members, sessions] =
    await Promise.all([
      db.intervals.toArray(),
      db.screenshots.toArray(),
      db.manualRequests.toArray(),
      db.watermarks.toArray(),
      db.projects.toArray(),
      db.tasks.toArray(),
      db.appRules.toArray(),
      db.members.toArray(),
      db.sessions.toArray(),
    ]);

  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        schema: "pulselite-backup-v1",
        exportedAt: new Date().toISOString(),
        counts: {
          intervals: intervals.length,
          screenshots: screenshots.length,
          manualRequests: manualRequests.length,
          members: members.length,
        },
      },
      null,
      2
    )
  );
  zip.file("intervals.json", JSON.stringify(intervals));
  zip.file("screenshots.json", JSON.stringify(screenshots));
  zip.file("manual_requests.json", JSON.stringify(manualRequests));
  zip.file("watermarks.json", JSON.stringify(watermarks));
  zip.file("projects.json", JSON.stringify(projects));
  zip.file("tasks.json", JSON.stringify(tasks));
  zip.file("app_rules.json", JSON.stringify(appRules));
  zip.file("members.json", JSON.stringify(members));
  zip.file("sessions.json", JSON.stringify(sessions));

  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

export async function restoreWorkspaceBackupZip(file: File): Promise<{
  intervalsRestored: number;
  screenshotsRestored: number;
}> {
  const zip = await JSZip.loadAsync(file);
  const readArr = async <T>(name: string): Promise<T[]> => {
    const entry = zip.file(name);
    if (!entry) return [];
    const txt = await entry.async("string");
    return JSON.parse(txt) as T[];
  };

  const intervals = await readArr<Record<string, unknown>>("intervals.json");
  const screenshots = await readArr<Record<string, unknown>>("screenshots.json");
  const manualRequests = await readArr<Record<string, unknown>>("manual_requests.json");
  const watermarks = await readArr<Record<string, unknown>>("watermarks.json");
  const projects = await readArr<Record<string, unknown>>("projects.json");
  const tasks = await readArr<Record<string, unknown>>("tasks.json");
  const appRules = await readArr<Record<string, unknown>>("app_rules.json");
  const members = await readArr<Record<string, unknown>>("members.json");

  await db.transaction(
    "rw",
    [db.intervals, db.screenshots, db.manualRequests, db.watermarks, db.projects, db.tasks, db.appRules, db.members],
    async () => {
      if (intervals.length) {
        await db.intervals.clear();
        await db.intervals.bulkPut(intervals as never[]);
      }
      if (screenshots.length) await db.screenshots.bulkPut(screenshots as never[]);
      if (manualRequests.length) await db.manualRequests.bulkPut(manualRequests as never[]);
      if (watermarks.length) await db.watermarks.bulkPut(watermarks as never[]);
      if (projects.length) await db.projects.bulkPut(projects as never[]);
      if (tasks.length) await db.tasks.bulkPut(tasks as never[]);
      if (appRules.length) await db.appRules.bulkPut(appRules as never[]);
      if (members.length) await db.members.bulkPut(members as never[]);
    }
  );

  return {
    intervalsRestored: intervals.length,
    screenshotsRestored: screenshots.length,
  };
}
