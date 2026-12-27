import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PortalPage } from "./snapshot.js";
import { DeviceControlRefusal } from "./refusal.js";

export const SCREENSHOT_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function screenshotRoot(appDataDir: string): string {
  return join(appDataDir, "device-control", "screenshots");
}

export async function captureScreenshot(page: PortalPage, appDataDir: string, now = Date.now()): Promise<string> {
  try {
    const { data } = await page.transport.send<{ data: string }>("Page.captureScreenshot", {
      format: "png", captureBeyondViewport: false,
    }, page.sessionId);
    return await saveDeviceControlPng(data, appDataDir, now);
  } catch {
    throw new DeviceControlRefusal("screenshot", "The portal screenshot could not be saved. Check free disk space and app data folder permissions, then re-open the portal.");
  }
}

export async function saveDeviceControlPng(data: string, appDataDir: string, now = Date.now(), maxDimension?: number): Promise<string> {
  const png = Buffer.from(data, "base64");
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error("Invalid PNG");
  if (maxDimension !== undefined) {
    if (png.length < 24) throw new Error("Invalid PNG dimensions");
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    if (!width || !height || Math.max(width, height) > maxDimension) throw new Error("Invalid PNG dimensions");
  }
  const folder = join(screenshotRoot(appDataDir), new Date(now).toISOString().slice(0, 10));
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await writeFile(join(folder, `${randomUUID()}.png`), png, { mode: 0o600, flag: "wx" });
  return createHash("sha256").update(png).digest("hex");
}

export async function pruneScreenshots(appDataDir: string, now = Date.now()): Promise<void> {
  const root = screenshotRoot(appDataDir);
  const days = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const day of days) {
    if (!day.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(day.name)) continue;
    const directory = join(root, day.name);
    for (const file of await readdir(directory, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".png")) continue;
      const path = join(directory, file.name);
      const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (info?.isFile() && now - info.mtimeMs > SCREENSHOT_RETENTION_DAYS * DAY_MS) {
        await unlink(path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
    }
  }
}
