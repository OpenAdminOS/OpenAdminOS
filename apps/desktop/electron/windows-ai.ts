import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { machine, release } from "node:os";
import { join, win32 } from "node:path";
import { promisify } from "node:util";
import type { ProviderSummary } from "@openadminos/agent-sdk";
import { prepareWindowsAi, probeWindowsAi, WINDOWS_AI_MODEL_ID } from "@openadminos/runtime";

type Setup = NonNullable<ProviderSummary["windowsAiSetup"]>;
export type ConfirmWindowsAi = (action: Setup) => Promise<boolean>;
const install = "In Settings → Providers, install the signed Windows AI helper to check whether this PC supports the on-device model.";
const unavailable = "This build lacks the signed Windows AI helper. Install the latest OpenAdminOS Windows release.";
const lookupFailed = "Windows could not verify the Windows AI package. Check access to Windows PowerShell and App Installer, then refresh providers.";

// Only Windows package management runs in PowerShell, with a fixed script and
// no user input. The app never launches a PATH entry or a per-user app alias.
// Reject loose developer packages, even under the same name and publisher.
const lookup = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Import-Module "$PSHOME\Modules\Appx\Appx.psd1"
if ($env:OAOS_INSTALL) { Add-AppxPackage -Path $env:OAOS_INSTALL }
$p = Get-AppxPackage -Name OpenAdminOS.WindowsAI -Publisher $env:OAOS_PUBLISHER
if ($p -and [version]$p.Version -ge [version]$env:OAOS_VERSION) {
  if ($p.IsDevelopmentMode -or $p.SignatureKind -eq 'None' -or $p.Status -ne 'Ok') { throw 'Invalid package' }
  [Console]::WriteLine($p.InstallLocation)
}
`;

let cached: { path?: string; until: number } | undefined;
export function refreshWindowsAiPackage() { cached = undefined; }

async function packagePath(signal?: AbortSignal, installPackage = false): Promise<string | undefined> {
  if (process.platform !== "win32") throw new Error("Windows AI requires Windows 11.");
  if (!installPackage && cached && cached.until > Date.now()) return cached.path;
  const arch = machine().toLowerCase().includes("arm") || process.env.PROCESSOR_ARCHITEW6432 === "ARM64" ? "arm64" : "x64";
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
    const { stdout } = await promisify(execFile)(join(system, "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", lookup], {
        cwd: system, windowsHide: true, signal, timeout: installPackage ? 120_000 : 10_000, maxBuffer: 16_384,
        env: {
          SystemRoot: root, WINDIR: root, SystemDrive: process.env.SystemDrive, TEMP: process.env.TEMP, TMP: process.env.TMP,
          USERPROFILE: process.env.USERPROFILE, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA,
          ProgramFiles: process.env.ProgramFiles, ProgramData: process.env.ProgramData,
          PSModulePath: join(system, "WindowsPowerShell", "v1.0", "Modules"),
          OAOS_PUBLISHER: manifest.publisher, OAOS_VERSION: manifest.version,
          ...(installPackage ? { OAOS_INSTALL: join(directory, `windows-ai-${arch}.msix`) } : {}),
        },
      });
    const location = stdout.trim();
    if (location && (!/^[a-z]:\\/i.test(location) || /[\r\n]/.test(location) ||
        !win32.basename(location).startsWith("OpenAdminOS.WindowsAI_"))) throw new Error();
    if (location) path = join(location, "oaos-windows-ai.exe");
  } catch {
    throw new Error(installPackage
      ? "Windows could not install the signed Windows AI helper. Check App Installer and your organization's app installation policy."
      : lookupFailed);
  }
  // App state is read frequently. Cache package discovery only, never model readiness.
  cached = { path, until: Date.now() + 60_000 };
  return path;
}

export async function requireWindowsAiHelper(signal?: AbortSignal): Promise<string> {
  const helper = await packagePath(signal);
  if (!helper) throw new Error(install);
  return helper;
}

export async function checkWindowsAi(provider: ProviderSummary, signal?: AbortSignal): Promise<ProviderSummary> {
  const base = { ...provider, status: "error" as const, models: [] };
  if (process.platform !== "win32" || Number(release().split(".")[2]) < 26100) {
    return { ...base, detail: "Windows AI requires Windows 11 version 24H2 or newer and compatible hardware." };
  }
  try {
    const helper = await packagePath(signal);
    if (!helper) return { ...base, windowsAiSetup: "install", detail: install };
    const probe = await probeWindowsAi(helper, signal);
    if (!probe.ready) return { ...base, detail: probe.detail, ...(probe.needsDownload ? { windowsAiSetup: "prepare" as const } : {}) };
    return {
      ...provider, status: "connected", detail: "Windows language model ready on this device.",
      models: [WINDOWS_AI_MODEL_ID], defaultModel: WINDOWS_AI_MODEL_ID,
      modelLabels: { [WINDOWS_AI_MODEL_ID]: "Windows language model" },
    };
  } catch (error) {
    refreshWindowsAiPackage();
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
    if (!await packagePath(undefined, true)) throw new Error(lookupFailed);
  } else {
    await prepareWindowsAi(await requireWindowsAiHelper());
  }
  return checkWindowsAi(provider);
}
