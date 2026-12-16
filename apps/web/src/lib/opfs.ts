const OPFS_DIR = "pulselite_captures";

async function getCapturesDir(): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR, { create: true });
  } catch {
    return null;
  }
}

const memoryFallback = new Map<string, string>();

export async function saveFullScreenshotToOpfs(
  screenshotId: string,
  base64Webp: string
): Promise<void> {
  const dir = await getCapturesDir();
  if (!dir) {
    memoryFallback.set(screenshotId, base64Webp);
    return;
  }
  try {
    const fileHandle = await dir.getFileHandle(`${screenshotId}.webp`, { create: true });
    const writable = await fileHandle.createWritable();
    const bin = atob(base64Webp);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    await writable.write(bytes);
    await writable.close();
  } catch {
    memoryFallback.set(screenshotId, base64Webp);
  }
}

export async function readFullScreenshotFromOpfs(
  screenshotId: string
): Promise<string | null> {
  const dir = await getCapturesDir();
  if (!dir) {
    const mem = memoryFallback.get(screenshotId);
    return mem ? `data:image/webp;base64,${mem}` : null;
  }
  try {
    const fileHandle = await dir.getFileHandle(`${screenshotId}.webp`);
    const file = await fileHandle.getFile();
    return URL.createObjectURL(file);
  } catch {
    const mem = memoryFallback.get(screenshotId);
    return mem ? `data:image/webp;base64,${mem}` : null;
  }
}

export async function listOpfsCaptureCount(): Promise<number> {
  const dir = await getCapturesDir();
  if (!dir) return memoryFallback.size;
  let count = 0;
  try {
    for await (const _entry of (dir as unknown as { values(): AsyncIterable<unknown> }).values()) {
      count++;
    }
  } catch {
    return memoryFallback.size;
  }
  return count;
}
