import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { release } from "node:os";
import { join, win32 } from "node:path";
import { promisify } from "node:util";
import type { ProviderSummary } from "@openadminos/agent-sdk";
import { prepareWindowsAi, probeWindowsAi, WINDOWS_AI_MODEL_ID } from "@openadminos/runtime";

type Setup = NonNullable<ProviderSummary["windowsAiSetup"]>;
export type ConfirmWindowsAi = (action: Setup) => Promise<boolean>;
const install = "In Settings → Providers, install the signed Windows AI helper to check whether this PC supports the on-device model.";
const unavailable = "This build lacks the signed Windows AI helper. Install the latest OpenAdminOS Windows release.";
const lookupFailed = "Windows could not verify the Windows AI package. Check access to Windows PowerShell and App Installer, then refresh providers.";
const lookupTimedOut = "Windows took too long to check the Windows AI package. Refresh providers or check whether PowerShell is blocked.";
const installTimedOut = "Windows AI helper installation timed out. Check App Installer and refresh providers before trying again.";
export const WINDOWS_AI_RETRY_MS = 45_000; // Package discovery plus the separate readiness probe.

export function windowsAiArchitecture(arch: NodeJS.Architecture, translated: boolean) {
  return arch === "arm64" || translated ? "arm64" : "x64";
}

