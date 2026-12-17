import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const viteBin = resolve(
  dirname(fileURLToPath(import.meta.resolve("vite/package.json"))),
  "bin/vite.js",
);
const port = process.env.OPENADMINOS_SCREENSHOT_PORT ?? "5176";
const rendererUrl = `http://127.0.0.1:${port}`;
const userDataDir = await mkdtemp(join(tmpdir(), "openadminos-screenshot-capture-"));
// --landing captures the website landing set (1280 x 800 at 2x, light and
// dark, realistic display values) into docs/screenshots/landing.
const landing = process.argv.includes("--landing");
const redaction = process.argv.includes("--redaction");
const modelFit = process.argv.includes("--model-fit");
// --rbac captures the audit and hardener, including typed review and the Roles refusal.
// On Linux, use xvfb-run -a -s "-screen 0 1600x2400x24".
const rbac = process.argv.includes("--rbac");
const deviceControl = process.argv.includes("--device-control");
const machines = process.argv.includes("--machines");
const outDir = resolve(root, machines ? "screenshots-pending/multi-machine" : modelFit ? process.env.OPENADMINOS_MODEL_FIT_CAPTURE_OUT_DIR ?? join(tmpdir(), "oaos-model-fit-shots", "after") : deviceControl ? "docs/screenshots/device-control" : rbac ? process.env.OPENADMINOS_RBAC_CAPTURE_OUT_DIR ?? "docs/screenshots/rbac" : redaction
  ? process.env.OPENADMINOS_REDACTION_CAPTURE_OUT_DIR ?? "docs/screenshots/redaction"
  : landing ? "docs/screenshots/landing" : "docs/screenshots");
let renderer;
let electron;
const electronEnv = { ...process.env };
delete electronEnv.ELECTRON_RUN_AS_NODE;

try {
  renderer = spawn(
    process.execPath,
    [viteBin, "--host", "127.0.0.1", "--port", port, "--strictPort"],
    {
      cwd: join(root, "apps/desktop"),
      env: { ...process.env, BROWSER: "none" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  pipeProcess(renderer, "renderer");
  await waitForHttp(rendererUrl, 20_000);

  const electronArgs = machines ? ["--force-device-scale-factor=1", "apps/desktop"] : ["apps/desktop"];
  // Linux CI containers cannot install Electron's helper as root-owned setuid.
  // This flag is confined to the synthetic capture process, never the packaged app.
  if (process.platform === "linux") electronArgs.push("--no-sandbox");
  // The landing set renders a 2560 x 1600 window, so it must run on the Xvfb
  // display with room for the window frame (xvfb-run -s "-screen 0 2880x1800x24").
  // Force X11 so a Wayland session cannot clamp it to its own screen size.
  if ((landing || redaction || rbac || deviceControl || modelFit || machines) && process.platform === "linux") electronArgs.push("--ozone-platform=x11");
  if ((redaction || rbac || deviceControl || modelFit || machines) && process.platform === "linux") electronArgs.push("--disable-gpu");
  electron = spawn(createRequire(import.meta.url)("electron"), electronArgs, {
    cwd: root,
    env: {
      ...electronEnv,
      VITE_DEV_SERVER_URL: rendererUrl,
      OPENADMINOS_SCREENSHOT_CAPTURE: "1",
      OPENADMINOS_SCREENSHOT_CAPTURE_USER_DATA: userDataDir,
      OPENADMINOS_SCREENSHOT_OUT_DIR: outDir,
      ...(machines ? { OPENADMINOS_MACHINES_CAPTURE: process.argv.includes("--before") ? "before" : "after" } : {}),
      ...(deviceControl ? { OPENADMINOS_DEVICE_CONTROL_CAPTURE: "1" } : {}),
      ...(rbac ? { OPENADMINOS_RBAC_CAPTURE: "1" } : {}),
      ...(redaction ? { OPENADMINOS_REDACTION_CAPTURE: "1" } : {}),
      ...(modelFit ? { OPENADMINOS_MODEL_FIT_CAPTURE: "1" } : {}),
      ...(landing
        ? { OPENADMINOS_WEBSITE_CAPTURE: "1", OPENADMINOS_LANDING_CAPTURE: "1" }
        : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  pipeProcess(electron, "electron");

  const code = await waitForExit(electron, 90_000);
  if (code !== 0) {
    throw new Error(`Electron screenshot capture exited with code ${code}.`);
  }
  console.log("[screenshots] passed");
} finally {
  await terminateChild(electron);
  await terminateChild(renderer);
  await removeTempDir(userDataDir);
}

function pipeProcess(child, label) {
  child.stdout?.on("data", (chunk) => {
    process.stdout.write(`[${label}] ${chunk}`);
  });
  child.stderr?.on("data", (chunk) => {
    process.stderr.write(`[${label}] ${chunk}`);
  });
}

async function waitForHttp(url, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${url}.`);
}

function waitForExit(child, timeoutMs) {
  return new Promise((resolveExit, rejectExit) => {
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      rejectExit(new Error("Timed out waiting for Electron screenshot capture."));
    }, timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      resolveExit(code ?? 1);
    });
    child.once("error", (error) => {
      clearTimeout(timeout);
      rejectExit(error);
    });
  });
}

function terminateChild(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolveTerminate) => {
    const timeout = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
      resolveTerminate();
    }, 2_000);
    child.once("exit", () => {
      clearTimeout(timeout);
      resolveTerminate();
    });
    child.kill("SIGTERM");
  });
}

async function removeTempDir(path) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(path, { recursive: true, force: true });
      return;
    } catch (error) {
      if (error?.code !== "ENOTEMPTY" || attempt === 4) throw error;
      await delay(150 * (attempt + 1));
    }
  }
}

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}