// Only Windows package management runs in PowerShell, with a fixed script and
// no user input. The app never launches a PATH entry or a per-user app alias.
// Reject loose developer packages, even under the same name and publisher.
const lookup = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
try { Import-Module "$PSHOME\Modules\Appx\Appx.psd1" } catch { exit 21 }
if ($env:OAOS_INSTALL) { Add-AppxPackage -Path $env:OAOS_INSTALL }
try { $p = Get-AppxPackage -Name OpenAdminOS.WindowsAI -Publisher $env:OAOS_PUBLISHER } catch { exit 22 }
if ($p -and $p.Architecture -eq $env:OAOS_ARCH -and [version]$p.Version -ge [version]$env:OAOS_VERSION) {
  if ($p.IsDevelopmentMode -or $p.SignatureKind -eq 'None' -or $p.Status -ne 'Ok') { exit 23 }
  [Console]::WriteLine($p.InstallLocation)
}
`;

// Multiple app-state reads can overlap. Share a bounded discovery without
// caching readiness or extending the lifetime of an expired result.
export function windowsAiPackageCache(discover: (signal: AbortSignal) => Promise<string | undefined>, now = Date.now) {
  function start() {
    const controller = new AbortController();
    const entry = { controller, result: discover(controller.signal), until: Infinity, waiting: 0 };
    void entry.result.then(
      () => { entry.until = now() + 60_000; },
      () => { entry.until = now() + 15_000; },
    );
    return entry;
  }
  let cached: ReturnType<typeof start> | undefined;
  return {
    clear() { cached = undefined; },
    async read(signal?: AbortSignal) {
      signal?.throwIfAborted();
      if (!cached || cached.until <= now()) cached = start();
      const entry = cached;
      // Stop belongs to one chat or scan. Only the last waiting caller can
      // cancel PowerShell, and a cancelled lookup must not poison Retry.
      entry.waiting++;
      let abort: (() => void) | undefined;
      try {
        if (!signal) return await entry.result;
        const stopped = new Promise<never>((_, reject) => {
          abort = () => reject(signal.reason);
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
        });
        const path = await Promise.race([entry.result, stopped]);
        signal.throwIfAborted();
        return path;
      } finally {
        if (abort) signal?.removeEventListener("abort", abort);
        if (--entry.waiting === 0 && entry.until === Infinity) {
          if (cached === entry) cached = undefined;
          entry.controller.abort();
        }
      }
    },
  };
}

export const windowsAiPackages = windowsAiPackageCache(discoverPackage);
export function refreshWindowsAiPackage() { windowsAiPackages.clear(); }

async function discoverPackage(signal?: AbortSignal, installPackage = false): Promise<string | undefined> {
  if (process.platform !== "win32") throw new Error("Windows AI requires Windows 11.");
  const translated = process.versions.electron ? (await import("electron")).app.runningUnderARM64Translation : false;
  const arch = windowsAiArchitecture(process.arch, translated);
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (!resources) throw new Error(unavailable);
  const directory = join(resources, "native", "windows-ai");
  let manifest;
  try {
    manifest = JSON.parse(await readFile(join(directory, "identity.json"), "utf8"));
  } catch { throw new Error(unavailable); }
  if (!manifest.publisher || !manifest.version) throw new Error(unavailable);
  const root = process.env.SystemRoot ?? "C:\\Windows";
  const system = join(root, "System32");
  let path;
  try {
    const powershell = join(system, "WindowsPowerShell", "v1.0");
    const command = promisify(execFile)(join(powershell, "powershell.exe"),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", lookup], {
        cwd: system, windowsHide: true, signal, timeout: installPackage ? 120_000 : 30_000, maxBuffer: 16_384,
        env: {
          SystemRoot: root, WINDIR: root, SystemDrive: process.env.SystemDrive, TEMP: process.env.TEMP, TMP: process.env.TMP,
          USERPROFILE: process.env.USERPROFILE, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA,
          ProgramFiles: process.env.ProgramFiles, ProgramData: process.env.ProgramData,
          PATH: [system, root, powershell].join(";"), PSModulePath: join(powershell, "Modules"),
          OAOS_PUBLISHER: manifest.publisher, OAOS_VERSION: manifest.version, OAOS_ARCH: arch,
          ...(installPackage ? { OAOS_INSTALL: join(directory, `windows-ai-${arch}.msix`) } : {}),
        },
      });
    // PowerShell has no interactive input, including on a headless Windows runner.
    command.child.stdin?.end();
    const { stdout } = await command;
    const location = stdout.trim();
    if (location && (!/^[a-z]:\\/i.test(location) || /[\r\n]/.test(location) ||
        !win32.basename(location).startsWith("OpenAdminOS.WindowsAI_"))) throw new Error();
    if (location) path = join(location, "oaos-windows-ai.exe");
  } catch (error) {
    signal?.throwIfAborted();
    if (error && typeof error === "object" && "killed" in error && error.killed) {
      throw new Error(installPackage ? installTimedOut : lookupTimedOut);
    }
    if (error && typeof error === "object" && "code" in error) {
      if (error.code === 21) throw new Error("Windows PowerShell could not load its Appx module. Check Windows Update and refresh providers.");
      if (error.code === 22) throw new Error("Windows could not list installed packages. Check app management policy and refresh providers.");
      if (error.code === 23) throw new Error("The Windows AI helper failed package verification. Reinstall the signed package before trying again.");
    }
    throw new Error(installPackage
      ? "Windows could not install the signed Windows AI helper. Check App Installer and your organization's app installation policy."
      : lookupFailed);
  }
  return path;
}

export async function requireWindowsAiHelper(signal?: AbortSignal): Promise<string> {
  const helper = await windowsAiPackages.read(signal);
  if (!helper) throw new Error(install);
  return helper;
}

export async function checkWindowsAi(provider: ProviderSummary, signal?: AbortSignal): Promise<ProviderSummary> {
  const base = { ...provider, status: "error" as const, models: [] };
  if (process.platform !== "win32" || Number(release().split(".")[2]) < 26100) {
    return { ...base, detail: "Use Windows 11 version 25H2 or newer on a compatible Copilot+ PC for Windows AI." };
  }
  try {
    const helper = await windowsAiPackages.read(signal);
    if (!helper) return { ...base, windowsAiSetup: "install", detail: install };
    const probe = await probeWindowsAi(helper, signal);
    if (!probe.ready) return { ...base, detail: probe.detail, ...(probe.needsDownload ? { windowsAiSetup: "prepare" as const } : {}) };
    return {
      ...provider, status: "connected", detail: "Windows language model ready on this device.",
      models: [WINDOWS_AI_MODEL_ID], defaultModel: WINDOWS_AI_MODEL_ID,
      modelLabels: { [WINDOWS_AI_MODEL_ID]: "Windows language model" },
    };
  } catch (error) {
    return { ...base, checkFailed: true, detail: error instanceof Error ? error.message : lookupFailed };
  }
}

/** Installation never implies permission to download a model, even on a supported PC. */
export async function setupWindowsAi(provider: ProviderSummary, confirm: ConfirmWindowsAi) {
  refreshWindowsAiPackage();
  const current = await checkWindowsAi(provider);
  const action = current.windowsAiSetup;
  if (!action || !await confirm(action)) return current;
  if (action === "install") {
    try {
      if (!await discoverPackage(undefined, true)) throw new Error(lookupFailed);
    } finally { refreshWindowsAiPackage(); }
  } else {
    await prepareWindowsAi(await requireWindowsAiHelper());
  }
  return checkWindowsAi(provider);
}
