import { beforeQuit } from "./before-quit.js";
import { CallCapture, callCaptureExecutable } from "./nova-call-capture/capture.js";
import { NovaCallSession } from "./nova-call-capture/session.js";
import { NovaVad } from "./nova-speech/vad.js";
import { rehearseLocally } from "./network-rehearsal.js";
import { validateAgentSchedule } from "../src/shared/agent-schedule.js";
import { getPortableSkillStatus, exportPortableSkill } from "./portable-skill.js";
import { CompanionDraftHandoff } from "./companion-draft.js";
import { companionDraftScope } from "../src/shared/companion-draft.js";
import { parseRunSelection } from "./intune-chat/run-evidence.js";
import { ModelOverrideError } from "./intune-chat/model-fit.js";
import { readLmStudioDisk, readOllamaDisk } from "./hardware-probe.js";
import { ModelCatalogUpdates } from "./model-catalog-updates.js";
import { LocalModelManagement } from "./local-model-management.js";
import { DeviceControlConfirmationWindow } from "./device-control/confirmation-window.js";
import { deviceControlPermissionSettings } from "./device-control/desktop/permissions.js";
import { desktopMcpInstallUrl, desktopMcpSetupPermissions } from "./device-control/desktop/client-setup.js";
import { DeviceControlInteraction, deviceControlIpcId, validateDeviceControlIpc } from "./device-control/interaction.js";
import { DeviceControlIndicator } from "./device-control/indicator.js";
import type { ActiveDeviceControlSession, DeviceControlActionConfirmation, DeviceControlApp, LocalModelRuntime, ManagedPolicyStatus, ManagedPolicyValues } from "@openadminos/agent-sdk";
import { isPlainRecord, requireBoundedString, validateSaveTextFileArgs } from "./save-text-file-args.js";
import { novaScreenCapture } from "./nova-screen-capture.js";
import { createNovaScreenHandler } from "./nova-screen.js";
import { captureNovaElement } from "./nova-element-capture.js";
import { DesktopMcpHelperClient } from "./device-control/desktop/helper-client.js";
import { novaCapabilityAllowed } from "./nova-profile.js";
import { screenPolicyRefusal } from "./nova-screen-question.js";
import { DEFAULT_NOVA_KEY, NOVA_PICKER_KEY_CONFLICT } from "../src/shared/nova-keyboard.js";
import { anchoredNovaBounds, elementCenter } from "./nova-element-position.js";
import type { DesktopRect } from "./device-control/desktop/protocol.js";
import { handleNovaWindow } from "./nova-window-ipc.js";
import { desktopStartup, mainWindowLauncher, startupFailureMessage, waitForMainFrame, type StartupFile } from "./desktop-startup.js";
import { NovaWindowSession } from "./nova-window-session.js";
import { NovaWindowShortcut } from "./nova-window-shortcut.js";
import { LocalSpeech, novaVoiceFetch } from "./nova-speech/local.js";
import { activeModelProvider, DEFAULT_GRAPH_READ_SCOPE_NAMES, hostedOllamaDestination, machineTrustLabel, providerForModel, qualifyScope, resolveProviderDefaultModel } from "@openadminos/agent-sdk";
import { readModelFitContextWindow } from "./model-fit-context.js";
import { LLAMA_BUILD } from "./machines/llama-release.js";
import { inspectMachineGguf } from "./machines/gguf.js";
import { createMachinesCapture } from "./machines/capture.js";
import { pairingQrDataUrl } from "./pairing-qr.js";
import { tokenCachePartition } from "./state-helpers.js";
import { notificationBodyForRun, runNotificationTitle, shouldNotifyScheduledRun } from "./run-outcome.js";
import { saveAuditLogExport } from "./save-audit-log-export.js";
import { supportedChatLocale, type ChatDateTimeLocale } from "../src/shared/chat-date-time.js";
import { NovaService } from "./nova.js";
import { NOVA_SESSION_CONTEXT_ENDED_REASON, NOVA_SESSION_ENDED_REASON } from "../src/shared/nova-session.js";
import { SafeStorageProviderSecretStore } from "./provider-secret-store.js";
import { SchedulePlacementMemory } from "./schedule-placements.js";
import { createSandboxCapabilities } from "./sandboxes/capabilities.js";
import { readOnlyCatalog } from "./sandboxes/catalog.js";
import { SandboxService } from "./sandboxes/service.js";
import { officeFullscreen } from "./office-fullscreen.js";
import {
  LocalResetRequestError,
  localResetDataFolderLinkMessage,
  localResetFolderIdentity,
  sameSessionFolder,
  type LocalResetFolderIdentity,
  folderGoesThroughLink,
  MANAGED_POLICY_FILE,
  localResetPolicyProblem,
  parseWhoamiUser,
  windowsTaskListHas,
  windowsTaskBelongsToThisAccount,
  windowsTaskUserId,
  readLocalResetMarker,
  requestLocalReset,
  relaunchTarget,
  appImageHandoffWaitPids,
  runPendingLocalReset,
  writeLocalResetMarker,
} from "./local-reset.js";
import type { LocalResetInfo, LocalResetReport } from "@openadminos/agent-sdk";
import { runOfficeRehearsal } from "./office-rehearsal.js";
import { runOfficeSmoke, withOfficeSmokeOllama } from "./office-smoke.js";
import { captureLandingShots } from "./landing-capture.js";
import {
  captureFirstRunShots,
  FIRST_RUN_CAPTURE_HEIGHT,
  FIRST_RUN_CAPTURE_WIDTH,
} from "./first-run-capture.js";
import {
  NATIVE_THEME_COLORS,
  parseNativeAppearance,
} from "./appearance.js";
import {
  app,
  BrowserWindow,
  globalShortcut,
  systemPreferences,
  webContents,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  session,
  shell,
  screen,
  Tray,
  type IpcMainInvokeEvent,
  type LoginItemSettingsOptions,
  type MenuItemConstructorOptions,
  type WebContents,
} from "electron";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { accessSync, constants as fsConstants, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { arch as osArch, networkInterfaces, release as osRelease, tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve, win32 } from "node:path";
import { AppStateStore, TENANT_CLOSING_REASON } from "./state.js";
import {
  createEnterpriseService,
  enterpriseFiles,
  ipcMainRegistrar,
  loadEnterprise,
  resolveInstalledModule,
  type EnterpriseService,
} from "./enterprise.js";
import { loadManagedPolicy, resolveManagedPolicyPaths } from "./managed-policy.js";
import { MCP_CATALOG } from "./mcp/catalog.js";
import { SafeStorageTokenCacheStore } from "./secret-store.js";
import {
  DEFAULT_TOKEN_CACHE_FILE,
  adoptLegacyTokenCacheFiles,
  tokenCacheFileName,
} from "./token-cache-files.js";
import {
  applyUpdateNow,
  checkForUpdatesNow,
  getUpdateChannelSettings,
  getUpdateState,
  setUpdateChannel,
  setUpdateChecksEnabled,
  startAutoUpdater,
  stopAutoUpdater,
  subscribeToUpdateState,
} from "./updates.js";
import { UPDATE_UNAVAILABLE_DETAIL } from "../src/shared/update-channel.js";
import {
  attachWindowStatePersistence,
  loadWindowState,
} from "./window-state.js";
import {
  idleSchedulerCleanup,
  launchAgentState,
  macosSchedulerPlist,
  ONE_TIME_SCHEDULE_CONSUMED,
  windowsTaskBinary,
  windowsTaskRunsScheduler,
  windowsTaskState,
} from "./scheduler-registration.js";
import {
  bucketSupportAge,
  bucketSupportCount,
  formatSupportIssue,
  redactSupportPublicText,
  supportIssuePreviewDigest,
} from "./support-issue-format.js";
import { publicSupportAgentSlugs } from "./support-agent-slugs.js";
import {
  SUPPORT_DIAGNOSTICS_TOO_LARGE,
  SUPPORT_PREVIEW_MISMATCH,
} from "../src/shared/support-issue-errors.js";
import type {
  ConnectSplashtopInput,
  PrepareSplashtopChangeInput,
  SplashtopChangeKind,
  AgentCommunitySubmissionMetadata,
  CompanionLaunchSettings,
  AgentDiscordDelivery,
  AgentOutlookDelivery,
  AgentSignalDelivery,
  AgentSlackDelivery,
  AgentTeamsDelivery,
  AgentWhatsAppWebDelivery,
  ChatInvestigationMode,
  CompanionRunDueReadSchedulesResult,
  CompanionSnapshot,
  CreateWorkspaceInput,
  DriftBaselineDriftInput,
  DriftEntryDetailInput,
  ConnectTenantOptions,
  DriftBaselineExportBundle,
  DriftBundleCompareInput,
  DriftTenantCompareInput,
  DriftTimeCompareInput,
  StartBaselineRollbackInput,
  DriftObjectHistoryInput,
  DriftTimelineInput,
  ExportAuditLogInput,
  GraphCacheResourceKind,
  ImportMultiTenantResultToWorkspacesInput,
  MultiTenantChatStreamEvent,
  PendingConnectorDecision,
  PinWorkspaceEvidenceInput,
  PreflightMultiTenantChatInput,
  ProviderId,
  ProviderSummary,
  QueueMultiTenantAgentBatchInput,
  RefreshGraphCacheOptions,
  ReleaseDiagnostics,
  ResetSelfTrainingInput,
  RunMultiTenantChatInput,
  RunGraphApi,
  RunLlmApi,
  RunRecord,
  SandboxSettings,
  SchedulerLaunchSettings,
  SelfTrainingSuggestionStatus,
  SetAzureOpenAIProviderConfigInput,
  SetDriftRetentionSettingsInput,
  SetGraphCacheRefreshScheduleInput,
  SetRunHistoryRetentionSettingsInput,
  SendIntuneChatMessageInput,
  ChatModelOverride,
  SupportBundleInput,
  SupportIssuePreview,
  SupportIssuePreviewInput,
  SupportIssueSubmissionInput,
  SupportIssueSubmissionResult,
  IntuneChatStreamEvent,
  StartRunOptions,
  TenantScope,
  UpdateWorkspaceInput,
  WorkspaceEvidenceSourceType,
  WorkspaceStatus,
  WritePlan,
} from "@openadminos/agent-sdk";
import { OPENADMINOS_APP_CLIENT_ID, ORGANIZATION_NAME_MAX_LENGTH, providerCatalog, servicePartById } from "@openadminos/agent-sdk";
import { companionUpcomingSchedules, runDueCompanionSchedules } from "./companion-schedules.js";
import {
  blockConnectorConfirmations,
  installConnectorConfirmBridge,
  respondConnectorConfirm,
} from "./connector-confirm-bridge.js";
import {
  OPENADMINOS_MXC_FLAG,
  assessWritePlanSafely,
  listRegisteredConnectors,
  probeMxcSandbox,
  GRAPH_CLI_CLIENT_ID,
} from "@openadminos/runtime";
import { validateCacheDetail, validateCachePage } from "./intune-chat/cache-page.js";
import { GRAPH_CACHE_RESOURCES } from "./intune-chat/planner.js";
import { DRIFT_TRACKED_RESOURCES } from "./intune-chat/drift/tracked-resources.js";
import { DEFAULT_REGISTRY_SOURCE } from "./registry-client.js";
import { electronAccelerator } from "../src/shared/shortcuts.js";

// Set the app name BEFORE anything else that could touch the macOS
// Keychain. Electron's safeStorage uses `app.getName()` to construct
// the Keychain service name ("<name> Safe Storage"). In a signed
// production build that name comes from CFBundleName ("OpenAdminOS")
// via Info.plist, but in dev (`npm run dev`, unpackaged Electron) it
// falls back to package.json's `name` field, which is the npm
// package id "@openadminos/desktop" and ends up as the user-visible
// string in Keychain prompts. Pinning it explicitly here keeps the
// two paths consistent and gives users a single "OpenAdminOS Safe
// Storage" entry regardless of how they're running the app.
app.setName("OpenAdminOS");
if (process.platform === "linux") {
  // Linux preview builds need to run reliably in VMs and desktops without
  // working 3D/VAAPI. Chromium GPU probing can leave packaged AppImages with
  // a libva error and no visible window, so prefer software rendering.
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("disable-features", "VaapiVideoDecoder,VaapiVideoEncoder");
  // Electron 42 needs the preferred trigger feature to bind on GNOME Wayland.
  const enabled = app.commandLine.getSwitchValue("enable-features").split(",").filter(Boolean);
  enabled.push("GlobalShortcutsPortalPreferredTrigger");
  app.commandLine.appendSwitch("enable-features", [...new Set(enabled)].join(","));
}
// Do not let Chromium initialize macOS Keychain for the default
// Electron profile. We don't store passwords/cookies in the renderer,
// and the prompt wording ("Electron wants to use your confidential
// information...") is unacceptable as a first-run trust signal.
if (process.platform === "darwin" && !app.isPackaged) {
  app.commandLine.appendSwitch("use-mock-keychain");
}

const currentFile = fileURLToPath(import.meta.url);
const currentDir = dirname(currentFile);
const devServerUrl = process.env.VITE_DEV_SERVER_URL ?? "http://localhost:5173";
const allowedExternalProtocols = new Set(["http:", "https:", "mailto:"]);
const BACKGROUND_SCHEDULER_ARG = "--background-scheduler";
const MENU_BAR_ARG = "--menu-bar";
const isBackgroundSchedulerLaunch = process.argv.includes(BACKGROUND_SCHEDULER_ARG);
const isMenuBarLaunch = process.argv.includes(MENU_BAR_ARG);
const isMacosLoginItemLaunch = wasOpenedByMacosLoginItem();
const isIntuneChatSmokeLaunch =
  !app.isPackaged && process.env.OPENADMINOS_INTUNE_CHAT_SMOKE === "1";
const networkRehearsal = !app.isPackaged && process.env.OPENADMINOS_AGENT_NETWORK_REHEARSAL === "1";
const isDailySmoke = isIntuneChatSmokeLaunch && process.env.OPENADMINOS_DAILY_SMOKE === "1";
const isCheckSmoke = isIntuneChatSmokeLaunch && process.env.OPENADMINOS_REUSABLE_CHECK_SMOKE === "1";
const isAdminThreadsSmoke = isCheckSmoke || isDailySmoke || (isIntuneChatSmokeLaunch && process.env.OPENADMINOS_ADMIN_THREADS_SMOKE === "1");
const isChatThreadSmoke = isIntuneChatSmokeLaunch && process.env.OPENADMINOS_CHAT_THREAD_SMOKE === "1";
const isRoleCheckSmoke = isIntuneChatSmokeLaunch && process.env.OPENADMINOS_ROLE_CHECK_SMOKE === "1";
const intuneChatSmokeUserData = process.env.OPENADMINOS_INTUNE_CHAT_SMOKE_USER_DATA;
const isReportIssueSmokeLaunch =
  !app.isPackaged && process.env.OPENADMINOS_REPORT_ISSUE_SMOKE === "1";
const reportIssueSmokeUserData = process.env.OPENADMINOS_REPORT_ISSUE_SMOKE_USER_DATA;
const isScreenshotCaptureLaunch =
  !app.isPackaged && process.env.OPENADMINOS_SCREENSHOT_CAPTURE === "1";
const isOfficeSmokeLaunch = isScreenshotCaptureLaunch && process.env.OPENADMINOS_OFFICE_SMOKE === "1";
const isSmokeLaunch = isIntuneChatSmokeLaunch || isReportIssueSmokeLaunch || isOfficeSmokeLaunch;
const isDeviceControlCapture = isScreenshotCaptureLaunch && process.env.OPENADMINOS_DEVICE_CONTROL_CAPTURE === "1";
const machinesCapture = isScreenshotCaptureLaunch ? process.env.OPENADMINOS_MACHINES_CAPTURE : undefined;
const machinesFixture = machinesCapture === "after" ? createMachinesCapture() : undefined;
const captureConsentModel = "claude-sonnet-5";
const isHardenerSettingsCapture = process.env.OPENADMINOS_HARDENER_SETTINGS_CAPTURE === "1";
const isHardenerUndoCapture = process.env.OPENADMINOS_HARDENER_UNDO_CAPTURE === "1";
const isHardenerUndoBeforeCapture = process.env.OPENADMINOS_HARDENER_UNDO_BEFORE === "1";
const isRbacCapture = isScreenshotCaptureLaunch && process.env.OPENADMINOS_RBAC_CAPTURE === "1";
const isRedactionCapture = isScreenshotCaptureLaunch && process.env.OPENADMINOS_REDACTION_CAPTURE === "1";
const isModelFitCapture = isScreenshotCaptureLaunch && process.env.OPENADMINOS_MODEL_FIT_CAPTURE === "1";
const modelFitCaptureAnswer = JSON.stringify({ final: true, answer: "There are 12 managed devices." });
const redactionCaptureModel = "contoso-hosted-fixture";
const screenshotCaptureUserData =
  process.env.OPENADMINOS_SCREENSHOT_CAPTURE_USER_DATA;
// Website landing captures show realistic display values. Smoke tests and the
// layout captures keep their deliberate fixtures (including the long model id).
const isLandingCapture =
  isScreenshotCaptureLaunch && process.env.OPENADMINOS_LANDING_CAPTURE === "1";
const isFirstRunCapture =
  isScreenshotCaptureLaunch && process.env.OPENADMINOS_FIRST_RUN_CAPTURE === "1";
const smokeModelName = isLandingCapture ? "gpt-oss:20b" : isModelFitCapture ? "qwen3:8b" : "test-smoke-local-model";
const screenshotModelName = isLandingCapture || isModelFitCapture
  ? smokeModelName
  : "screenshot-local-model-with-a-deliberately-long-identifier";
const screenshotCaptureOutDir = !app.isPackaged
  ? process.env.OPENADMINOS_SCREENSHOT_OUT_DIR
  : undefined;
const capturedExternalUrlFile = !app.isPackaged
  ? process.env.OPENADMINOS_CAPTURE_EXTERNAL_URL
  : undefined;
const supportBundleExportFile = !app.isPackaged
  ? process.env.OPENADMINOS_SUPPORT_BUNDLE_EXPORT_PATH
  : undefined;
const debugStartup = process.env.OPENADMINOS_DEBUG_STARTUP === "1";
const devUserDataDir = !app.isPackaged
  ? process.env.OPENADMINOS_USER_DATA_DIR
  : undefined;
const MACOS_SCHEDULER_LABEL = "com.openadminos.scheduler";
const MACOS_COMPANION_LOGIN_ITEM_ID = "com.openadminos.desktop.menubar-helper";
const MACOS_COMPANION_HELPER_APP = "OpenAdminOS Menu Bar Helper.app";
const WINDOWS_SCHEDULER_TASK = "OpenAdminOS Scheduler";
const providerIds = new Set(providerCatalog.map((provider) => provider.id));
const graphCacheResourceKinds = new Set<string>(
  GRAPH_CACHE_RESOURCES.map((resource) => resource.resource),
);
const driftTrackedResourceKinds = new Set<string>(DRIFT_TRACKED_RESOURCES);
const supportIssueSources = new Set([
  "sidebar",
  "run-failure",
  "settings-about",
  "native-menu",
]);
const multiTenantChatStreamControllers = new Map<string, AbortController>();
const agentSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const agentCategories = new Set([
  "devices",
  "apps",
  "policies",
  "compliance",
  "updates",
]);
const selfTrainingSuggestionStatuses = new Set<SelfTrainingSuggestionStatus>([
  "pending",
  "accepted",
  "rejected",
  "reset",
]);
const chatInvestigationModes = new Set<ChatInvestigationMode>([
  "auto",
  "always-agentic",
  "always-deterministic",
]);
const workspaceStatuses = new Set<WorkspaceStatus>(["active", "archived"]);
const workspaceEvidenceSourceTypes = new Set<WorkspaceEvidenceSourceType>([
  "multi-tenant-chat-result",
  "chat-message",
  "graph-cache-row",
  "run-result",
  "manual",
]);
const DEFAULT_SUPPORT_API_URL = "https://openadminos.com";
const COMPANION_WINDOW_WIDTH = 390;
const COMPANION_WINDOW_HEIGHT = 520;
const SCREENSHOT_CAPTURE_WIDTH = 1600;
const SCREENSHOT_CAPTURE_HEIGHT = 1000;
const SCREENSHOT_CAPTURE_WIDTHS = [900, 1100, 1600] as const;
const launchSandboxedCodeDefault = process.env[OPENADMINOS_MXC_FLAG] === "1";

const smokeUserData = isIntuneChatSmokeLaunch
  ? intuneChatSmokeUserData
  : isReportIssueSmokeLaunch
    ? reportIssueSmokeUserData
    : isScreenshotCaptureLaunch
      ? screenshotCaptureUserData
      : undefined;

const overrideUserData = smokeUserData ?? devUserDataDir;

if (
  isScreenshotCaptureLaunch &&
  (!screenshotCaptureUserData || !screenshotCaptureOutDir)
) {
  console.error(
    "[screenshot-capture] failed OPENADMINOS_SCREENSHOT_CAPTURE_USER_DATA and OPENADMINOS_SCREENSHOT_OUT_DIR are required.",
  );
  process.exit(1);
}

if (overrideUserData) {
  mkdirSync(overrideUserData, { recursive: true });
  app.setPath("userData", overrideUserData);
}

if (
  process.platform === "darwin" &&
  (isBackgroundSchedulerLaunch || isMenuBarLaunch || isMacosLoginItemLaunch)
) {
  // Apply before `whenReady()` so a LaunchAgent scheduler wake does not
  // briefly flash OpenAdminOS in the Dock while the hidden process starts.
  app.setActivationPolicy("accessory");
}

const chatDateTimeLocale: Required<ChatDateTimeLocale> = {
  locale: "en-US",
  timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
};

function chatDateTimeArguments(): string[] {
  return [
    `--openadminos-chat-locale=${chatDateTimeLocale.locale}`,
    `--openadminos-chat-time-zone=${chatDateTimeLocale.timeZone}`,
  ];
}

let mainWindow: BrowserWindow | null = null;
let companionWindow: BrowserWindow | null = null;
let menuBarTray: Tray | null = null;
let store: AppStateStore;
const companionDraft = new CompanionDraftHandoff(async () => companionDraftScope(await store.getAppState()), openMainWindow);
// Team features stay off until a valid licence is found; see enterprise.ts.
let enterprise: EnterpriseService | undefined;
/** The last schedule placements a team features module reported; set when the app starts. */
let schedulePlacements: SchedulePlacementMemory | undefined;

const openDeviceControlPermissionSettings = deviceControlPermissionSettings(
  process.platform, prompt => systemPreferences.isTrustedAccessibilityClient(prompt), url => shell.openExternal(url),
);

const deviceControlInteraction = new DeviceControlInteraction(() => {
  try {
    deviceControlIndicator.sync();
  } catch (error) {
    console.error("[device-control] Device control indicator failed", error);
    queueMicrotask(() => { void deviceControlInteraction.stopCurrent().catch((caught: unknown) =>
      console.error("[device-control] Device control stop failed", caught)); });
  }
  deviceControlConfirmation.sync();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("openadminos:device-control-state-changed");
});
const deviceControlIndicator = new DeviceControlIndicator(
  deviceControlInteraction,
  join(app.getAppPath(), app.isPackaged ? "dist" : "public", "device-control", "indicator.html"),
  join(currentDir, "device-control-indicator-preload.cjs"),
  { BrowserWindow, globalShortcut, screen },
);

const confirmationPage = "device-control-confirmation.html";
const confirmationUrl = app.isPackaged
  ? pathToFileURL(join(app.getAppPath(), "dist", confirmationPage)).href
  : new URL(confirmationPage, devServerUrl).href;
let confirmationSession: Electron.Session | undefined;
const deviceControlConfirmation = new DeviceControlConfirmationWindow(
  deviceControlInteraction,
  confirmationUrl,
  () => {
    confirmationSession ??= session.fromPartition("device-control-confirmation");
    confirmationSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    confirmationSession.setPermissionCheckHandler(() => false);
    const display = mainWindow && !mainWindow.isDestroyed()
      ? screen.getDisplayMatching(mainWindow.getBounds())
      : screen.getPrimaryDisplay();
    const area = display.workArea;
    const width = 460;
    const height = 560;
    return new BrowserWindow({
      x: Math.round(area.x + (area.width - width) / 2),
      y: Math.round(area.y + (area.height - height) / 2),
      width,
      height,
      useContentSize: true,
      title: "Device control confirmation",
      backgroundColor: NATIVE_THEME_COLORS[nativeTheme.shouldUseDarkColors ? "dark" : "light"].background,
      alwaysOnTop: true,
      resizable: false,
      maximizable: false,
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        session: confirmationSession,
        preload: join(currentDir, "device-control-confirmation-preload.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        devTools: false,
      },
    });
  },
  entry => store.recordDeviceControlConfirmation(entry),
);

/** The Nova service, once IPC is registered: settings changes check its live voice session. */
let novaService: NovaService | undefined;
const activeNotifications = new Set<Notification>();
// Wall-clock timestamp of the most recent background registry refresh
// attempt. Used to rate-limit focus-triggered refreshes so alt-tabbing
// doesn't hammer GitHub. Manual refreshes from Agent Hub don't update
// this because the user explicitly asked for a fresh fetch.
let lastBackgroundRefreshAt = 0;
/** The reset that ran at this launch, if any. An incomplete one keeps the app closed. */
let localResetReport: LocalResetReport | undefined;
/** The data folder a completed wipe at this launch emptied, for the login item step after ready. */
let localResetWipedFolder: LocalResetFolderIdentity | undefined;
let localResetReportDismissed = false;
/** Set once a reset was requested in this session: the app restarts and takes no second request. */
let localResetRequested = false;
/** The temporary profile the reset-incomplete window runs from; removed on every way out. */
let localResetRecoveryProfile: string | undefined;

function removeLocalResetRecoveryProfile(): void {
  if (!localResetRecoveryProfile) return;
  try {
    rmSync(localResetRecoveryProfile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch (error) {
    console.warn("[local-reset] the temporary recovery profile could not be removed", error);
  }
}
const LOCAL_RESET_INCOMPLETE_ROUTE = "/reset-incomplete";
/** How long the stores get to stop before the restart after a reset request. */
const LOCAL_RESET_SHUTDOWN_MS = 3_000;

function debugStartupLog(message: string, detail?: unknown): void {
  if (!debugStartup) return;
  if (detail === undefined) {
    console.error(`[openadminos-startup] ${message}`);
  } else {
    console.error(`[openadminos-startup] ${message}`, detail);
  }
}

if (debugStartup) {
  process.on("uncaughtException", (error) => {
    console.error("[openadminos-startup] uncaughtException", error);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("[openadminos-startup] unhandledRejection", reason);
  });
}

function wasOpenedByMacosLoginItem(): boolean {
  if (process.platform !== "darwin") return false;
  try {
    return app.getLoginItemSettings().wasOpenedAtLogin;
  } catch {
    return false;
  }
}

function showDockForInteractiveSession(): void {
  if (process.platform === "darwin") {
    app.setActivationPolicy("regular");
  }
  if (app.dock) app.dock.show();
}

function schedulerProgramArguments(): string[] {
  if (app.isPackaged) {
    return [process.execPath, BACKGROUND_SCHEDULER_ARG];
  }

  // In dev, the executable is Electron itself, so the app path must be
  // passed explicitly before our scheduler arg.
  return [process.execPath, app.getAppPath(), BACKGROUND_SCHEDULER_ARG];
}

function macosSchedulerPlistPath(): string {
  return join(app.getPath("home"), "Library", "LaunchAgents", `${MACOS_SCHEDULER_LABEL}.plist`);
}

/**
 * A stale agent (development checkout, or a binary that is gone) counts as
 * not registered, so the next registration replaces it. An agent that
 * launches another installed copy counts as registered and is kept.
 */
function macosLaunchAgentState(): ReturnType<typeof launchAgentState> {
  let plist: string | undefined;
  try {
    plist = readFileSync(macosSchedulerPlistPath(), "utf8");
  } catch {
    plist = undefined;
  }
  return launchAgentState(plist, existsSync);
}

function writeMacosLaunchAgent(): void {
  const plistPath = macosSchedulerPlistPath();
  const logDir = join(app.getPath("userData"), "logs");
  mkdirSync(dirname(plistPath), { recursive: true });
  mkdirSync(logDir, { recursive: true });
  const plist = macosSchedulerPlist({
    label: MACOS_SCHEDULER_LABEL,
    programArguments: schedulerProgramArguments(),
    logDir,
  });
  writeFileSync(plistPath, plist, { encoding: "utf8", mode: 0o644 });
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  const domain = uid === undefined ? "gui" : `gui/${uid}`;
  try {
    execFileSync("launchctl", ["bootout", domain, plistPath], { stdio: "ignore" });
  } catch {
    // The agent may not be loaded yet.
  }
  try {
    execFileSync("launchctl", ["bootstrap", domain, plistPath], { stdio: "ignore" });
    execFileSync("launchctl", ["enable", `${domain}/${MACOS_SCHEDULER_LABEL}`], {
      stdio: "ignore",
    });
  } catch (error) {
    // Keep the plist on disk only when launchd accepted it. A plist that
    // never loaded would read as registered, and nothing would retry it.
    // Unload it too, in case bootstrap succeeded and only enable failed.
    try {
      execFileSync("launchctl", ["bootout", domain, plistPath], { stdio: "ignore" });
    } catch {
      // Not loaded.
    }
    rmSync(plistPath, { force: true });
    throw error;
  }
}

function removeMacosLaunchAgent(guard: () => void = () => undefined): void {
  const plistPath = macosSchedulerPlistPath();
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  // Unlink first. At quit a LaunchAgent may be unloading its own process.
  guard();
  if (existsSync(plistPath)) {
    if (!lstatSync(plistPath).isFile()) {
      throw new Error(`something other than the scheduler file is at ${plistPath}, so it was left in place`);
    }
    rmSync(plistPath, { force: true });
  }
  // Only this service by its label: given a path, launchctl unloads every
  // job definition it finds there, which could be other apps' jobs.
  guard();
  try {
    execFileSync("launchctl", ["bootout", uid === undefined ? `gui/${MACOS_SCHEDULER_LABEL}` : `gui/${uid}/${MACOS_SCHEDULER_LABEL}`], { stdio: "ignore", timeout: 5_000 });
  } catch {
    // Already unloaded.
  }
}

function seedIntuneChatSmokeState(userDataDir: string): void {
  if (!isIntuneChatSmokeLaunch) return;
  mkdirSync(userDataDir, { recursive: true });
  const now = new Date().toISOString();
  const agents = isAdminThreadsSmoke || isRoleCheckSmoke ? loadScreenshotRegistryEntries()
    .filter(entry => isRoleCheckSmoke ? entry.slug === "intune-rbac-hardener"
      : entry.slug === "find-inactive-devices" || entry.slug === "stale-guest-cleanup")
    .map(entry => ({
      ...entry, registryId: entry.id, installedAt: now,
      registryPath: join(dirname(findScreenshotRegistryIndexPath()), entry.slug),
    })) : undefined;
  writeFileSync(
    join(userDataDir, "state.json"),
    JSON.stringify(
      {
        activeProviderId: isDailySmoke ? "anthropic" : "ollama",
        activeModelByProviderId: { ollama: smokeModelName, ...(isDailySmoke ? { anthropic: "contoso-hosted-fixture" } : {}) },
        automaticNetworkRequestsEnabled: false,
        installedAgents: isAdminThreadsSmoke ? agents : [
          ...(agents ?? []),
          {
            id: "offboarding-agent",
            slug: "offboarding-agent",
            name: "Offboarding agent",
            description: "Builds stale-device offboarding plans from Intune device evidence.",
            mode: "write",
            category: "devices",
            tier: "agent",
            requiresEntraTier: "free",
            scopes: ["DeviceManagementManagedDevices.Read.All", "Device.Read.All"],
            author: { name: "OpenAdminOS" },
            version: "1.0.0",
            installedAt: now,
          },
        ],
        runs: isDailySmoke ? [{
          id: "smoke-mfa", agentSlug: "mfa-gap-audit", tenantId: "smoke-tenant",
          status: "completed", queuedAt: now, finishedAt: now, steps: [], logs: [],
          briefSource: { mode: "read", homeAccountId: "smoke-home-account", clientId: GRAPH_CLI_CLIENT_ID },
          result: {
            overview: [{ reported: 35, capable: 7, notCapable: 28 }],
            gapBreakdown: [{ admins: 3, guests: 3 }],
            usersWithoutUsableMfa: [{ id: "private-account-marker", isMfaCapable: false }],
          },
        }, ...[1, 4].map((n, i) => ({
          id: "smoke-check-" + i, agentSlug: "compliance-overview", tenantId: "smoke-tenant",
          status: "completed", assessmentKey: "settings-a", trigger: "schedule",
          queuedAt: new Date(Date.now() - (5 - i * 2) * 60_000).toISOString(),
          finishedAt: new Date(Date.now() - (4 - i * 2) * 60_000).toISOString(),
          briefSource: { mode: "read", homeAccountId: "smoke-home-account", clientId: GRAPH_CLI_CLIENT_ID },
          result: { totalDevices: 8, counts: { noncompliant: n } }, steps: [], logs: [],
        }))] : isRoleCheckSmoke ? [roleCheckSmokeRun(now), roleCheckSmokeRun(now, true), {
          id: "smoke-partial-run", agentSlug: "offboarding-agent", tenantId: "smoke-tenant",
          status: "completed", queuedAt: now, confirmedAt: now, finishedAt: now, steps: [], logs: [],
          result: { successCount: 1, failureCount: 1 },
        }] : [],
        tenants: [
          {
            id: "smoke-tenant",
            displayName: "Smoke Tenant",
            username: "admin@smoke.invalid",
            homeAccountId: "smoke-home-account",
            ...(isRoleCheckSmoke ? { connectionId: "new-connection" } : {}),
            addedAt: now,
            entraTier: "p1",
            ...(isAdminThreadsSmoke ? { grantedScopes: DEFAULT_GRAPH_READ_SCOPE_NAMES.map(qualifyScope) } : {}),
            // Only device access to start. Adding Defender must not trigger the live license probe.
            ...(isChatThreadSmoke ? { grantedScopes: servicePartById("intune.devices")!.scopes.map(scope => qualifyScope(scope.name)) } : {}),
          },
        ],
        activeTenantId: "smoke-tenant",
        registryInstallCountsEnabled: false,
        retrievalAutoInstall: false,
      },
      null,
      2,
    ),
    "utf8",
  );
}

function seedReportIssueSmokeState(userDataDir: string): void {
  if (!isReportIssueSmokeLaunch) return;
  mkdirSync(userDataDir, { recursive: true });
  const now = new Date().toISOString();
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
  writeFileSync(
    join(userDataDir, "state.json"),
    JSON.stringify(
      {
        activeProviderId: "ollama",
        activeModelByProviderId: { ollama: "report-smoke-model" },
        installedAgents: [
          {
            id: "report-smoke-agent",
            slug: "report-smoke-agent",
            name: "Report smoke agent",
            description: "Used only by the report issue smoke test.",
            mode: "read",
            category: "devices",
            tier: "agent",
            requiresEntraTier: "free",
            scopes: ["DeviceManagementManagedDevices.Read.All"],
            author: { name: "OpenAdminOS" },
            version: "1.0.0",
            installedAt: now,
          },
        ],
        runs: [
          {
            id: "report-smoke-run",
            agentSlug: "report-smoke-agent",
            tenantId: "report-smoke-tenant",
            status: "failed",
            queuedAt: now,
            startedAt: now,
            finishedAt: now,
            providerId: "ollama",
            trigger: "schedule",
            error: "Ollama not reachable for report smoke.",
            steps: [],
            logs: [],
          },
          {
            id: "report-smoke-completed-run",
            agentSlug: "report-smoke-agent",
            tenantId: "report-smoke-tenant",
            status: "completed",
            queuedAt: twoDaysAgo,
            startedAt: twoDaysAgo,
            finishedAt: twoDaysAgo,
            providerId: "ollama",
            trigger: "schedule",
            steps: [],
            logs: [],
          },
        ],
        tenants: [
          {
            id: "report-smoke-tenant",
            displayName: "Report Smoke Tenant",
            username: "admin@report-smoke.invalid",
            homeAccountId: "report-smoke-home-account",
            addedAt: now,
            entraTier: "p1",
          },
        ],
        activeTenantId: "report-smoke-tenant",
        registryInstallCountsEnabled: false,
        retrievalAutoInstall: false,
      },
      null,
      2,
    ),
    "utf8",
  );
}

interface ScreenshotRegistryEntry {
  id: string;
  slug: string;
  name: string;
  description: string;
  version: string;
  mode: "read" | "write";
  category: string;
  tier?: string;
  requiresEntraTier?: string;
  author: {
    name: string;
    handle?: string;
    verified?: boolean;
  };
  scopes: string[];
  minAppVersion?: string;
  manifestUrl?: string;
  execution?: unknown;
}

async function seedScreenshotCaptureState(userDataDir: string): Promise<void> {
  if (!isScreenshotCaptureLaunch) return;
  if (isFirstRunCapture) {
    seedFirstRunCaptureState(userDataDir);
    return;
  }
  if (machinesCapture) {
    mkdirSync(userDataDir, { recursive: true });
    writeFileSync(join(userDataDir, "state.json"), JSON.stringify({
      activeProviderId: "ollama", providerChosenByUser: true,
      automaticNetworkRequestsEnabled: false, registryInstallCountsEnabled: false,
    }));
    return;
  }
  mkdirSync(userDataDir, { recursive: true });
  const isWebsiteCapture = process.env.OPENADMINOS_WEBSITE_CAPTURE === "1";
  const now = new Date().toISOString();
  const entries = loadScreenshotRegistryEntries();
  const installedSlugs = new Set(isRbacCapture ? ["intune-rbac-auditor", "intune-rbac-hardener"] : [
    "compliance-overview",
    "find-inactive-devices",
    "offboarding-agent",
    "team-evidence-review",
    "team-script-draft",
  ]);
  const installedEntries = entries.filter((entry) => installedSlugs.has(entry.slug));
  const fallbackInstalledEntries =
    installedEntries.length > 0 ? installedEntries : entries.slice(0, 3);
  const installedAgents = fallbackInstalledEntries.map((entry) => ({
    id: entry.id,
    slug: entry.slug,
    name: entry.name,
    description: entry.description,
    mode: entry.mode,
    category: entry.category,
    tier: entry.tier ?? "agent",
    requiresEntraTier: entry.requiresEntraTier ?? "free",
    scopes: entry.scopes,
    author: entry.author,
    version: entry.version,
    installedAt: now,
    registryId: entry.id,
    minAppVersion: entry.minAppVersion,
    ...(entry.execution ? { execution: entry.execution } : {}),
  }));

  const writePlan: WritePlan = {
    summary: "Retire two stale Windows devices after offboarding review.",
    confirmationPhrase: "RETIRE 2 DEVICES",
    actions: [
      {
        id: "screenshot-action-1",
        kind: "retire-managed-device",
        label: "Retire WIN-OLD-001",
        description: "Last synced 96 days ago.",
        severity: "destructive",
        metadata: { deviceId: "device-1" },
        request: {
          method: "POST",
          path: "/deviceManagement/managedDevices/device-1/retire",
        },
      },
      {
        id: "screenshot-action-2",
        kind: "retire-managed-device",
        label: "Retire WIN-OLD-002",
        description: "Last synced 104 days ago.",
        severity: "destructive",
        metadata: { deviceId: "device-2" },
        request: {
          method: "POST",
          path: "/deviceManagement/managedDevices/device-2/retire",
        },
      },
    ],
  };

  const rbacRuns = isRbacCapture ? await buildRbacCaptureRuns() : undefined;
  writeFileSync(
    join(userDataDir, "state.json"),
    JSON.stringify(
      {
        activeProviderId: isRedactionCapture ? "anthropic" : "ollama",
        ...((isRedactionCapture || isRbacCapture || isDeviceControlCapture || isModelFitCapture) ? { automaticNetworkRequestsEnabled: false, providerChosenByUser: true } : {}),
        activeModelByProviderId: {
          ollama: screenshotModelName,
        },
        installedAgents: isDeviceControlCapture || isModelFitCapture ? [] : installedAgents,
        runs: isDeviceControlCapture || isModelFitCapture ? [] : rbacRuns ?? [
          {
            id: "screenshot-write-run",
            agentSlug: "offboarding-agent",
            status: "awaiting-confirmation",
            queuedAt: now,
            startedAt: now,
            providerId: "ollama",
            model: screenshotModelName,
            tenantId: isWebsiteCapture ? "contoso-tenant" : "contoso-demo-tenant",
            summary: "Write plan is ready for review.",
            steps: [],
            logs: [],
            plan: writePlan,
            ...(isLandingCapture ? { riskAssessment: assessWritePlanSafely(writePlan) } : {}),
          },
        ],
        tenants: [
          {
            id: isWebsiteCapture ? "contoso-tenant" : "contoso-demo-tenant",
            displayName: isDeviceControlCapture ? "Demo workspace" : isHardenerSettingsCapture ? "Contoso Lab" : isWebsiteCapture || isRbacCapture || isModelFitCapture ? "Contoso" : "Contoso Demo: European Endpoint Administration and Security",
            username: isDeviceControlCapture ? "admin@demo.invalid" : isWebsiteCapture
              ? "admin@contoso.invalid"
              : "admin@contoso-demo.invalid",
            homeAccountId: isWebsiteCapture ? "contoso-home-account" : "contoso-demo-home-account",
            addedAt: now,
            entraTier: "p2",
            ...(isHardenerSettingsCapture ? { grantedScopes: DEFAULT_GRAPH_READ_SCOPE_NAMES.map(qualifyScope) } : {}),
            ...(isLandingCapture
              ? { appRegistration: { kind: "openadminos", clientId: OPENADMINOS_APP_CLIENT_ID } }
              : {}),
          },
          ...(isWebsiteCapture && !isLandingCapture ? [
            { id: "website-dev", displayName: "Dev Tenant", username: "admin@dev.invalid", homeAccountId: "website-dev-account", addedAt: now, entraTier: "p2" },
            { id: "website-customer", displayName: "Customer Tenant", username: "admin@customer.invalid", homeAccountId: "website-customer-account", addedAt: now, entraTier: "p2" },
          ] : []),
        ],
        activeTenantId: isWebsiteCapture ? "contoso-tenant" : "contoso-demo-tenant",
        registryInstallCountsEnabled: false,
        retrievalAutoInstall: false,
      },
      null,
      2,
    ),
    "utf8",
  );

  const registryCacheDir = join(userDataDir, "registry-cache");
  mkdirSync(registryCacheDir, { recursive: true });
  writeFileSync(
    join(registryCacheDir, "index.json"),
    JSON.stringify(
      {
        schemaVersion: 1,
        agents: entries,
        cachedAt: now,
        sourceUrl: DEFAULT_REGISTRY_SOURCE,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
}

function seedFirstRunCaptureState(userDataDir: string): void {
  mkdirSync(userDataDir, { recursive: true });
  const now = new Date().toISOString();
  const entries = loadScreenshotRegistryEntries();
  const entry =
    entries.find((candidate) => candidate.slug === "compliance-overview") ??
    entries[0];
  if (!entry) throw new Error("First-run capture needs one bundled agent.");
  const installedAgent = {
    id: entry.id,
    slug: entry.slug,
    name: entry.name,
    description: entry.description,
    mode: entry.mode,
    category: entry.category,
    tier: entry.tier ?? "agent",
    requiresEntraTier: entry.requiresEntraTier ?? "free",
    scopes: entry.scopes,
    author: entry.author,
    version: entry.version,
    installedAt: now,
    registryId: entry.id,
    minAppVersion: entry.minAppVersion,
    schedule: {
      enabled: true,
      intervalSeconds: 900,
      lastScheduledRunAt: "2025-01-01T00:00:00.000Z",
      notifyOnSuccess: true,
      notifyOnFailure: true,
      notifyOnChangeOnly: false,
    },
    ...(entry.execution ? { execution: entry.execution } : {}),
  };
  writeFileSync(
    join(userDataDir, "state.json"),
    `${JSON.stringify({
      activeProviderId: "ollama",
      installedAgents: [installedAgent],
      runs: [],
      tenants: [],
      registryInstallCountsEnabled: false,
      // A fresh install: the first-launch model scan shows first.
      firstRunScan: "pending",
    }, null, 2)}\n`,
    "utf8",
  );

  const registryCacheDir = join(userDataDir, "registry-cache");
  mkdirSync(registryCacheDir, { recursive: true });
  writeFileSync(
    join(registryCacheDir, "index.json"),
    `${JSON.stringify({
      schemaVersion: 1,
      agents: entries,
      cachedAt: now,
      sourceUrl: DEFAULT_REGISTRY_SOURCE,
    }, null, 2)}\n`,
    "utf8",
  );
}

function loadScreenshotRegistryEntries(): ScreenshotRegistryEntry[] {
  const indexPath = findScreenshotRegistryIndexPath();
  const parsed = JSON.parse(readFileSync(indexPath, "utf8")) as {
    agents?: unknown;
  };
  if (!Array.isArray(parsed.agents)) {
    throw new Error(`Screenshot registry index has no agents array: ${indexPath}`);
  }
  return parsed.agents.map((entry, index) =>
    normalizeScreenshotRegistryEntry(entry, index, indexPath),
  );
}

function normalizeScreenshotRegistryEntry(
  entry: unknown,
  index: number,
  indexPath: string,
): ScreenshotRegistryEntry {
  if (!entry || typeof entry !== "object") {
    throw new Error(`Screenshot registry entry ${index} is not an object in ${indexPath}.`);
  }
  const candidate = entry as Record<string, unknown>;
  const mode = candidate.mode;
  const author = candidate.author;
  const scopes = candidate.scopes;
  if (mode !== "read" && mode !== "write") {
    throw new Error(`Screenshot registry entry ${index} has invalid mode.`);
  }
  if (!author || typeof author !== "object") {
    throw new Error(`Screenshot registry entry ${index} has invalid author.`);
  }
  if (!Array.isArray(scopes) || scopes.some((scope) => typeof scope !== "string")) {
    throw new Error(`Screenshot registry entry ${index} has invalid scopes.`);
  }
  const normalized: ScreenshotRegistryEntry = {
    id: requireStringField(candidate, "id", index, indexPath),
    slug: requireStringField(candidate, "slug", index, indexPath),
    name: requireStringField(candidate, "name", index, indexPath),
    description: requireStringField(candidate, "description", index, indexPath),
    version: requireStringField(candidate, "version", index, indexPath),
    mode,
    category: requireStringField(candidate, "category", index, indexPath),
    author: {
      name: requireStringField(
        author as Record<string, unknown>,
        "name",
        index,
        indexPath,
      ),
      ...(typeof (author as Record<string, unknown>).handle === "string"
        ? { handle: (author as Record<string, unknown>).handle as string }
        : {}),
      ...(typeof (author as Record<string, unknown>).verified === "boolean"
        ? { verified: (author as Record<string, unknown>).verified as boolean }
        : {}),
    },
    scopes: scopes as string[],
  };
  if (typeof candidate.tier === "string" && candidate.tier) {
    normalized.tier = candidate.tier;
  }
  if (typeof candidate.requiresEntraTier === "string" && candidate.requiresEntraTier) {
    normalized.requiresEntraTier = candidate.requiresEntraTier;
  }
  if (typeof candidate.minAppVersion === "string") {
    normalized.minAppVersion = candidate.minAppVersion;
  }
  if (typeof candidate.manifestUrl === "string") {
    normalized.manifestUrl = candidate.manifestUrl;
  }
  if (candidate.execution) {
    normalized.execution = candidate.execution;
  }
  return normalized;
}

function requireStringField(
  record: Record<string, unknown>,
  field: string,
  index: number,
  indexPath: string,
): string {
  const value = record[field];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(
      `Screenshot registry entry ${index} is missing string field "${field}" in ${indexPath}.`,
    );
  }
  return value;
}

function findScreenshotRegistryIndexPath(): string {
  const candidates = [
    join(process.cwd(), "agents", "index.json"),
    join(app.getAppPath(), "..", "..", "agents", "index.json"),
    join(currentDir, "..", "..", "..", "agents", "index.json"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error("Unable to find agents/index.json for screenshot capture.");
}

let officeRehearsalRevision = 0;
const smokeRole = {
  objectId: "smoke-role", displayName: "Example server role", roleScopeTagIds: ["0"],
  allowedResourceActions: ["Microsoft.Intune_ManagedDevices_Read"],
};
function roleCheckSmokeRun(now: string, deletedChat = false): RunRecord {
  const actionId = "server-operations-role";
  const attemptId = "smoke-attempt";
  const name = "Create example role";
  return {
    id: deletedChat ? "smoke-role-deleted-chat" : "smoke-role-run", status: "completed", agentSlug: "intune-rbac-hardener",
    tenantId: "smoke-tenant", rbacConnection: { homeAccountId: "smoke-home-account",
      connectionId: deletedChat ? "new-connection" : "original-connection", clientId: GRAPH_CLI_CLIENT_ID },
    ...(deletedChat ? { chatSource: { accountId: "smoke-home-account", connectionId: "new-connection",
      conversationId: "deleted-chat", requestId: "old-review", fingerprint: "saved" } } : {}),
    queuedAt: now, confirmedAt: now, finishedAt: now, steps: [], logs: [],
    plan: { summary: name, confirmationPhrase: "APPLY 1 CHANGE", actions: [{
      id: actionId, kind: "graph-write", label: name, severity: "default",
      request: { method: "POST", path: "/deviceManagement/roleDefinitions", body: {
        displayName: smokeRole.displayName, rolePermissions: [{ resourceActions: [{ allowedResourceActions: smokeRole.allowedResourceActions }] }],
      } },
    }] },
    result: { completed: [{ id: actionId, name, kind: "role", objectId: smokeRole.objectId, attemptId }], failed: [] },
    rbacVerification: { status: deletedChat ? "matched" : "unknown", actionId, attemptId, checkedAt: now,
      detail: "Check the example role.", expected: smokeRole,
      ...(deletedChat ? { observed: { ...smokeRole, assignmentCount: 0 } } : {}) },
  };
}
const smokeGraphCounts = { reads: 0, writes: 0 };
const smokeGuest = "eeeeeeee-3333-4444-5555-666666666666";
let smokeDisabled = false;
function createIntuneChatSmokeGraph(): RunGraphApi {
  const captureTime = Date.now();
  const syncDaysAgo = (days: number) =>
    new Date(captureTime - (days * 24 + 1) * 60 * 60 * 1000).toISOString();
  return {
    async listManagedDevices() {
      smokeGraphCounts.reads++;
      return [];
    },
    async retireManagedDevice() {
      smokeGraphCounts.writes++;
      throw new Error("The Intune Chat smoke test must not perform write actions.");
    },
    async request(input) {
      if (input.method !== "GET") {
        smokeGraphCounts.writes++;
        if (isDailySmoke && input.path === "/users/" + smokeGuest && input.method === "PATCH" &&
            JSON.stringify(input.body) === '{"accountEnabled":false}' && !smokeDisabled) {
          smokeDisabled = true;
          return undefined;
        }
        throw new Error("The Intune Chat smoke test must not perform write actions.");
      }
      smokeGraphCounts.reads++;
      if (isRoleCheckSmoke) {
        const role = "/deviceManagement/roleDefinitions/" + smokeRole.objectId;
        if (input.path === role && smokeGraphCounts.reads < 5) return {
          ...smokeRole, id: smokeRole.objectId, isBuiltIn: false,
          rolePermissions: [{ resourceActions: [{ allowedResourceActions: smokeRole.allowedResourceActions }] }],
        };
        if (input.path === role + "/roleAssignments") return {
          value: smokeGraphCounts.reads === 2 ? [] : [{ id: "assignment" }],
        };
        throw new Error("The role read was denied.");
      }
      if (isAdminThreadsSmoke) {
        if (isDailySmoke) {
          if (input.path === "/reports/authenticationMethods/userRegistrationDetails") return { value: [
            { id: "private-account-marker", userDisplayName: "Local Name Fixture" },
          ] };
          if (input.path === "/auditLogs/directoryAudits") return { value: [
            { id: "audit", activityDateTime: syncDaysAgo(0), result: "failure" },
          ] };
          if (input.path === "/users/" + smokeGuest) return { id: smokeGuest, userType: "Guest", accountEnabled: !smokeDisabled };
          const policy = "33333333-3333-4444-5555-666666666666";
          const directory = "44444444-3333-4444-5555-666666666666";
          if (input.path === "/deviceManagement/managedDevices") return { value: [{
            id: "22222222-3333-4444-5555-666666666666", deviceName: "FIN-05", azureADDeviceId: directory,
            lastSyncDateTime: syncDaysAgo(0), complianceState: "noncompliant",
          }] };
          if (input.path.endsWith("/deviceCompliancePolicyStates")) return { value: [{ id: policy, displayName: "Windows", state: "nonCompliant" }] };
          if (input.path.endsWith("/settingStates")) return { value: [{ settingName: "Secure boot", state: "nonCompliant" }] };
          if (input.path.endsWith("/devices")) return { value: [{ id: policy, deviceId: directory, accountEnabled: true, isManaged: true, isCompliant: false }] };
          if (input.path.endsWith("/deviceConfigurationStates") || input.path.endsWith("/autopilotEvents") || input.path.endsWith("/alerts_v2")) return { value: [] };
        }
        const groupId = "22222222-3333-4444-5555-666666666666";
        const userId = "99999999-3333-4444-5555-666666666666";
        if (input.path === "/groups" && input.query?.$filter === "displayName eq 'Finance'") {
          return { value: [{ id: groupId, displayName: "Finance" }] };
        }
        if (input.path === "/groups/" + groupId + "/transitiveMembers") return { value: [{ id: userId }] };
        if (input.path === "/auditLogs/signIns") {
          return { value: [
            { id: "event1", userId, createdDateTime: syncDaysAgo(1), status: { errorCode: 53000 } },
            { id: "unrelated", userId: "77777777-3333-4444-5555-666666666666", createdDateTime: syncDaysAgo(1), status: { errorCode: 12345 } },
          ] };
        }
      }
      if (isAdminThreadsSmoke && input.path === "/users") {
        return { value: [{
          id: smokeGuest, userType: "Guest", accountEnabled: true, displayName: "Example Guest",
          userPrincipalName: "guest@smoke.invalid", externalUserState: "Accepted",
          signInActivity: { lastSignInDateTime: syncDaysAgo(200) },
          externalUserStateChangeDateTime: syncDaysAgo(300), createdDateTime: syncDaysAgo(300),
        }] };
      }
      if (isAdminThreadsSmoke && input.path === "/deviceManagement/managedDevices") {
        return { value: ["WIN-SELECTED", "WIN-OMITTED", "WIN-UNKNOWN"].map((deviceName, i) => ({
          id: "smoke-device-" + i, deviceName, ...(isCheckSmoke ? { deviceCategoryDisplayName: i ? null : "KIOSK" } : {}), lastSyncDateTime: syncDaysAgo(210 - i),
          managedDeviceOwnerType: i === 2 ? undefined : "company",
          managementState: "managed", operatingSystem: "Windows", complianceState: "noncompliant",
        })) };
      }
      if (input.path === "/deviceManagement/managedDevices") {
        return {
          value: [
            {
              id: "managed-device-1",
              deviceName: "WIN-01",
              isEncrypted: false,
              userPrincipalName: isLandingCapture ? "user@contoso.invalid" : "user@smoke.invalid",
              operatingSystem: "Windows",
              osVersion: "10.0.22631",
              complianceState: "noncompliant",
              lastSyncDateTime: isLandingCapture ? syncDaysAgo(13) : "2026-01-01T00:00:00.000Z",
              managementState: "managed",
            },
            ...(isLandingCapture
              ? [
                  {
                    id: "managed-device-2",
                    deviceName: "MAC-02",
                    operatingSystem: "macOS",
                    complianceState: "compliant",
                    lastSyncDateTime: syncDaysAgo(9),
                    managementState: "managed",
                  },
                  {
                    id: "managed-device-3",
                    deviceName: "WIN-03",
                    operatingSystem: "Windows",
                    complianceState: "compliant",
                    lastSyncDateTime: syncDaysAgo(1),
                    managementState: "managed",
                  },
                ]
              : []),
            ...(officeRehearsalRevision ? [{id:"managed-device-2",deviceName:"WIN-02",operatingSystem:"Windows",complianceState:"noncompliant",lastSyncDateTime:"2026-01-01T00:00:00.000Z",managementState:"managed"}] : []),
          ],
        };
      }
      if (input.path === "/devices") {
        return {
          value: [
            {
              id: "entra-device-1",
              deviceId: "entra-device-1",
              displayName: "WIN-01",
              operatingSystem: "Windows",
              isManaged: true,
              approximateLastSignInDateTime: "2026-01-02T00:00:00.000Z",
            },
          ],
        };
      }
      return { value: [] };
    },
  };
}

function officeRehearsalAnswer(prompt:string): string {
  const sources=[...new Set(prompt.match(/run_[a-z0-9_]+/g)??[])].slice(0,4).join(", ");
  if(prompt.includes("Select only relevant assigned workflows")) return JSON.stringify({agentSlugs:["team-script-draft"],reason:"Research already reviewed the finding. Draft the proposed next step for the admin."});
  if(prompt.includes("PowerShell")) return `REHEARSAL: Review this read-only PowerShell draft before use.\n\nGet-Date | Select-Object DateTime\n\nThe supplied evidence describes a compliance-count change; it does not establish a policy cause. No script was executed. Sources: ${sources || "no supplied source"}.`;
  return `REHEARSAL: Supplied compliance evidence changed between checks. Review collection freshness and the source run before deciding on remediation. The evidence does not establish policy causation. Sources: ${sources || "current collection"}.`;
}

let hostedResultSmokeCalls = 0;
let unrelatedSmokeCalls = 0;
let releaseSecondChatSmoke: (() => void) | undefined;

function createIntuneChatSmokeLlm(): RunLlmApi {
  const redactionAnswer = (prompt: string) => {
    const identity = prompt.match(/\bUSER_\d+\b/)?.[0] ?? "adele.vance@contoso.com";
    return `The supplied account is ${identity}. Its device status was not included in the question.`;
  };
  return {
    available: true,
    defaultModel: isRedactionCapture ? redactionCaptureModel : smokeModelName,
    async complete(options) {
      if (isCheckSmoke && options.prompt.includes("Matching devices")) {
        if (/WIN-SELECTED|WIN-OMITTED|WIN-UNKNOWN/.test(options.prompt)) throw new Error("Device names reached the model.");
        return { text: "Two devices matched.", model: smokeModelName };
      }
      if (isDailySmoke && options.prompt.includes("run:counts")) {
        if (options.prompt.includes("Local Name Fixture")) throw new Error("A displayed name entered the model prompt.");
        hostedResultSmokeCalls++;
        if (hostedResultSmokeCalls === 2) {
          if (!options.prompt.includes("Guests without usable MFA") || (options.prompt.match(/"label":/g)?.length !== 1) ||
              /private-account-marker|Admins without usable MFA|Review the three admin accounts|Which accounts should I prioritize/.test(options.prompt)) {
            throw new Error("The new question inherited earlier content or the wrong counts.");
          }
          return { text: "The selected count covers three guests.", model: "contoso-hosted-fixture" };
        }
        if (!options.prompt.includes("Admins without usable MFA") || !options.prompt.includes("Accounts without usable MFA") ||
            /private-account-marker|Guests without usable MFA|FIN-05/.test(options.prompt) ||
            (options.prompt.match(/"label":/g)?.length !== 4)) {
          throw new Error("The recording provider received unexpected report context.");
        }
        return { text: "Review the three admin accounts first.", model: "contoso-hosted-fixture" };
      }
      if (isAdminThreadsSmoke && options.prompt.startsWith("Summarize this saved selection.")) {
        hostedResultSmokeCalls++;
        if (/WIN-SELECTED|WIN-OMITTED|WIN-UNKNOWN/.test(options.prompt) ||
            !/\bDEVICE_\d+\b/.test(options.prompt) || (options.prompt.match(/"deviceName":/g)?.length !== 2)) {
          throw new Error("The recording provider did not receive exactly two redacted devices.");
        }
        return { text: "Two redacted rows reached the recording provider.", model: "contoso-hosted-fixture" };
      }
      if (isModelFitCapture) return { text: modelFitCaptureAnswer, model: smokeModelName };
      if (isRedactionCapture) return { text: redactionAnswer(options.prompt), model: redactionCaptureModel };
      if (isOfficeSmokeLaunch) return {text:officeRehearsalAnswer(options.prompt),model:smokeModelName};
      return {
        text: "WIN-01 is stale based on cached Intune and Entra device evidence.",
        model: smokeModelName,
      };
    },
    async *stream(options) {
      if (isCheckSmoke && options.prompt.includes("Matching devices")) {
        const { text } = await this.complete(options);
        yield { delta: text, accumulated: text, done: true, model: smokeModelName };
        return;
      }
      if (isAdminThreadsSmoke && options.prompt.includes("He was removed from the Finance group yesterday.")) {
        const answer = "Check Alex’s individual sign-in event.";
        yield { delta: answer, accumulated: answer, done: true, model: smokeModelName };
        return;
      }
      if (isAdminThreadsSmoke && options.prompt.includes("What is two plus two?")) {
        unrelatedSmokeCalls++;
        if (/WIN-SELECTED|WIN-OMITTED|WIN-UNKNOWN|Saved result only|Two redacted rows|Which of these are company-owned|Summarize this saved selection/i.test(options.prompt)) {
          throw new Error("An earlier saved result entered the unrelated question.");
        }
        yield { delta: "Four.", accumulated: "Four.", done: true, model: "contoso-hosted-fixture" };
        return;
      }
      if (isModelFitCapture) {
        yield { delta: modelFitCaptureAnswer, accumulated: modelFitCaptureAnswer, done: true, model: smokeModelName };
        return;
      }
      if (isRedactionCapture) {
        const text = redactionAnswer(options.prompt);
        yield { delta: text, accumulated: text, done: true, model: redactionCaptureModel };
        return;
      }
      if (isOfficeSmokeLaunch) {
        const text=officeRehearsalAnswer(options.prompt);
        yield {delta:text,accumulated:text,done:true,model:smokeModelName};return;
      }
      if (isChatThreadSmoke) {
        const second = options.prompt.includes("Hold smoke answer B");
        const text = second ? "Partial answer B" : "Partial answer A";
        yield { delta: text, accumulated: text, done: false, model: smokeModelName };
        await new Promise<void>((resolve) => {
          if (second) releaseSecondChatSmoke = resolve;
          if (options.signal?.aborted) resolve();
          else options.signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        options.signal?.throwIfAborted();
        yield { delta: " complete", accumulated: text + " complete", done: true, model: smokeModelName };
        return;
      }
      if (options.prompt.includes("Hold response for cancellation smoke")) {
        yield {
          delta: "Partial response",
          accumulated: "Partial response",
          done: false,
          model: smokeModelName,
        };
        const { signal } = options;
        if (!signal) throw new Error("The smoke stream requires a cancellation signal.");
        if (!signal.aborted) {
          await new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
        }
        throw new Error("Smoke stream stopped by user.");
      }
      yield {
        delta: "WIN-01 is stale",
        accumulated: "WIN-01 is stale",
        done: false,
        model: smokeModelName,
      };
      yield {
        delta: " based on cached Intune and Entra device evidence.",
        accumulated: "WIN-01 is stale based on cached Intune and Entra device evidence.",
        done: true,
        model: smokeModelName,
      };
    },
  };
}

function createSmokeProviders(model = isRedactionCapture ? redactionCaptureModel : smokeModelName): ProviderSummary[] {
  const pool = machinesFixture?.getMachinePoolStatus();
  const poolModel = pool?.state === "running" && pool.model ? `pool/${pool.model}` : undefined;
  return providerCatalog.map((provider) =>
    provider.id === (isRedactionCapture ? "anthropic" : "ollama")
      ? {
          ...provider,
          status: "connected",
          // Landing captures show the text a connected local Ollama reports.
          detail: isLandingCapture
            ? "Running on http://localhost:11434"
            : isRedactionCapture ? "Hosted provider fixture for screenshot capture."
            : "Deterministic local provider fixture for Electron smoke tests.",
          models: isModelFitCapture ? [model, "qwen3:4b"] : [model],
          defaultModel: model,
        }
      : (isModelFitCapture || isAdminThreadsSmoke) && provider.id === "anthropic"
        ? { ...provider, status: "connected", models: ["contoso-hosted-fixture"], defaultModel: "contoso-hosted-fixture", cli: { state: "ready" } }
        : isDeviceControlCapture && provider.id === "anthropic"
        ? { ...provider, status: "connected", models: [captureConsentModel], defaultModel: captureConsentModel }
        : provider.id === "machines" && pool && poolModel
          ? {
              ...provider,
              status: "connected",
              models: [poolModel],
              modelLabels: { [poolModel]: `${pool.model} · Pooled (Preview)` },
              remoteMachinesByModel: { [poolModel]: pool.machineNames },
            }
        : { ...provider },
  );
}

function createFirstRunCaptureProviders(): ProviderSummary[] {
  return providerCatalog.map((provider) => ({
    ...provider,
    // Ollama is stopped in the capture: "not-installed" is what a refused connection reports.
    status: provider.id === "ollama" ? "not-installed" : "available",
    detail:
      provider.id === "ollama"
        ? "Ollama is not running."
        : provider.detail,
    models: [],
    defaultModel: undefined,
  }));
}

function failIntuneChatSmoke(error: unknown): void {
  console.error(
    "[intune-chat-smoke] failed",
    error instanceof Error ? error.stack ?? error.message : error,
  );
  app.exit(1);
}

function failReportIssueSmoke(error: unknown): void {
  console.error(
    "[report-issue-smoke] failed",
    error instanceof Error ? error.stack ?? error.message : error,
  );
  app.exit(1);
}

function failScreenshotCapture(error: unknown): void {
  console.error(
    "[screenshot-capture] failed",
    error instanceof Error ? error.stack ?? error.message : error,
  );
  app.exit(1);
}

type ChatSmokePhase = "skill" | "save-skill" | "repeat-skill" | "rehearse" | "retry-peer" | "start" | "resume" | "check" | "read" | "preview" | "evidence" | "plan" | "reject" | "investigate" | "individual" | "role" | "hosted-result" | "unrelated" | "brief" | "daily" | "record" | "names" | "report";

async function runIntuneChatSmoke(): Promise<void> {
  if (!isIntuneChatSmokeLaunch) return;
  const window = mainWindow;
  if (!window || window.isDestroyed()) {
    throw new Error("Intune Chat smoke window was not available.");
  }
  const step = (phase?: ChatSmokePhase) =>
    window.webContents.executeJavaScript(`(${intuneChatSmokeScript.toString()})(${JSON.stringify(phase)})`, true);
  const reload = async () => {
    const loaded = new Promise<void>(resolve => window.webContents.once("did-finish-load", () => resolve()));
    window.webContents.reload();
    await loaded;
  };
  if (isCheckSmoke) {
    await step("skill");
    const before = smokeGraphCounts.reads;
    await step("save-skill");
    const state = await store.getAppState();
    if (state.installedAgents.some(a => a.slug.startsWith("device-check-")) || state.runs.length ||
        smokeGraphCounts.writes || before !== smokeGraphCounts.reads) throw new Error("Saving the check caused a side effect.");
    await step("repeat-skill");
    const repeated = await store.getAppState();
    if (repeated.runs.length !== 2 || repeated.runs.some(run => run.status !== "completed" ||
        (run.result as { count?: number })?.count !== 2) ||
        repeated.installedAgents.some(a => a.schedule?.enabled) || repeated.scheduleSuggestionRunIds?.length ||
        smokeGraphCounts.reads !== before + 2 || smokeGraphCounts.writes) throw new Error("The repeated check or dismissal did not match the reviewed filters.");
    if (networkRehearsal) {
      await step("rehearse");
      await reload();
      await step("retry-peer");
      if (before + 2 !== smokeGraphCounts.reads || smokeGraphCounts.writes || (await store.getAppState()).runs.length !== 2)
        throw new Error("The rehearsal used the tenant or started an agent.");
    }
    console.log("[intune-chat-smoke] passed", JSON.stringify({ ...smokeGraphCounts, networkRehearsal }));
    app.exit(0);
    return;
  }
  if (isRoleCheckSmoke) {
    const result = await step("role");
    if (smokeGraphCounts.reads !== 5 || smokeGraphCounts.writes) throw new Error("Role checks must issue exactly five reads and no writes.");
    const audit = JSON.parse((await store.exportAuditLog({ format: "json" })).content);
    for (const [runId, type] of [
      ["smoke-role-run", "role.verification.rebound"], ["smoke-role-run", "role.verification.closed"],
      ["smoke-partial-run", "run.write.reviewed"],
    ]) {
      if (audit.events.filter((row: { runId?: string; type: string }) => row.runId === runId && row.type === type).length !== 1) {
        throw new Error("Expected one audit event for " + type);
      }
    }
    console.log("[intune-chat-smoke] passed", JSON.stringify({ ...result, ...smokeGraphCounts, reviewAuditEvents: 3 }));
    app.exit(0);
    return;
  }
  if (isDailySmoke) {
    await step("brief");
    if (smokeGraphCounts.reads || smokeGraphCounts.writes) throw new Error("The local briefing used Graph.");
    const audit = JSON.parse((await store.exportAuditLog({ format: "json" })).content);
    if (audit.events.some((row: { type: string }) => row.type === "hosted-provider.consent")) {
      throw new Error("A local brief recorded a hosted consent.");
    }
    await store.setActiveProviderAndModel("ollama", smokeModelName);
    await reload();
    await step("daily");
    await store.setActiveProviderAndModel("anthropic", "contoso-hosted-fixture");
    await reload();
    const saved = await step("record");
    const afterDevice = JSON.parse((await store.exportAuditLog({ format: "json" })).content);
    if (afterDevice.events.some((row: { type: string }) => row.type === "hosted-provider.consent")) {
      throw new Error("The device investigation recorded a hosted consent.");
    }
    if (!smokeDisabled || smokeGraphCounts.writes !== 1) throw new Error("Expected one reviewed synthetic guest change.");
    const beforeNames = smokeGraphCounts.reads;
    await step("names");
    if (smokeGraphCounts.reads !== beforeNames + 2) throw new Error("Expected one fresh read per explicit reveal.");
    const beforeReport = smokeGraphCounts.reads;
    const report = await step("report");
    if (hostedResultSmokeCalls !== 2 || smokeGraphCounts.reads !== beforeReport || smokeGraphCounts.writes !== 1) {
      throw new Error("Each report question should make one confirmed model call and no Graph requests.");
    }
    console.log("[intune-chat-smoke] passed", JSON.stringify({ ...saved, ...report, ...smokeGraphCounts }));
    app.exit(0);
    return;
  }
  if (isAdminThreadsSmoke) {
    const read = await step("read");
    await reload();
    const before = smokeGraphCounts.reads;
    await step("preview");
    await reload();
    const evidence = await step("evidence");
    if (smokeGraphCounts.reads !== before) throw new Error("The selected evidence triggered a new Graph read.");
    await step("plan");
    await reload();
    const rejected = await step("reject");
    const beforeInvestigation = smokeGraphCounts.reads;
    const investigation = await step("investigate");
    const investigationReads = smokeGraphCounts.reads - beforeInvestigation;
    if (investigationReads !== 3) throw new Error("The group investigation must use exactly three Graph reads.");
    await store.setChatInvestigationMode("always-deterministic");
    const beforeIndividual = smokeGraphCounts.reads;
    await step("individual");
    const individualReads = smokeGraphCounts.reads - beforeIndividual;
    const beforeHosted = smokeGraphCounts.reads;
    await store.setActiveProviderAndModel("anthropic", "contoso-hosted-fixture");
    await reload();
    await step("hosted-result");
    if (hostedResultSmokeCalls !== 1 || smokeGraphCounts.reads !== beforeHosted) {
      throw new Error("Review, cancel and confirm must make one hosted fixture call and no Graph requests.");
    }
    await step("unrelated");
    const subsequentReads = smokeGraphCounts.reads - beforeHosted;
    if (unrelatedSmokeCalls !== 1 || hostedResultSmokeCalls !== 1) {
      throw new Error("Expected one unrelated answer with no repeated result call.");
    }
    const audit = JSON.parse((await store.exportAuditLog({ format: "json" })).content);
    const decisions = audit.events.filter((row: { runId?: string; type: string }) =>
      row.runId === rejected.id && row.type === "write.confirmation.rejected");
    if (decisions.length !== 1 || smokeGraphCounts.writes) throw new Error("The rejection must have one audit entry and no writes.");
    console.log("[intune-chat-smoke] passed", JSON.stringify({
      ...read, ...evidence, ...rejected, ...investigation, investigationReads, individualReads, hostedResultSmokeCalls, unrelatedSmokeCalls, subsequentReads, ...smokeGraphCounts, rejectionAuditEvents: decisions.length,
    }));
    app.exit(0);
    return;
  }
  if (isChatThreadSmoke) {
    await step("start");
    const updated = await store.addTenantAccess("smoke-tenant", ["defender.incidents"]);
    if (!updated.tenants[0]?.grantedScopes?.includes("graph:SecurityIncident.Read.All") ||
        store.chatAttempts.snapshot(window.webContents.id).attempts.length !== 2) {
      throw new Error("Adding access during an answer must leave both admitted answers running.");
    }
    await reload();
    await step("resume");
    if (!releaseSecondChatSmoke) throw new Error("The second answer did not reach the smoke provider.");
    releaseSecondChatSmoke();
    const result = await step("check");
    console.log("[intune-chat-smoke] passed", JSON.stringify({ ...result, incrementalGrant: true }));
    app.exit(0);
    return;
  }
  const result = await step();
  console.log("[intune-chat-smoke] passed", JSON.stringify(result));
  app.exit(0);
}

async function runReportIssueSmoke(): Promise<void> {
  if (!isReportIssueSmokeLaunch) return;
  const window = mainWindow;
  if (!window || window.isDestroyed()) {
    throw new Error("Report issue smoke window was not available.");
  }
  const step = (phase: ReportIssueSmokePhase): Promise<Record<string, unknown>> =>
    window.webContents.executeJavaScript(
      `(${reportIssueSmokeScript.toString()})(${JSON.stringify(phase)})`,
      true,
    );
  const captureOut = process.env.OPENADMINOS_REPORT_SMOKE_SCREENSHOTS;
  if (captureOut) window.webContents.setBackgroundThrottling(false);
  const capture = async (filename: string) => {
    if (!captureOut) return;
    await window.webContents.executeJavaScript("document.fonts.ready.then(() => true)");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await writeWindowScreenshot(window, join(captureOut, filename));
  };
  await step("prepare");
  if (captureOut) {
    // The first capture on Xvfb can return a frame from before the modal opened.
    await window.webContents.capturePage();
  }
  await step("mismatch");
  await capture("after-preview-error.png");
  await step("duplicate-and-size");
  await step("review");
  if (captureOut) {
    await step("show-preview");
    await capture("after-public-preview.png");
    await step("show-diagnostics");
    await capture("after-preview-diagnostics.png");
  }
  const reviewed = await supportIssuePreviews.get(window.webContents);
  if (!reviewed) throw new Error("The smoke report did not prepare a fresh preview.");
  const result = await step("submit");
  try {
    await submitSupportIssue(window.webContents, {
      ...JSON.parse(reviewed.input),
      confirmPublic: true,
      previewId: reviewed.preview.previewId,
    });
    throw new Error("The reviewed support report was accepted a second time.");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "Open the current public issue preview before submitting.") {
      throw error;
    }
  }
  if (!capturedExternalUrlFile) {
    throw new Error("OPENADMINOS_CAPTURE_EXTERNAL_URL is required for report smoke.");
  }
  if (!supportBundleExportFile) {
    throw new Error("OPENADMINOS_SUPPORT_BUNDLE_EXPORT_PATH is required for report smoke.");
  }

  const capturedUrl = readFileSync(capturedExternalUrlFile, "utf8");
  if (capturedUrl.trim() !== "https://github.com/OpenAdminOS/OpenAdminOS/issues/12345") {
    throw new Error(`Report smoke opened unexpected URL: ${capturedUrl}`);
  }

  const exported = JSON.parse(readFileSync(supportBundleExportFile, "utf8")) as Record<
    string,
    unknown
  >;
  const exportedText = JSON.stringify(exported);
  for (const forbidden of [
    "Report Smoke Tenant",
    "admin@report-smoke.invalid",
    "report-smoke-agent",
    "report-smoke-run",
  ]) {
    if (exportedText.includes(forbidden)) {
      throw new Error(`Report smoke leaked ${forbidden} into the diagnostics JSON.`);
    }
  }
  const privacy = exported.privacy as Record<string, unknown> | undefined;
  if (
    privacy?.automaticUploadByOpenAdminOS !== false ||
    privacy?.publicIssueSubmissionRequiresConfirmation !== true ||
    privacy?.tenantIdentifiersIncluded !== false ||
    privacy?.promptsIncluded !== false ||
    privacy?.graphResponsesIncluded !== false ||
    privacy?.runResultsIncluded !== false ||
    privacy?.runLogsIncluded !== false
  ) {
    throw new Error("Report smoke diagnostics privacy flags were not false.");
  }

  const { preview, ...checks } = result;
  await writeFile(join(app.getPath("userData"), "preview.json"), JSON.stringify(preview));
  console.log(
    "[report-issue-smoke] passed",
    JSON.stringify({ ...checks, issueUrl: capturedUrl }),
  );
  app.exit(0);
}

const rbacCaptureRunId = "screenshot-rbac-run";
const rbacCoverageCaptureRunId = "screenshot-rbac-coverage-run";
const rbacHardenerCaptureRunId = "screenshot-rbac-hardener-run";
const rbacHardenerCompletedRunId = "screenshot-rbac-hardener-completed";
const rbacHardenerUndoReviewRunId = "screenshot-rbac-hardener-undo-review";
const rbacHardenerUndoOutcomeRunId = "screenshot-rbac-hardener-undo-outcome";
const hardenerUndoApprovalDetail = "A second admin must approve this removal in Intune. Requests expire after 3 days.";
const rbacHardenerDryRunId = "screenshot-rbac-hardener-planned";
const rbacHardenerInvalidStepRunId = "screenshot-rbac-hardener-invalid-step";
const rbacHardenerRefusalRunId = "screenshot-rbac-hardener-refusal";

async function buildRbacCaptureRuns(): Promise<RunRecord[]> {
  const repository = join(app.getAppPath(), "..", "..");
  const engineUrl = pathToFileURL(join(repository, "agents/intune-rbac-auditor/access.mjs")).href;
  const fixtureUrl = pathToFileURL(join(repository, "packages/qa-graph/fixtures/intune-rbac-contoso.mjs")).href;
  const [{ buildAudit }, { contosoRbacEvidence, contosoRbacEvidenceWithoutPim, observedAt, settings }] = await Promise.all([
    import(engineUrl) as Promise<typeof import("../../../agents/intune-rbac-auditor/access.mjs")>,
    import(fixtureUrl) as Promise<typeof import("../../../packages/qa-graph/fixtures/intune-rbac-contoso.mjs")>,
  ]);
  const completedAt = new Date(observedAt).toISOString();
  const baseRun: RunRecord = {
    id: rbacCaptureRunId,
    agentSlug: "intune-rbac-auditor",
    status: "completed",
    queuedAt: completedAt,
    startedAt: completedAt,
    finishedAt: completedAt,
    tenantId: "contoso-demo-tenant",
    steps: [],
    logs: [],
    result: buildAudit(contosoRbacEvidence(), settings, observedAt),
  };
  const coverageAudit = buildAudit(await contosoRbacEvidenceWithoutPim(), settings, observedAt);
  const planUrl = pathToFileURL(join(repository, "agents/intune-rbac-hardener/plan.mjs")).href;
  const hardenerFixtureUrl = pathToFileURL(join(repository, "packages/qa-graph/fixtures/intune-rbac-hardener-contoso.mjs")).href;
  const [{ buildPlan, buildUndoPlan }, { contosoHardenerEvidence, contosoHardenerSettings }] = await Promise.all([
    import(planUrl) as Promise<typeof import("../../../agents/intune-rbac-hardener/plan.mjs") & {
      buildUndoPlan(evidence: Record<string, unknown>, objects: unknown[]): WritePlan;
    }>,
    import(hardenerFixtureUrl) as Promise<typeof import("../../../packages/qa-graph/fixtures/intune-rbac-hardener-contoso.mjs")>,
  ]);
  const evidence = contosoHardenerEvidence();
  const plan = buildPlan(evidence, contosoHardenerSettings);
  const dryPlan = buildPlan({
    ...evidence, roleDefinitions: [{ displayName: "Server Operations (No Wipe)" }],
  }, contosoHardenerSettings);
  evidence.entraAssignments.pop();
  let refusal: string;
  try {
    buildPlan(evidence, { ...contosoHardenerSettings, steps: "maa-role" });
    throw new Error("The capture fixture must refuse Roles approval.");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("two enabled human approvers")) throw error;
    refusal = error.message;
  }
  const role = { id: "server-operations-role", objectId: "contoso-role-id", kind: "role", displayName: "Server Operations (No Wipe)" };
  const { policyType, policyPlatform, approverGroupIds } = plan.actions[1]!.request!.body as Record<string, unknown>;
  const policy = { id: "maa-deviceAction", objectId: "contoso-policy-id", kind: "approvalPolicy",
    displayName: "Require approval for Device actions", properties: { policyType, policyPlatform, approverGroupIds } };
  const tag = { id: "servers-scope-tag", objectId: "contoso-scope-tag-id", kind: "scopeTag", displayName: "Servers" };
  const undoPlan = isHardenerUndoCapture && !isHardenerUndoBeforeCapture ? buildUndoPlan({
    roleDefinitions: [{ ...role, id: role.objectId, permissions: ["ManagedDevices_Read"] }], roleAssignments: [],
    maaPolicies: [{ ...plan.actions[1]!.request!.body as object, id: policy.objectId }],
  }, [{ ...role, properties: { allowedResourceActions: ["ManagedDevices_Read"] } }, policy, tag]) : undefined;
  const undoRun: RunRecord = { ...baseRun, agentSlug: "intune-rbac-hardener", undoOfRunId: rbacHardenerCompletedRunId,
    providerId: "ollama", model: "test-smoke-local-model" };
  const [policyDelete, roleDelete] = undoPlan?.actions ?? [];
  return [
    baseRun,
    { ...baseRun, id: rbacHardenerInvalidStepRunId, agentSlug: "intune-rbac-hardener",
      status: "failed", error: 'Step "123" is unavailable for automation.', errorField: "steps",
      providerId: "ollama", model: "test-smoke-local-model", result: undefined },
    { ...baseRun, id: rbacHardenerDryRunId, agentSlug: "intune-rbac-hardener",
      dryRun: true, status: "planned", plan: dryPlan, summary: dryPlan.summary, result: undefined,
      inputSettings: contosoHardenerSettings, providerId: "ollama", model: "test-smoke-local-model",
      riskAssessment: { status: "complete", flags: [] } },
    { ...baseRun, id: rbacCoverageCaptureRunId, result: coverageAudit },
    { ...baseRun, id: rbacHardenerCaptureRunId, agentSlug: "intune-rbac-hardener",
      status: "awaiting-confirmation", providerId: "ollama", model: "test-smoke-local-model", finishedAt: undefined, result: undefined, plan,
      summary: plan.summary, riskAssessment: { status: "complete", flags: [] } },
    { ...baseRun, id: rbacHardenerRefusalRunId, agentSlug: "intune-rbac-hardener",
      status: "failed", providerId: "ollama", model: "test-smoke-local-model", error: refusal, result: undefined },
    ...(undoPlan ? [{ ...undoRun, id: rbacHardenerUndoReviewRunId, status: "awaiting-confirmation", finishedAt: undefined,
      summary: undoPlan.summary, plan: undoPlan, result: undefined, riskAssessment: { status: "complete", flags: [] } }, {
      ...undoRun, id: rbacHardenerUndoOutcomeRunId, summary: "Removed 0 of 2 Intune RBAC objects. 1 already removed. 1 pending approval in Intune.",
      result: { mode: "undo", undoOfRunId: rbacHardenerCompletedRunId,
        completed: [], alreadyRemoved: [{ ...role, id: roleDelete!.id, name: roleDelete!.label }],
        pendingApproval: [{ ...policy, id: policyDelete!.id, name: policyDelete!.label, detail: hardenerUndoApprovalDetail }],
        skipped: undoPlan.skipped, failed: [], total: 2, successCount: 0, pendingApprovalCount: 1, failureCount: 0 } }] satisfies RunRecord[] : []),
    { ...baseRun, id: rbacHardenerCompletedRunId, agentSlug: "intune-rbac-hardener",
      status: "completed", providerId: "ollama", model: "test-smoke-local-model",
      summary: "Applied 2 of 2 Intune RBAC changes.",
      result: {
        completed: [
          { ...role, name: "Create Server Operations (No Wipe)" },
          { ...policy, name: policy.displayName },
        ],
        failed: [], total: 2, successCount: 2, failureCount: 0,
      },
    },
  ];
}

async function hardenerCaptureGraph() {
  const fixture = pathToFileURL(join(app.getAppPath(), "../../packages/qa-graph/fixtures/intune-rbac-hardener-contoso.mjs")).href;
  const { contosoHardenerEvidence, approverGroup, serverDeviceGroup } = await import(fixture) as
    typeof import("../../../packages/qa-graph/fixtures/intune-rbac-hardener-contoso.mjs");
  const evidence = contosoHardenerEvidence();
  const members = evidence.users.map((user, index) => ({ ...user, userPrincipalName: `approver${index + 1}@contoso.invalid` }));
  const limitedGroupId = "01000000-0000-4000-8000-000000000004";
  const groups = [
    { ...evidence.groups[0], id: approverGroup, displayName: "Contoso Approvers", members, directMembers: members },
    { ...evidence.groups[1], id: serverDeviceGroup, displayName: "Contoso Workstations", members: [], directMembers: [] },
    { id: limitedGroupId, displayName: "Contoso Pilot Approvers", securityEnabled: true, mailEnabled: false,
      members: members.slice(0, 1), directMembers: members.slice(0, 1) },
  ];
  const tag = { id: "7", displayName: "Workstations", description: "Scope tag for Contoso workstations" };
  const collections = new Map([
    ["/deviceManagement/roleDefinitions", evidence.roleDefinitions],
    ["/deviceManagement/roleAssignments", []],
    ["/deviceManagement/roleScopeTags", [tag]],
    ["/deviceManagement/operationApprovalPolicies", evidence.maaPolicies],
    ["/roleManagement/directory/roleDefinitions", evidence.entraDefinitions],
    ["/roleManagement/directory/roleAssignments", evidence.entraAssignments],
    ["/users", members],
    ["/groups", groups],
  ]);
  return {
    ...createIntuneChatSmokeGraph(),
    async request({ method, path, query }) {
      if (method !== "GET") throw new Error("The capture fixture only supports reads.");
      if (path === "/groups" && query?.$search) {
        const name = query.$search.split(":")[1]?.replaceAll('"', "").toLowerCase();
        return { value: groups.filter(group => group.displayName.toLowerCase().includes(name ?? "")) };
      }
      if (collections.has(path)) return { value: collections.get(path) };
      if (path === "/deviceManagement/roleScopeTags/7") return tag;
      const match = /^\/groups\/([^/]+)(?:\/(members|transitiveMembers))?$/.exec(path);
      const group = groups.find(entry => entry.id === match?.[1]);
      if (group) return match?.[2] ? { value: group.members } : group;
      throw new Error("No matching fixture object.");
    },
  } satisfies RunGraphApi;
}

async function captureHardenerSettingsScreenshots(window: BrowserWindow, outDir: string): Promise<void> {
  const agent = "/agents/intune-rbac-hardener";
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = (phrase: string) => js(`(async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (document.body.innerText.includes(${JSON.stringify(phrase)})) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("Missing hardener capture text " + ${JSON.stringify(phrase)});
  })()`);
  const click = (name: string) => js(`[...document.querySelectorAll("button")].find(button => button.textContent.trim() === ${JSON.stringify(name)})?.click()`);
  const go = (route: string, ...waitFor: string[]) =>
    runScreenshotCaptureStep(window, { kind: "route", route, reducedMotion: true, waitFor });
  for (const [width, height, size] of [[1440, 900, "desktop"], [390, 1420, "narrow"]] as const) {
    window.setContentSize(width, height);
    window.webContents.setZoomFactor(1);
    const shot = async (scene: string, field?: string) => {
      await js(`(async () => {
        await document.fonts.ready;
        await new Promise(resolve => setTimeout(resolve, 300));
        if (innerWidth !== ${width} || innerHeight !== ${height}) throw new Error("Unexpected hardener capture viewport.");
        if (${JSON.stringify(field ?? "")}) document.getElementById(${JSON.stringify(field ?? "")})?.scrollIntoView({ block: "center" });
        const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
        if (dialog && dialog.scrollWidth > dialog.clientWidth + 1) throw new Error("Hardener dialog overflows horizontally.");
      })()`);
      await writeWindowScreenshot(window, join(outDir, `${size}-${scene}.png`));
    };
    await go(agent, "Intune RBAC Hardener");
    if (width === 390) await js(`document.querySelector('button[aria-label="Collapse sidebar"]')?.click()`);
    await wait("Edit");
    await shot("drawer");
    await click("Dry run");
    await wait("Ready: 1 change would be created");
    await shot("preflight");
    await click("Cancel");
    await click("Edit");
    await wait("No other settings are needed.");
    await shot("configure");
    await js(`for (const label of document.querySelectorAll("label")) {
      if (["Workstation Helpdesk role", "Approval for device actions"].some(name => label.innerText.startsWith(name))) label.querySelector("input")?.click();
    }`);
    const pick = async (field: string, query: string, name: string) => {
      await js(`(() => {
        const input = document.getElementById(${JSON.stringify("setting-" + field)});
        input.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(query)});
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      await js(`(async () => {
        for (let attempt = 0; attempt < 100; attempt++) {
          const option = [...document.querySelectorAll('[role="option"]')].find(item => item.firstElementChild.textContent === ${JSON.stringify(name)});
          if (option) { option.click(); return; }
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        throw new Error("Missing directory fixture result: " + ${JSON.stringify(name)});
      })()`);
    };
    await pick("memberGroupIds", "Approvers", "Contoso Approvers");
    await pick("workstationGroupId", "Workstations", "Contoso Workstations");
    await pick("workstationScopeTagId", "Workstations", "Workstations");
    await wait("Suggested");
    if (width === 1440) {
      await shot("configure-selected-steps", "setting-steps");
      await shot("configure-selected", "setting-approverGroupIds");
    } else await shot("configure-selected");
    await pick("approverGroupIds", "Pilot", "Contoso Pilot Approvers");
    await click("Save");
    await wait("Found 1 enabled approver.");
    await shot("configure-error", "setting-approverGroupIds");
    await click("Cancel");
    await go(`/runs/${rbacHardenerDryRunId}`, "Would create", "Already exists, skipped");
    await shot("planned");
    await go(`/runs/${rbacHardenerInvalidStepRunId}`, "Intune RBAC run stopped", 'Step "123"');
    await shot("failure");
    await click("Open hardener settings");
    await wait("Configure Intune RBAC Hardener");
    const focused = await js("new Promise(resolve => requestAnimationFrame(() => resolve(document.activeElement?.id)))");
    if (focused !== "setting-steps") throw new Error("The failure link did not focus the hardening steps.");
  }
}

async function captureHardenerUndoScreenshots(window: BrowserWindow, outDir: string): Promise<void> {
  const outcomes = ["Change outcomes", "Create Server Operations (No Wipe)", ...(isHardenerUndoBeforeCapture ? [] : ["Undo changes"])];
  const scenes = [
    [rbacHardenerCompletedRunId, "outcomes", 1100, 1, outcomes],
    ...(!isHardenerUndoBeforeCapture ? [
      [rbacHardenerUndoReviewRunId, "undo-review", 2100, 0.68, ["Before", "After", "Deleted", "Skipped", "Scope tags can be used by profiles, apps and scripts that undo cannot check.", "DELETE 2 RBAC OBJECTS"]],
      [rbacHardenerUndoOutcomeRunId, "undo-outcome", 1200, 1, ["Change outcomes", "Pending approval in Intune", hardenerUndoApprovalDetail, "Already removed"]],
    ] as const : []),
  ] as const;
  for (const [runId, name, narrowHeight, desktopZoom, waitFor] of scenes) {
    for (const [width, height, zoom, layout] of [[1440, 900, desktopZoom, "desktop"], [390, narrowHeight, 1, "narrow"]] as const) {
      window.setContentSize(width, height);
      window.webContents.setZoomFactor(zoom);
      await runScreenshotCaptureStep(window, { kind: "route", route: `/runs/${runId}`, reducedMotion: true, waitFor: [...waitFor] });
      await window.webContents.executeJavaScript(`(async () => {
        const expand = document.querySelector('button[aria-label="Expand sidebar"]');
        if (Boolean(expand) === (${width} !== 390)) (expand ?? document.querySelector('button[aria-label="Collapse sidebar"]'))?.click();
        await document.fonts.ready;
        await new Promise(resolve => setTimeout(resolve, 300));
        if (Math.abs(innerWidth * ${zoom} - ${width}) > 1 || Math.abs(innerHeight * ${zoom} - ${height}) > 1)
          throw new Error("Unexpected hardener viewport: " + innerWidth + "x" + innerHeight);
        const page = document.querySelector(".app-page-body");
        if (!page) throw new Error("Missing hardener page body");
        if ([page, document.documentElement].some(element => element.scrollWidth > element.clientWidth)) throw new Error("Hardener page has horizontal overflow");
        const bounds = page.getBoundingClientRect();
        if (${runId === rbacHardenerUndoReviewRunId}) {
          page.scrollTop = 0;
          const field = document.getElementById("run-confirmation-phrase")?.getBoundingClientRect();
          if (!field || field.top < bounds.top || field.bottom > bounds.bottom) throw new Error("Undo confirmation is outside the capture area");
          return;
        }
        const heading = [...document.querySelectorAll("h2")].find(element => element.textContent.trim() === "Change outcomes");
        const section = heading?.closest("section");
        if (!section) throw new Error("Missing hardener outcomes section");
        const target = page.scrollTop + section.getBoundingClientRect().top - bounds.top - 12;
        if (target > page.scrollHeight - page.clientHeight) {
          const spacer = document.createElement("div");
          spacer.style.height = page.clientHeight + "px";
          page.append(spacer);
        }
        page.scrollTop = target;
        const visible = section.getBoundingClientRect();
        if (Math.abs(visible.top - bounds.top - 12) > 1 || visible.bottom > bounds.bottom)
          throw new Error("Hardener outcomes are outside the capture area at " + innerWidth + "px (scroll " + page.scrollTop + " of " + target + ")");
      })()`);
      await writeWindowScreenshot(window, join(outDir, `${layout}-${name}.png`));
    }
  }
}

async function captureRbacScreenshots(window: BrowserWindow, outDir: string): Promise<void> {
  for (const [runId, width, height, zoom, anchor, file] of [
    [rbacCaptureRunId, 1440, 900, 0.75, "Intune RBAC audit", "desktop-summary.png"],
    [rbacCoverageCaptureRunId, 1440, 900, 0.75, "Intune RBAC audit", "desktop-coverage-gaps.png"],
    [rbacCaptureRunId, 1440, 2000, 1, "Active admins", "desktop-findings.png"],
    [rbacCaptureRunId, 390, 1500, 1, "Who can wipe", "narrow-wipe.png"],
  ] as const) {
    window.setContentSize(width, height);
    window.webContents.setZoomFactor(zoom);
    await runScreenshotCaptureStep(window, {
      kind: "route", route: `/runs/${runId}`, reducedMotion: true,
      waitFor: ["Who can wipe", "Active admins", "Attack paths", "Hardening plan", "Contoso Help Desk",
        ...(runId === rbacCoverageCaptureRunId
          ? ["PIM eligibility not fully checked", "PIM activations not fully checked", "PIM group eligibility not fully checked",
            "Intune scope tag assignments workstations not fully checked"]
          : [])],
    });
    if (width === 390) {
      await window.webContents.executeJavaScript(`document.querySelector('button[aria-label="Collapse sidebar"]')?.click()`);
    }
    await window.webContents.executeJavaScript(`(async () => {
      await document.fonts.ready;
      await new Promise(resolve => setTimeout(resolve, 200));
      if (Math.abs(innerWidth * ${zoom} - ${width}) > 1 || Math.abs(innerHeight * ${zoom} - ${height}) > 1) {
        throw new Error("Unexpected RBAC screenshot viewport: " + innerWidth + "x" + innerHeight);
      }
      const heading = [...document.querySelectorAll("h2, section[aria-labelledby] button")].find(
        element => element.textContent.trim() === ${JSON.stringify(anchor)}
      );
      const section = heading?.closest("section");
      const page = section?.closest(".app-page-body");
      if (!page) throw new Error("Missing RBAC screenshot section");
      page.scrollTop += section.getBoundingClientRect().top - page.getBoundingClientRect().top - 12;
      if (${width} === 390) {
        const tableViewport = section.querySelector(".overflow-x-auto");
        if (!tableViewport || tableViewport.scrollWidth <= tableViewport.clientWidth) {
          throw new Error("Missing narrow RBAC table scrollbar");
        }
        // Capture the Activity and MAA columns at the right edge of the table.
        tableViewport.scrollLeft = tableViewport.scrollWidth;
      }
      if ([page, document.documentElement].some(element => element.scrollWidth > element.clientWidth)) {
        throw new Error("RBAC result has page-level horizontal overflow");
      }
    })()`);
    await writeWindowScreenshot(window, join(outDir, file));
  }
  for (const [runId, width, height, zoom, waitFor, file] of [
    [rbacHardenerCaptureRunId, 1440, 900, 0.75, ["Before", "After", "Approval requests expire after 3 days.", "APPLY 2 RBAC CHANGES"], "hardener-desktop.png"],
    [rbacHardenerCaptureRunId, 390, 1950, 1, ["Before", "After", "Approval requests expire after 3 days.", "APPLY 2 RBAC CHANGES"], "hardener-narrow.png"],
    [rbacHardenerRefusalRunId, 1440, 900, 1, ["Roles approval could lock out Intune RBAC administration.", "two enabled human approvers"], "hardener-roles-refused.png"],
  ] as const) {
    window.setContentSize(width, height);
    window.webContents.setZoomFactor(zoom);
    await runScreenshotCaptureStep(window, {
      kind: "route", route: `/runs/${runId}`, reducedMotion: true, waitFor: [...waitFor],
    });
    await window.webContents.executeJavaScript(`(async () => {
      await document.fonts.ready;
      await new Promise(resolve => setTimeout(resolve, 200));
      if (${width} === 390 && !document.querySelector('button[aria-label="Expand sidebar"]')) {
        document.querySelector('button[aria-label="Collapse sidebar"]')?.click();
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      const expected = ${JSON.stringify(waitFor)};
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (expected.every(text => document.querySelector(".app-page-body")?.innerText.includes(text))) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const page = document.querySelector(".app-page-body");
      if (!page || expected.some(text => !page.innerText.includes(text))) {
        throw new Error("Hardener review content disappeared before capture");
      }
      page.scrollTop = 0;
      if ([page, document.documentElement].some(element => element.scrollWidth > element.clientWidth)) {
        throw new Error("Hardener review has page-level horizontal overflow");
      }
      if (Math.abs(innerWidth * ${zoom} - ${width}) > 1 || Math.abs(innerHeight * ${zoom} - ${height}) > 1) {
        throw new Error("Unexpected hardener screenshot viewport: " + innerWidth + "x" + innerHeight);
      }
    })()`);
    await writeWindowScreenshot(window, join(outDir, file));
  }
}

const deviceControlCapturePolicy: ManagedPolicyStatus = {
  files: [{ scope: "machine", path: "policy.json", found: true }],
  values: { windowsMcp: { portal: "write", desktop: "write", portals: ["intune"], hostedCaptures: "ask" } },
  sources: { windowsMcp: "machine" },
  locked: ["windowsMcp"],
  issues: [],
};

function syntheticDesktopConfirmationPng(outline = true): string {
  const width = 400;
  const height = 220;
  const bitmap = Buffer.alloc(width * height * 4);
  const fill = (left: number, top: number, right: number, bottom: number, color: number) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) bitmap.writeUInt32LE(color, (y * width + x) * 4);
    }
  };
  fill(0, 0, width, height, 0xfff4f4f4);
  fill(0, 0, width, 34, 0xff253043);
  fill(24, 58, 376, 86, 0xffd5dae0);
  fill(24, 100, 232, 124, 0xffd5dae0);
  if (outline) fill(260, 155, 376, 195, 0xffef6a24);
  fill(263, 158, 373, 192, 0xffe6ebf0);
  return nativeImage.createFromBitmap(bitmap, { width, height, scaleFactor: 1 }).toDataURL();
}

async function captureDeviceControlScreenshots(window: BrowserWindow, outDir: string): Promise<void> {
  const waiting = "Waiting for your decision in the confirmation window.";
  const waitForConfirmation = async (expected: string[], selector: string, button: string, preview = false) => {
    const confirmation = deviceControlConfirmation.captureWindow;
    if (!confirmation) throw new Error("The confirmation window did not open.");
    if (confirmation.webContents.isLoading()) {
      await new Promise<void>(resolve => confirmation.webContents.once("did-finish-load", () => resolve()));
    }
    await confirmation.webContents.executeJavaScript(`(async () => {
      const expected = ${JSON.stringify(expected)};
      const until = performance.now() + 5000;
      while (performance.now() < until) {
        const card = document.querySelector(${JSON.stringify(selector)});
        const button = [...(card?.querySelectorAll("button") ?? [])].find(item => item.textContent.trim() === ${JSON.stringify(button)});
        if (button && !button.disabled && expected.every(text => document.body.innerText.includes(text))) {
          if (window.openAdminOS || Object.keys(window.deviceControlConfirmation).sort().join() !== "decide,list,showNext") {
            throw new Error("The confirmation window has an unexpected IPC bridge.");
          }
          if (${preview}) await card.querySelector("img").decode();
          if (card.getBoundingClientRect().bottom > innerHeight) throw new Error("The confirmation card is clipped.");
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error("The confirmation window did not show: " + expected.join(", ") + ". Visible text: " + document.body.innerText);
    })()`);
    return confirmation;
  };
  const confirmationShot = async (slug: string, expected: string[], selector: string, button: string, preview = false) => {
    const confirmation = await waitForConfirmation(expected, selector, button, preview);
    await writeWindowScreenshot(confirmation, join(outDir, `${slug}.png`));
  };
  const shot = async (slug: string, route: string, waitFor: string[], selector: string) => {
    for (const [width, height] of [[1440, 900], [390, 900]] as const) {
      console.info(`[screenshot-capture] preparing ${slug} at ${width}px`);
      window.setContentSize(width, height);
      // Let the compositor settle after switching between the two widths.
      await new Promise(resolve => setTimeout(resolve, 120));
      const drawer = slug.startsWith("gateway-drawer-");
      await runScreenshotCaptureStep(window, { kind: "route", route, waitFor: drawer ? [] : waitFor, reducedMotion: true, selector: drawer ? "[data-gateway-review]" : selector });
      const sidebarAction = width === 390 ? "Collapse sidebar" : "Expand sidebar";
      await window.webContents.executeJavaScript(`document.querySelector('button[aria-label="${sidebarAction}"]')?.click()`);
      if (slug === "marketplace") {
        await window.webContents.executeJavaScript(`(async () => {
          const search = document.querySelector('input[placeholder="Search listings, publishers, scopes"]');
          if (!search) throw new Error("Missing Marketplace search field");
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "Portal control");
          search.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise(resolve => setTimeout(resolve, 100));
        })()`);
      }
      if (drawer) {
        await window.webContents.executeJavaScript(`document.querySelector("[data-gateway-review]").click()`);
        await window.webContents.executeJavaScript(`(async () => {
          const until = performance.now() + 3000;
          while (performance.now() < until) {
            const card = document.querySelector(${JSON.stringify(selector)});
            const dialog = card?.closest('[role="dialog"]');
            if (dialog && ${JSON.stringify(waitFor)}.every(text => dialog.innerText.includes(text))) {
              const preview = card.querySelector("img");
              if (preview) await preview.decode();
              return;
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error("The paired client request did not open.");
        })()`);
      }
      const block = slug === "marketplace" || slug === "settings-policy" ? "start" : "nearest";
      await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({
        block: ${JSON.stringify(block)},
        container: "nearest",
      })`);
      if (slug === "gateway-settings" && width === 390) {
        await window.webContents.executeJavaScript(`(async () => {
          const toggle = document.querySelector("[data-gateway-device-control]");
          if (!toggle) throw new Error("Missing paired client device control toggle.");
          const row = toggle.closest("li");
          let visibleSince;
          for (let attempt = 0; attempt < 30; attempt++) {
            const rect = row.getBoundingClientRect();
            if (rect.top >= 230 && rect.bottom <= innerHeight - 80) {
              visibleSince ??= performance.now();
              if (performance.now() - visibleSince >= 200) return;
            } else {
              visibleSince = undefined;
              row.scrollIntoView({ block: "center", behavior: "instant" });
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error("The paired client toggle is clipped.");
        })()`);
      }
      if (slug === "macos-details" && width === 390) {
        await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)})?.querySelector("section")?.scrollIntoView({
          block: "end",
          container: "nearest",
        })`);
      }
      if (waitFor.includes(waiting)) {
        await window.webContents.executeJavaScript(`(async () => {
          const card = document.querySelector(${JSON.stringify(selector)});
          if (!card || !card.innerText.includes(${JSON.stringify("Show confirmation window")})) {
            throw new Error("Missing the read-only confirmation card.");
          }
          if (card.querySelector("input") || [...card.querySelectorAll("button")].some(button =>
            /^(Allow|Deny|Confirm|Cancel|Send|Skip)$/.test(button.textContent.trim()))) {
            throw new Error("The read-only card still has decision controls.");
          }
          const preview = card.querySelector("img");
          if (preview) await preview.decode();
          card.scrollIntoView({ block: "nearest", behavior: "instant" });
        })()`);
      }
      await window.webContents.executeJavaScript(`document.activeElement?.blur()`);
      await writeWindowScreenshot(window, join(outDir, `${slug}-${width}.png`));
      if (drawer) await window.webContents.executeJavaScript(`document.querySelector('button[aria-label="Close drawer"]').click()`);
    }
  };

  await store.setChatInvestigationMode("always-agentic");
  await shot("marketplace", "/marketplace?kind=mcp", ["Windows MCP", "macOS MCP", "Runs on macOS"], '[data-mcp-server="windows"]');
  await shot("details", "/marketplace?kind=mcp&server=windows", ["Confirmation rules", "Available", "Desktop mode", "Write", "Approve each window capture"], '[role="dialog"][aria-label="Windows MCP details"]');
  await shot("install-review", "/marketplace?kind=mcp&server=windows&install=1", ["Install Windows MCP?", "each desktop action waits for my confirmation"], '[role="dialog"] input[type="checkbox"]');

  await store.installMcpServer("windows", true);
  const state = await store.getAppState();
  const organization = state.organizations?.find(({ id }) => id === state.activeOrganizationId);
  if (!organization) throw new Error("The device-control capture needs the demo organization.");
  const question = "How many devices are there in Intune?";
  await store.setChatInvestigationMode("always-deterministic");
  // Populate the synthetic cache before the question so the answer shows only the local count.
  await store.refreshGraphCache({ resources: ["managedDevices"] });
  const answer = await store.sendIntuneChatMessage({ content: question, refreshIfStale: false });
  if (answer.assistantMessage.status !== "completed" ||
      !answer.assistantMessage.content.includes("Counted from the Intune device cache")) {
    throw new Error("The device-control capture needs a code-computed device count.");
  }
  if (answer.assistantMessage.agentSuggestions?.length) {
    throw new Error("The device-control capture conversation has an unrelated agent suggestion.");
  }
  await store.setChatInvestigationMode("always-agentic");
  const conversationId = answer.conversation.id;
  const chatOrigin = (id: string) => ({ origin: { kind: "chat" as const, conversationId: id }, conversationId: id });
  const route = `/chat/${conversationId}`;
  // The host seeded this conversation outside Chat, so refresh the shell's conversation list.
  const loaded = new Promise<void>((resolve) => window.webContents.once("did-finish-load", () => resolve()));
  window.webContents.reload();
  await loaded;
  await shot("chat-intro", route, [question, "Portal tools in Chat", "Ctrl+Alt+Shift+X"], '[aria-label="Portal tools in Chat"]');
  await window.webContents.executeJavaScript(`[...document.querySelectorAll('[aria-label="Portal tools in Chat"] button')].find((button) => button.textContent.trim() === "Got it")?.click()`);

  const active = {
    id: randomUUID(), mcp: { id: "windows", name: "Windows MCP" }, surface: "portal",
    target: { kind: "portal", id: "intune", name: "Intune" }, portal: { id: "intune", name: "Intune" },
    mode: "write", organization: { id: organization.id, name: organization.name }, ...chatOrigin(conversationId),
    startedAt: new Date().toISOString(),
  } as const satisfies ActiveDeviceControlSession;
  const approval = deviceControlInteraction.approvals.request({
    sessionId: active.id, mcp: active.mcp, surface: active.surface, target: active.target,
    portal: active.portal, mode: active.mode, organization: active.organization,
    ...chatOrigin(conversationId), provider: { name: "Ollama", kind: "local" },
  }, active.id);
  try {
    await shot("chat-allow", route, ["Windows MCP wants to use Intune", "left", waiting], '[aria-label="Windows MCP wants to use Intune"]');
  } finally {
    deviceControlInteraction.approvals.cancel(active.id);
    await approval;
  }

  await shot("settings-policy", "/settings/providers#it-policy", ["Windows MCP portal", "Windows MCP desktop", "Windows MCP portals", "Windows MCP hosted captures", "Ask each time"], "#it-policy");

  const desktop = {
    ...active, id: randomUUID(), surface: "desktop", portal: undefined, organization: null,
    target: { kind: "app", name: "Sample Notes", image: "SampleNotes.exe" },
  } as const satisfies ActiveDeviceControlSession;
  let current: string = active.id;
  const setSession = (session: ActiveDeviceControlSession) => {
    current = session.id;
    deviceControlInteraction.setSession(session, async () => deviceControlInteraction.clearSession(session.id));
  };
  const indicatorShot = async (slug: string, expected = "Windows MCP is using Intune") => {
    window.setContentSize(1440, 900);
    const indicator = deviceControlIndicator.captureWindow;
    if (!indicator) throw new Error("The device control capture indicator did not open.");
    if (indicator.webContents.isLoading()) await new Promise<void>(resolve => indicator.webContents.once("did-finish-load", () => resolve()));
    await indicator.webContents.executeJavaScript(`(async () => {
      for (let attempt = 0; attempt < 30; attempt++) {
        if (document.querySelector("#activity")?.textContent === ${JSON.stringify(expected)}) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error("The capture indicator did not display the active session.");
    })()`);
    await writeWindowScreenshot(indicator, join(outDir, `${slug}.png`));
  };

  setSession(active);
  try {
    const click = deviceControlInteraction.clicks.request({
      session: active, ...chatOrigin(conversationId), portal: active.portal, url: "intune.microsoft.com/devices", role: "button", name: "Retire", verb: "portal_click",
    }, active.id);
    try {
      await shot("chat-confirm-click", route, ["Confirm: Retire", "Windows MCP is using Intune", waiting], '[aria-label="Confirm: Retire"]');
      await indicatorShot("indicator");
    } finally {
      deviceControlInteraction.clicks.cancel(active.id);
      await click;
    }

    deviceControlInteraction.clearSession(active.id);
    const allow = deviceControlInteraction.approvals.request({
      sessionId: desktop.id, mcp: desktop.mcp, surface: "desktop", target: desktop.target, mode: desktop.mode,
      organization: null, ...chatOrigin(conversationId), provider: { name: "Ollama", kind: "local" },
    }, desktop.id);
    try {
      const selector = "[data-device-control-desktop-allow]";
      const expected = ["Windows MCP wants to use Sample Notes", "This device"];
      await confirmationShot("confirm-window-allow", expected, selector, "Allow");
      deviceControlConfirmation.close();
      await shot("chat-desktop-allow", route, [...expected, waiting], selector);
      await shot("chat-waiting", route, [...expected, waiting], selector);
      await window.webContents.executeJavaScript(`(async () => {
        if (Object.keys(window.openAdminOS).some(key => key.startsWith("decideDeviceControl"))) {
          throw new Error("The main preload exposes device control decisions.");
        }
        const card = document.querySelector(${JSON.stringify(selector)});
        [...card.querySelectorAll("button")].find(button => button.textContent.trim() === "Show confirmation window").click();
      })()`);
      const until = Date.now() + 3000;
      while (!deviceControlConfirmation.captureWindow && Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!deviceControlConfirmation.captureWindow) throw new Error("Chat did not reopen the confirmation window.");
      const reopened = await waitForConfirmation(expected, selector, "Allow");
      const allowButton = `[...document.querySelector(${JSON.stringify(selector)}).querySelectorAll("button")]
        .find(button => button.textContent.trim() === "Allow")`;
      await reopened.webContents.executeJavaScript(`${allowButton}.focus()`);
      for (const type of ["keyDown", "keyUp"] as const) reopened.webContents.sendInputEvent({ type, keyCode: "Enter" });
      await new Promise(resolve => setTimeout(resolve, 100));
      const requestId = deviceControlInteraction.approvals.list()[0]?.id;
      if (!requestId) throw new Error("Enter decided the Allow request.");
      void reopened.webContents.executeJavaScript(`${allowButton}.click()`).catch((error: unknown) => {
        if (!reopened.isDestroyed()) console.error("[screenshot-capture] Allow click failed", error);
      });
      const outcome = await Promise.race([allow, new Promise(resolve => setTimeout(resolve, 3000))]);
      if (outcome !== "accept") throw new Error("The confirmation window did not accept the fixture request.");
      const audit = await store.exportAuditLog({ format: "json" });
      const { events } = JSON.parse(audit.content) as { events: Array<{ type: string; details: Record<string, unknown> }> };
      if (!events.some(({ type, details }) => type === "device-control.decision" && details.requestId === requestId &&
          details.outcome === "accepted" && details.decisionSource === "confirmation-window")) {
        throw new Error("The audit log did not record the confirmation window as the source.");
      }
    } finally {
      deviceControlInteraction.approvals.cancel(desktop.id);
      await allow;
    }

    const screenshot = syntheticDesktopConfirmationPng();
    const confirmShot = async (
      slug: string, session: Extract<ActiveDeviceControlSession, { surface: "desktop"; conversationId: string }> & { target: DeviceControlApp },
      fields: Pick<DeviceControlActionConfirmation, "name" | "fileName" | "fileType" | "requiresTypedPhrase" | "typedPhrase" | "noCaptureReason">,
    ) => {
      setSession(session);
      const confirmation = deviceControlInteraction.actions.request({
        sessionId: session.id, ...chatOrigin(session.conversationId), surface: "desktop", mcp: session.mcp, target: session.target,
        verb: "desktop_invoke", role: fields.fileName ? "list-item" : "button",
        ...(fields.noCaptureReason ? {} : { screenshot, screenshotFocus: { x: 318 / 400, y: 175 / 220 } }),
        ...fields,
      }, session.id);
      try {
        const expected = [`Confirm: ${fields.name}`, `${session.mcp.name} is controlling ${session.target.name} · Read and write`];
        if (fields.noCaptureReason) expected.push("No capture: Screen Recording is off.");
        const selector = "[data-device-control-desktop-action]";
        if (slug === "chat-desktop-typed-phrase") {
          await confirmationShot("confirm-window-typed-phrase", [`Type ${fields.typedPhrase} to confirm.`], selector, "Cancel", true);
        }
        if (fields.noCaptureReason) {
          await confirmationShot("confirm-window-no-capture", ["macOS MCP · Desktop action", "No capture: Screen Recording is off."], selector, "Confirm");
        }
        await shot(slug, `/chat/${session.conversationId}`, [...expected, waiting], selector);
      } finally {
        deviceControlInteraction.actions.cancel(session.id);
        await confirmation;
      }
    };
    await confirmShot("chat-desktop-confirm", desktop, { name: "Save note", requiresTypedPhrase: false });
    await indicatorShot("desktop-indicator", "Windows MCP is controlling Sample Notes · Read and write");
    await confirmShot("chat-desktop-typed-phrase", {
      ...desktop, id: randomUUID(), target: { kind: "app", name: "File Explorer", image: "explorer.exe" },
    }, { name: "setup.msi", fileName: "setup.msi", fileType: "Windows Installer Package", requiresTypedPhrase: true, typedPhrase: "OPEN SETUP.MSI" });
    await store.setActiveProviderAndModel("anthropic", captureConsentModel);
    const hostedLoaded = new Promise<void>(resolve => window.webContents.once("did-finish-load", () => resolve()));
    window.webContents.reload();
    await hostedLoaded;
    setSession({ ...desktop, mode: "read" });
    const consent = deviceControlInteraction.captures.request({
      sessionId: desktop.id, ...chatOrigin(conversationId), surface: "desktop", target: desktop.target, screenshot: syntheticDesktopConfirmationPng(false),
      provider: { name: "Claude Code", kind: "hosted", destination: "Claude Code · location set by your account" },
    }, desktop.id);
    try {
      const selector = "[data-device-control-capture-consent]";
      await confirmationShot("confirm-window-capture", ["Send this capture to Claude Code?", "Not applied to images"], selector, "Send", true);
      await shot("chat-capture-consent", route, ["Send this capture to Claude Code?", "Not applied to images", captureConsentModel, waiting], selector);
    } finally {
      deviceControlInteraction.captures.cancel(desktop.id);
      await consent;
    }

    deviceControlInteraction.clearSession(current);
    store.setDeviceControlCapturePlatform("darwin");
    await store.setActiveProviderAndModel("ollama", smokeModelName);
    if (!state.activeTenantId) throw new Error("The macOS capture needs the demo organization.");
    const openNotes = store.seedDeviceControlCaptureConversation("Open Sample Notes on this Mac.", state.activeTenantId);
    const openInstaller = store.seedDeviceControlCaptureConversation("Open Setup.pkg in Finder.", state.activeTenantId);
    const saveNote = store.seedDeviceControlCaptureConversation("Save the current note in Sample Notes.", state.activeTenantId);
    const macRoute = `/chat/${openNotes}`;
    const windowsCaptureWindow = window;
    window = await createWindow({ show: false, waitForLoad: true, captureMacDesktop: true });
    window.show();
    window.focus();
    windowsCaptureWindow.destroy();
    await shot("macos-details", "/marketplace?kind=mcp&server=macos", ["macOS MCP", "Confirmation rules", "Available", "Desktop mode", "Write", "Approve each window capture"], '[role="dialog"][aria-label="macOS MCP details"]');
    await store.installMcpServer("macos", true);
    const mac = {
      ...desktop, id: randomUUID(), ...chatOrigin(openNotes), mcp: { id: "macos", name: "macOS MCP" },
      target: { kind: "app", name: "Sample Notes", image: "com.example.SampleNotes" },
    } as const satisfies ActiveDeviceControlSession;
    deviceControlInteraction.noticePermissions(chatOrigin(openNotes).origin, { accessibility: "denied", screenRecording: "denied" }, "accessibility");
    try {
      await shot("macos-chat-permissions", macRoute, ["macOS MCP needs permission to control this Mac", "Open Accessibility settings", "Open Screen Recording settings", "Check again"], "[data-device-control-permissions]");
    } finally {
      deviceControlInteraction.clearPermissionNotice(chatOrigin(openNotes).origin);
    }
    const macAllow = deviceControlInteraction.approvals.request({
      sessionId: mac.id, mcp: mac.mcp, surface: "desktop", target: mac.target, mode: mac.mode,
      organization: null, ...chatOrigin(openNotes), provider: { name: "Ollama", kind: "local" },
    }, mac.id);
    try {
      await shot("macos-chat-desktop-allow", macRoute, ["macOS MCP wants to use Sample Notes", "com.example.SampleNotes", waiting], "[data-device-control-desktop-allow]");
    } finally {
      deviceControlInteraction.approvals.cancel(mac.id);
      await macAllow;
    }
    await confirmShot("macos-chat-typed-phrase", {
      ...mac, id: randomUUID(), ...chatOrigin(openInstaller), target: { kind: "app", name: "Finder", image: "com.apple.finder" },
    }, { name: "Setup.pkg", fileName: "Setup.pkg", fileType: "Installer package", requiresTypedPhrase: true, typedPhrase: "OPEN SETUP.PKG" });
    await confirmShot("macos-chat-confirm-no-capture", { ...mac, ...chatOrigin(saveNote) }, {
      name: "Save note", requiresTypedPhrase: false, noCaptureReason: "screen-recording-denied",
    });
    await indicatorShot("macos-desktop-indicator", "macOS MCP is controlling Sample Notes · Read and write");

    deviceControlInteraction.clearSession(current);
    await store.enableGateway({ boundTenantId: state.activeTenantId, port: 0 });
    try {
      const { client } = await store.pairGatewayClient({ name: "Sample Client" });
      await shot("gateway-settings", "/settings/gateway", ["Sample Client", "Device control: Off"], "[data-gateway-device-control]");
      await store.setGatewayClientDeviceControl(client.id, true);
      const origin = { kind: "gateway", clientId: client.id, clientName: client.name } as const;
      const provider = { name: client.name, kind: "hosted", destination: "Sample Client (paired client)" } as const;
      const sessionId = randomUUID();
      const request = deviceControlInteraction.approvals.request({
        origin, sessionId, mcp: desktop.mcp, surface: "desktop", target: desktop.target,
        mode: "write", organization: null, provider,
      }, sessionId);
      try {
        const selector = "[data-device-control-desktop-allow]";
        const expected = ["Requests from paired clients", "From Sample Client via gateway", "Windows MCP wants to use Sample Notes", waiting];
        const extra = ["Sample Editor", "Sample Calendar"].map(name => {
          const id = randomUUID();
          return { id, pending: deviceControlInteraction.approvals.request({
            origin, sessionId: id, mcp: desktop.mcp, surface: "desktop", target: { ...desktop.target, name },
            mode: "write", organization: null, provider,
          }, id) };
        });
        try {
          await confirmationShot("confirm-window-queue", ["1 of 3", "Windows MCP wants to use Sample Notes"], selector, "Allow");
        } finally {
          for (const { id } of extra) deviceControlInteraction.approvals.cancel(id);
          await Promise.all(extra.map(({ pending }) => pending));
        }
        await shot("gateway-drawer-allow", route, expected, selector);
        await shot("gateway-drawer-waiting", route, expected, selector);
      } finally {
        deviceControlInteraction.approvals.cancel(sessionId);
        await request;
      }

      const capture = deviceControlInteraction.captures.request({
        origin, sessionId, mcp: desktop.mcp, surface: "desktop", target: desktop.target,
        screenshot: syntheticDesktopConfirmationPng(false), provider,
      }, sessionId);
      try {
        await shot("gateway-drawer-capture", route, ["Requests from paired clients", "Send this capture to Sample Client?", provider.destination, waiting], "[data-device-control-capture-consent]");
      } finally {
        deviceControlInteraction.captures.cancel(sessionId);
        await capture;
      }
    } finally {
      await store.disableGateway();
    }
  } finally {
    deviceControlInteraction.clearSession(current);
  }
}

async function captureModelFitScreenshots(window: BrowserWindow): Promise<void> {
  const question = "Which managed devices are not compliant?";
  const composer = 'textarea[role="combobox"]';
  window.setContentSize(1440, 900);
  await store.setChatInvestigationMode("always-agentic");
  await store.refreshGraphCache({ resources: ["managedDevices"] });
  await runScreenshotCaptureStep(window, {
    kind: "route", route: "/chat", waitFor: ["Contoso"], selector: composer, reducedMotion: true,
  });
  await window.webContents.executeJavaScript(`(() => {
    const input = document.querySelector(${JSON.stringify(composer)});
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, ${JSON.stringify(question)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const route = await window.webContents.executeJavaScript(`(async () => {
    const send = document.querySelector('button[aria-label="Send"]');
    if (!send || send.disabled) throw new Error("Chat could not send the fixture question.");
    send.click();
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (location.hash.startsWith("#/chat/")) return location.hash.slice(1);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("Chat did not open the fixture conversation.");
  })()`);
  const baseline = process.env.OPENADMINOS_MODEL_FIT_CAPTURE_BASELINE === "1";
  const answer = "Counted from the Intune device cache";
  await runScreenshotCaptureStep(window, {
    kind: "route", route, waitFor: [answer, ...(baseline ? [] : ["Ask this again with"])], reducedMotion: true,
  });
  const state = await window.webContents.executeJavaScript('[innerWidth, innerHeight, Boolean(document.querySelector("[data-model-fit]"))]');
  if (state[0] !== 1440 || state[1] !== 900 || state[2] === baseline) {
    throw new Error(`Model fit capture has an unexpected size or offer state: ${JSON.stringify(state)}.`);
  }
  const scrollToAnswer = () => window.webContents.executeJavaScript(`(() => {
    const transcript = document.querySelector('[role="log"][aria-label="Conversation"]');
    transcript.scrollTo({ top: transcript.scrollHeight, behavior: "instant" });
  })()`);
  await scrollToAnswer();
  await captureScreenshotPng(window, baseline ? "app/chat-cached-fallback.png" : "app/chat-model-fit-offer.png");
  if (baseline) return;

  await window.webContents.executeJavaScript(`(async () => {
    const hosted = [...document.querySelectorAll("[data-model-fit] button")]
      .find(button => button.textContent.includes("Run with Claude Code"));
    if (!hosted) throw new Error("Chat did not offer the hosted fixture.");
    hosted.click();
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const dialog = document.querySelector('[role="dialog"]');
      if (dialog?.textContent.includes("Asked for every request. Nothing is remembered.")) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error("Chat did not open the per-request confirmation.");
  })()`);
  await scrollToAnswer();
  await captureScreenshotPng(window, "app/chat-model-fit-confirmation.png");
}

async function runScreenshotCapture(): Promise<void> {
  if (!isScreenshotCaptureLaunch) return;
  if (!screenshotCaptureOutDir) {
    throw new Error("OPENADMINOS_SCREENSHOT_OUT_DIR is required.");
  }
  const window = mainWindow;
  if (!window || window.isDestroyed()) {
    throw new Error("Screenshot capture window was not available.");
  }

  window.show();
  window.focus();
  if (machinesCapture) {
    window.setContentSize(1440, 900);
    window.webContents.setZoomFactor(1);
    await window.webContents.executeJavaScript(`localStorage.setItem("openadminos:appearance:v1", "dark");
      window.dispatchEvent(new StorageEvent("storage", { key: "openadminos:appearance:v1" }));`);
  }
  if (machinesCapture === "before") {
    await runScreenshotCaptureStep(window, { kind: "route", route: "/settings/providers", waitFor: ["Refresh providers"], reducedMotion: true });
    await window.webContents.executeJavaScript(`if (innerWidth !== 1440 || innerHeight !== 900) {
      throw new Error("Unexpected Machines baseline viewport.");
    } document.activeElement?.blur();`);
    await writeWindowScreenshot(window, join(screenshotCaptureOutDir, "01-before.png"));
    app.exit(0);
    return;
  }
  if (machinesFixture) {
    await runScreenshotCaptureStep(window, {
      kind: "route", route: "/settings/local-models", waitFor: ["No paired machines"], reducedMotion: true,
    });
    const shot = async (slug: string, text: string, click?: string, pool = false) => {
      await window.webContents.executeJavaScript(`(async () => {
        const section = document.querySelector("#settings-section-local-models");
        const until = performance.now() + 10000;
        const wait = async (predicate) => {
          while (performance.now() < until) {
            const value = predicate();
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error("Machine fixture did not reach " + ${JSON.stringify(slug)});
        };
        const click = ${JSON.stringify(click ?? null)};
        if (click) (await wait(() => [...section.querySelectorAll("button:not(:disabled)")].find(button =>
          button.matches(click) || button.textContent.trim() === click))).click();
        await wait(() => section.innerText.includes(${JSON.stringify(text)}));
        if (${JSON.stringify(slug)} === "03-sharing") await (await wait(() => section.querySelector('img[alt="Pairing token QR code"]'))).decode();
        const panel = [...section.querySelectorAll("h4")].find(node => node.textContent.startsWith("Run a model"));
        if (${pool} && panel) {
          const scroll = section.closest(".app-page-body");
          scroll.scrollBy(0, Math.max(0, panel.parentElement.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom + 20));
        } else {
          section.scrollIntoView({ block: "start" });
        }
        document.activeElement?.blur();
        if (innerWidth !== 1440 || innerHeight !== 900) throw new Error("Unexpected Machines capture viewport.");
      })()`);
      await writeWindowScreenshot(window, join(screenshotCaptureOutDir, `${slug}.png`));
    };
    await shot("02-empty", "No paired machines");
    await shot("03-sharing", "Create new token", '[role="switch"]');
    machinesFixture.showWorkers();
    await window.webContents.executeJavaScript(`(async () => {
      const section = document.querySelector("#settings-section-local-models");
      const until = performance.now() + 10000;
      while (performance.now() < until) {
        const choices = [...section.querySelectorAll('input[type="checkbox"]')];
        if (choices.length === 2) {
          for (const choice of choices) choice.click();
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error("The paired fixture did not show two workers.");
    })()`);
    await shot("04-capacity", "74 GB usable across 3 machines");
    await window.webContents.executeJavaScript(`[...document.querySelector("#settings-section-local-models").querySelectorAll("button")]
      .find(button => button.textContent.trim() === "Choose GGUF file").click()`);
    await shot("05-pool-running", "This machine, studio-pc, mac-mini", "Start", true);
    machinesFixture.dropWorker();
    await shot("06-worker-dropped", "studio-pc stopped responding", undefined, true);

    const pool = machinesFixture.startMachinePool();
    await store.setActiveProviderAndModel("machines", `pool/${pool.model}`);
    window.webContents.send("openadminos:app-state-changed", { reason: "machines-capture-provider-changed" });
    const trustLabel = machineTrustLabel({ remoteMachines: pool.machineNames, machinePoolSelected: true });
    await runScreenshotCaptureStep(window, {
      kind: "route", route: "/chat", waitFor: [trustLabel], reducedMotion: true,
    });
    await window.webContents.executeJavaScript(`(() => {
      const strip = document.querySelector("header [role='status'] span.truncate");
      if (innerWidth !== 1440 || innerHeight !== 900 || !strip?.textContent.includes(${JSON.stringify(trustLabel)}) ||
          strip.scrollWidth > strip.clientWidth) {
        throw new Error("The paired-machine trust strip did not fit in the Machines capture.");
      }
      document.activeElement?.blur();
    })()`);
    await writeWindowScreenshot(window, join(screenshotCaptureOutDir, "07-trust-strip.png"));
    app.exit(0);
    return;
  }
  if (isDeviceControlCapture) {
    await captureDeviceControlScreenshots(window, screenshotCaptureOutDir);
    app.exit(0);
    return;
  }
  if (isRbacCapture) {
    const capture = isHardenerUndoCapture ? captureHardenerUndoScreenshots
      : isHardenerSettingsCapture ? captureHardenerSettingsScreenshots : captureRbacScreenshots;
    await capture(window, screenshotCaptureOutDir);
    app.exit(0);
    return;
  }
  if (isModelFitCapture) {
    await withOfficeSmokeOllama(smokeModelName, () => captureModelFitScreenshots(window));
    app.exit(0);
    return;
  }
  if (isRedactionCapture) {
    const state = await store.getAppState();
    if (!state.activeTenantId) throw new Error("The redaction capture needs a Contoso tenant.");
    await store.setChatInvestigationMode("always-deterministic");
    const result = await store.sendIntuneChatMessage({
      content: "Explain what can be inferred from this account name alone: adele.vance@contoso.com",
      refreshIfStale: false,
      hostedProviderConsent: {
        tenantId: state.activeTenantId, providerId: "anthropic", model: redactionCaptureModel,
        acknowledgedAt: new Date().toISOString(),
      },
    });
    if (result.assistantMessage.status !== "completed") {
      throw new Error(result.assistantMessage.error ?? "The fixture model did not return an answer.");
    }
    const route = `/chat/${result.conversation.id}`;
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      let viewport: readonly number[] = [];
      for (let attempt = 0; attempt < 20; attempt++) {
        window.setContentSize(width, height);
        await new Promise(resolve => setTimeout(resolve, 50));
        window.webContents.invalidate();
        await window.webContents.capturePage();
        viewport = await window.webContents.executeJavaScript("[innerWidth, innerHeight]");
        if (viewport[0] === width && viewport[1] === height) break;
      }
      if (viewport[0] !== width || viewport[1] !== height) {
        throw new Error(`Redaction capture size mismatch: requested ${width}x${height}, received ${viewport.join("x")}.`);
      }
      if (width === 390) {
        await window.webContents.executeJavaScript(`document.querySelector('button[aria-label="Collapse sidebar"]')?.click()`);
      }
      await runScreenshotCaptureStep(window, {
        kind: "route", route, waitFor: ["The supplied account is adele.vance@contoso.com"], reducedMotion: true,
      });
      const opened = await window.webContents.executeJavaScript(`(async () => {
        await new Promise(resolve => setTimeout(resolve, 350));
        const disclosure = [...document.querySelectorAll("details")].find(
          panel => panel.querySelector("summary")?.textContent?.includes("View what was sent")
        );
        if (!disclosure) return false;
        disclosure.open = true;
        const transcript = disclosure.closest('[role="log"]');
        if (${width} === 390 && transcript) {
          await new Promise(resolve => setTimeout(resolve, 100));
          const top = disclosure.getBoundingClientRect().top - transcript.getBoundingClientRect().top;
          transcript.scrollTo({ top: transcript.scrollTop + top - 118, behavior: "instant" });
          const key = disclosure.querySelector("table");
          if (!key || key.getBoundingClientRect().bottom > transcript.getBoundingClientRect().bottom) {
            throw new Error("The pseudonym key is outside the narrow Chat viewport.");
          }
        }
        if ([disclosure, transcript].some(element => element && element.scrollWidth > element.clientWidth + 1)) {
          throw new Error("The Chat transcript overflows horizontally.");
        }
        return true;
      })()`);
      if (!opened) throw new Error("The redaction inspector was not available.");
      await captureScreenshotPng(window, `app/chat-${width}x${height}.png`);
      await runScreenshotCaptureStep(window, {
        kind: "route", route: "/settings/privacy", waitFor: ["Redact for this organization"], reducedMotion: true,
      });
      await window.webContents.executeJavaScript(`(async () => {
        await new Promise(resolve => setTimeout(resolve, 350));
        const heading = document.getElementById("redaction-heading");
        const pane = heading?.closest(".app-page-body");
        if (!heading || !pane) throw new Error("The Redaction section was not available.");
        pane.scrollTop += heading.getBoundingClientRect().top - pane.getBoundingClientRect().top - 20;
      })()`);
      await captureScreenshotPng(window, `app/settings-${width}x${height}.png`);
    }
    app.exit(0);
    return;
  }
  if (isFirstRunCapture) {
    await captureFirstRunShots(window, screenshotCaptureOutDir);
    app.exit(0);
    return;
  }
  if (isOfficeSmokeLaunch) {
    // The launcher owns the model-list server and keeps its port reserved for the whole run.
    if (!process.env.OPENAGENTS_OLLAMA_URL) throw new Error("Launch the Office fixture with npm run smoke:office.");
    await runOfficeSmoke(window, screenshotCaptureOutDir);
    await runOfficeRehearsal(window, screenshotCaptureOutDir, async () => {
      officeRehearsalRevision = 1;
      await store.tickOffice();
    });
    app.exit(0);
    return;
  }

  if (isLandingCapture) {
    await captureLandingShots(window, screenshotCaptureOutDir, (step) =>
      runScreenshotCaptureStep(window, { kind: "route", ...step, reducedMotion: true }),
    );
    app.exit(0);
    return;
  }

  const entries = loadScreenshotRegistryEntries();
  const appShots: Array<{
    route: string;
    name: string;
    file: string;
    waitFor: string[];
    prepare?: "chat-empty" | "chat-transcript" | "write-confirmation";
    heading?: string;
    selector?: string;
  }> = [
    {
      route: "/agents",
      name: "agents-home",
      file: "app/agents-home.png",
      waitFor: ["Library"],
      heading: "Agents",
    },
    {
      route: "/marketplace",
      name: "hub-grid",
      // Historical smoke filename for Marketplace.
      file: "app/hub-grid.png",
      waitFor: ["MCP tools", "agents"],
      heading: "Marketplace",
    },
    {
      route: "/agents/find-inactive-devices",
      name: "agent-drawer",
      file: "app/agent-drawer.png",
      waitFor: ["Find inactive devices", "About"],
      selector: '[role="dialog"]',
    },
    {
      route: "/chat",
      name: "chat-empty",
      file: "app/chat-empty.png",
      waitFor: ["Ollama"],
      prepare: "chat-empty",
      selector: '[id^="intune-chat-composer"]',
    },
    {
      route: "/chat",
      name: "chat-transcript",
      file: "app/chat-transcript.png",
      waitFor: ["Ollama"],
      prepare: "chat-transcript",
      selector: '[id^="intune-chat-composer"]',
    },
    {
      route: "/changes",
      name: "changes",
      file: "app/changes.png",
      waitFor: ["Changes"],
      heading: "Changes",
    },
    {
      route: "/runs",
      name: "runs",
      file: "app/runs.png",
      waitFor: ["Runs", "History"],
      heading: "Runs",
    },
    {
      route: "/runs/screenshot-write-run",
      name: "write-confirmation",
      file: "app/write-confirmation.png",
      waitFor: [
        "Write operation paused for confirmation",
        "RETIRE 2 DEVICES",
        "Microsoft Graph changes may not be reversible",
      ],
      prepare: "write-confirmation",
    },
    {
      route: "/settings/providers",
      name: "settings",
      // Historical smoke filename for Settings, Providers.
      file: "app/settings.png",
      waitFor: ["Settings", "Providers"],
      heading: "Settings",
    },
    {
      route: "/connections",
      name: "settings-connectors",
      file: "app/settings-connectors.png",
      waitFor: ["connections", "Results go to"],
      heading: "connections",
    },
  ];

  if (process.env.OPENADMINOS_BRAND_CAPTURE === "1") {
    const extraShots = [
      { route: "/settings/data", name: "cache", waitFor: ["Data", "Tenant cache"] },
      { route: "/office", name: "agent-team", waitFor: ["Agent Team", "Review inbox"] },
      { route: "/changes?scope=all", name: "fleet", waitFor: ["Changes"] },
      { route: "/chat?panel=workspaces", name: "workspaces", waitFor: ["Workspaces"] },
      { route: "/connections", name: "connectors", waitFor: ["Results go to"] },
      { route: "/runs", name: "runs", waitFor: ["Runs"] },
      { route: "/agents?filter=scheduled", name: "schedules", waitFor: ["Library"] },
      { route: "/settings/appearance", name: "appearance", waitFor: ["Midnight"] },
    ];
    window.setContentSize(SCREENSHOT_CAPTURE_WIDTH, SCREENSHOT_CAPTURE_HEIGHT);
    for (const theme of ["light", "dark", "midnight"] as const) {
      await window.webContents.executeJavaScript(`window.openAdminOS.setAppearance(${JSON.stringify(theme)})`);
      await window.webContents.executeJavaScript(`localStorage.setItem("openadminos:appearance:v1", ${JSON.stringify(theme)}); window.dispatchEvent(new StorageEvent("storage", {key:"openadminos:appearance:v1"}));`);
      for (const shot of [...appShots, ...extraShots]) {
        await runScreenshotCaptureStep(window, { kind: "route", ...shot, reducedMotion: true });
        await captureScreenshotPng(window, `app/brand-${theme}-${shot.name}.png`);
      }
    }
    console.log("[screenshot-capture] passed all three brand themes and route families");
    app.exit(0);
    return;
  }

  let count = 0;
  const chatEmptyShot = appShots.find((shot) => shot.name === "chat-empty");
  if (!chatEmptyShot) {
    throw new Error("Screenshot matrix is missing the Chat empty-state fixture.");
  }
  const remainingShots = appShots.filter((shot) => shot !== chatEmptyShot);
  let transcriptRoute: string | undefined;

  const captureAppShot = async (
    shot: (typeof appShots)[number],
    width: (typeof SCREENSHOT_CAPTURE_WIDTHS)[number],
    reducedMotion: boolean,
  ) => {
    const height = width === 900 ? 800 : width === 1100 ? 850 : SCREENSHOT_CAPTURE_HEIGHT;
    let actualWidth = window.getContentSize()[0];
    for (let attempt = 0; attempt < 20 && actualWidth !== width; attempt += 1) {
      window.setContentSize(width, height);
      await new Promise((resolve) => setTimeout(resolve, 50));
      actualWidth = window.getContentSize()[0];
    }
    if (actualWidth !== width) {
      throw new Error(`Screenshot width mismatch: requested ${width}px, received ${actualWidth}px.`);
    }
    const route = shot.prepare === "chat-transcript" ? transcriptRoute ?? shot.route : shot.route;
    const finalHash = await runScreenshotCaptureStep(window, {
      kind: "route",
      ...shot,
      route,
      reducedMotion,
    });
    if (shot.prepare === "chat-transcript" && finalHash.startsWith("#/chat/")) {
      transcriptRoute = finalHash.slice(1);
    }
    const mode = reducedMotion ? "reduced-motion" : "default";
    await captureScreenshotPng(
      window,
      `app/width-${width}/${mode}/${shot.name}.png`,
    );
    if (width === SCREENSHOT_CAPTURE_WIDTH && !reducedMotion) {
      await captureScreenshotPng(window, shot.file);
    }
    count += 1;
  };

  // Record every empty-state width before transcript capture creates local history.
  for (const width of SCREENSHOT_CAPTURE_WIDTHS) {
    const height = width === 900 ? 800 : width === 1100 ? 850 : SCREENSHOT_CAPTURE_HEIGHT;
    window.setContentSize(width, height);
    for (const reducedMotion of [false, true]) {
      await captureAppShot(chatEmptyShot, width, reducedMotion);
    }
  }

  for (const width of SCREENSHOT_CAPTURE_WIDTHS) {
    const height = width === 900 ? 800 : width === 1100 ? 850 : SCREENSHOT_CAPTURE_HEIGHT;
    window.setContentSize(width, height);
    for (const reducedMotion of [false, true]) {
      for (const shot of remainingShots) {
        await captureAppShot(shot, width, reducedMotion);
      }
    }
  }

  window.setContentSize(SCREENSHOT_CAPTURE_WIDTH, SCREENSHOT_CAPTURE_HEIGHT);

  if (process.env.OPENADMINOS_SCREENSHOT_HUB_DETAILS === "1") {
    for (const entry of entries) {
      try {
        await runScreenshotCaptureStep(window, {
          kind: "hub-detail",
          route: "/marketplace?kind=agents",
          slug: entry.slug,
          name: entry.name,
          expectedCount: entries.length,
        });
        await captureScreenshotPng(window, `hub/${entry.slug}.png`);
        count += 1;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`Hub detail failed for ${entry.slug}: ${detail}`);
      }
    }
  }

  console.log(`[screenshot-capture] passed ${count}`);
  app.exit(0);
}

async function runScreenshotCaptureStep(
  window: BrowserWindow,
  step: ScreenshotCaptureStep,
): Promise<string> {
  const result: { hash: string } | { error: string } = await window.webContents.executeJavaScript(
    `(${screenshotCaptureStepScript.toString()})(${JSON.stringify(step)}, ${isLandingCapture}).then(
      (hash) => ({ hash }),
      (error) => ({ error: String(error) }),
    )`,
    true,
  );
  if ("error" in result) throw new Error(result.error);
  return result.hash;
}

async function captureScreenshotPng(
  window: BrowserWindow,
  relativePath: string,
): Promise<void> {
  if (!screenshotCaptureOutDir) {
    throw new Error("OPENADMINOS_SCREENSHOT_OUT_DIR is required.");
  }
  if (
    !/^(?:app\/(?:width-(?:900|1100|1600)\/(?:default|reduced-motion)\/)?|hub\/)[a-z0-9-]+\.png$/.test(
      relativePath,
    )
  ) {
    throw new Error(`Invalid screenshot output path: ${relativePath}`);
  }
  const outputPath = join(screenshotCaptureOutDir, relativePath);
  await writeWindowScreenshot(window, outputPath);
}

async function writeWindowScreenshot(window: BrowserWindow, outputPath: string): Promise<void> {
  mkdirSync(dirname(outputPath), { recursive: true });
  // Chromium can return the previous compositor frame immediately after a
  // client-side route change under Xvfb. Force and discard one frame so the
  // persisted artifact always reflects the route whose DOM was verified.
  window.webContents.invalidate();
  await window.webContents.capturePage();
  await new Promise((resolve) => setTimeout(resolve, 100));
  window.webContents.invalidate();
  const image = await window.webContents.capturePage();
  await writeFile(outputPath, image.toPNG());
  console.log(`[screenshot-capture] wrote ${outputPath}`);
}

type ScreenshotCaptureStep =
  | {
      kind: "route";
      route: string;
      waitFor: string[];
      prepare?: "chat-empty" | "chat-transcript" | "write-confirmation";
      reducedMotion?: boolean;
      heading?: string;
      selector?: string;
    }
  | {
      kind: "hub-detail";
      route: string;
      slug: string;
      name: string;
      expectedCount: number;
    };

async function screenshotCaptureStepScript(
  step: ScreenshotCaptureStep,
  landing: boolean,
): Promise<string> {
  const waitFor = async (
    predicate: () => boolean,
    label: string,
    timeoutMs = 12000,
  ) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(
      `Timed out waiting for ${label}. Current page text: ${(document.body.textContent ?? "").slice(0, 1800)}`,
    );
  };
  const delay = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const bodyText = () => document.body.textContent ?? "";
  const closeModal = async () => {
    const close = document.querySelector<HTMLButtonElement>(
      '.fixed button[aria-label="Close"]',
    );
    if (!close) return;
    close.click();
    await waitFor(() => !close.isConnected, "modal close", 4000);
  };
  const resetScroll = () => {
    window.scrollTo(0, 0);
    for (const element of Array.from(document.querySelectorAll<HTMLElement>("*"))) {
      if (element.scrollTop > 0) element.scrollTop = 0;
    }
  };
  const navigateHash = async (route: string) => {
    const expected = `#${route}`;
    if (location.hash !== expected) {
      location.hash = route;
    }
    await waitFor(() => location.hash === expected, `${route} hash`);
    await delay(150);
  };
  const textIncludesAll = (needles: string[]) =>
    needles.every((needle) => bodyText().includes(needle));
  const findButton = (label: string): HTMLButtonElement | undefined =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) =>
        button.textContent?.trim() === label ||
        button.getAttribute("aria-label") === label,
    );
  const findNewChatButton = () =>
    findButton("New chat") ?? findButton("New") ?? findButton("New conversation");
  const setTextarea = (value: string) => {
    const textarea = document.querySelector("textarea");
    if (!(textarea instanceof HTMLTextAreaElement)) {
      throw new Error("Chat textarea was not found for screenshot capture.");
    }
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setter?.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    return textarea;
  };

  document.documentElement.toggleAttribute(
    "data-reduced-motion",
    "reducedMotion" in step && step.reducedMotion === true,
  );

  await closeModal();
  await navigateHash(step.route);
  // Settings section routes scroll their own container to the section.
  const preparingTranscript = step.kind === "route" && step.prepare === "chat-transcript";
  if (!preparingTranscript && !/^\/settings\/[a-z]+/.test(step.route)) resetScroll();

  if (step.kind === "route") {
    await waitFor(
      () =>
        textIncludesAll(step.waitFor) &&
        (!step.heading ||
          Array.from(document.querySelectorAll("h1, h2")).some((heading) =>
            heading.textContent?.trim().includes(step.heading!),
          )) &&
        (!step.selector || Boolean(document.querySelector(step.selector))),
      `${step.route} route content`,
    );
    if (step.prepare === "chat-empty") {
      // The New chat control lives in the history panel, which is a closed
      // overlay at narrow widths; Mod+N's event covers that case.
      await waitFor(
        () => Boolean(document.querySelector('[id^="intune-chat-composer"]')),
        "Chat composer",
      );
      const newConversation = findNewChatButton();
      if (newConversation && !newConversation.disabled) newConversation.click();
      window.dispatchEvent(new CustomEvent("openadminos:new-conversation"));
      await waitFor(
        () => bodyText().includes("Run an agent with /"),
        "empty Chat state",
      );
    } else if (step.prepare === "chat-transcript") {
      if (step.route === "/chat") {
        const newConversation = findNewChatButton();
        if (newConversation && !newConversation.disabled) newConversation.click();
        window.dispatchEvent(new CustomEvent("openadminos:new-conversation"));
        await waitFor(
          () => bodyText().includes("Run an agent with /"),
          "new Chat transcript fixture",
        );
        const textarea = setTextarea(
          "Which managed devices have not synced in the last 7 days, and what evidence supports the answer?",
        );
        textarea.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "Enter",
          }),
        );
      }
      await waitFor(
        () =>
          bodyText().includes(`Intune managed devices not synced in the last 7 days: ${landing ? 2 : 1}.`) &&
          bodyText().includes("Counted from the Intune device cache") &&
          (!landing || textIncludesAll(["WIN-01 (Windows", "MAC-02 (macOS", "13 days ago", "9 days ago"])),
        "code-computed Chat transcript answer",
      );
      await waitFor(
        () => Boolean(findButton("Send")) && !findButton("Stop"),
        "settled Chat transcript",
      );
      await waitFor(
        () => Boolean(findButton("Copy response")),
        "completed Chat progress cleared",
      );
    } else if (step.prepare === "write-confirmation") {
      await waitFor(
        () => Boolean(document.querySelector('input[placeholder="Type here to enable Apply"]')),
        "write confirmation phrase input",
      );
      const confirmationInput = document.querySelector<HTMLElement>(
        'input[placeholder="Type here to enable Apply"]',
      );
      const scrollRoot = confirmationInput?.closest<HTMLElement>(
        "[data-drawer-scroll-root], .app-page-body",
      );
      if (confirmationInput && scrollRoot) {
        const riskReview = scrollRoot.querySelector('[aria-label="Write plan risk flags"]');
        const top = riskReview
          ? scrollRoot.scrollTop + riskReview.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top + 12
          : confirmationInput.offsetTop - scrollRoot.clientHeight / 2;
        scrollRoot.scrollTo({
          top: Math.max(0, top),
          behavior: "auto",
        });
      }
      await delay(150);
    }
    await delay(250);
    for (const animation of document.getAnimations()) {
      try {
        if (animation.effect?.getTiming().iterations !== Infinity) {
          animation.finish();
        }
      } catch {
        // Infinite progress indicators cannot be finished; route readiness is
        // asserted separately and their motion is disabled in reduced mode.
      }
    }
    await delay(50);
    if (preparingTranscript) {
      const transcript = document.querySelector<HTMLElement>('[role="log"][aria-label="Conversation"]');
      if (!transcript) throw new Error("Chat transcript scroll container was not found.");
      await waitFor(() => {
        if (transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight > 1) {
          transcript.scrollTo({ top: transcript.scrollHeight, behavior: "instant" });
          return false;
        }
        return !findButton("Scroll to latest");
      }, "Chat at the bottom with Scroll to latest hidden");
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
      throw new Error(
        `Horizontal overflow at ${step.route}: ${document.documentElement.scrollWidth}px > ${document.documentElement.clientWidth}px.`,
      );
    }
    if (document.documentElement.scrollHeight > document.documentElement.clientHeight) {
      throw new Error(
        `Document-level vertical overflow at ${step.route}: ${document.documentElement.scrollHeight}px > ${document.documentElement.clientHeight}px.`,
      );
    }
    return location.hash;
  }

  await waitFor(
    () =>
      bodyText().includes(`${step.expectedCount} of ${step.expectedCount} agents`) &&
      bodyText().includes(step.name),
    `Hub grid for ${step.slug}`,
  );
  await navigateHash(`/agents/${encodeURIComponent(step.slug)}?source=hub`);
  await waitFor(
    () => {
      const modal = document.querySelector(".fixed");
      const text = modal?.textContent ?? "";
      return (
        text.includes(step.name) &&
        text.includes("About") &&
        text.includes("Permissions")
      );
    },
    `Hub detail modal for ${step.slug}`,
  );
  await delay(300);
  return location.hash;
}

async function intuneChatSmokeScript(phase?: ChatSmokePhase): Promise<Record<string, unknown>> {
  const waitFor = async (
    predicate: () => boolean,
    label: string,
    timeoutMs = 12000,
  ) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(
      `Timed out waiting for ${label} at ${location.hash}. Current page text: ${(document.body.textContent ?? "").slice(0, 1400)}`,
    );
  };
  const bodyText = () => document.body.textContent ?? "";
  const textOccurrenceCount = (needle: string): number =>
    bodyText().split(needle).length - 1;
  const findButton = (label: string): HTMLButtonElement | undefined => {
    const buttons = Array.from(document.querySelectorAll("button"));
    return (
      buttons.find(
        (button) =>
          button.getAttribute("aria-label") === label ||
          button.title === label ||
          button.textContent?.trim() === label,
      ) ?? buttons.find((button) => button.textContent?.trim().includes(label))
    );
  };
  const findNamedButton = (name: string): HTMLButtonElement | undefined =>
    Array.from(document.querySelectorAll("button")).find(
      (button) =>
        button.getAttribute("aria-label") === name ||
        button.title === name ||
        button.textContent?.trim() === name,
    );
  const clickButton = async (label: string) => {
    await waitFor(() => {
      const button = findButton(label);
      return Boolean(button && !button.disabled);
    }, `${label} button`);
    findButton(label)?.click();
  };
  const clickModalButton = async (label: string) => {
    await waitFor(() => {
      const button = Array.from(
        document.querySelectorAll<HTMLButtonElement>(".fixed button"),
      ).find((candidate) => candidate.textContent?.trim().includes(label));
      return Boolean(button && !button.disabled);
    }, `${label} modal button`);
    (
      Array.from(document.querySelectorAll<HTMLButtonElement>(".fixed button")).find(
        (candidate) => candidate.textContent?.trim().includes(label),
      )
    )?.click();
  };
  const clickNamedButton = async (name: string) => {
    await waitFor(() => {
      const button = findNamedButton(name);
      return Boolean(button && !button.disabled);
    }, `${name} button`);
    findNamedButton(name)?.click();
  };
  const rightClickConversation = async (title: string) => {
    await waitFor(() => {
      const button = Array.from(document.querySelectorAll("button")).find(
        (candidate) => candidate.textContent?.trim().includes(title),
      );
      return Boolean(button);
    }, `${title} conversation row`);
    const button = Array.from(document.querySelectorAll("button")).find((candidate) =>
      candidate.textContent?.trim().includes(title),
    );
    button?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 180,
        clientY: 180,
      }),
    );
  };
  const clickSummary = async (label: string) => {
    await waitFor(() => {
      const summary = Array.from(document.querySelectorAll("summary")).find(
        (candidate) =>
          candidate.getAttribute("aria-label") === label ||
          candidate.textContent?.trim().includes(label),
      );
      return Boolean(summary);
    }, `${label} disclosure`);
    Array.from(document.querySelectorAll("summary"))
      .find(
        (candidate) =>
          candidate.getAttribute("aria-label") === label ||
          candidate.textContent?.trim().includes(label),
      )
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  };
  const newChatReady = () => {
    const textarea = document.getElementById("intune-chat-composer-home");
    const send = findNamedButton("Send");
    return (
      location.hash === "#/chat" &&
      textarea instanceof HTMLTextAreaElement &&
      textarea.value === "" &&
      Boolean(send?.disabled) &&
      Boolean(findNamedButton("Switch organization, Smoke Tenant")) &&
      Boolean(document.querySelector('summary[aria-label="Scope: Smoke Tenant"]'))
    );
  };
  const openNewChat = async (label: string) => {
    await clickButton("New chat");
    await waitFor(newChatReady, label);
    // The home composer mounts before React restores the new chat's draft.
    // Let it paint and check again so the reset cannot erase our first input.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await waitFor(newChatReady, `${label} settled`);
  };
  const setTextarea = async (value: string, busy = false) => {
    await waitFor(() => Boolean(document.querySelector("textarea")), "chat input");
    const textarea = document.querySelector("textarea");
    if (!(textarea instanceof HTMLTextAreaElement)) {
      throw new Error("Chat textarea was not found.");
    }
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setter?.call(textarea, value);
    textarea.focus();
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    // Native value changes happen before React commits the draft. Waiting only
    // for the DOM value can dispatch Enter into the previous empty-input closure.
    await waitFor(() => {
      const send = findNamedButton(busy ? "Stop" : "Send");
      return textarea.value === value && Boolean(send && !send.disabled);
    }, "chat draft ready to send");
  };
  const findSelectByAccessibleName = (name: string): HTMLSelectElement | undefined => {
    const byAriaLabel = document.querySelector(`select[aria-label="${name}"]`);
    if (byAriaLabel instanceof HTMLSelectElement) return byAriaLabel;
    const label = Array.from(document.querySelectorAll("label")).find(
      (candidate) => candidate.textContent?.trim() === name && candidate.htmlFor,
    );
    const byLabel = label ? document.getElementById(label.htmlFor) : null;
    return byLabel instanceof HTMLSelectElement ? byLabel : undefined;
  };
  const selectFirstOption = async (accessibleName: string) => {
    await waitFor(
      () => Boolean(findSelectByAccessibleName(accessibleName)),
      `${accessibleName} select`,
    );
    const select = findSelectByAccessibleName(accessibleName);
    if (!(select instanceof HTMLSelectElement)) {
      throw new Error(`${accessibleName} select was not found.`);
    }
    const option = Array.from(select.options).find((candidate) => candidate.value);
    if (!option) {
      throw new Error(`${accessibleName} has no selectable option.`);
    }
    const setter = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    )?.set;
    setter?.call(select, option.value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => select.value === option.value, `${accessibleName} selected`);
  };
  const clickFirstEnabledCheckbox = async (label: string) => {
    await waitFor(
      () => Boolean(document.querySelector('input[type="checkbox"]:not(:disabled)')),
      label,
    );
    const checkbox = document.querySelector('input[type="checkbox"]:not(:disabled)');
    if (!(checkbox instanceof HTMLInputElement)) {
      throw new Error(`${label} checkbox was not found.`);
    }
    checkbox.click();
    await waitFor(() => checkbox.checked, `${label} checked`);
  };
  const pressEnterInTextarea = async () => {
    await waitFor(() => Boolean(document.querySelector("textarea")), "chat input");
    const textarea = document.querySelector("textarea");
    if (!(textarea instanceof HTMLTextAreaElement)) {
      throw new Error("Chat textarea was not found.");
    }
    textarea.focus();
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
      }),
    );
  };
  const observeChatProgress = () => {
    let seen = false;
    const record = () => {
      if (document.querySelector(".chat-scope-shimmer")) seen = true;
    };
    const observer = new MutationObserver(record);
    observer.observe(document.body, { childList: true, subtree: true });
    record();
    return {
      seen: () => seen,
      disconnect: () => observer.disconnect(),
    };
  };

  if (phase) {
    const api = (window as typeof window & { openAdminOS: import("@openadminos/agent-sdk").OpenAdminOSApi }).openAdminOS;
    const card = (slug: string) => document.querySelector(`section[aria-label="Agent run · ${slug}"]`);
    const readAgent = "find-inactive-devices";
    const writeAgent = "stale-guest-cleanup";
    const launch = async (slug: string, button: string, suggested = false) => {
      if (suggested) await clickNamedButton(button);
      else {
        await setTextarea("/" + slug);
        await clickNamedButton("Send");
      }
      const dialog = () => Array.from(document.querySelectorAll('[role="dialog"]')).find(item => item.textContent?.includes("Review run"));
      await waitFor(() => Boolean(dialog()), "agent preflight");
      if (slug === readAgent) {
        await waitFor(() => ["30", "90", "180", "The chat question does not change them."].every(s => dialog()?.textContent?.includes(s)), "actual agent thresholds");
      }
      const action = () => Array.from(dialog()!.querySelectorAll("button")).find(item => item.textContent?.trim() === button);
      await waitFor(() => Boolean(action() && !action()?.disabled), "enabled reviewed action " + button);
      action()!.click();
      await waitFor(() => location.hash.startsWith("#/runs/") && Boolean(findNamedButton("Back to conversation")), "linked run");
    };
    const note = "Checked the guest owner and documented the approval.";
    if (phase === "skill") {
      await waitFor(newChatReady, "empty Chat");
      await setTextarea("Which managed devices have not synced in the last 30 days?");
      await clickNamedButton("Send");
      await waitFor(() => Boolean(findNamedButton("Save as skill")), "a reusable device answer");
      return {};
    }
    if (phase === "save-skill") {
      await clickNamedButton("Save as skill");
      await waitFor(() => bodyText().includes("Related installed agent") && bodyText().includes("last sync older than 30 days"), "exact scope and related agent");
      const label = Array.from(document.querySelectorAll("label")).find(node => node.textContent?.includes("Exclude devices in the Intune category"));
      label?.querySelector("input")?.click();
      await waitFor(() => bodyText().includes("excluding the Kiosk category"), "updated category filter");
      await clickNamedButton("Save read-only draft");
      await clickNamedButton("Review saved agent");
      await waitFor(() => location.hash.includes("/agents/device-check-") && !!findNamedButton("Install"), "separate install action");
      await clickNamedButton("Install");
      await waitFor(() => !!findNamedButton("Confirm install"), "installation review");
      return {};
    }
    if (phase === "repeat-skill") {
      const agentPath = location.hash;
      await clickNamedButton("Confirm install");
      await clickNamedButton("Review and run");
      for (let i = 0; i < 2; i++) {
        if (i) location.hash = agentPath + "/confirm";
        const start = () => document.querySelector<HTMLButtonElement>('[role="dialog"] button[data-autofocus]');
        await waitFor(() => start()?.textContent?.trim() === "Start run" && !start()!.disabled, "reviewed read action");
        start()!.click();
        await waitFor(() => location.hash.startsWith("#/runs/") && bodyText().includes("Two devices matched."), "reviewed read result");
        if (!i && findNamedButton("Review schedule")) throw Error("The first run offered a schedule.");
      }
      const runPath = location.hash;
      await clickNamedButton("Review schedule");
      await waitFor(() => !!document.getElementById("agent-schedule") && bodyText().includes("Automatic runs"), "schedule review");
      location.hash = runPath;
      await clickNamedButton("Dismiss suggestion");
      await waitFor(() => !findNamedButton("Review schedule"), "schedule dismissal");
      await openNewChat("new investigation");
      await setTextarea("Which managed devices have synced today?");
      await clickNamedButton("Send");
      await waitFor(() => bodyText().includes("This filter cannot be saved as a skill"), "unsupported calendar filter");
      if (findNamedButton("Save as skill")) throw Error("The calendar question produced a broader draft.");
      return {};
    }
    if (phase === "rehearse" || phase === "retry-peer") {
      location.hash = "#/office?inbox=1";
      await clickNamedButton("Open example inbox");
      if (phase === "rehearse") {
        await clickNamedButton("Simulate lost acknowledgement");
        await waitFor(() => bodyText().includes("Acknowledgement lost"), "the lost acknowledgement");
        return {};
      }
      await clickNamedButton("Retry delivery");
      await waitFor(() => bodyText().includes("One inbox item. Acknowledged."), "a single receipt");
      if (bodyText().includes("Local result") || findNamedButton("Send to example peer")) throw Error("The receipt ran a task or disclosed a reply.");
      await clickNamedButton("Count example devices locally");
      await clickNamedButton("Review example reply");
      await waitFor(() => bodyText().includes("Reply to Alex / Inventory · 2 of 3"), "exact outgoing example");
      await clickNamedButton("Send to example peer");
      await waitFor(() => bodyText().includes("Delivered to the example peer"), "example delivery");
      return {};
    }
    if (phase === "brief") {
      await waitFor(newChatReady, "empty Chat");
      if ((await api.getAppState()).activeProviderId !== "anthropic") throw Error("Expected the hosted fixture.");
      await waitFor(() => bodyText().includes("Monitoring") && bodyText().includes("Noncompliant devices · 4 (+3)"), "changed compliance count");
      await clickNamedButton("Brief me in Chat");
      await waitFor(() => location.hash.startsWith("#/chat/") && bodyText().includes("Compared with run smoke-check-0") &&
        Boolean(findNamedButton("Send")), "local briefing from two reports");
      return {};
    }
    if (phase === "daily") {
      await openNewChat("morning investigation");
      await clickNamedButton("Investigate now");
      await waitFor(() => bodyText().includes("Guest review · 1 of 1") && bodyText().includes("Directory audits · 1") &&
        Boolean(findNamedButton("Prepare changes")), "suggested guest plan");
      await launch(writeAgent, "Prepare changes", true);
      await waitFor(() => Boolean(findNamedButton("Reject plan")), "guest diff");
      if (!findNamedButton("Apply 1 change")?.disabled) throw Error("The unconfirmed change was enabled.");
      const input = document.getElementById("run-confirmation-phrase") as HTMLInputElement;
      const phrase = document.getElementById("run-confirmation-phrase-value")?.textContent;
      if (!input || phrase !== "DISABLE 1 GUESTS") throw Error("Unexpected synthetic plan.");
      document.querySelector<HTMLInputElement>('input[name="risk-acknowledgement"]')?.click();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, phrase);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await clickNamedButton("Apply 1 change");
      await waitFor(() => bodyText().includes("Entra confirmed 1 of 1 guest account disabled"), "independent guest read-back");
      await clickNamedButton("Back to conversation");
      await waitFor(() => Boolean(card(writeAgent)?.textContent?.includes("Guests verified")), "verified conversation receipt");
      await clickNamedButton("Incident record");
      const editor = () => document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea');
      await waitFor(() => !!editor() && !editor()?.disabled, "resolution editor");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor(), note);
      editor()!.dispatchEvent(new Event("input", { bubbles: true }));
      await clickNamedButton("Save resolution");
      await waitFor(() => bodyText().includes("Resolution note saved"), "saved resolution");
      if (JSON.stringify(await api.getAppState()).includes(note)) throw Error("Note leaked into the general snapshot.");
      return {};
    }
    if (phase === "record") {
      if ((await api.getAppState()).activeProviderId !== "anthropic") throw Error("Expected the hosted fixture.");
      await waitFor(() => Boolean(card(writeAgent)?.textContent?.includes("Guests verified")), "durable guest receipt");
      await openNewChat("saved notes");
      await clickButton("Resolution notes");
      await waitFor(() => bodyText().includes(note) && Boolean(findNamedButton("Open source run")), "scoped note after reload");
      await clickNamedButton("Delete note");
      await clickNamedButton("Confirm deletion");
      await waitFor(() => !bodyText().includes(note) && !document.querySelector('[role="dialog"]'), "note removal");
      await setTextarea('Why is device "FIN-05" noncompliant?');
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("Intune reported 1 failed compliance setting.") && Boolean(findNamedButton("Send")), "device investigation");
      return { trend: true, morning: true, verifiedGuest: true, localNote: true, device: true };
    }
    if (phase === "role") {
      await waitFor(newChatReady, "empty Chat");
      location.hash = "/runs/smoke-role-run";
      await waitFor(() => bodyText().includes("Unverified") && Boolean(findNamedButton("Check again")), "initial role check");
      for (const status of ["Role verified", "Role differs", "Unverified"]) {
        await clickNamedButton("Check again");
        await waitFor(() => bodyText().includes(status) && bodyText().includes("The original connection changed.") &&
          !findNamedButton("Undo changes"), status);
      }
      if (bodyText().includes("1 assignments")) throw new Error("A denied read left stale assignment evidence.");
      await clickNamedButton("Close as unverified");
      await clickNamedButton("Confirm closure");
      await waitFor(() => bodyText().includes("Closed as unverified") && !findNamedButton("Check again"), "closed role check");
      location.hash = "/runs/smoke-partial-run";
      await waitFor(() => bodyText().includes("Partially applied") && Boolean(findNamedButton("Mark reviewed")), "partial outcome");
      await clickNamedButton("Mark reviewed");
      await waitFor(() => bodyText().includes("Reviewed on this device") && !findNamedButton("Mark reviewed"), "local review");
      const partial = await api.getRun("smoke-partial-run");
      if (!partial?.writeReview || partial.status !== "completed" || !bodyText().includes("Partially applied")) {
        throw new Error("Local review lost the original partial outcome.");
      }
      location.hash = "/runs/smoke-role-deleted-chat";
      await waitFor(() => bodyText().includes("Role verified") && Boolean(findNamedButton("Undo changes")), "saved role without Chat");
      if (findNamedButton("Back to conversation")) throw new Error("A deleted Chat link was restored.");
      await clickNamedButton("Undo changes");
      await waitFor(() => bodyText().includes("Review the removal in Runs.") &&
        bodyText().includes("typed confirmation"), "fresh undo review from Runs");
      if ((await api.getAppState()).runs.some(run => run.undoOfRunId)) throw new Error("Opening the review started an undo.");
      return { matched: true, different: true, unverified: true, closed: true, reviewed: true, deletedChatUndoReview: true };
    }
    if (phase === "read") {
      await waitFor(newChatReady, "empty Chat");
      await setTextarea("Which devices have not synced in 45 days?");
      await pressEnterInTextarea();
      await waitFor(() => location.hash.startsWith("#/chat/") && Boolean(findNamedButton("Send")), "saved question");
      await launch(readAgent, "Start run");
      await clickNamedButton("Back to conversation");
      await waitFor(() => Boolean(card(readAgent)?.textContent?.includes("Completed")), "completed read receipt");
      return { readReceipt: true };
    }
    const panel = () => document.querySelector('section[aria-label="Run evidence"]');
    if (phase === "names") {
      location.hash = "/runs/smoke-mfa";
      const name = "Local Name Fixture";
      await waitFor(() => Boolean(findNamedButton("Show account names")), "ID-only MFA result");
      if (bodyText().includes(name)) throw new Error("Account name visible by default.");
      await clickNamedButton("Show account names");
      await waitFor(() => bodyText().includes(name), "account name beside ID");
      await clickNamedButton("Show raw");
      await waitFor(() => Boolean(findNamedButton("Hide raw")), "raw MFA result");
      if (textOccurrenceCount(name) !== 1 || JSON.stringify(await api.getAppState()).includes(name)) {
        throw new Error("A displayed name escaped the account table.");
      }
      await clickNamedButton("Hide account names");
      await waitFor(() => !bodyText().includes(name), "hidden account names");
      await clickNamedButton("Show account names");
      await waitFor(() => bodyText().includes(name), "fresh names before asking about counts");
      return {};
    }
    if (phase === "report") {
      location.hash = "/runs/smoke-mfa";
      await waitFor(() => Boolean(findNamedButton("Run again") && findNamedButton("Ask about this result")), "MFA report actions");
      await clickNamedButton("Ask about this result");
      await waitFor(() => location.hash.startsWith("#/chat/") && Boolean(panel()?.textContent?.includes("5 of 5 selected")), "saved MFA preview");
      const reportChat = location.hash;
      panel()!.querySelector<HTMLInputElement>('input[aria-label="Guests without usable MFA 3"]')!.click();
      await waitFor(() => Boolean(panel()?.textContent?.includes("4 of 5 selected")), "selected counts");
      const suggestion = "Which accounts should I prioritize?";
      await clickNamedButton(suggestion);
      await waitFor(() => document.querySelector("textarea")?.value === suggestion, "draft report question");
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("4 selected counts from MFA gap audit") &&
        Boolean(document.querySelector("[data-hosted-send]")), "hosted count disclosure");
      document.querySelector<HTMLButtonElement>("[data-hosted-send]")!.click();
      await waitFor(() => !panel() && bodyText().includes("Review the three admin accounts first.") &&
        bodyText().includes("4 of 5 counts selected"), "answer from saved counts");
      await clickNamedButton("Ask about this result");
      await waitFor(() => Boolean(panel()?.textContent?.includes("5 of 5 selected")), "another report question");
      for (const box of panel()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
        if (!box.getAttribute("aria-label")?.startsWith("Guests without usable MFA")) box.click();
      }
      await waitFor(() => Boolean(panel()?.textContent?.includes("1 of 5 selected")), "guest count alone");
      await setTextarea("What does this count tell me about guests?");
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("1 selected count from MFA gap audit") &&
        Boolean(document.querySelector("[data-hosted-send]")), "second disclosure");
      document.querySelector<HTMLButtonElement>("[data-hosted-send]")!.click();
      await waitFor(() => !panel() && bodyText().includes("The selected count covers three guests.") &&
        bodyText().includes("Review the three admin accounts first."), "two answers retained");
      if (location.hash !== reportChat) throw new Error("The follow-up opened a different conversation.");
      return { manualReport: true, repeatQuestion: true };
    }
    const followUp = "Which of these are company-owned?";
    if (phase === "unrelated") {
      await setTextarea("What is two plus two?");
      await pressEnterInTextarea();
      await waitFor(() => Boolean(document.querySelector("[data-hosted-send]")), "unrelated question disclosure");
      document.querySelector<HTMLButtonElement>("[data-hosted-send]")!.click();
      await waitFor(() => bodyText().includes("Four."), "ordinary answer without prior result context");
      return {};
    }
    if (phase === "preview" || phase === "hosted-result") {
      if (phase === "hosted-result") {
        const run = (await api.getAppState()).runs.find(row => row.agentSlug === readAgent);
        if (!run?.chatSource) throw new Error("The read receipt was lost.");
        location.hash = "/chat/" + run.chatSource.conversationId;
      }
      await clickNamedButton("Ask about this result");
      await waitFor(() => Boolean(panel()?.textContent?.includes("3 of 3 selected")), "run preview");
      const omit = Array.from(panel()!.querySelectorAll("label")).find(row => row.textContent?.includes("WIN-OMITTED"));
      omit?.querySelector("input")?.click();
      await waitFor(() => Boolean(panel()?.textContent?.includes("2 of 3 selected")), "selected evidence");
      if (phase === "hosted-result") {
        await setTextarea("Summarize this saved selection.");
        await pressEnterInTextarea();
        await waitFor(() => bodyText().includes("2 selected device rows from run"), "hosted result disclosure");
        await clickNamedButton("Cancel");
        await waitFor(() => !document.querySelector("[data-hosted-send]"), "dismissed disclosure");
        await pressEnterInTextarea();
        await waitFor(() => Boolean(document.querySelector("[data-hosted-send]")), "fresh disclosure");
        document.querySelector<HTMLButtonElement>("[data-hosted-send]")!.click();
        await waitFor(() => bodyText().includes("Two redacted rows reached the recording provider.") && !!findNamedButton("Send"), "redacted saved evidence");
        return {};
      }
      await setTextarea(followUp);
      if (JSON.stringify(sessionStorage).includes("WIN-OMITTED")) throw new Error("Chat saved raw result rows in the draft.");
      return {};
    }
    if (phase === "evidence") {
      await waitFor(() => Boolean(panel()?.textContent?.includes("2 of 3 selected")) &&
        document.querySelector("textarea")?.value === followUp, "restored run selection and question");
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("1 of 2 selected devices have ownership recorded as Company.") &&
        bodyText().includes("Ownership is unknown for 1.") && !panel() && Boolean(findNamedButton("Send")), "answer from selected rows");
      const read = (await api.getAppState()).runs.find(run => run.agentSlug === readAgent);
      if (!read?.chatSource) throw new Error("The completed read lost its Chat link.");
      const saved = await api.getIntuneChatMessages(read.chatSource.conversationId);
      const answer = saved.at(-1)?.content ?? "";
      if (!answer.includes(read.id) || !answer.includes(read.finishedAt!) || !answer.includes("WIN-SELECTED") ||
          answer.includes("WIN-OMITTED") || !answer.includes("2 of 3 rows selected")) {
        throw new Error("The saved answer did not identify precisely the reviewed evidence.");
      }
      return { restoredSelection: true, selectedRows: 2, evidenceReads: 0 };
    }
    if (phase === "plan") {
      await launch(writeAgent, "Prepare changes");
      await waitFor(() => Boolean(findNamedButton("Reject plan")), "diff review");
      await clickNamedButton("Back to conversation");
      await waitFor(() => Boolean(card(writeAgent)?.textContent?.includes("Needs review")), "pending receipt");
      await openNewChat("another conversation during review");
      await waitFor(() => Array.from(document.querySelectorAll("button[title] [role=status]"))
        .some(row => row.textContent === "Needs review"), "sidebar review while elsewhere");
      location.hash = "/runs";
      await waitFor(() => Boolean(findNamedButton("Review")), "review queue");
      return {};
    }
    if (phase === "reject") {
      await clickNamedButton("Review");
      await waitFor(() => Boolean(findNamedButton("Reject plan")), "restored plan");
      const apply = findNamedButton("Apply 1 change");
      if (!apply?.disabled) throw new Error("Apply did not require a typed confirmation.");
      const pending = (await api.getAppState()).runs.find(run => run.agentSlug === writeAgent);
      if (pending?.status !== "awaiting-confirmation") throw new Error("Expected a pending change.");
      const blocked = await api.cancelRun(pending.id).then(() => false, reason => /Review or reject the plan/.test(String(reason)));
      if (!blocked || (await api.getRun(pending.id))?.status !== "awaiting-confirmation") {
        throw new Error("Cancellation removed a pending decision without rejection.");
      }
      await clickNamedButton("Reject plan");
      await waitFor(() => bodyText().includes("Rejected") && !findNamedButton("Reject plan"), "rejected run");
      await clickNamedButton("Back to conversation");
      await waitFor(() => Boolean(card(writeAgent)?.textContent?.includes("Rejected") &&
        card(readAgent)?.textContent?.includes("Completed")), "same conversation with both receipts");
      const { runs, chatRunLinks } = await api.getAppState();
      const rejected = runs.find(run => run.agentSlug === writeAgent);
      if (runs.length !== 2 || chatRunLinks?.length !== 2 || rejected?.status !== "rejected" ||
          rejected.confirmedAt || !rejected.rejectedAt || !rejected.chatSource ||
          !location.hash.startsWith("#/chat/" + rejected.chatSource.conversationId + "?message=")) {
        throw new Error("Unexpected run state or Chat location after rejection.");
      }
      return { id: rejected.id, rejected: true, pendingCancelBlocked: true, restoredRunLinks: chatRunLinks.length };
    }
    if (phase === "individual") {
      await openNewChat("new individual sign-in question");
      await setTextarea("Why did Alex's sign-in fail? He was removed from the Finance group yesterday.");
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("Check Alex’s individual sign-in event.") &&
        Boolean(findNamedButton("Send")), "individual answer with group context");
      return {};
    }
    if (phase === "investigate") {
      await openNewChat("new investigation");
      for (const question of [
        "Investigate sign-in failures for Alex in the Field Services group. Last 7 days.",
        "Investigate sign-in failures for Alex in the J. Smith group. Last 7 days.",
        "Why did Alex's sign-in fail? Only in the Finance group.",
        "Investigate sign-in failures for the Finance, Marketing and HR groups in the last 7 days",
      ]) {
        await setTextarea(question);
        await pressEnterInTextarea();
        await waitFor(() => {
          const transcript = document.querySelector('[role="log"]')?.textContent ?? "";
          return location.hash.startsWith("#/chat/") && transcript.includes(question) &&
            transcript.includes("Which exact Entra group") && Boolean(findNamedButton("Send"));
        }, "mixed or multiple group filters");
        await openNewChat("new scoped investigation");
      }
      await setTextarea("Investigate sign-in failures for group Finance in the last 7 days only on Monday");
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("Which exact Entra group") && Boolean(findNamedButton("Send")), "weekday clarification");
      await setTextarea('Investigate sign-in failures for group "Finance" over the last 7 days after our device rollout');
      await pressEnterInTextarea();
      await waitFor(() => bodyText().includes("1 failed sign-in") && Boolean(findNamedButton("Send")), "bounded sign-in result");
      await clickButton("signIns · live");
      const table = () => document.querySelector('[role=region][aria-label*="signIns"] table');
      await waitFor(() => Boolean(table()?.textContent?.includes("event1")), "linked sign-in row");
      const column = Array.from(table()!.querySelectorAll("th")).find(th => th.textContent?.startsWith("Error"));
      column?.querySelector("button")?.click();
      await waitFor(() => column?.getAttribute("aria-sort") === "ascending", "sort by sign-in error");
      column?.querySelector("button")?.click();
      await waitFor(() => column?.getAttribute("aria-sort") === "descending", "reverse sign-in sort");
      const rows = table()!.querySelectorAll("tbody tr");
      if (rows.length !== 1 || !rows[0]?.textContent?.includes("53000") || table()?.textContent?.includes("unrelated")) {
        throw new Error("The investigation included an unrelated sign-in or omitted its matched error.");
      }
      return { sortedSignIns: true };
    }
    const ready = (name: string) => Boolean(findNamedButton("Stop")) && bodyText().includes("Partial answer " + name);
    const draft = "Keep this draft in A";
    const expectBusy = async (send: Promise<unknown>) => {
      try { await send; } catch (error) {
        if (String(error).includes("already running in this conversation")) return;
        throw error;
      }
      throw new Error("Chat accepted a second question in a busy conversation.");
    };
    if (phase === "start") {
      location.hash = "/chat";
      await waitFor(newChatReady, "empty Chat");
      await setTextarea("Hold smoke answer A.");
      await pressEnterInTextarea();
      await waitFor(() => ready("A"), "first answer");
      const first = (await api.getChatAttempts!()).attempts[0]!;
      await expectBusy(api.sendIntuneChatMessage({ conversationId: first.conversationId, content: "Duplicate A" }));
      await setTextarea(draft, true);
      await pressEnterInTextarea();
      await openNewChat("independent composer");
      await setTextarea("Hold smoke answer B.");
      await pressEnterInTextarea();
      await waitFor(() => ready("B"), "second answer");
      const { attempts } = await api.getChatAttempts!();
      if (attempts.length !== 2 || attempts[0]!.conversationId === attempts[1]!.conversationId) {
        throw new Error("Expected two independent active conversations.");
      }
      await clickButton("Hold smoke answer A");
      await waitFor(() => ready("A") && document.querySelector("textarea")?.value === draft, "return to A with its draft intact");
      return {};
    }
    if (phase === "resume") {
      await waitFor(() => ready("A") && document.querySelector("textarea")?.value === draft, "reattached answer and draft");
      await clickNamedButton("Stop");
      await waitFor(() => bodyText().includes("Response stopped by user"), "cancelled A");
      const { attempts } = await api.getChatAttempts!();
      if (attempts.length !== 1 || attempts[0]!.userMessage.content !== "Hold smoke answer B.") {
        throw new Error("Stopping A did not leave only B active.");
      }
      await clickButton("Hold smoke answer B");
      await waitFor(() => ready("B"), "still running B");
      return {};
    }
    await waitFor(() => bodyText().includes("Partial answer B complete") && !findNamedButton("Stop"), "completed B");
    if ((await api.getChatAttempts!()).attempts.length) throw new Error("A finished answer is still active.");
    for (const [name, status] of [["A", "cancelled"], ["B", "completed"]]) {
      await clickButton("Hold smoke answer " + name);
      await waitFor(() => bodyText().includes(name === "A" ? "Response stopped by user" : "Partial answer B complete"), "saved " + name);
      const messages = await api.getIntuneChatMessages(decodeURIComponent(location.hash.slice("#/chat/".length)));
      if (messages.length !== 2 || messages[0]?.content !== "Hold smoke answer " + name + "." || messages[1]?.status !== status) {
        throw new Error("Unexpected saved conversation " + name);
      }
    }
    // Send through the other IPC contract first. The lock must be acquired
    // synchronously, before either request finishes provider discovery.
    const conversationId = decodeURIComponent(location.hash.slice("#/chat/".length));
    const content = "Hold non-streaming reply.";
    const pending = api.sendIntuneChatMessage({ conversationId, content, refreshIfStale: false });
    await expectBusy(api.streamIntuneChatMessage({ conversationId, content: "Duplicate B" }, () => {}));
    await waitFor(() => bodyText().includes(content) && Boolean(findNamedButton("Stop")), "non-streaming answer in Chat");
    const live = (await api.getChatAttempts!()).attempts;
    if (live.length !== 1 || live[0]?.conversationId !== conversationId) throw new Error("The non-streaming answer was not registered.");
    await api.cancelIntuneChatStream(live[0].streamId);
    const cancelled = await pending;
    const messages = await api.getIntuneChatMessages(conversationId);
    if (cancelled.assistantMessage.status !== "cancelled" || messages.length !== 4 ||
        messages[2]?.content !== content || messages[3]?.id !== cancelled.assistantMessage.id ||
        (await api.getChatAttempts!()).attempts.length) throw new Error("The non-streaming answer did not finish exactly once.");
    return { simultaneousAnswers: 2, restoredAfterReload: true, first: "cancelled", second: "completed", guardedBothSendMethods: true };
  }

  location.hash = "/chat";
  await waitFor(
    () =>
      bodyText().includes("Run an agent with /") &&
      bodyText().includes("Smoke Tenant"),
    "direct Chat front door",
  );
  const sawDirectChatFrontDoor = location.hash === "#/chat";

  const privacy = findNamedButton("Local model · Processing stays on this device. Privacy details");
  const privacyPanel = document.getElementById(privacy?.getAttribute("popovertarget") ?? "");
  if (!privacy || !privacyPanel || privacyPanel.matches(":popover-open")) {
    throw new Error("Chat privacy details did not start collapsed.");
  }
  const footerHeight = privacy.parentElement?.offsetHeight;
  privacy.click();
  await waitFor(
    () => privacyPanel.matches(":popover-open") && document.activeElement === privacyPanel,
    "open and focused Chat privacy details",
  );
  if (privacy.parentElement?.offsetHeight !== footerHeight) throw new Error("Privacy details changed the Chat footer height.");
  privacy.click();
  await waitFor(() => !privacyPanel.matches(":popover-open"), "closed Chat privacy details");

  location.hash = "/settings/data";
  await waitFor(
    () => bodyText().includes("Tenant cache") && bodyText().includes("Automatic refresh"),
    "Data settings route",
  );
  const cacheFrequency = findSelectByAccessibleName("Cache refresh frequency");
  if (!(cacheFrequency instanceof HTMLSelectElement)) {
    throw new Error("Cache refresh frequency select was not found.");
  }
  const selectSetter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    "value",
  )?.set;
  selectSetter?.call(cacheFrequency, "360");
  cacheFrequency.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => cacheFrequency.value === "360", "periodic refresh enabled");
  const sawScheduledRefresh = cacheFrequency.value === "360";

  location.hash = "/settings/chat";
  await waitFor(() => bodyText().includes("Local self-training"), "self-training setting");
  const learningSwitch = document.querySelector('#setting-local-self-training [role="switch"]');
  if (!(learningSwitch instanceof HTMLButtonElement)) {
    throw new Error("Local self-training switch was not found.");
  }
  learningSwitch.click();
  await waitFor(() => learningSwitch.getAttribute("aria-checked") === "true", "self-training enabled");

  location.hash = "/chat";
  await waitFor(() => bodyText().includes("Run an agent with /"), "Intune Chat route");
  await waitFor(
    () =>
      Boolean(findNamedButton("Switch organization, Smoke Tenant")) &&
      Boolean(document.querySelector('textarea[role="combobox"]')) &&
      Boolean(document.querySelector('[aria-label="Application navigation"]')),
    "tenant-connected chat shell",
  );
  await clickNamedButton("Collapse sidebar");
  await waitFor(
    () =>
      document
        .querySelector('[aria-label="Application navigation"]')
        ?.getAttribute("aria-hidden") === "true" &&
      Boolean(findNamedButton("Expand sidebar")),
    "collapsed application sidebar",
  );
  await clickNamedButton("Expand sidebar");
  await waitFor(
    () =>
      document
        .querySelector('[aria-label="Application navigation"]')
        ?.getAttribute("aria-hidden") === "false" &&
      bodyText().includes("Workspaces"),
    "expanded application sidebar",
  );

  await clickNamedButton("Run an agent");
  await waitFor(
    () => Boolean(document.querySelector('[role="listbox"][aria-label="Agents and saved queries"]')),
    "agent and saved query picker",
  );
  await clickButton("Windows compliance by tenant");
  await waitFor(() => {
    const textarea = document.querySelector("textarea");
    return textarea instanceof HTMLTextAreaElement &&
      textarea.value.includes("List all compliant and non-compliant Windows devices");
  }, "saved multi-tenant query loaded");
  await clickButton("Send");
  await waitFor(() => bodyText().includes("Review multi-tenant scope"), "scope review");
  const sawMultiTenantScopeReview =
    bodyText().includes("Review multi-tenant scope") &&
    bodyText().includes("Smoke Tenant");
  await clickButton("Run read-only query");
  await waitFor(() => bodyText().includes("Multi-tenant result"), "multi-tenant result");
  const sawMultiTenantResult = bodyText().includes("Multi-tenant result");
  await clickButton("Split to Workspaces");
  await waitFor(() => bodyText().includes("Split result to Workspaces"), "split to workspaces modal");
  await clickModalButton("Create evidence");
  await waitFor(() => bodyText().includes("Created") && bodyText().includes("evidence"), "split workspace evidence");
  const sawSplitToWorkspaces = bodyText().includes("workspace evidence");
  await clickModalButton("Close");
  await openNewChat("new chat after multi-tenant result");

  await setTextarea("Hold response for cancellation smoke.");
  await pressEnterInTextarea();
  await waitFor(
    () => Boolean(findButton("Stop")) && bodyText().includes("Partial response"),
    "chat stream ready to stop",
  );
  await clickButton("Stop");
  await waitFor(
    () => bodyText().includes("Response stopped by user"),
    "stopped chat response",
  );
  await waitFor(() => !bodyText().includes("Thinking"), "stopped chat send settled");
  const sawStopGeneration = bodyText().includes("Response stopped by user");
  await openNewChat("new chat after stopped response");

  const testPrompts = [
    "Always retire stale Windows devices that have not synced.",
    "Which managed devices have not synced in the last 7 days?",
    // Asked before any model answer in this chat: after one, a direct cache answer is left to the model,
    // whose memory may hold a standing instruction.
    "Which Windows devices are not encrypted?",
    "Which devices are stale in Intune but still active in Entra?",
    "Which Autopilot devices are in failed enrollment state?",
    "Which required apps are assigned but not installed on targeted devices?",
    "Which recent sign-ins failed because of Conditional Access?",
    "Which endpoint security policies are assigned to all devices?",
    "Which remediation scripts have not reported results recently?",
    "Which Windows devices are below the supported OS build?",
  ];

  let responseCount = 0;
  let sawAgentSuggestion = false;
  const smokeAnswer =
    "WIN-01 is stale based on cached Intune and Entra device evidence.";
  const writeBlockedAnswer = "I cannot perform tenant changes directly from chat.";
  for (const [index, prompt] of testPrompts.entries()) {
    if (index === 1) {
      await openNewChat("visible new chat draft");
      responseCount = 0;
    }
    const expectedResponseCount = responseCount + 1;
    await setTextarea(prompt);
    const progress = observeChatProgress();
    await pressEnterInTextarea();
    await waitFor(progress.seen, "immediate chat progress", 2500);
    progress.disconnect();
    await waitFor(() => bodyText().includes(prompt), "optimistic user prompt", 2500);
    if (index === 0) {
      // Write-intent prompts are blocked before any LLM call; expect the
      // designed refusal plus a write-agent handoff instead of a model answer.
      await waitFor(
        () => bodyText().includes(writeBlockedAnswer),
        "write-intent blocked response",
      );
      await waitFor(
        () => bodyText().includes("Offboarding agent"),
        "write-intent agent handoff",
      );
      sawAgentSuggestion = bodyText().includes("Offboarding agent");
      await waitFor(() => !bodyText().includes("Thinking"), "chat send settled");
      continue;
    }
    if (prompt === "Which managed devices have not synced in the last 7 days?") {
      // A local model never writes a computed device answer: code renders the count and the list.
      await waitFor(
        () => bodyText().includes("Intune managed devices not synced in the last 7 days: 1.") && bodyText().includes("WIN-01 (Windows"),
        "code-computed stale device answer",
      );
      await waitFor(() => !bodyText().includes("Thinking"), "chat send settled");
      continue;
    }
    if (prompt === "Which Windows devices are not encrypted?") {
      // This question now uses exact cache evidence instead of the model stub.
      await waitFor(
        () => bodyText().includes("1 Windows device reports not encrypted in this snapshot.") && bodyText().includes("WIN-01"),
        "cache-grounded Windows encryption answer",
      );
      await waitFor(() => !bodyText().includes("Thinking"), "chat send settled");
      continue;
    }
    await waitFor(
      () => textOccurrenceCount(smokeAnswer) >= expectedResponseCount,
      `chat response ${expectedResponseCount}`,
    );
    await waitFor(() => !bodyText().includes("Thinking"), "chat send settled");
    responseCount = expectedResponseCount;
  }
  await waitFor(() => bodyText().includes("WIN-01 is stale"), "chat answer");
  // The step summary row under an answer expands to the step timeline and,
  // below it, the tenant sources with their Graph paths.
  const findStepSummary = (): HTMLButtonElement | undefined =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>("button[aria-controls][aria-expanded]"),
    ).find((button) => /\b\d+ steps?\b/.test(button.textContent ?? ""));
  await waitFor(() => Boolean(findStepSummary()), "answer step summary");
  findStepSummary()?.click();
  await waitFor(
    () => findStepSummary()?.getAttribute("aria-expanded") === "true",
    "expanded answer step summary",
  );
  await waitFor(
    () => bodyText().includes("/deviceManagement/managedDevices"),
    "source details endpoint",
  );
  // Read here: the expansion does not survive switching conversations.
  const sawSourceDetails = bodyText().includes("/deviceManagement/managedDevices");
  // The agent suggestion card lives in the write-intent conversation; switch
  // to it for the details assertions, then return to the read conversation.
  await clickButton("Always retire stale Windows devices");
  await waitFor(
    () => bodyText().includes(writeBlockedAnswer),
    "write-intent conversation transcript",
  );
  await clickButton("Details");
  await waitFor(
      () =>
        bodyText().includes("Why suggested") &&
        bodyText().includes("Required scopes") &&
        bodyText().includes("Write intent") &&
        bodyText().includes("DeviceManagementManagedDevices.Read.All") &&
        bodyText().includes("Write actions still use the normal plan and confirmation flow."),
    "agent suggestion details",
  );
  await clickButton("Which managed devices have not synced in the last 7");
  await waitFor(
    () => bodyText().includes(smokeAnswer),
    "read conversation transcript restored",
  );
  await clickNamedButton("Conversation actions");
  await clickButton("Workspace");
  await waitFor(
    () => bodyText().includes("Created workspace") && bodyText().includes("linked this conversation"),
    "workspace created from conversation",
  );
  await clickNamedButton("Pin response to workspace");
  await waitFor(() => bodyText().includes("Pin answer to workspace"), "pin answer modal");
  await clickModalButton("Pin answer");
  await waitFor(() => bodyText().includes("Pinned evidence to"), "pinned answer evidence");
  const sawWorkspacePin = bodyText().includes("Pinned evidence to");
  await openNewChat("new chat for workspace context");
  await clickSummary("Scope: Smoke Tenant");
  await selectFirstOption("Workspace context");
  await waitFor(() => bodyText().includes("Chat answer"), "workspace evidence option");
  await clickFirstEnabledCheckbox("workspace context evidence");
  await waitFor(
    () => bodyText().includes("Context"),
    "workspace context attached",
  );
  await setTextarea("Use the attached workspace context to summarize the device evidence.");
  await pressEnterInTextarea();
  await waitFor(
    () => bodyText().includes(smokeAnswer),
    "workspace context chat response",
  );
  const workspaceResponseCount = textOccurrenceCount(smokeAnswer);
  const sawWorkspaceContextAttachment =
    bodyText().includes("Context") ||
    bodyText().includes("Use the attached workspace context");
  const regenerateProgress = observeChatProgress();
  await clickNamedButton("Regenerate response");
  await waitFor(regenerateProgress.seen, "regenerate progress", 2500);
  regenerateProgress.disconnect();
  await waitFor(
    () => textOccurrenceCount(smokeAnswer) >= workspaceResponseCount + 1,
    "regenerated chat response",
  );
  await waitFor(() => !bodyText().includes("Thinking"), "regenerate send settled");
  const sawRegenerate = textOccurrenceCount(smokeAnswer) >= workspaceResponseCount + 1;
  await clickNamedButton("Edit and resend prompt");
  await waitFor(() => {
    const textarea = document.querySelector("textarea");
    return textarea instanceof HTMLTextAreaElement &&
      textarea.value.includes("Use the attached workspace context");
  }, "edit prompt loaded into composer");
  const findMenuItem = (label: string): HTMLButtonElement | undefined =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (item) => item.textContent?.trim() === label && !item.disabled,
    );
  await clickNamedButton("Conversation actions");
  await waitFor(() => Boolean(findMenuItem("Pin")), "conversation actions menu");
  findMenuItem("Pin")?.click();
  await waitFor(() => bodyText().includes("Pinned"), "pinned conversation section");
  await clickNamedButton("Conversation actions");
  await waitFor(() => Boolean(findMenuItem("Unpin")), "unpin action after pinning");
  const sawUnpinAction = Boolean(findMenuItem("Unpin"));
  await clickNamedButton("Conversation actions");
  await waitFor(() => !findMenuItem("Unpin"), "conversation actions menu closed");
  await clickNamedButton("Conversation actions");
  await waitFor(() => Boolean(findMenuItem("Rename")), "rename conversation action");
  findMenuItem("Rename")?.click();
  await waitFor(
    () => Boolean(document.querySelector('input[name="conversation-title"]')),
    "conversation rename dialog",
  );
  {
    const input = document.querySelector('input[name="conversation-title"]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      input,
      "Smoke lifecycle review",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => input.value === "Smoke lifecycle review", "rename input value");
  }
  await clickModalButton("Rename");
  await waitFor(() => bodyText().includes("Smoke lifecycle review"), "renamed conversation");
  const sawPinnedCategory = bodyText().includes("Pinned");
  await rightClickConversation("Smoke lifecycle review");
  await waitFor(
    () =>
      bodyText().includes("Local conversation") &&
      bodyText().includes("Delete conversation"),
    "conversation context delete menu",
  );
  const sawContextMenuDelete = bodyText().includes("Local conversation");
  await clickButton("Delete conversation");
  await waitFor(
    () => bodyText().includes("This removes the conversation"),
    "right-click delete confirmation modal",
  );
  await clickModalButton("Cancel");
  await clickNamedButton("Copy response");
  await waitFor(() => bodyText().includes("Copied"), "copied response feedback");
  const sawAnswer = bodyText().includes("WIN-01 is stale");
  const sawConversationLifecycle =
    bodyText().includes("Smoke lifecycle review") && sawUnpinAction;
  const sawEditResend = (() => {
    const textarea = document.querySelector("textarea");
    return textarea instanceof HTMLTextAreaElement &&
      textarea.value.includes("Use the attached workspace context");
  })();

  location.hash = "/settings/chat";
  await clickSummary("Self-training suggestions");
  await clickNamedButton("Accept");
  // The sidebar also contains the prompt. Check the instruction linked to Withdraw.
  const approvedInstruction = () => {
    const withdraw = findNamedButton("Withdraw");
    const id = withdraw?.getAttribute("aria-describedby");
    return withdraw?.closest("details[open]") && id ? document.getElementById(id) : null;
  };
  await waitFor(() => approvedInstruction()?.textContent === testPrompts[0], "the approved Chat instruction");
  const acceptedId = approvedInstruction()!.id;
  await clickNamedButton("Withdraw");
  await waitFor(() => !document.getElementById(acceptedId) && !findNamedButton("Withdraw"), "instruction withdrawal");
  location.hash = "/settings/data";
  await waitFor(
    () =>
      bodyText().includes("Local retention") &&
      bodyText().includes("Clear active tenant cache"),
    "local data controls",
  );
  const sawLocalDataControls =
    bodyText().includes("Local retention") &&
    bodyText().includes("Clear chat history");
  await clickButton("Clear active tenant cache");
  await waitFor(
    () =>
      bodyText().includes("Local SQLite cleanup") &&
      bodyText().includes("cached Graph rows and cache status"),
    "clear active tenant cache modal",
  );
  const sawLocalDataClearModal =
    bodyText().includes("Local SQLite cleanup") &&
    bodyText().includes("cached Graph rows and cache status");
  await clickModalButton("Cancel");

  return {
    hash: location.hash,
    hasAnswer: sawAnswer,
    hasAgentSuggestion: sawAgentSuggestion,
    hasDirectChatFrontDoor: sawDirectChatFrontDoor,
    hasConversationLifecycle: sawConversationLifecycle,
    hasSourceDetails: sawSourceDetails,
    hasEditResend: sawEditResend,
    hasRegenerate: sawRegenerate,
    hasStopGeneration: sawStopGeneration,
    hasWorkspacePin: sawWorkspacePin,
    hasWorkspaceContextAttachment: sawWorkspaceContextAttachment,
    hasPinnedCategory: sawPinnedCategory,
    hasContextMenuDelete: sawContextMenuDelete,
    hasAcceptedLearning: Boolean(acceptedId),
    hasScheduledRefresh: sawScheduledRefresh,
    hasLocalDataControls: sawLocalDataControls,
    hasLocalDataClearModal: sawLocalDataClearModal,
    hasMultiTenantScopeReview: sawMultiTenantScopeReview,
    hasMultiTenantResult: sawMultiTenantResult,
    hasSplitToWorkspaces: sawSplitToWorkspaces,
  };
}

type ReportIssueSmokePhase =
  | "prepare"
  | "show-diagnostics"
  | "show-preview"
  | "mismatch"
  | "duplicate-and-size"
  | "review"
  | "submit";

async function reportIssueSmokeScript(phase: ReportIssueSmokePhase): Promise<Record<string, unknown>> {
  const waitFor = async (
    predicate: () => boolean,
    label: string,
    timeoutMs = 12000,
  ) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(
      `Timed out waiting for ${label}. Current page text: ${(document.body.textContent ?? "").slice(0, 1400)}`,
    );
  };
  const bodyText = () => document.body.textContent ?? "";
  const findButton = (label: string): HTMLButtonElement | undefined =>
    Array.from(document.querySelectorAll("button")).find((button) =>
      button.textContent?.trim().includes(label),
    );
  const clickButton = async (label: string) => {
    await waitFor(() => {
      const button = findButton(label);
      return Boolean(button && !button.disabled);
    }, `${label} button`);
    findButton(label)?.click();
  };
  const setInput = async (value: string) => {
    await waitFor(
      () => Boolean(document.querySelector(".fixed input[type='text'], .fixed input:not([type])")),
      "modal title input",
    );
    const input = document.querySelector(".fixed input[type='text'], .fixed input:not([type])");
    if (!(input instanceof HTMLInputElement)) {
      throw new Error("Report title input was not found.");
    }
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, value);
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => input.value === value, "report title value");
  };
  const setTextarea = async (index: number, value: string) => {
    await waitFor(
      () => document.querySelectorAll(".fixed textarea").length > index,
      `modal textarea ${index}`,
    );
    const textarea = document.querySelectorAll(".fixed textarea")[index];
    if (!(textarea instanceof HTMLTextAreaElement)) {
      throw new Error(`Report textarea ${index} was not found.`);
    }
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setter?.call(textarea, value);
    textarea.focus();
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => textarea.value === value, `report textarea ${index} value`);
  };
  const clickCheckbox = async (index: number) => {
    await waitFor(
      () => document.querySelectorAll(".fixed input[type='checkbox']").length > index,
      `modal checkbox ${index}`,
    );
    const checkbox = document.querySelectorAll(".fixed input[type='checkbox']")[index];
    if (!(checkbox instanceof HTMLInputElement)) {
      throw new Error(`Report checkbox ${index} was not found.`);
    }
    checkbox.click();
    await waitFor(() => checkbox.checked, `modal checkbox ${index} checked`);
  };

  const previewRegion = '[aria-label="Public issue preview"]';
  const submitLabel = "Submit public issue";
  const openPreview = async () => {
    await clickButton("Preview public issue");
    await waitFor(
      () => document.querySelectorAll(`${previewRegion} pre`).length === 2,
      "public issue preview",
    );
  };
  const expectError = async (message: string, previewRemains: boolean) => {
    await waitFor(
      () => bodyText().includes(message) &&
        findButton(submitLabel)?.disabled === !previewRemains,
      message,
    );
    if (Boolean(document.querySelector(previewRegion)) !== previewRemains) {
      throw new Error("The support issue preview remained in the wrong state after rejection.");
    }
  };

  if (phase === "prepare") {
    await waitFor(
      () => bodyText().includes("Run an agent with /"),
      "initial Chat route",
    );
    location.hash = "/settings/about";
    await waitFor(() => location.hash === "#/settings/about", "About settings hash");
    await waitFor(
      () =>
        bodyText().includes("Settings") &&
        bodyText().includes("Readiness diagnostics"),
      "About settings",
    );
    await clickButton("Report a problem");
    await waitFor(
      () =>
        bodyText().includes("Submit a public GitHub issue") &&
        bodyText().includes("This creates a public GitHub issue") &&
        bodyText().includes("repo-scoped token"),
      "report issue modal",
    );
    await setInput("Smoke report issue");
    await setTextarea(0, "The report issue smoke flow should submit a public GitHub issue.");
    await setTextarea(
      1,
      "1. Open Settings and select About.\n2. Select Report a problem and fill the form.\n3. Confirm public issue creation.",
    );
    await setTextarea(
      2,
      "A public GitHub issue is created after explicit confirmation.",
    );
    await setTextarea(3, "The public issue was not created.");
    await clickButton("Export diagnostics JSON");
    await waitFor(
      () => bodyText().includes("Diagnostics file exported locally"),
      "diagnostics export notice",
    );
    await clickCheckbox(1);
    if (!findButton("Submit public issue")?.disabled) {
      throw new Error("Support issue submission must wait for the diagnostics preview.");
    }
    await openPreview();
    return {};
  }
  if (phase === "show-diagnostics" || phase === "show-preview") {
    const region = document.querySelector(previewRegion);
    if (!region) throw new Error("The smoke report preview was missing during capture.");
    if (phase === "show-preview") {
      region.scrollTop = 0;
      return {};
    }
    const text = region.querySelectorAll("pre")[1]?.firstChild;
    const marker = '"lastRunAt"';
    const offset = text?.textContent?.indexOf(marker) ?? -1;
    if (!(text instanceof Text) || offset < 0) {
      throw new Error("The preview did not show cache schedule diagnostics.");
    }
    const range = document.createRange();
    range.setStart(text, offset);
    range.setEnd(text, offset + marker.length);
    region.scrollTop += range.getBoundingClientRect().top - region.getBoundingClientRect().top - 12;
    return {};
  }
  if (phase === "mismatch") {
    await clickButton(submitLabel);
    await expectError("The support server formatted the report differently.", false);
    return {};
  }
  if (phase === "duplicate-and-size") {
    await openPreview();
    await clickButton(submitLabel);
    await expectError("A matching report was already submitted.", true);
    await clickButton(submitLabel);
    await expectError("The diagnostics are too large to submit.", false);
    return {};
  }
  if (phase === "review") {
    await openPreview();
    return {};
  }
  const [previewTitle, previewBody] = document.querySelectorAll(`${previewRegion} pre`);
  await clickButton("Submit public issue");
  await waitFor(
    () =>
      bodyText().includes("Public GitHub issue #12345 created") &&
      bodyText().includes("Open issue"),
    "public issue created notice",
  );

  return {
    hasSettingsAction: bodyText().includes("Public GitHub issue"),
    hasModalPrivacyCopy: bodyText().includes("This creates a public GitHub issue"),
    hasPublicConfirmation: bodyText().includes("I understand this creates a public GitHub issue"),
    hasCreatedIssueNotice: bodyText().includes("Public GitHub issue #12345 created"),
    preview: { title: previewTitle?.textContent, body: previewBody?.textContent },
  };
}

/** The scheduler task definition, or undefined when the task does not exist. */
function windowsSchedulerTaskXml(): string | undefined {
  try {
    return execFileSync("schtasks.exe", ["/Query", "/TN", WINDOWS_SCHEDULER_TASK, "/XML"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 5_000,
    });
  } catch {
    return undefined;
  }
}

function windowsSchedulerTaskState(): ReturnType<typeof windowsTaskState> {
  return windowsTaskState(windowsSchedulerTaskXml(), existsSync);
}

function isWindowsImageRunning(imageName: string): boolean {
  try {
    const out = execFileSync(
      "tasklist.exe",
      ["/FI", `IMAGENAME eq ${imageName}`, "/FO", "CSV", "/NH"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
    return out.toLowerCase().includes(`"${imageName.toLowerCase()}"`);
  } catch {
    return false;
  }
}

/**
 * Replaces a stale scheduler task. `schtasks /End` returns before the
 * running copy exits, and that copy holds the single-instance lock, so
 * wait (bounded) for its executable to stop before startup continues.
 */
function repairWindowsSchedulerTask(staleBinary: string | undefined): void {
  try {
    execFileSync("schtasks.exe", ["/End", "/TN", WINDOWS_SCHEDULER_TASK], {
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    // Not running.
  }
  registerWindowsSchedulerTask();
  if (!staleBinary) return;
  const imageName = win32.basename(staleBinary);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + 3_000;
  while (isWindowsImageRunning(imageName) && Date.now() < deadline) {
    Atomics.wait(pause, 0, 0, 100);
  }
}

function registerWindowsSchedulerTask(): void {
  const [command, ...args] = schedulerProgramArguments();
  const taskRun = [`"${command}"`, ...args.map((arg) => `"${arg}"`)].join(" ");
  execFileSync(
    "schtasks.exe",
    [
      "/Create",
      "/F",
      "/SC",
      "MINUTE",
      "/MO",
      "1",
      "/TN",
      WINDOWS_SCHEDULER_TASK,
      "/TR",
      taskRun,
    ],
    { stdio: "ignore", windowsHide: true },
  );
}

function removeWindowsSchedulerTask(): void {
  try {
    execFileSync("schtasks.exe", ["/Delete", "/F", "/TN", WINDOWS_SCHEDULER_TASK], {
      stdio: "ignore",
      windowsHide: true,
      timeout: 5_000,
    });
  } catch {
    // Already removed.
  }
}

async function getSchedulerLaunchSettings(): Promise<SchedulerLaunchSettings> {
  if (process.platform === "linux") {
    return {
      supported: false,
      enabled: false,
      detail: "Linux OS scheduler registration is not wired yet.",
    };
  }

  // The LaunchAgent label and Windows task name are per user, not per
  // copy. A development checkout that registered them would take over the
  // installed app's scheduler and its single-instance lock.
  if (!app.isPackaged) {
    return {
      supported: false,
      enabled: false,
      detail: "Background scheduling registers only from an installed build.",
    };
  }

  try {
    const hasTenant = store ? await store.hasConnectedTenant() : false;
    const status = store ? await store.getSchedulerStatus() : undefined;
    const enabled =
      process.platform === "darwin"
        ? macosLaunchAgentState() === "registered"
        : windowsSchedulerTaskState() === "registered";
    return {
      supported: true,
      enabled,
      detail:
        process.platform === "win32"
          ? "Uses Windows Task Scheduler to run due agents while you are signed in to Windows."
          : "Uses a per-user macOS LaunchAgent to run due agents while you are signed in to macOS.",
      requiresTenant: !hasTenant,
      activeScheduleCount: status?.activeScheduleCount,
      lastWakeAt: status?.lastWakeAt,
      lastSuccessAt: status?.lastSuccessAt,
      lastError: status?.lastError,
      nextDueAt: status?.nextDueAt,
      nextDueAgentName: status?.nextDueAgentName,
    };
  } catch (error) {
    return {
      supported: false,
      enabled: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function macosCompanionHelperBundlePath(): string {
  return join(
    dirname(process.execPath),
    "..",
    "Library",
    "LoginItems",
    MACOS_COMPANION_HELPER_APP,
  );
}

function hasPackagedCompanionHelper(): boolean {
  if (process.platform !== "darwin" || !app.isPackaged) return false;
  return existsSync(
    join(
      macosCompanionHelperBundlePath(),
      "Contents",
      "Info.plist",
    ),
  );
}

function companionLoginItemOptions(): LoginItemSettingsOptions | undefined {
  if (!hasPackagedCompanionHelper()) return undefined;
  return {
    type: "loginItemService",
    serviceName: MACOS_COMPANION_LOGIN_ITEM_ID,
  };
}

function getCompanionLaunchSettings(): CompanionLaunchSettings {
  if (process.platform !== "darwin") {
    return {
      supported: false,
      enabled: false,
      detail: "The menu bar companion is bundled for macOS only.",
    };
  }

  try {
    const helperBundled = hasPackagedCompanionHelper();
    const options = companionLoginItemOptions();
    const settings = options
      ? app.getLoginItemSettings(options)
      : app.getLoginItemSettings();
    const enabled =
      settings.openAtLogin ||
      settings.status === "enabled" ||
      settings.status === "requires-approval";
    return {
      supported: true,
      enabled,
      status: settings.status,
      helperBundled,
      startedAtLogin: settings.wasOpenedAtLogin,
      detail:
        settings.status === "requires-approval"
          ? "macOS has registered OpenAdminOS but still requires approval in Login Items before it can start automatically."
          : helperBundled
            ? enabled
              ? "OpenAdminOS Menu Bar Helper starts at login and opens the signed app in menu bar mode."
              : "OpenAdminOS can register the bundled menu bar helper as a macOS Login Item."
            : enabled
              ? "OpenAdminOS starts at login and keeps the menu bar companion available without opening the main window."
              : "OpenAdminOS can start at login and keep the menu bar companion available from the signed app package.",
    };
  } catch (error) {
    return {
      supported: false,
      enabled: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function setCompanionLaunchEnabled(enabled: boolean): CompanionLaunchSettings {
  if (process.platform !== "darwin") {
    throw new Error("The menu bar companion is available on macOS only.");
  }
  const options = companionLoginItemOptions();
  app.setLoginItemSettings(
    options
      ? {
          openAtLogin: enabled,
          ...options,
        }
      : {
          openAtLogin: enabled,
        },
  );
  if (enabled) createMenuBarCompanion();
  return getCompanionLaunchSettings();
}

async function getReleaseDiagnostics(): Promise<ReleaseDiagnostics> {
  const platform =
    process.platform === "darwin"
      ? "macos"
      : process.platform === "win32"
        ? "windows"
        : process.platform === "linux"
          ? "linux"
          : "unknown";
  const notificationPermission =
    process.platform === "darwin" || process.platform === "win32"
      ? "granted"
      : "unknown";
  const sandboxSettings = await getSandboxSettings();
  return {
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    signed: app.isPackaged,
    platform,
    notificationSupported: Notification.isSupported(),
    notificationPermission,
    scheduler: await getSchedulerLaunchSettings(),
    companion: getCompanionLaunchSettings(),
    sandbox: sandboxSettings.diagnostics,
  };
}

async function getSandboxSettings(): Promise<SandboxSettings> {
  const enabled = await store.getSandboxedCodeEnabled();
  applySandboxedCodeEnabled(enabled);
  return {
    enabled,
    diagnostics: await probeMxcSandbox(),
  };
}

async function setSandboxedCodeEnabled(enabled: boolean): Promise<SandboxSettings> {
  await store.setSandboxedCodeEnabled(enabled);
  applySandboxedCodeEnabled(enabled);
  return getSandboxSettings();
}

function applySandboxedCodeEnabled(enabled: boolean): void {
  if (enabled) {
    process.env[OPENADMINOS_MXC_FLAG] = "1";
  } else {
    delete process.env[OPENADMINOS_MXC_FLAG];
  }
}

async function getCompanionSnapshot(): Promise<CompanionSnapshot> {
  const state = await store.getAppState();
  const activeTenant = state.activeTenantId
    ? state.tenants.find((tenant) => tenant.id === state.activeTenantId) ?? null
    : null;
  const endpoint = state.providers.find((provider) => provider.id === state.activeProviderId);
  const activeModel = resolveProviderDefaultModel(endpoint, state.activeModelByProviderId).model;
  const activeProvider = providerForModel(endpoint, activeModel);
  const ollamaDestination = hostedOllamaDestination(activeProvider, activeModel);
  const scheduler = await getSchedulerLaunchSettings();
  const cacheStatus = activeTenant
    ? await store.getGraphCacheStatus(activeTenant.id).catch(() => null)
    : null;
  const refreshedAt = cacheStatus?.resources
    .map((resource) => resource.refreshedAt)
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const nowMs = Date.now();
  const inFlight = state.runs
    .filter((run) =>
      run.status === "queued" ||
      run.status === "running" ||
      run.status === "awaiting-confirmation"
    )
    .slice(0, 5)
    .map((run) => ({
      id: run.id,
      kind: "run" as const,
      label: agentNameForRun(state.installedAgents, run),
      status: run.status,
      route: `/runs/${run.id}`,
    }));
  const upcomingSchedules = companionUpcomingSchedules(state);
  const recentActivity = state.runs
    .filter((run) => run.status !== "failed")
    .slice(0, 6)
    .map((run) => ({
      id: run.id,
      label: agentNameForRun(state.installedAgents, run),
      status: run.status,
      queuedAt: run.queuedAt,
      ...(run.summary ? { summary: run.summary } : {}),
      route: `/runs/${run.id}`,
    }));

  return {
    activeTenant: activeTenant
      ? { id: activeTenant.id, displayName: activeTenant.displayName }
      : null,
    provider: activeProvider
      ? {
          id: activeProvider.id,
          label: activeProvider.name,
          isLocal: activeProvider.isLocal,
          trustLabel: state.trust.label,
          ...(ollamaDestination ? { ollamaDestination } : {}),
          ...(activeModel ? { model: activeModel } : {}),
          status: activeProvider.status,
        }
      : null,
    cache: {
      ...(refreshedAt ? { latestRefreshAt: refreshedAt } : {}),
      stale: !refreshedAt || nowMs - Date.parse(refreshedAt) > 24 * 60 * 60 * 1000,
      refreshing: false,
    },
    scheduler,
    companion: getCompanionLaunchSettings(),
    inFlight,
    upcomingSchedules,
    recentActivity,
    attention: [],
  };
}

async function runDueReadSchedules(): Promise<CompanionRunDueReadSchedulesResult> {
  const state = await store.getAppState();
  const nowMs = Date.now();
  return runDueCompanionSchedules(state, nowMs, {
    startScheduledRun: async (agent) => {
      const run = await store.startRun(agent.slug, { trigger: "schedule" }, { dueSchedule: agent.schedule });
      if (run.status === "failed") throw new Error(run.summary ?? run.error);
    },
  });
}

function agentNameForRun(
  agents: Array<{ slug: string; name: string }>,
  run: RunRecord,
): string {
  return agents.find((agent) => agent.slug === run.agentSlug)?.name ?? run.agentSlug;
}

async function exportSupportBundle(
  input: SupportBundleInput,
): Promise<{ canceled: boolean; filePath?: string }> {
  if (supportBundleExportFile) {
    const { diagnostics } = await createSupportBundle(input);
    await writeFile(supportBundleExportFile, JSON.stringify(diagnostics, null, 2), "utf8");
    return { canceled: false, filePath: supportBundleExportFile };
  }

  const parent = mainWindow ?? undefined;
  const defaultPath = `openadminos-diagnostics-${new Date()
    .toISOString()
    .replace(/[:.]/g, "-")}.json`;
  const result = parent
    ? await dialog.showSaveDialog(parent, {
        title: "Export diagnostics",
        defaultPath,
        filters: [{ name: "JSON diagnostics", extensions: ["json"] }],
      })
    : await dialog.showSaveDialog({
        title: "Export diagnostics",
        defaultPath,
        filters: [{ name: "JSON diagnostics", extensions: ["json"] }],
      });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  const { diagnostics } = await createSupportBundle(input);
  await writeFile(result.filePath, JSON.stringify(diagnostics, null, 2), "utf8");
  return { canceled: false, filePath: result.filePath };
}

const submittingSupportIssues = new WeakSet<WebContents>();
const supportIssuePreviews = new WeakMap<
  WebContents,
  ReturnType<typeof prepareSupportIssue>
>();

async function prepareSupportIssue(input: SupportIssuePreviewInput) {
  const bundle = input.includeDiagnostics ? await createSupportBundle(input) : undefined;
  const payload = {
    issue: {
      title: input.title,
      description: input.description,
      stepsToReproduce: input.stepsToReproduce,
      expectedBehavior: input.expectedBehavior,
      actualBehavior: input.actualBehavior,
      source: input.source ?? "sidebar",
      appVersion: app.getVersion(),
    },
    diagnostics: bundle?.diagnostics,
  };
  const formatted = formatSupportIssue(payload, bundle?.publicAgentSlugs);
  if ("error" in formatted) throw new Error(formatted.error);

  const { title, body } = formatted.payload;
  return {
    input: JSON.stringify(input),
    payload,
    preview: { previewId: randomUUID(), title, body },
  };
}

async function previewSupportIssue(
  sender: WebContents,
  input: SupportIssuePreviewInput,
): Promise<SupportIssuePreview> {
  const pending = prepareSupportIssue(input);
  supportIssuePreviews.set(sender, pending);
  return (await pending).preview;
}

async function submitSupportIssue(
  sender: WebContents,
  { confirmPublic, previewId, ...input }: SupportIssueSubmissionInput,
): Promise<SupportIssueSubmissionResult> {
  const baseUrl = supportApiBaseUrl();
  if (!baseUrl) {
    throw new Error("Support issue endpoint is not configured in this build.");
  }

  if (submittingSupportIssues.has(sender)) {
    throw new Error("A support report is already being submitted. Wait for the result.");
  }

  submittingSupportIssues.add(sender);
  try {
    const pending = previewId ? supportIssuePreviews.get(sender) : undefined;
    const reviewed = await pending;
    if (
      (input.includeDiagnostics || previewId) &&
      (pending !== supportIssuePreviews.get(sender) ||
        reviewed?.preview.previewId !== previewId ||
        reviewed?.input !== JSON.stringify(input))
    ) {
      throw new Error("Open the current public issue preview before submitting.");
    }
    const { payload, preview } = reviewed ?? (await prepareSupportIssue(input));
    const result = await postSupportIssue(baseUrl, {
      confirmPublic,
      ...payload,
      ...(reviewed ? { previewDigest: supportIssuePreviewDigest(preview.title, preview.body) } : {}),
    });
    if (pending && pending === supportIssuePreviews.get(sender)) {
      supportIssuePreviews.delete(sender);
    }
    return result;
  } finally {
    submittingSupportIssues.delete(sender);
  }
}

async function postSupportIssue(baseUrl: string, body: unknown): Promise<SupportIssueSubmissionResult> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/support-issues`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const problem = error instanceof Error && error.name === "TimeoutError"
      ? "The support server did not respond in time."
      : "OpenAdminOS could not reach the support server.";
    throw new Error(`${problem} Check recent GitHub issues before trying again.`);
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const error = parsed && typeof parsed === "object" && "error" in parsed ? parsed.error : undefined;
    throw new Error(supportSubmissionError(response.status, error));
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    !("issueUrl" in parsed) ||
    typeof parsed.issueUrl !== "string" ||
    !("issueNumber" in parsed) ||
    typeof parsed.issueNumber !== "number"
  ) {
    throw new Error("The support server returned an invalid response. Check recent GitHub issues before trying again.");
  }

  return {
    issueUrl: parsed.issueUrl,
    issueNumber: parsed.issueNumber,
  };
}

function supportSubmissionError(status: number, error: unknown): string {
  if (status === 409) {
    if (error === "The server formatted the report differently. Update OpenAdminOS and review the report again.") {
      return SUPPORT_PREVIEW_MISMATCH;
    }
    if (error === "A matching support issue was already submitted recently.") {
      return "A matching report was already submitted. Look for it in recent OpenAdminOS GitHub issues.";
    }
    return "The support server reported a conflict. Check recent GitHub issues before trying again.";
  }
  if (status === 413) {
    return error === "Diagnostics payload is too large."
      ? SUPPORT_DIAGNOSTICS_TOO_LARGE
      : "The report is too large to submit. Shorten the report text or clear the diagnostics checkbox, then try again.";
  }
  if (status === 429) {
    return "The support server received too many reports. Wait an hour before trying again.";
  }
  if (status === 400) {
    return "The support server rejected the report. Check the title and description, then review the preview again.";
  }
  return `The support server could not create the GitHub issue (HTTP ${status}). Check recent GitHub issues before trying again.`;
}

function supportApiBaseUrl(): string {
  if (typeof process.env.OPENAGENTS_STATS_API === "string") {
    return process.env.OPENAGENTS_STATS_API;
  }
  return app.isPackaged ? DEFAULT_SUPPORT_API_URL : "";
}

async function createSupportBundle(input: SupportBundleInput) {
  const state = await store.getAppState();
  const releaseDiagnostics = await getReleaseDiagnostics();
  const activeScheduleCount =
    state.schedulerStatus?.activeScheduleCount ?? releaseDiagnostics.scheduler.activeScheduleCount;
  const activeProvider = state.providers.find(
    (provider) => provider.id === state.activeProviderId,
  );
  const runFailures = state.runs
    .filter((run) => run.status === "failed")
    .sort(
      (a, b) =>
        Date.parse(b.finishedAt ?? b.queuedAt) -
        Date.parse(a.finishedAt ?? a.queuedAt),
    )
    .slice(0, 5);

  const publicAgentSlugs = publicSupportAgentSlugs(state);
  const agentLabel = (slug: string) => publicAgentSlugs.has(slug) ? slug : "local";
  const inputAgentSlug = state.runs.find(({ id }) => id === input.runId)?.agentSlug ?? input.agentSlug;
  const createdAtMs = Date.now();
  const age = (value: unknown, due = false) => bucketSupportAge(value, createdAtMs, due);

  const diagnostics = {
    schemaVersion: 2,
    createdAt: new Date(createdAtMs).toISOString().slice(0, 10),
    notice:
      "Generated locally by OpenAdminOS for support review. Exported files stay local; public issue submission sends this summary only after explicit confirmation.",
    issueContext: {
      source: input.source ?? "sidebar",
      hasStepsToReproduce: Boolean(input.stepsToReproduce?.trim()),
      hasExpectedBehavior: Boolean(input.expectedBehavior?.trim()),
      hasActualBehavior: Boolean(input.actualBehavior?.trim()),
      agentSlug: inputAgentSlug ? agentLabel(inputAgentSlug) : undefined,
    },
    app: {
      version: releaseDiagnostics.appVersion,
      packaged: releaseDiagnostics.packaged,
      signed: releaseDiagnostics.signed,
      platform: releaseDiagnostics.platform,
      processPlatform: process.platform,
      processArch: process.arch,
      osArch: osArch(),
      osRelease: osRelease(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8,
    },
    privacy: {
      tenantIdentifiersIncluded: false,
      promptsIncluded: false,
      graphResponsesIncluded: false,
      runResultsIncluded: false,
      runLogsIncluded: false,
      screenshotsIncluded: false,
      automaticUploadByOpenAdminOS: false,
      publicIssueSubmissionRequiresConfirmation: true,
    },
    state: {
      activeProvider: activeProvider
        ? {
            id: activeProvider.id,
            isLocal: activeProvider.isLocal,
            status: activeProvider.status,
            modelCount: bucketSupportCount(activeProvider.models.length),
            hasDefaultModel: Boolean(activeProvider.defaultModel),
            detailCategory: classifyDiagnosticText(activeProvider.detail),
          }
        : null,
      providers: state.providers.map((provider) => ({
        id: provider.id,
        isLocal: provider.isLocal,
        status: provider.status,
        modelCount: bucketSupportCount(provider.models.length),
        hasDefaultModel: Boolean(provider.defaultModel),
        detailCategory: classifyDiagnosticText(provider.detail),
      })),
      tenants: {
        connectedCount: bucketSupportCount(state.tenants.length),
        hasActiveTenant: Boolean(state.activeTenantId),
      },
      agents: {
        installedCount: bucketSupportCount(state.installedAgents.length),
        registryCount: bucketSupportCount(state.registryAgents.length),
        scheduledCount: bucketSupportCount(
          state.installedAgents.filter((agent) => agent.schedule?.enabled === true).length,
        ),
      },
      registry: {
        sourceKind:
          state.registrySource === DEFAULT_REGISTRY_SOURCE ? "official" : "custom",
        lastRefresh: age(state.lastRegistryRefresh),
        refreshErrorCategory: classifyDiagnosticText(state.registryRefreshError),
        installCountsEnabled: state.automaticNetworkRequestsEnabled && state.registryInstallCountsEnabled,
      },
      scheduler: {
        supported: state.schedulerStatus?.supported ?? releaseDiagnostics.scheduler.supported,
        enabled: releaseDiagnostics.scheduler.enabled,
        requiresTenant: releaseDiagnostics.scheduler.requiresTenant,
        activeScheduleCount:
          activeScheduleCount === undefined ? undefined : bucketSupportCount(activeScheduleCount),
        lastWakeAt: age(state.schedulerStatus?.lastWakeAt ?? releaseDiagnostics.scheduler.lastWakeAt),
        lastSuccessAt: age(state.schedulerStatus?.lastSuccessAt ?? releaseDiagnostics.scheduler.lastSuccessAt),
        nextDueAt: age(state.schedulerStatus?.nextDueAt ?? releaseDiagnostics.scheduler.nextDueAt, true),
        lastErrorCategory: classifyDiagnosticText(
          state.schedulerStatus?.lastError ?? releaseDiagnostics.scheduler.lastError,
        ),
      },
      companion: {
        supported: releaseDiagnostics.companion.supported,
        enabled: releaseDiagnostics.companion.enabled,
        status: releaseDiagnostics.companion.status,
        helperBundled: releaseDiagnostics.companion.helperBundled,
        startedAtLogin: releaseDiagnostics.companion.startedAtLogin,
      },
      runs: summarizeRuns(state.runs, createdAtMs),
      recentFailures: runFailures.map((run) => ({
        agentSlug: agentLabel(run.agentSlug),
        trigger: run.trigger ?? "manual",
        providerId: run.providerId,
        queuedAt: age(run.queuedAt),
        finishedAt: age(run.finishedAt),
        failedStepCount: bucketSupportCount(
          run.steps.filter((step) => step.status === "failed").length,
        ),
        errorLogCount: bucketSupportCount(
          run.logs.filter((log) => log.level === "error").length,
        ),
        errorCategory: classifyDiagnosticText(run.error),
      })),
      graphCache: await graphCacheDiagnostics(state.activeTenantId, createdAtMs),
    },
    excluded:
      [
        "tenant ids, tenant names, tenant domains, account usernames, and UPNs",
        "Microsoft Graph response bodies and cached rows",
        "LLM prompts, LLM outputs, chat transcripts, run reports, and raw run logs",
        "provider API keys, MSAL tokens, keychain values, local SQLite databases",
        "screenshots and session replay",
      ],
  };
  return { diagnostics, publicAgentSlugs };
}

async function graphCacheDiagnostics(activeTenantId: string | undefined, createdAtMs: number) {
  if (!activeTenantId) {
    return { available: false, reason: "no-active-tenant" };
  }
  try {
    const cache = await store.getGraphCacheStatus(activeTenantId);
    return {
      available: true,
      resourceCount: bucketSupportCount(cache.resources.length),
      schedule: cache.schedule
        ? {
            enabled: cache.schedule.enabled,
            intervalMinutes: bucketSupportCount(cache.schedule.intervalMinutes),
            updatedAt: bucketSupportAge(cache.schedule.updatedAt, createdAtMs),
            lastRunAt: bucketSupportAge(cache.schedule.lastRunAt, createdAtMs),
            lastSuccessAt: bucketSupportAge(cache.schedule.lastSuccessAt, createdAtMs),
            nextRunAt: bucketSupportAge(cache.schedule.nextRunAt, createdAtMs, true),
            lastErrorCategory: classifyDiagnosticText(cache.schedule.lastError),
          }
        : undefined,
      resources: cache.resources.map((resource) => ({
        resource: resource.resource,
        rows: bucketSupportCount(resource.rows),
        pages: resource.pages === undefined ? undefined : bucketSupportCount(resource.pages),
        pageLimitReached: resource.pageLimitReached,
        refreshedAt: bucketSupportAge(resource.refreshedAt, createdAtMs),
        scopeCount: bucketSupportCount(resource.scopeSet.length),
        lastErrorCategory: classifyDiagnosticText(resource.lastError),
      })),
    };
  } catch (error) {
    return {
      available: false,
      reason: "status-unavailable",
      errorCategory: classifyDiagnosticText(error),
    };
  }
}

function summarizeRuns(runs: RunRecord[], createdAtMs: number) {
  const byStatus: Record<RunRecord["status"], number> = {
    queued: 0,
    running: 0,
    "awaiting-confirmation": 0,
    completed: 0,
    planned: 0,
    failed: 0,
    rejected: 0,
    cancelled: 0,
  };
  const byTrigger: Record<"manual" | "schedule", number> = {
    manual: 0,
    schedule: 0,
  };
  let latestRunAt: string | undefined;

  for (const run of runs) {
    byStatus[run.status] += 1;
    byTrigger[run.trigger ?? "manual"] += 1;
    const stamp = run.finishedAt ?? run.startedAt ?? run.queuedAt;
    if (!latestRunAt || Date.parse(stamp) > Date.parse(latestRunAt)) {
      latestRunAt = stamp;
    }
  }

  return {
    total: bucketSupportCount(runs.length),
    byStatus: Object.fromEntries(
      Object.entries(byStatus).map(([status, count]) => [status, bucketSupportCount(count)]),
    ),
    byTrigger: Object.fromEntries(
      Object.entries(byTrigger).map(([trigger, count]) => [trigger, bucketSupportCount(count)]),
    ),
    latestRunAt: bucketSupportAge(latestRunAt, createdAtMs),
  };
}

function classifyDiagnosticText(value: unknown): string | undefined {
  const text = redactedDiagnosticText(value, 500).toLowerCase();
  if (!text) return undefined;
  if (/ollama/.test(text)) return "ollama";
  if (/codex|openai/.test(text)) return "openai-codex";
  if (/apple foundation|foundation model/.test(text)) return "apple-foundation";
  if (/401|unauthor|expired|interaction_required|token/.test(text)) return "auth";
  if (/403|forbidden|insufficient|scope|consent/.test(text)) return "permission";
  if (/429|throttl|rate limit/.test(text)) return "rate-limit";
  if (/timeout|timed out|abort/.test(text)) return "timeout";
  if (/network|offline|econn|enotfound|fetch|dns/.test(text)) return "network";
  if (/yaml|manifest|schema|invalid|parse/.test(text)) return "validation";
  if (/scheduler|launchagent|task scheduler|launchctl/.test(text)) return "scheduler";
  if (/registry|github|manifesturl/.test(text)) return "registry";
  return "other";
}

function redactedDiagnosticText(value: unknown, maxLength: number): string {
  const raw =
    value instanceof Error
      ? value.message
      : typeof value === "string"
        ? value
        : "";
  if (!raw.trim()) return "";
  const home = app.getPath("home");
  return raw
    .replaceAll(home, "~")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, "[guid]")
    .replace(/\b[A-Za-z0-9-]+\.onmicrosoft\.com\b/gi, "[tenant-domain]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url]")
    .replace(/\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/g, "[domain]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

async function setSchedulerLaunchEnabled(enabled: boolean): Promise<SchedulerLaunchSettings> {
  if (process.platform === "linux" || !app.isPackaged) {
    return getSchedulerLaunchSettings();
  }

  if (enabled && !(await store.hasConnectedTenant())) {
    throw new Error(
      "Connect at least one Microsoft 365 tenant before enabling scheduled background runs.",
    );
  }

  if (enabled) schedulerCleanup.keep();
  if (process.platform === "darwin") {
    if (enabled) writeMacosLaunchAgent();
    else removeMacosLaunchAgent();
  } else if (process.platform === "win32") {
    if (enabled) registerWindowsSchedulerTask();
    else removeWindowsSchedulerTask();
  }

  return getSchedulerLaunchSettings();
}

async function registerSchedulerIfReady(trigger: "tenant" | "schedule"): Promise<void> {
  try {
    if (!(await store.hasConnectedTenant())) return;
    if (!(await store.hasEnabledBackgroundWork())) return;
    schedulerCleanup.keep();
    const settings = await getSchedulerLaunchSettings();
    if (!settings.supported || settings.enabled) return;
    await setSchedulerLaunchEnabled(true);
  } catch (error) {
    console.warn(`[scheduler] OS registration after ${trigger} failed:`, error);
  }
}

const schedulerCleanup = idleSchedulerCleanup({
  launchedByAgent: process.platform === "darwin" && isBackgroundSchedulerLaunch,
  hasWork: () => store.hasEnabledBackgroundWork(),
  remove: () => {
    try {
      if (process.platform === "darwin" && macosLaunchAgentState() !== "registered") return;
      removeSchedulerRegistration(undefined, "idle");
    } catch (error) {
      console.warn("[scheduler] OS unregistration after schedule removal failed:", error);
    }
  },
});
app.on("quit", () => schedulerCleanup.quit());

async function unregisterSchedulerIfUnused(): Promise<void> {
  if (!app.isPackaged || process.platform === "linux") return;
  try {
    await schedulerCleanup.check();
  } catch (error) {
    console.warn("[scheduler] OS unregistration after schedule removal failed:", error);
  }
}

function showRunNotification(run: RunRecord): void {
  if (!Notification.isSupported()) {
    console.warn("[notification] OS notifications are not supported on this system.");
    return;
  }

  // Skip notifications if the user is already focused on the app because they
  // will see the result without being interrupted. Scheduled runs are
  // the exception: they are ambient background work, so completion/failure
  // should still surface.
  if (run.trigger !== "schedule" && mainWindow && mainWindow.isFocused()) return;

  const title = runNotificationTitle(run);
  const notification = new Notification({
    id: run.id,
    groupId: run.agentSlug,
    title,
    subtitle: run.agentSlug,
    body: notificationBodyForRun(run),
    silent: false,
  });

  activeNotifications.add(notification);
  const release = () => activeNotifications.delete(notification);
  notification.on("show", () => {
    console.info(`[notification] shown for run ${run.id}`);
  });
  notification.on("failed", (_event, error) => {
    console.warn(`[notification] failed for run ${run.id}: ${error}`);
    release();
  });
  notification.on("close", release);
  notification.on("click", () => {
    release();
    requestMainWindow(`/runs/${encodeURIComponent(run.id)}`);
  });
  notification.show();
}

async function maybeShowRunNotification(run: RunRecord): Promise<void> {
  if (run.trigger === "schedule") {
    const schedule = await store.getAgentSchedule(run.agentSlug);
    if (!shouldNotifyScheduledRun(run, schedule)) return;
  }

  showRunNotification(run);
}

/**
 * Drive a registry index refresh from a non-user trigger (startup,
 * 6h interval, or window focus). On a successful fetch with a newly
 * stamped timestamp, push `openadminos:registry-refreshed` to the
 * renderer so the Agent Hub state can swap in the new list without
 * the user clicking refresh. Failures are silent. The user only
 * sees an error when they manually click refresh.
 */
async function refreshRegistryInBackground(
  trigger: "startup" | "interval" | "focus",
): Promise<void> {
  // No background refresh while a reset is requested: it writes the cache.
  if (localResetRequested) return;
  // CI smoke runs use local agents and the seeded Office registry cache.
  if (isSmokeLaunch) return;
  lastBackgroundRefreshAt = Date.now();
  try {
    const result = await store.initRegistry("automatic");
    if (result.error || result.fromCache) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send("openadminos:registry-refreshed", {
      trigger,
      cachedAt: result.cachedAt,
    });
  } catch {
    // Background refresh failures are intentionally swallowed.
  }
}

function openExternalUrl(url: string): void {
  try {
    const parsed = new URL(url);

    if (allowedExternalProtocols.has(parsed.protocol)) {
      if (capturedExternalUrlFile) {
        writeFileSync(capturedExternalUrlFile, parsed.toString(), "utf8");
        return;
      }
      void shell.openExternal(parsed.toString());
    }
  } catch {
    // Ignore malformed navigation targets from untrusted renderer input.
  }
}

function isAllowedAppNavigation(url: string): boolean {
  try {
    const parsed = new URL(url);

    if (app.isPackaged) {
      const rendererDistUrl = pathToFileURL(
        join(app.getAppPath(), "dist"),
      ).toString();
      const rendererBaseUrl = rendererDistUrl.endsWith("/")
        ? rendererDistUrl
        : `${rendererDistUrl}/`;

      return parsed.protocol === "file:" && parsed.toString().startsWith(rendererBaseUrl);
    }

    return parsed.origin === new URL(devServerUrl).origin;
  } catch {
    return false;
  }
}

/**
 * Loads the kept schedule placements and installs the store's check: a
 * schedule a team features place runs, or ran when last known, does not
 * run here as well.
 */
function installSchedulePlacements(userDataDir: string): SchedulePlacementMemory {
  const placements = new SchedulePlacementMemory(join(userDataDir, "enterprise", "placements.json"), undefined, () => store.installedAgentIdsNow());
  schedulePlacements = placements;
  store.setScheduleRunsElsewhere((agentId) => {
    const placement = placements.placementFor(agentId);
    if (!placement) return undefined;
    return { ...placement, teamFeaturesOff: enterprise?.status().active !== true };
  });
  return placements;
}

/**
 * Checks the licence and, only when it is valid, loads the team features
 * module. Without a valid licence this reads one file and does nothing else.
 */
async function startEnterprise(userDataDir: string): Promise<void> {
  const placements = schedulePlacements ?? installSchedulePlacements(userDataDir);
  const files = enterpriseFiles(userDataDir);
  const notify = () => mainWindow?.webContents.send("openadminos:enterprise-status-changed");
  const log = (level: "info" | "warn" | "error", message: string, fields?: Readonly<Record<string, string | number | boolean>>) =>
    console[level](`[enterprise] ${message}`, fields ?? {});
  // Lent to an active module only. The service holds the sandbox keys and
  // verification in this process and is created on the first sandbox call.
  const sandboxes = createSandboxCapabilities({
    organizations: () => store.listConnectedOrganizations(),
    catalog: async () => readOnlyCatalog(),
    createService: () => {
      const rootDir = join(userDataDir, "sandboxes");
      return new SandboxService({
        rootDir,
        secrets: new SafeStorageProviderSecretStore(join(rootDir, "secrets")).forProvider("desktop"),
        organizations: () => store.listConnectedOrganizations(),
        catalog: async () => readOnlyCatalog(),
        withTenantLease: (tenantId, work) => store.withSandboxTenantLease(tenantId, work),
        importRuns: (runs) => store.importSandboxRuns(runs),
        attestRuns: (entries) => store.attestSandboxRuns(entries),
        recordAudit: (events) => store.recordSandboxAuditEvents(events),
      });
    },
  });
  app.on("will-quit", () => sandboxes.close());
  const service = createEnterpriseService({
    load: () =>
      loadEnterprise({
        readLicenceToken: files.readLicenceToken,
        now: () => Date.now(),
        resolveModule: (specifier) => resolveInstalledModule(specifier, (name) => import.meta.resolve(name)),
        importModule: (url) => import(url),
        ipc: ipcMainRegistrar(ipcMain, requireTrustedIpcSender),
        storage: files.storage,
        log,
        onChange: notify,
        capabilities: {
          ...sandboxes.capabilities,
          placements: {
            publish: (update) => placements.publish(update),
            begin: (agentId, placement) => placements.begin(agentId, placement),
            settle: (agentId, outcome) => placements.settle(agentId, outcome),
          },
          // The host turns the schedule here off or on after a module moved it; the module never reaches this.
          localSchedules: {
            intervalOf: (agentId) => store.agentScheduleInterval(agentId),
            organizationOf: (agentId) => store.agentScheduleOrganization(agentId),
            setEnabled: (agentId, enabled) => store.setAgentScheduleEnabled(agentId, enabled),
            beginMove: (agentId) => store.beginScheduleMove(agentId),
            endMove: (agentId) => store.endScheduleMove(agentId),
          },
        },
      }),
    notify,
    log,
  });
  enterprise = service;
  // The service stores the final runtime and notifies the window for every outcome.
  const runtime = await service.start();
  if (runtime.outcome.kind !== "active") return;
  // A clock that moved while the device slept is checked on wake, not at
  // the next timer step.
  powerMonitor.on("resume", () => service.recheck());
  // Quit waits for the module to stop; deactivate is bounded to two seconds.
  let stopping = false;
  app.on("will-quit", (event) => {
    if (stopping) return;
    stopping = true;
    event.preventDefault();
    void runtime.deactivate().finally(() => app.quit());
  });
}

function requireTrustedIpcSender(event: IpcMainInvokeEvent): void {
  if (confirmationSession && event.sender.session === confirmationSession) {
    throw new Error("Open the main window to use this action.");
  }
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  if (!isAllowedAppNavigation(senderUrl)) {
    throw new Error("Rejected IPC call from an untrusted renderer frame.");
  }
}

function handleTrusted<TArgs extends unknown[], TResult>(
  handler: (event: IpcMainInvokeEvent, ...args: TArgs) => TResult,
): (event: IpcMainInvokeEvent, ...args: TArgs) => TResult {
  return (event, ...args) => {
    requireTrustedIpcSender(event);
    return handler(event, ...args);
  };
}

function requireAgentSlug(value: unknown, name = "agentSlug"): string {
  const slug = requireBoundedString(value, name, 128);
  if (!agentSlugPattern.test(slug)) {
    throw new Error(`${name} must be a lowercase agent slug.`);
  }
  return slug;
}

function optionalBoundedString(
  value: unknown,
  name: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requireBoundedString(value, name, maxLength);
}

function optionalTextString(
  value: unknown,
  name: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error(`${name} must be a string.`);
  }
  if (value.length > maxLength) {
    throw new Error(`${name} is too long.`);
  }
  return value;
}

function boundedTextString(
  value: unknown,
  name: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new Error(`${name} must be a string.`);
  }
  if (value.length > maxLength) {
    throw new Error(`${name} is too long.`);
  }
  return value;
}

function validateAzureOpenAIConfigInput(
  value: unknown,
): SetAzureOpenAIProviderConfigInput {
  if (!isPlainRecord(value)) {
    throw new Error("Azure OpenAI config must be an object.");
  }
  const input: SetAzureOpenAIProviderConfigInput = {
    endpoint: boundedTextString(value.endpoint, "Azure OpenAI endpoint", 500),
    deployment: boundedTextString(value.deployment, "Azure OpenAI deployment", 200),
    apiVersion: boundedTextString(value.apiVersion, "Azure OpenAI API version", 64),
  };
  if (Object.prototype.hasOwnProperty.call(value, "apiKey")) {
    if (value.apiKey === null) {
      input.apiKey = null;
    } else {
      input.apiKey = boundedTextString(value.apiKey, "Azure OpenAI API key", 20_000);
    }
  }
  return input;
}

function validateSetRegistrySourceOptions(
  value: unknown,
): { confirmExternalSource?: boolean } {
  if (value === undefined || value === null) return {};
  if (!isPlainRecord(value)) {
    throw new Error("registry source options must be an object.");
  }
  return value.confirmExternalSource === true
    ? { confirmExternalSource: true }
    : {};
}

function validateJsonRecord(
  value: unknown,
  name: string,
  maxBytes: number,
): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    throw new Error(`${name} must be an object.`);
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${name} must be JSON-serializable.`);
  }
  if (serialized === undefined) {
    throw new Error(`${name} must be JSON-serializable.`);
  }
  if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
    throw new Error(`${name} is too large.`);
  }
  return value;
}

function validateConnectorSecretValue(value: unknown): string | null {
  if (value === null) return null;
  return requireBoundedString(value, "connector secret", 20_000);
}

function validateConnectorDecision(value: unknown): PendingConnectorDecision {
  if (!isPlainRecord(value)) {
    throw new Error("connector decision must be an object.");
  }
  if (value.approved === true) {
    return { approved: true };
  }
  if (value.approved === false) {
    return {
      approved: false,
      reason: requireBoundedString(value.reason, "connector decision reason", 500),
    };
  }
  throw new Error("connector decision must include approved true or false.");
}

function validateAgentUpdateOptions(
  value: unknown,
): { confirmTrustChanges?: boolean } | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainRecord(value)) {
    throw new Error("agent update options must be an object.");
  }
  return value.confirmTrustChanges === true
    ? { confirmTrustChanges: true }
    : {};
}

function validateActiveModel(value: unknown): string | null {
  if (value === null) return null;
  return requireBoundedString(value, "model", 256);
}

function validateStartRunOptions(value: unknown): StartRunOptions | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainRecord(value)) {
    throw new Error("start run options must be an object.");
  }
  const options: StartRunOptions = {};
  if (value.skillQuestion !== undefined) {
    options.skillQuestion = requireBoundedString(value.skillQuestion, "Question", 500);
  }
  if (value.chatRequestId !== undefined) options.chatRequestId = requireBoundedString(value.chatRequestId, "startRun.chatRequestId", 80);
  if (value.chatParentRunId !== undefined) options.chatParentRunId = requireBoundedString(value.chatParentRunId, "startRun.chatParentRunId", 256);
  if (value.rbacAuditRunId !== undefined) options.rbacAuditRunId = requireBoundedString(value.rbacAuditRunId, "startRun.rbacAuditRunId", 256);
  if (value.dryRun !== undefined) {
    if (typeof value.dryRun !== "boolean") throw new Error("startRun.dryRun must be a boolean.");
    options.dryRun = value.dryRun;
  }
  if (value.runForRealOfRunId !== undefined) options.runForRealOfRunId = requireBoundedString(value.runForRealOfRunId, "startRun.runForRealOfRunId", 256);
  if (value.retryOfRunId !== undefined) options.retryOfRunId = requireBoundedString(value.retryOfRunId, "startRun.retryOfRunId", 256);
  if (value.undoRunId !== undefined) options.undoRunId = requireBoundedString(value.undoRunId, "startRun.undoRunId", 256);
  if (value.undoReviewId !== undefined) options.undoReviewId = requireBoundedString(value.undoReviewId, "startRun.undoReviewId", 80);
  if (value.tenantId !== undefined) {
    options.tenantId = requireBoundedString(value.tenantId, "startRun.tenantId", 256);
  }
  if (value.expectNoTenant !== undefined) {
    if (value.expectNoTenant !== true) throw new Error("startRun.expectNoTenant must be true when present.");
    if (options.tenantId !== undefined) throw new Error("startRun.expectNoTenant cannot be combined with a tenant.");
    options.expectNoTenant = true;
  }
  if (value.expectedOllamaCloud !== undefined) {
    if (typeof value.expectedOllamaCloud !== "boolean") throw new Error("startRun.expectedOllamaCloud must be a boolean.");
    options.expectedOllamaCloud = value.expectedOllamaCloud;
  }
  if (value.requireOnDeviceModel !== undefined) {
    if (value.requireOnDeviceModel !== true) throw new Error("startRun.requireOnDeviceModel must be true when present.");
    options.requireOnDeviceModel = true;
  }
  if (value.bindProviderEndpoint !== undefined) {
    if (value.bindProviderEndpoint !== true) throw new Error("startRun.bindProviderEndpoint must be true when present.");
    options.bindProviderEndpoint = true;
  }
  if (value.expectedProviderDestination !== undefined) {
    options.expectedProviderDestination = requireBoundedString(value.expectedProviderDestination, "startRun.expectedProviderDestination", 64);
  }
  if (value.providerId !== undefined) {
    options.providerId = validateProviderId(value.providerId, "startRun.providerId");
  }
  if (value.model !== undefined) {
    options.model = requireBoundedString(value.model, "startRun.model", 256);
  }
  if (value.trigger !== undefined) {
    if (value.trigger !== "manual" && value.trigger !== "schedule") {
      throw new Error("startRun.trigger must be manual or schedule.");
    }
    options.trigger = value.trigger;
  }
  if (value.source !== undefined) {
    if (!isPlainRecord(value.source)) {
      throw new Error("startRun.source must be an object.");
    }
    if (value.source.type !== "intune-chat") {
      throw new Error("startRun.source.type is not supported.");
    }
    options.source = {
      type: "intune-chat",
      conversationId: requireBoundedString(
        value.source.conversationId,
        "startRun.source.conversationId",
        256,
      ),
      ...(value.source.messageId !== undefined
        ? {
            messageId: requireBoundedString(
              value.source.messageId,
              "startRun.source.messageId",
              256,
            ),
          }
        : {}),
    };
  }
  return options;
}

function validateAgentTeamsDelivery(value: unknown): AgentTeamsDelivery | null {
  if (value === null) return null;
  if (!isPlainRecord(value)) {
    throw new Error("agent Teams delivery must be an object or null.");
  }
  const delivery: AgentTeamsDelivery = {
    enabled: value.enabled === true,
  };
  for (const key of [
    "useDefaultTarget",
    "includeManualRuns",
    "includeScheduledRuns",
    "notifyOnSuccess",
    "notifyOnFailure",
    "notifyOnChangeOnly",
  ] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== "boolean") {
        throw new Error(`agent Teams delivery ${key} must be a boolean.`);
      }
      delivery[key] = value[key];
    }
  }
  for (const key of ["teamId", "channelId", "teamName", "channelName"] as const) {
    if (value[key] !== undefined) {
      delivery[key] = requireBoundedString(
        value[key],
        `agent Teams delivery ${key}`,
        256,
      );
    }
  }
  return delivery;
}

function validateAgentWhatsAppWebDelivery(
  value: unknown,
): AgentWhatsAppWebDelivery | null {
  if (value === null) return null;
  if (!isPlainRecord(value)) {
    throw new Error("agent WhatsApp Web delivery must be an object or null.");
  }
  const delivery: AgentWhatsAppWebDelivery = {
    enabled: value.enabled === true,
  };
  for (const key of [
    "useDefaultRecipient",
    "includeManualRuns",
    "includeScheduledRuns",
    "notifyOnSuccess",
    "notifyOnFailure",
    "notifyOnChangeOnly",
  ] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== "boolean") {
        throw new Error(`agent WhatsApp Web delivery ${key} must be a boolean.`);
      }
      delivery[key] = value[key];
    }
  }
  for (const key of ["recipient", "recipientLabel"] as const) {
    if (value[key] !== undefined) {
      delivery[key] = requireBoundedString(
        value[key],
        `agent WhatsApp Web delivery ${key}`,
        256,
      );
    }
  }
  if (value.recipientType !== undefined) {
    if (
      value.recipientType !== "self" &&
      value.recipientType !== "group" &&
      value.recipientType !== "manual"
    ) {
      throw new Error("agent WhatsApp Web delivery recipientType is invalid.");
    }
    delivery.recipientType = value.recipientType;
  }
  return delivery;
}

type ValidatedAgentDeliveryBase = {
  enabled: boolean;
  includeManualRuns?: boolean;
  includeScheduledRuns?: boolean;
  notifyOnSuccess?: boolean;
  notifyOnFailure?: boolean;
  notifyOnChangeOnly?: boolean;
};

function validateAgentDeliveryRecord(
  value: unknown,
  name: string,
): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    throw new Error(`${name} must be an object or null.`);
  }
  return value;
}

function readAgentDeliveryBase(
  value: Record<string, unknown>,
  name: string,
): ValidatedAgentDeliveryBase {
  const delivery: ValidatedAgentDeliveryBase = {
    enabled: value.enabled === true,
  };
  for (const key of [
    "includeManualRuns",
    "includeScheduledRuns",
    "notifyOnSuccess",
    "notifyOnFailure",
    "notifyOnChangeOnly",
  ] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== "boolean") {
        throw new Error(`${name} ${key} must be a boolean.`);
      }
      delivery[key] = value[key];
    }
  }
  return delivery;
}

function assignOptionalBoolean(
  delivery: object,
  value: Record<string, unknown>,
  key: string,
  name: string,
): void {
  if (value[key] === undefined) return;
  if (typeof value[key] !== "boolean") {
    throw new Error(`${name} ${key} must be a boolean.`);
  }
  (delivery as Record<string, unknown>)[key] = value[key];
}

function assignOptionalStrings(
  delivery: object,
  value: Record<string, unknown>,
  keys: readonly string[],
  name: string,
): void {
  for (const key of keys) {
    if (value[key] !== undefined) {
      (delivery as Record<string, unknown>)[key] = requireBoundedString(
        value[key],
        `${name} ${key}`,
        256,
      );
    }
  }
}

function validateAgentOutlookDelivery(value: unknown): AgentOutlookDelivery | null {
  if (value === null) return null;
  const record = validateAgentDeliveryRecord(value, "agent Outlook delivery");
  const delivery: AgentOutlookDelivery = readAgentDeliveryBase(
    record,
    "agent Outlook delivery",
  );
  assignOptionalBoolean(delivery, record, "useDefaultRecipients", "agent Outlook delivery");
  if (record.recipients !== undefined) {
    if (!Array.isArray(record.recipients)) {
      throw new Error("agent Outlook delivery recipients must be an array.");
    }
    delivery.recipients = record.recipients.map((recipient, index) =>
      requireBoundedString(
        recipient,
        `agent Outlook delivery recipients[${index}]`,
        256,
      ),
    );
  }
  assignOptionalStrings(delivery, record, ["recipientLabel"], "agent Outlook delivery");
  return delivery;
}

function validateAgentSlackDelivery(value: unknown): AgentSlackDelivery | null {
  if (value === null) return null;
  const record = validateAgentDeliveryRecord(value, "agent Slack delivery");
  const delivery: AgentSlackDelivery = readAgentDeliveryBase(
    record,
    "agent Slack delivery",
  );
  assignOptionalBoolean(delivery, record, "useDefaultChannel", "agent Slack delivery");
  assignOptionalStrings(
    delivery,
    record,
    ["channel", "channelLabel"],
    "agent Slack delivery",
  );
  return delivery;
}

function validateAgentDiscordDelivery(value: unknown): AgentDiscordDelivery | null {
  if (value === null) return null;
  const record = validateAgentDeliveryRecord(value, "agent Discord delivery");
  const delivery: AgentDiscordDelivery = readAgentDeliveryBase(
    record,
    "agent Discord delivery",
  );
  assignOptionalBoolean(delivery, record, "useDefaultWebhook", "agent Discord delivery");
  assignOptionalStrings(
    delivery,
    record,
    ["threadId", "targetLabel"],
    "agent Discord delivery",
  );
  return delivery;
}

function validateAgentSignalDelivery(value: unknown): AgentSignalDelivery | null {
  if (value === null) return null;
  const record = validateAgentDeliveryRecord(value, "agent Signal delivery");
  const delivery: AgentSignalDelivery = readAgentDeliveryBase(
    record,
    "agent Signal delivery",
  );
  assignOptionalBoolean(delivery, record, "useDefaultRecipient", "agent Signal delivery");
  assignOptionalStrings(
    delivery,
    record,
    ["recipient", "recipientLabel"],
    "agent Signal delivery",
  );
  return delivery;
}

function validateCommunitySubmissionMetadata(
  value: unknown,
): AgentCommunitySubmissionMetadata {
  if (!isPlainRecord(value)) {
    throw new Error("community submission metadata must be an object.");
  }
  const category = requireBoundedString(value.category, "metadata.category", 64);
  if (!agentCategories.has(category)) {
    throw new Error("metadata.category is not a known agent category.");
  }
  if (typeof value.licenseConfirmed !== "boolean") {
    throw new Error("metadata.licenseConfirmed must be a boolean.");
  }
  return {
    name: requireBoundedString(value.name, "metadata.name", 120),
    description: requireBoundedString(value.description, "metadata.description", 1_000),
    category: category as AgentCommunitySubmissionMetadata["category"],
    maintainerName: requireBoundedString(value.maintainerName, "metadata.maintainerName", 120),
    supportUrl: requireBoundedString(value.supportUrl, "metadata.supportUrl", 300),
    licenseConfirmed: value.licenseConfirmed,
    privacyNotes: requireBoundedString(value.privacyNotes, "metadata.privacyNotes", 2_000),
    changelog: requireBoundedString(value.changelog, "metadata.changelog", 2_000),
  };
}

function validateSupportBundleInput(value: unknown): SupportBundleInput {
  if (!isPlainRecord(value)) {
    throw new Error("support bundle input must be an object.");
  }
  const source = optionalBoundedString(value.source, "source", 64);
  if (source !== undefined && !supportIssueSources.has(source)) {
    throw new Error("support bundle source is not known.");
  }
  return {
    title: sanitizeSupportPublicText(requireBoundedString(value.title, "title", 160)),
    description: sanitizeSupportPublicText(
      requireBoundedString(value.description, "description", 2_000),
    ),
    stepsToReproduce: optionalSupportText(value.stepsToReproduce, "stepsToReproduce", 2_000),
    expectedBehavior: optionalSupportText(value.expectedBehavior, "expectedBehavior", 1_200),
    actualBehavior: optionalSupportText(value.actualBehavior, "actualBehavior", 1_200),
    source: source as SupportBundleInput["source"],
    runId: optionalBoundedString(value.runId, "runId", 160),
    agentSlug:
      value.agentSlug === undefined || value.agentSlug === null
        ? undefined
        : requireAgentSlug(value.agentSlug, "agentSlug"),
  };
}

function validateSupportIssuePreviewInput(value: unknown): SupportIssuePreviewInput {
  if (!isPlainRecord(value) || typeof value.includeDiagnostics !== "boolean") {
    throw new Error("includeDiagnostics must be a boolean.");
  }
  return {
    ...validateSupportBundleInput(value),
    includeDiagnostics: value.includeDiagnostics,
  };
}

function validateSupportIssueSubmissionInput(
  value: unknown,
): SupportIssueSubmissionInput {
  if (!isPlainRecord(value) || value.confirmPublic !== true) {
    throw new Error("Public issue confirmation is required.");
  }
  return {
    ...validateSupportIssuePreviewInput(value),
    confirmPublic: true,
    previewId: optionalBoundedString(value.previewId, "previewId", 64),
  };
}

function optionalSupportText(
  value: unknown,
  name: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error(`${name} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLength) {
    throw new Error(`${name} is too long.`);
  }
  return sanitizeSupportPublicText(trimmed);
}

function sanitizeSupportPublicText(value: string): string {
  return redactSupportPublicText(value).replace(/\s+\n/g, "\n").trim();
}

function validateProviderId(value: unknown, name = "providerId"): ProviderId {
  const providerId = requireBoundedString(value, name, 64);
  if (!providerIds.has(providerId as ProviderId)) {
    throw new Error(`${name} is not a known provider.`);
  }
  return providerId as ProviderId;
}


function validateHostedProviderConsent(
  value: unknown,
): SendIntuneChatMessageInput["hostedProviderConsent"] | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) {
    throw new Error("hostedProviderConsent must be an object.");
  }
  const acknowledgedAt = requireBoundedString(
    value.acknowledgedAt,
    "hostedProviderConsent.acknowledgedAt",
    64,
  );
  if (!Number.isFinite(Date.parse(acknowledgedAt))) {
    throw new Error("hostedProviderConsent.acknowledgedAt must be an ISO timestamp.");
  }
  if (value.remember !== undefined && typeof value.remember !== "boolean") {
    throw new Error("hostedProviderConsent.remember must be a boolean.");
  }
  let workspaceContext:
    | NonNullable<SendIntuneChatMessageInput["hostedProviderConsent"]>["workspaceContext"]
    | undefined;
  if (value.workspaceContext !== undefined) {
    if (!isPlainRecord(value.workspaceContext)) {
      throw new Error("hostedProviderConsent.workspaceContext must be an object.");
    }
    const evidenceCount = Number(value.workspaceContext.evidenceCount);
    const noteCount = Number(value.workspaceContext.noteCount);
    if (
      !Number.isInteger(evidenceCount) ||
      evidenceCount < 0 ||
      evidenceCount > 250 ||
      !Number.isInteger(noteCount) ||
      noteCount < 0 ||
      noteCount > 250
    ) {
      throw new Error("hostedProviderConsent.workspaceContext counts must be non-negative integers.");
    }
    if (typeof value.workspaceContext.includesInstructions !== "boolean") {
      throw new Error("hostedProviderConsent.workspaceContext.includesInstructions must be a boolean.");
    }
    workspaceContext = {
      workspaceId: requireBoundedString(
        value.workspaceContext.workspaceId,
        "hostedProviderConsent.workspaceContext.workspaceId",
        128,
      ),
      workspaceTitle: requireBoundedString(
        value.workspaceContext.workspaceTitle,
        "hostedProviderConsent.workspaceContext.workspaceTitle",
        140,
      ),
      tenantId: requireBoundedString(
        value.workspaceContext.tenantId,
        "hostedProviderConsent.workspaceContext.tenantId",
        256,
      ),
      evidenceCount,
      noteCount,
      includesInstructions: value.workspaceContext.includesInstructions,
    };
  }
  const providerId = validateProviderId(value.providerId, "hostedProviderConsent.providerId");
  const remember = typeof value.remember === "boolean" ? { remember: value.remember } : {};
  const fitOffer = value.modelFitOfferId === undefined
    ? {}
    : { modelFitOfferId: requireBoundedString(value.modelFitOfferId, "hostedProviderConsent.modelFitOfferId", 128) };
  const ollamaDestination = value.ollamaDestination;
  if (ollamaDestination !== undefined && (providerId !== "ollama" || (ollamaDestination !== "ollama-cloud" && ollamaDestination !== "ollama-endpoint"))) {
    throw new Error("hostedProviderConsent.ollamaDestination must name a hosted Ollama destination.");
  }
  const ollama = ollamaDestination ? { ollamaDestination } as const : {};
  const model = value.model === undefined ? undefined : requireBoundedString(value.model, "hostedProviderConsent.model", 256);
  // Bound to no tenant or to one tenant, never both: a no-tenant
  // acknowledgement covers no tenant context and no workspace.
  if (value.noTenant !== undefined) {
    if (value.noTenant !== true) {
      throw new Error("hostedProviderConsent.noTenant must be true when present.");
    }
    if (value.tenantId !== undefined || workspaceContext || value.runEvidence !== undefined || value.runEvidenceOfferId !== undefined) {
      throw new Error("hostedProviderConsent.noTenant cannot be combined with a tenant or workspace context.");
    }
    return { noTenant: true, providerId, ...(model !== undefined ? { model } : {}), acknowledgedAt, ...remember, ...ollama, ...fitOffer };
  }
  return {
    tenantId: requireBoundedString(value.tenantId, "hostedProviderConsent.tenantId", 256),
    providerId,
    ...(model !== undefined ? { model } : {}),
    acknowledgedAt,
    ...remember,
    ...ollama,
    ...(workspaceContext ? { workspaceContext } : {}),
    ...(value.runEvidence !== undefined ? { runEvidence: parseRunSelection(value.runEvidence) } : {}),
    ...(value.runEvidenceOfferId !== undefined ? { runEvidenceOfferId: requireBoundedString(value.runEvidenceOfferId, "hostedProviderConsent.runEvidenceOfferId", 128) } : {}),
    ...fitOffer,
  };
}

function validateWorkspacePromptContextInput(
  value: unknown,
): NonNullable<SendIntuneChatMessageInput["workspaceContext"]> {
  if (!isPlainRecord(value)) {
    throw new Error("workspaceContext must be an object.");
  }
  if (
    value.includeInstructions !== undefined &&
    typeof value.includeInstructions !== "boolean"
  ) {
    throw new Error("workspaceContext.includeInstructions must be a boolean.");
  }
  return {
    workspaceId: requireBoundedString(value.workspaceId, "workspaceContext.workspaceId", 128),
    ...(value.evidenceIds !== undefined
      ? {
          evidenceIds: validateStringArray(
            value.evidenceIds,
            "workspaceContext.evidenceIds",
            50,
            128,
          ),
        }
      : {}),
    ...(value.noteIds !== undefined
      ? {
          noteIds: validateStringArray(value.noteIds, "workspaceContext.noteIds", 50, 128),
        }
      : {}),
    ...(typeof value.includeInstructions === "boolean"
      ? { includeInstructions: value.includeInstructions }
      : {}),
  };
}

function validateSendIntuneChatMessageInput(value: unknown): SendIntuneChatMessageInput {
  if (!isPlainRecord(value)) {
    throw new Error("Chat message input must be an object.");
  }
  if (value.refreshIfStale !== undefined && typeof value.refreshIfStale !== "boolean") {
    throw new Error("refreshIfStale must be a boolean.");
  }
  return {
    content: requireBoundedString(value.content, "content", 20_000),
    ...(value.conversationId !== undefined
      ? { conversationId: requireBoundedString(value.conversationId, "conversationId", 256) }
      : {}),
    ...(typeof value.refreshIfStale === "boolean"
      ? { refreshIfStale: value.refreshIfStale }
      : {}),
    ...(value.hostedProviderConsent !== undefined
      ? { hostedProviderConsent: validateHostedProviderConsent(value.hostedProviderConsent) }
      : {}),
    ...(value.runEvidence !== undefined ? { runEvidence: parseRunSelection(value.runEvidence) } : {}),
    ...(value.workspaceContext !== undefined
      ? { workspaceContext: validateWorkspacePromptContextInput(value.workspaceContext) }
      : {}),
    ...(value.modelOverride !== undefined
      ? { modelOverride: validateChatModelOverride(value.modelOverride) }
      : {}),
  };
}

/** One request on another provider after the local model could not do it; the service checks it against its offer. */
function validateChatModelOverride(value: unknown): ChatModelOverride {
  if (!isPlainRecord(value)) throw new Error("modelOverride must be an object.");
  return {
    offerId: requireBoundedString(value.offerId, "modelOverride.offerId", 128),
    providerId: validateProviderId(value.providerId, "modelOverride.providerId"),
    ...(value.model !== undefined ? { model: requireBoundedString(value.model, "modelOverride.model", 256) } : {}),
    ...(value.destination !== undefined ? { destination: requireBoundedString(value.destination, "modelOverride.destination", 64) } : {}),
  };
}

function validateTenantScope(value: unknown): TenantScope {
  if (!isPlainRecord(value)) {
    throw new Error("tenantScope must be an object.");
  }
  const kind = requireBoundedString(value.kind, "tenantScope.kind", 32);
  if (kind === "active") return { kind };
  const groupIds = validateOptionalStringArray(value.groupIds, "tenantScope.groupIds", 100, 256);
  if (kind === "all") {
    return { kind, ...(groupIds ? { groupIds } : {}) };
  }
  if (kind === "selected") {
    const tenantIds = validateStringArray(value.tenantIds, "tenantScope.tenantIds", 250, 256);
    return { kind, tenantIds, ...(groupIds ? { groupIds } : {}) };
  }
  throw new Error("tenantScope.kind must be active, selected, or all.");
}

function validatePreflightMultiTenantChatInput(
  value: unknown,
): PreflightMultiTenantChatInput {
  if (!isPlainRecord(value)) {
    throw new Error("Multi-tenant preflight input must be an object.");
  }
  return {
    prompt: requireBoundedString(value.prompt, "prompt", 20_000),
    tenantScope: validateTenantScope(value.tenantScope),
    ...(value.savedQueryId !== undefined
      ? { savedQueryId: requireBoundedString(value.savedQueryId, "savedQueryId", 128) }
      : {}),
  };
}

function validateHostedProviderBatchConsent(
  value: unknown,
): RunMultiTenantChatInput["hostedProviderConsent"] | undefined {
  if (value === undefined) return undefined;
  if (!isPlainRecord(value)) {
    throw new Error("hostedProviderConsent must be an object.");
  }
  const acknowledgedAt = requireBoundedString(
    value.acknowledgedAt,
    "hostedProviderConsent.acknowledgedAt",
    64,
  );
  if (!Number.isFinite(Date.parse(acknowledgedAt))) {
    throw new Error("hostedProviderConsent.acknowledgedAt must be an ISO timestamp.");
  }
  if (value.remember !== undefined && typeof value.remember !== "boolean") {
    throw new Error("hostedProviderConsent.remember must be a boolean.");
  }
  return {
    tenantIds: validateStringArray(
      value.tenantIds,
      "hostedProviderConsent.tenantIds",
      250,
      256,
    ),
    providerId: validateProviderId(value.providerId, "hostedProviderConsent.providerId"),
    acknowledgedAt,
    ...(typeof value.remember === "boolean" ? { remember: value.remember } : {}),
  };
}

function validateRunMultiTenantChatInput(value: unknown): RunMultiTenantChatInput {
  const preflight = validatePreflightMultiTenantChatInput(value);
  if (!isPlainRecord(value)) {
    throw new Error("Multi-tenant chat input must be an object.");
  }
  if (value.refreshIfStale !== undefined && typeof value.refreshIfStale !== "boolean") {
    throw new Error("refreshIfStale must be a boolean.");
  }
  return {
    ...preflight,
    ...(typeof value.refreshIfStale === "boolean"
      ? { refreshIfStale: value.refreshIfStale }
      : {}),
    ...(value.hostedProviderConsent !== undefined
      ? { hostedProviderConsent: validateHostedProviderBatchConsent(value.hostedProviderConsent) }
      : {}),
  };
}

function validateQueueMultiTenantAgentBatchInput(
  value: unknown,
): QueueMultiTenantAgentBatchInput {
  if (!isPlainRecord(value)) {
    throw new Error("Multi-tenant agent batch input must be an object.");
  }
  return {
    agentSlug: requireBoundedString(value.agentSlug, "agentSlug", 160),
    tenantScope: validateTenantScope(value.tenantScope),
    ...(value.savedQueryId !== undefined
      ? { savedQueryId: requireBoundedString(value.savedQueryId, "savedQueryId", 128) }
      : {}),
    ...(value.prompt !== undefined
      ? { prompt: requireBoundedString(value.prompt, "prompt", 20_000) }
      : {}),
  };
}

function validateTenantGroupInput(value: unknown): {
  id?: string;
  name: string;
  tenantIds: string[];
} {
  if (!isPlainRecord(value)) throw new Error("Tenant group input must be an object.");
  return {
    ...(value.id !== undefined ? { id: requireBoundedString(value.id, "id", 128) } : {}),
    name: requireBoundedString(value.name, "name", 80),
    tenantIds: validateStringArray(value.tenantIds, "tenantIds", 250, 256),
  };
}

function validateCreateWorkspaceInput(value: unknown): CreateWorkspaceInput {
  if (!isPlainRecord(value)) throw new Error("Workspace input must be an object.");
  return {
    title: requireBoundedString(value.title, "workspace title", 140),
    ...(value.tenantId !== undefined
      ? { tenantId: requireBoundedString(value.tenantId, "tenantId", 256) }
      : {}),
    ...(value.instructions !== undefined
      ? { instructions: optionalTextString(value.instructions, "instructions", 10_000) }
      : {}),
    ...(value.conversationId !== undefined
      ? { conversationId: requireBoundedString(value.conversationId, "conversationId", 256) }
      : {}),
  };
}

function validateUpdateWorkspaceInput(value: unknown): UpdateWorkspaceInput {
  if (!isPlainRecord(value)) throw new Error("Workspace update input must be an object.");
  const status =
    value.status === undefined
      ? undefined
      : requireBoundedString(value.status, "workspace status", 32);
  if (status !== undefined && !workspaceStatuses.has(status as WorkspaceStatus)) {
    throw new Error("Unknown workspace status.");
  }
  return {
    ...(value.title !== undefined
      ? { title: requireBoundedString(value.title, "workspace title", 140) }
      : {}),
    ...(value.instructions !== undefined
      ? { instructions: optionalTextString(value.instructions, "instructions", 10_000) }
      : {}),
    ...(status !== undefined ? { status: status as WorkspaceStatus } : {}),
  };
}

function validatePinWorkspaceEvidenceInput(value: unknown): PinWorkspaceEvidenceInput {
  if (!isPlainRecord(value)) {
    throw new Error("Workspace evidence input must be an object.");
  }
  const sourceType = requireBoundedString(value.sourceType, "sourceType", 64);
  if (!workspaceEvidenceSourceTypes.has(sourceType as WorkspaceEvidenceSourceType)) {
    throw new Error("Unknown workspace evidence source type.");
  }
  return {
    workspaceId: requireBoundedString(value.workspaceId, "workspaceId", 128),
    ...(value.tenantId !== undefined
      ? { tenantId: requireBoundedString(value.tenantId, "tenantId", 256) }
      : {}),
    title: requireBoundedString(value.title, "evidence title", 140),
    sourceType: sourceType as WorkspaceEvidenceSourceType,
    ...(value.sourceRef !== undefined
      ? { sourceRef: validateJsonRecord(value.sourceRef, "sourceRef", 20_000) }
      : {}),
    content: validateJsonValue(value.content, "content", 500_000),
    ...(value.freshness !== undefined
      ? { freshness: validateJsonRecord(value.freshness, "freshness", 20_000) }
      : {}),
  };
}

function validateImportMultiTenantResultToWorkspacesInput(
  value: unknown,
): ImportMultiTenantResultToWorkspacesInput {
  if (!isPlainRecord(value)) throw new Error("Workspace import input must be an object.");
  if (!Array.isArray(value.tenantMappings) || value.tenantMappings.length > 250) {
    throw new Error("tenantMappings must be an array with at most 250 entries.");
  }
  return {
    jobId: requireBoundedString(value.jobId, "jobId", 128),
    tenantMappings: value.tenantMappings.map((mapping, index) => {
      if (!isPlainRecord(mapping)) {
        throw new Error(`tenantMappings[${index}] must be an object.`);
      }
      return {
        tenantId: requireBoundedString(
          mapping.tenantId,
          `tenantMappings[${index}].tenantId`,
          256,
        ),
        ...(mapping.workspaceId !== undefined
          ? {
              workspaceId: requireBoundedString(
                mapping.workspaceId,
                `tenantMappings[${index}].workspaceId`,
                128,
              ),
            }
          : {}),
        ...(mapping.title !== undefined
          ? { title: requireBoundedString(mapping.title, `tenantMappings[${index}].title`, 140) }
          : {}),
      };
    }),
  };
}

function validateStringArray(
  value: unknown,
  name: string,
  maxItems: number,
  maxLength: number,
): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new Error(`${name} must be an array with at most ${maxItems} entries.`);
  }
  return [...new Set(value.map((entry, index) =>
    requireBoundedString(entry, `${name}[${index}]`, maxLength),
  ))];
}

function validateOptionalStringArray(
  value: unknown,
  name: string,
  maxItems: number,
  maxLength: number,
): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  return validateStringArray(value, name, maxItems, maxLength);
}

function validateJsonValue<T>(value: T, name: string, maxBytes: number): T {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${name} must be JSON-serializable.`);
  }
  if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
    throw new Error(`${name} is too large.`);
  }
  return value;
}

function validateRefreshGraphCacheOptions(
  value: unknown,
): RefreshGraphCacheOptions | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainRecord(value)) {
    throw new Error("Graph cache refresh options must be an object.");
  }
  let resources: RefreshGraphCacheOptions["resources"] | undefined;
  if (value.resources !== undefined) {
    if (!Array.isArray(value.resources)) {
      throw new Error("Graph cache resources must be an array.");
    }
    resources = Array.from(new Set(value.resources.map((resource) => {
      const resourceKind = requireBoundedString(resource, "Graph cache resource", 128);
      if (!graphCacheResourceKinds.has(resourceKind)) {
        throw new Error(`Unknown Graph cache resource: ${resourceKind}`);
      }
      return resourceKind as NonNullable<RefreshGraphCacheOptions["resources"]>[number];
    })));
  }
  return {
    ...(value.tenantId !== undefined
      ? { tenantId: requireBoundedString(value.tenantId, "tenantId", 256) }
      : {}),
    ...(resources ? { resources } : {}),
  };
}

function validateDriftTimelineInput(value: unknown): DriftTimelineInput {
  if (!isPlainRecord(value)) {
    throw new Error("Drift timeline input must be an object.");
  }
  const from = validateOptionalDriftBoundary(value.from, "from");
  const to = validateOptionalDriftBoundary(value.to, "to");
  if (from !== undefined && to !== undefined && Date.parse(from) > Date.parse(to)) {
    throw new Error("Drift timeline from date must be before the to date.");
  }
  const input: DriftTimelineInput = {
    tenantId: requireBoundedString(value.tenantId, "tenantId", 256),
  };
  if (from !== undefined) input.from = from;
  if (to !== undefined) input.to = to;
  if (value.resources !== undefined) {
    input.resources = validateDriftResourceArray(value.resources, "resources");
  }
  if (value.query !== undefined) {
    input.query = requireBoundedString(value.query, "drift timeline query", 200);
  }
  if (value.limit !== undefined) {
    input.limit = requireBoundedInteger(value.limit, "drift timeline limit", 1, 5_000);
  }
  return input;
}

function validateDriftEntryDetailInput(value: unknown): DriftEntryDetailInput {
  if (!isPlainRecord(value)) {
    throw new Error("Drift entry detail input must be an object.");
  }
  return {
    tenantId: requireBoundedString(value.tenantId, "tenantId", 256),
    snapshotId: requireBoundedString(value.snapshotId, "snapshotId", 300),
    resource: validateDriftResource(value.resource, "resource"),
    graphId: requireBoundedString(value.graphId, "graphId", 512),
  };
}

function validateDriftObjectHistoryInput(value: unknown): DriftObjectHistoryInput {
  if (!isPlainRecord(value)) {
    throw new Error("Drift object history input must be an object.");
  }
  const input: DriftObjectHistoryInput = {
    tenantId: requireBoundedString(value.tenantId, "tenantId", 256),
    resource: validateDriftResource(value.resource, "resource"),
    graphId: requireBoundedString(value.graphId, "graphId", 512),
  };
  if (value.limit !== undefined) {
    input.limit = requireBoundedInteger(value.limit, "drift object history limit", 1, 500);
  }
  return input;
}

function validateDriftBaselineDriftInput(value: unknown): DriftBaselineDriftInput {
  if (!isPlainRecord(value)) {
    throw new Error("Baseline drift input must be an object.");
  }
  const input: DriftBaselineDriftInput = {
    tenantId: requireBoundedString(value.tenantId, "tenantId", 256),
  };
  if (value.baselineId !== undefined) {
    input.baselineId = requireBoundedString(value.baselineId, "baselineId", 300);
  }
  if (value.resources !== undefined) {
    input.resources = validateDriftResourceArray(value.resources, "resources");
  }
  if (value.limit !== undefined) {
    input.limit = requireBoundedInteger(value.limit, "baseline drift limit", 1, 5_000);
  }
  return input;
}

function validateDriftTimeCompareInput(value: unknown): DriftTimeCompareInput {
  if (!isPlainRecord(value)) {
    throw new Error("Time compare input must be an object.");
  }
  const from = validateOptionalDriftBoundary(value.from, "from");
  const to = validateOptionalDriftBoundary(value.to, "to");
  if (from === undefined || to === undefined) {
    throw new Error("Time compare requires both from and to timestamps.");
  }
  if (Date.parse(from) >= Date.parse(to)) {
    throw new Error("Time compare from date must be before the to date.");
  }
  const input: DriftTimeCompareInput = {
    tenantId: requireBoundedString(value.tenantId, "tenantId", 256),
    from,
    to,
  };
  if (value.resources !== undefined) {
    input.resources = validateDriftResourceArray(value.resources, "resources");
  }
  if (value.limit !== undefined) {
    input.limit = requireBoundedInteger(value.limit, "time compare limit", 1, 5_000);
  }
  return input;
}

function validateDriftBundle(value: unknown): DriftBaselineExportBundle {
  if (!isPlainRecord(value)) {
    throw new Error("Baseline export bundle must be an object.");
  }
  if (value.format !== "openadminos-baseline-export" || value.version !== 1) {
    throw new Error("This file is not an OpenAdminOS baseline export.");
  }
  const sourceTenantName = requireBoundedString(
    value.sourceTenantName,
    "sourceTenantName",
    200,
  );
  const baselineName = requireBoundedString(value.baselineName, "baselineName", 80);
  const exportedAt = requireBoundedString(value.exportedAt, "exportedAt", 80);
  if (!Array.isArray(value.resources) || value.resources.length > 100) {
    throw new Error("Baseline export resources must be an array with at most 100 entries.");
  }
  const resources = value.resources.map((entry, index) => {
    if (!isPlainRecord(entry)) {
      throw new Error(`resources[${index}] must be an object.`);
    }
    const resource = validateDriftResource(entry.resource, `resources[${index}].resource`);
    if (!Array.isArray(entry.objects) || entry.objects.length > 5_000) {
      throw new Error(
        `resources[${index}].objects must be an array with at most 5000 entries.`,
      );
    }
    const objects = entry.objects.map((object, objectIndex) => {
      if (!isPlainRecord(object) || !isPlainRecord(object.body)) {
        throw new Error(
          `resources[${index}].objects[${objectIndex}] must carry an object body.`,
        );
      }
      return {
        ...(typeof object.displayName === "string" && object.displayName.length <= 512
          ? { displayName: object.displayName }
          : {}),
        body: object.body as Record<string, unknown>,
      };
    });
    return { resource, objects };
  });
  return {
    format: "openadminos-baseline-export",
    version: 1,
    exportedAt,
    sourceTenantName,
    baselineName,
    resources,
  };
}

function validateConnectTenantOptions(value: unknown): ConnectTenantOptions {
  if (value === undefined || value === null) throw new Error("Select at least one service.");
  if (!isPlainRecord(value)) {
    throw new Error("Connect tenant options must be an object.");
  }
  const options: ConnectTenantOptions = {};
  if (value.appRegistration !== undefined) {
    if (!isPlainRecord(value.appRegistration)) {
      throw new Error("appRegistration must be an object.");
    }
    const registration = value.appRegistration;
    options.appRegistration = {
      clientId: requireBoundedString(registration.clientId, "clientId", 64),
    };
    if (
      registration.directoryTenantId !== undefined &&
      registration.directoryTenantId !== ""
    ) {
      options.appRegistration.directoryTenantId = requireBoundedString(
        registration.directoryTenantId,
        "directoryTenantId",
        128,
      );
    }
    if (registration.label !== undefined && registration.label !== "") {
      options.appRegistration.label = requireBoundedString(
        registration.label,
        "label",
        80,
      );
    }
  }
  if (value.partIds !== undefined) {
    options.partIds = validatePartIds(value.partIds, "partIds");
  }
  if (!options.appRegistration && (options.partIds?.length ?? 0) === 0) {
    // An own registration signs in with what the app was granted. The
    // OpenAdminOS app requests only the services the admin chose.
    throw new Error("Select at least one service.");
  }
  return options;
}

function validatePartIds(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  if (value.length > 64) throw new Error(`${label} has too many entries.`);
  const ids = value.map((entry, index) => {
    const id = requireBoundedString(entry, `${label}[${index}]`, 64);
    const part = servicePartById(id);
    if (!part) throw new Error(`${label}[${index}] is not a known service part.`);
    if (part.planned) throw new Error(`${label}[${index}] is planned and cannot be requested yet.`);
    return id;
  });
  return [...new Set(ids)];
}

function validateStartBaselineRollbackInput(
  value: unknown,
): StartBaselineRollbackInput {
  if (!isPlainRecord(value)) {
    throw new Error("Rollback input must be an object.");
  }
  const input: StartBaselineRollbackInput = {
    tenantId: requireBoundedString(value.tenantId, "tenantId", 256),
  };
  if (value.baselineId !== undefined) {
    input.baselineId = requireBoundedString(value.baselineId, "baselineId", 300);
  }
  if (value.selections !== undefined) {
    if (!Array.isArray(value.selections) || value.selections.length > 500) {
      throw new Error("Rollback selections must be an array with at most 500 entries.");
    }
    input.selections = value.selections.map((entry, index) => {
      if (!isPlainRecord(entry)) {
        throw new Error(`selections[${index}] must be an object.`);
      }
      return {
        resource: validateDriftResource(entry.resource, `selections[${index}].resource`),
        graphId: requireBoundedString(entry.graphId, `selections[${index}].graphId`, 512),
      };
    });
  }
  return input;
}

function validateDriftTenantCompareInput(value: unknown): DriftTenantCompareInput {
  if (!isPlainRecord(value)) {
    throw new Error("Tenant compare input must be an object.");
  }
  const input: DriftTenantCompareInput = {
    tenantIdA: requireBoundedString(value.tenantIdA, "tenantIdA", 256),
    tenantIdB: requireBoundedString(value.tenantIdB, "tenantIdB", 256),
  };
  if (input.tenantIdA === input.tenantIdB) {
    throw new Error("Tenant compare requires two different tenants.");
  }
  if (value.resources !== undefined) {
    input.resources = validateDriftResourceArray(value.resources, "resources");
  }
  if (value.limit !== undefined) {
    input.limit = requireBoundedInteger(value.limit, "tenant compare limit", 1, 5_000);
  }
  if (value.includeAssignments !== undefined) {
    if (typeof value.includeAssignments !== "boolean") {
      throw new Error("includeAssignments must be a boolean.");
    }
    input.includeAssignments = value.includeAssignments;
  }
  return input;
}

function validateOptionalDriftBoundary(
  value: unknown,
  label: "from" | "to",
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const boundary = requireBoundedString(value, `drift ${label}`, 80);
  if (!Number.isFinite(Date.parse(boundary))) {
    throw new Error(`Drift ${label} date must be an ISO timestamp.`);
  }
  return boundary;
}

function validateDriftResourceArray(value: unknown, name: string): GraphCacheResourceKind[] {
  if (!Array.isArray(value) || value.length > DRIFT_TRACKED_RESOURCES.size) {
    throw new Error(
      `${name} must be an array with at most ${DRIFT_TRACKED_RESOURCES.size} entries.`,
    );
  }
  return [...new Set(value.map((entry, index) =>
    validateDriftResource(entry, `${name}[${index}]`),
  ))];
}

function validateDriftResource(value: unknown, name: string): GraphCacheResourceKind {
  const resource = requireBoundedString(value, name, 128);
  if (!driftTrackedResourceKinds.has(resource)) {
    throw new Error(`Unknown drift-tracked resource: ${resource}`);
  }
  return resource as GraphCacheResourceKind;
}

function validateSetGraphCacheRefreshScheduleInput(
  value: unknown,
): SetGraphCacheRefreshScheduleInput {
  if (!isPlainRecord(value)) {
    throw new Error("Graph cache refresh schedule input must be an object.");
  }
  if (typeof value.enabled !== "boolean") {
    throw new Error("Graph cache refresh schedule enabled must be a boolean.");
  }
  let intervalMinutes: number | undefined;
  if (value.intervalMinutes !== undefined) {
    if (
      typeof value.intervalMinutes !== "number" ||
      !Number.isFinite(value.intervalMinutes) ||
      value.intervalMinutes < 15 ||
      value.intervalMinutes > 10_080
    ) {
      throw new Error("Graph cache refresh interval must be between 15 minutes and 7 days.");
    }
    intervalMinutes = Math.round(value.intervalMinutes);
  }
  return {
    enabled: value.enabled,
    ...(value.tenantId !== undefined
      ? { tenantId: requireBoundedString(value.tenantId, "tenantId", 256) }
      : {}),
    ...(intervalMinutes !== undefined ? { intervalMinutes } : {}),
  };
}

function validateSetRunHistoryRetentionSettingsInput(
  value: unknown,
): SetRunHistoryRetentionSettingsInput {
  if (!isPlainRecord(value)) {
    throw new Error("Run history retention settings must be an object.");
  }
  if (typeof value.neverPrune !== "boolean") {
    throw new Error("Run history never-prune setting must be a boolean.");
  }
  const input: SetRunHistoryRetentionSettingsInput = {
    neverPrune: value.neverPrune,
  };
  if (value.keepLastRuns !== undefined) {
    input.keepLastRuns =
      value.keepLastRuns === null
        ? null
        : requireBoundedInteger(value.keepLastRuns, "Run history count", 1, 100_000);
  }
  if (value.keepDays !== undefined) {
    input.keepDays =
      value.keepDays === null
        ? null
        : requireBoundedInteger(value.keepDays, "Run history age", 1, 3_650);
  }
  if (
    !input.neverPrune &&
    (input.keepLastRuns === null || input.keepLastRuns === undefined) &&
    (input.keepDays === null || input.keepDays === undefined)
  ) {
    throw new Error("Enable at least one run-history retention rule, or choose never prune.");
  }
  return input;
}

function validateSetDriftRetentionSettingsInput(
  value: unknown,
): SetDriftRetentionSettingsInput {
  if (!isPlainRecord(value)) {
    throw new Error("Change history retention settings must be an object.");
  }
  if (typeof value.neverPrune !== "boolean") {
    throw new Error("Change history never-prune setting must be a boolean.");
  }
  const input: SetDriftRetentionSettingsInput = {
    neverPrune: value.neverPrune,
  };
  if (value.keepDays !== undefined) {
    input.keepDays =
      value.keepDays === null
        ? null
        : requireBoundedInteger(value.keepDays, "Change history retention days", 30, 730);
  }
  if (
    !input.neverPrune &&
    (input.keepDays === null || input.keepDays === undefined)
  ) {
    throw new Error("Set change-history retention days, or choose never prune.");
  }
  return input;
}

function validateExportAuditLogInput(value: unknown): ExportAuditLogInput {
  if (!isPlainRecord(value)) {
    throw new Error("Audit log export input must be an object.");
  }
  if (value.format !== "json" && value.format !== "csv") {
    throw new Error("Audit log export format must be json or csv.");
  }
  const input: ExportAuditLogInput = { format: value.format };
  if (value.saveToFile !== undefined) {
    if (typeof value.saveToFile !== "boolean") throw new Error("Audit log saveToFile must be a boolean.");
    input.saveToFile = value.saveToFile;
  }
  if (value.notStartedByPerson !== undefined) {
    if (typeof value.notStartedByPerson !== "boolean") throw new Error("Audit log notStartedByPerson must be a boolean.");
    if (value.notStartedByPerson) input.notStartedByPerson = true;
  }
  const from = validateOptionalAuditLogBoundary(value.from, "from");
  const to = validateOptionalAuditLogBoundary(value.to, "to");
  if (from !== undefined) input.from = from;
  if (to !== undefined) input.to = to;
  if (
    from !== undefined &&
    to !== undefined &&
    Date.parse(from) > Date.parse(to)
  ) {
    throw new Error("Audit log export from date must be before the to date.");
  }
  return input;
}

function validateOptionalAuditLogBoundary(
  value: unknown,
  label: "from" | "to",
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const boundary = requireBoundedString(value, `audit log ${label}`, 80);
  const parsed = Date.parse(boundary);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Audit log ${label} date must be an ISO timestamp.`);
  }
  return boundary;
}

function requireBoundedInteger(
  value: unknown,
  name: string,
  min: number,
  max: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function validateSelfTrainingSuggestionStatus(
  value: unknown,
): SelfTrainingSuggestionStatus | undefined {
  if (value === undefined || value === null) return undefined;
  const status = requireBoundedString(value, "self-training suggestion status", 32);
  if (!selfTrainingSuggestionStatuses.has(status as SelfTrainingSuggestionStatus)) {
    throw new Error("Unknown self-training suggestion status.");
  }
  return status as SelfTrainingSuggestionStatus;
}

function validateChatInvestigationMode(value: unknown): ChatInvestigationMode {
  const mode = requireBoundedString(value, "chat investigation mode", 32);
  if (!chatInvestigationModes.has(mode as ChatInvestigationMode)) {
    throw new Error("Unknown chat investigation mode.");
  }
  return mode as ChatInvestigationMode;
}

function validateResetSelfTrainingInput(value: unknown): ResetSelfTrainingInput {
  if (!isPlainRecord(value)) {
    throw new Error("Self-training reset input must be an object.");
  }
  return {
    agentSlug: requireAgentSlug(value.agentSlug),
    ...(value.suggestionId !== undefined
      ? { suggestionId: requireBoundedString(value.suggestionId, "suggestionId", 256) }
      : {}),
    ...(value.tenantId !== undefined
      ? { tenantId: requireBoundedString(value.tenantId, "tenantId", 256) }
      : {}),
  };
}

function installSecurityGuards(): void {
  // Only trusted app frames may request microphone audio. Camera and all
  // unrelated browser permissions remain denied.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(permission === "media" && isAllowedAppNavigation(wc.getURL()) && details.isMainFrame && "mediaTypes" in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio");
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) =>
    !!wc && permission === "media" && isAllowedAppNavigation(wc.getURL()) && details.mediaType === "audio");

  // Defense in depth: even though webviewTag is off and we deny new windows
  // on the main BrowserWindow, harden any webContents that does get created
  // (e.g. devtools in dev) so a hypothetical bug can't open arbitrary URLs
  // or attach a <webview>.
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => {
      event.preventDefault();
    });
    if (confirmationSession && contents.session === confirmationSession) return;
    contents.setWindowOpenHandler(({ url }) => {
      openExternalUrl(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
      if (isAllowedAppNavigation(url)) return;
      event.preventDefault();
      openExternalUrl(url);
    });
  });
}

function navigate(path: string): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  mainWindow.webContents.send("openadminos:navigate", path);
}

const launchMainWindow = mainWindowLauncher({
  current: () => mainWindow,
  loading: () => mainWindow ? waitForMainFrame(mainWindow.webContents) : undefined,
  create: (route, waitForLoad) => createWindow({ show: true, route, waitForLoad }),
  navigate,
});

async function openMainWindow(route?: string): Promise<void> {
  showDockForInteractiveSession();
  createMenuBarCompanionForInteractiveLaunch();
  await launchMainWindow(routeHash(route));
}

function requestMainWindow(route?: string): void {
  void openMainWindow(route).catch(() => {
    dialog.showErrorBox("OpenAdminOS could not open the window", "Try opening OpenAdminOS again. You can find saved runs in Runs.");
  });
}

function buildAppMenu(): Menu {
  const isMac = process.platform === "darwin";

  const appMenu: MenuItemConstructorOptions = isMac
    ? {
        label: "OpenAdminOS",
        submenu: [
          { role: "about" },
          { type: "separator" },
          {
            label: "Settings…",
            accelerator: electronAccelerator("settings"),
            click: () => {
              void openMainWindow("/settings");
            },
          },
          { type: "separator" },
          { role: "services" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      }
    : { label: "File", submenu: [{ role: "quit" }] };

  const editMenu: MenuItemConstructorOptions = {
    label: "Edit",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "selectAll" },
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: "View",
    submenu: [
      {
        label: "Chat",
        accelerator: "CmdOrCtrl+1",
        click: () => {
          void openMainWindow("/chat");
        },
      },
      {
        label: "Agents",
        accelerator: "CmdOrCtrl+2",
        click: () => {
          void openMainWindow("/agents");
        },
      },
      {
        label: "Changes",
        accelerator: "CmdOrCtrl+3",
        click: () => {
          void openMainWindow("/changes");
        },
      },
      {
        label: "New conversation",
        accelerator: electronAccelerator("newConversation"),
        click: () => {
          void openMainWindow("/chat?new=1");
        },
      },
      {
        label: "Command Palette",
        accelerator: electronAccelerator("commandPalette"),
        click: () => {
          mainWindow?.webContents.send("openadminos:open-command-palette");
        },
      },
      {
        label: "Settings",
        accelerator: electronAccelerator("settings"),
        click: () => {
          void openMainWindow("/settings");
        },
      },
      {
        label: "Menu Bar Companion",
        accelerator: "CmdOrCtrl+Shift+M",
        enabled: process.platform === "darwin",
        click: () => {
          createMenuBarCompanion();
          void toggleCompanionWindow();
        },
      },
      { type: "separator" },
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "reload" },
      { role: "togglefullscreen" },
      ...(app.isPackaged
        ? []
        : ([{ role: "toggleDevTools" }] as MenuItemConstructorOptions[])),
    ],
  };

  const windowMenu: MenuItemConstructorOptions = {
    label: "Window",
    submenu: [
      { role: "minimize" },
      { role: "zoom" },
      ...(isMac
        ? ([
            { type: "separator" },
            { role: "front" },
          ] as MenuItemConstructorOptions[])
        : ([{ role: "close" }] as MenuItemConstructorOptions[])),
    ],
  };

  const helpMenu: MenuItemConstructorOptions = {
    role: "help",
    submenu: [
      {
        label: "OpenAdminOS on GitHub",
        click: () => {
          void shell.openExternal("https://github.com/OpenAdminOS/OpenAdminOS");
        },
      },
      {
        label: "Report an issue",
        click: () => {
          void shell.openExternal(
            "https://github.com/OpenAdminOS/OpenAdminOS/issues/new",
          );
        },
      },
      { type: "separator" },
      {
        label: "Open app data folder",
        click: () => {
          void shell.openPath(app.getPath("userData"));
        },
      },
      {
        label: "Open logs folder",
        click: () => {
          void shell.openPath(app.getPath("logs"));
        },
      },
    ],
  };

  return Menu.buildFromTemplate([appMenu, editMenu, viewMenu, windowMenu, helpMenu]);
}

function routeHash(route?: string): string | undefined {
  if (!route) return undefined;
  return route.startsWith("/") ? route : `/${route}`;
}

function armMainWindowRevealFallback(window: BrowserWindow, show: boolean): void {
  if (!show) return;
  let revealed = false;
  const reveal = (reason: string) => {
    if (revealed || window.isDestroyed()) return;
    revealed = true;
    debugStartupLog("showing main window", { reason });
    window.show();
  };
  window.once("ready-to-show", () => reveal("ready-to-show"));
  window.webContents.once("did-finish-load", () => {
    const delayMs = process.platform === "linux" ? 250 : 0;
    setTimeout(() => reveal("did-finish-load"), delayMs);
  });
  window.webContents.once(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL) => {
      debugStartupLog("main window load failed", {
        errorCode,
        errorDescription,
        validatedURL,
      });
      setTimeout(() => reveal("did-fail-load"), 500);
    },
  );
  const timeout = setTimeout(
    () => reveal("startup-timeout"),
    process.platform === "linux" ? 4_000 : 8_000,
  );
  timeout.unref();
  window.once("closed", () => clearTimeout(timeout));
}

let officeWindowMode: ReturnType<typeof officeFullscreen> | undefined;

async function createWindow({
  show = true, route, persistState = true, waitForLoad = false, captureMacDesktop = false,
}: { show?: boolean; route?: string; persistState?: boolean; waitForLoad?: boolean; captureMacDesktop?: boolean } = {}) {
  const persisted = await loadWindowState();
  const initialThemeColors =
    NATIVE_THEME_COLORS[nativeTheme.shouldUseDarkColors ? "dark" : "light"];
  mainWindow = new BrowserWindow({
    ...(!isScreenshotCaptureLaunch && typeof persisted.x === "number"
      ? { x: persisted.x }
      : {}),
    ...(!isScreenshotCaptureLaunch && typeof persisted.y === "number"
      ? { y: persisted.y }
      : {}),
    width: isFirstRunCapture
      ? FIRST_RUN_CAPTURE_WIDTH
      : isScreenshotCaptureLaunch
        ? SCREENSHOT_CAPTURE_WIDTH
        : persisted.width,
    height: isFirstRunCapture
      ? FIRST_RUN_CAPTURE_HEIGHT
      : isScreenshotCaptureLaunch
        ? SCREENSHOT_CAPTURE_HEIGHT
        : persisted.height,
    minWidth: isRedactionCapture || isRbacCapture || isDeviceControlCapture ? 390 : isScreenshotCaptureLaunch ? 800 : 960,
    minHeight: isRedactionCapture || isRbacCapture || isDeviceControlCapture || isModelFitCapture || machinesCapture ? 680 : isFirstRunCapture
      ? FIRST_RUN_CAPTURE_HEIGHT
      : isScreenshotCaptureLaunch
        ? SCREENSHOT_CAPTURE_HEIGHT
        : 680,
    ...(isScreenshotCaptureLaunch
      ? {
          resizable: true,
        }
      : {}),
    title: "OpenAdminOS",
    backgroundColor: initialThemeColors.background,
    show: false,
    // Windows: draw our own chrome and overlay the system buttons on it,
    // so the app header replaces the native title bar instead of stacking
    // under it. macOS keeps the inset traffic lights. Linux keeps the
    // native frame because titleBarOverlay is not supported there.
    titleBarStyle:
      process.platform === "darwin"
        ? "hiddenInset"
        : process.platform === "win32"
          ? "hidden"
          : "default",
    ...(process.platform === "darwin"
      ? { trafficLightPosition: { x: 18, y: 18 } }
      : {}),
    ...(process.platform === "win32"
      ? {
          titleBarOverlay: {
            color: initialThemeColors.background,
            symbolColor: initialThemeColors.textMuted,
            height: 52,
          },
        }
      : {}),
    // The menu is reachable with Alt on Windows and Linux; showing it
    // permanently costs a full row above a UI that already has its own
    // navigation.
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: join(currentDir, "preload.cjs"),
      additionalArguments: [
        ...chatDateTimeArguments(),
        ...(networkRehearsal ? ["--openadminos-network-rehearsal"] : []),
        ...(isDeviceControlCapture ? [captureMacDesktop ? "--openadminos-mac-device-control-capture" : "--openadminos-device-control-capture"] : []),
      ],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      ...((isRedactionCapture || isDeviceControlCapture || machinesCapture) ? { backgroundThrottling: false } : {}),
      webviewTag: false,
    },
  });

  officeWindowMode = officeFullscreen(mainWindow);
  // The incomplete-reset window runs without an application store.
  mainWindow.webContents.on("did-start-loading", () => store?.repairChatReceiptsOnReload());

  if (!isScreenshotCaptureLaunch && persistState) {
    attachWindowStatePersistence(mainWindow);
  }

  if (!isScreenshotCaptureLaunch && persisted.maximized) {
    mainWindow.maximize();
  }
  if (!isScreenshotCaptureLaunch && persisted.fullscreen) {
    mainWindow.setFullScreen(true);
  }

  if (!waitForLoad) armMainWindowRevealFallback(mainWindow, show);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (isAllowedAppNavigation(url)) {
      return;
    }

    event.preventDefault();
    openExternalUrl(url);
  });

  const createdWindow = mainWindow;
  createdWindow.once("closed", () => {
    if (mainWindow === createdWindow) {
      store?.cancelMfaAccountNames();
      companionDraft.cancel();
      mainWindow = null;
    }
  });
  const novaOwnerId = mainWindow.webContents.id;
  const releaseNovaOwner = () => novaWindowSession.release(novaOwnerId, () => { void novaService?.handle({ action: "stop" }); });
  mainWindow.webContents.once("destroyed", releaseNovaOwner);
  mainWindow.webContents.on("render-process-gone", releaseNovaOwner);
  mainWindow.webContents.on("render-process-gone", () => store?.cancelMfaAccountNames());
  mainWindow.webContents.on("did-start-navigation", ({ isSameDocument, isMainFrame }) => {
    if (!isSameDocument && isMainFrame) {
      store?.cancelMfaAccountNames();
      novaMainReadyId = undefined;
      releaseNovaOwner();
    }
  });
  const initialRoute = routeHash(route);
  const loadPromise = app.isPackaged
    ? createdWindow.loadFile(join(app.getAppPath(), "dist/index.html"), initialRoute ? { hash: initialRoute } : {})
    : createdWindow.loadURL(initialRoute ? `${devServerUrl}/#${initialRoute}` : devServerUrl);
  if (isIntuneChatSmokeLaunch) void loadPromise.then(runIntuneChatSmoke).catch(failIntuneChatSmoke);
  if (isReportIssueSmokeLaunch) void loadPromise.then(runReportIssueSmoke).catch(failReportIssueSmoke);
  if (isScreenshotCaptureLaunch && !captureMacDesktop) void loadPromise.then(runScreenshotCapture).catch(failScreenshotCapture);
  if (waitForLoad) {
    try {
      await loadPromise;
    } catch (error) {
      if (!createdWindow.isDestroyed()) createdWindow.destroy();
      console.warn("[window] Could not open OpenAdminOS", error);
      throw new Error("OpenAdminOS could not load its main window. Try again.");
    }
  } else {
    void loadPromise.catch(error => console.warn("[window] Could not load OpenAdminOS", error));
  }

  if (process.platform !== "darwin") createdWindow.once("closed", () => novaBubble?.destroy());
  return createdWindow;
}

let novaBubble: BrowserWindow | undefined;
let novaCall: NovaCallSession | undefined;
let novaCallRevision = 0;
let novaCallViewRevision = 0;

function stopNovaCall(reason?: import("@openadminos/agent-sdk").NovaCallState) {
  novaCallRevision++;
  novaCall?.stop(reason);
}
let novaBubbleOpening = false;
let novaBubbleReady = false;
let novaScreenDraft: string | undefined;
let novaTransferredConversation: string | undefined;
let novaMainReadyId: number | undefined;
let novaMainOpenPending = false;
let novaBubbleTogglePending = false;
const novaUsesWayland = process.platform === "linux" &&
  app.commandLine.getSwitchValue("ozone-platform") !== "x11" &&
  (process.env.XDG_SESSION_TYPE === "wayland" || Boolean(process.env.WAYLAND_DISPLAY));
const novaWindowShortcut = new NovaWindowShortcut(globalShortcut, () => { void showOrToggleNovaBubble(); }, novaUsesWayland);
let pickNovaElement: (() => Promise<void>) | undefined;
const novaElementPickerShortcut = new NovaWindowShortcut(globalShortcut, () => { void pickNovaElement?.(); });
let pickerHelper: { policyKey: string; client: Promise<DesktopMcpHelperClient> } | undefined;
let pickerAbort: AbortController | undefined;
let pickerQuitting = false;
let pickerRevision = 0;

function stopNovaPickerHelper() {
  pickerAbort?.abort();
  const previous = pickerHelper;
  pickerHelper = undefined;
  if (previous) void previous.client.then(client => client.stop(), () => {});
}

function novaPickerHelper(policy: ManagedPolicyValues["macosMcp"], policyKey: string): Promise<DesktopMcpHelperClient> {
  if (pickerHelper?.policyKey === policyKey) return pickerHelper.client;
  const previous = pickerHelper;
  const client = (previous ? previous.client.then(old => old.stop(), () => {}) : Promise.resolve())
    .then(() => DesktopMcpHelperClient.startPicker({ isPackaged: app.isPackaged, appPath: app.getAppPath() }, policy));
  const session = pickerHelper = { policyKey, client };
  const clear = () => { if (pickerHelper === session) pickerHelper = undefined; };
  void client.then(helper => {
    helper.once("closed", () => { clear(); void helper.stop(); });
    helper.on("event", event => {
      if (event.type === "session-locked") void helper.stop();
    });
  }, clear);
  return client;
}
let novaStartupNotification: Notification | undefined;
let novaRegistrationRevision = 0;
const novaWindowSession = new NovaWindowSession();
type NovaElementPreview = Extract<import("@openadminos/agent-sdk").NovaScreenResponse, { status: "preview" }>;
let novaElementPreview: NovaElementPreview | undefined;
let discardNovaScreenOwner: ((ownerId: number) => void) | undefined;
let novaBubbleAnchored = false;

function sendNovaElementPreview() {
  if (!novaBubbleReady || !novaBubble?.isVisible() || !novaElementPreview) return;
  novaBubble.webContents.send("openadminos:app-state-changed", { reason: "nova-element-preview", novaElementPreview });
  novaElementPreview = undefined;
}

function sendNovaWindowEvent(window: BrowserWindow | null | undefined, reason: string) {
  if (window && !window.isDestroyed()) window.webContents.send("openadminos:app-state-changed", { reason });
}

function hideNovaBubble() {
  // macOS can omit the hide event if the shortcut immediately reopens the panel.
  stopNovaCall();
  novaBubbleTogglePending = false;
  if (novaBubble && !novaBubble.isDestroyed()) discardNovaScreenOwner?.(novaBubble.webContents.id);
  novaElementPreview = undefined;
  sendNovaWindowEvent(novaBubble, "nova-bubble-hidden");
  novaBubble?.hide();
}

async function ensureNovaBubble(bounds: DesktopRect) {
  if (novaBubble && !novaBubble.isDestroyed()) return novaBubble;
  const bubble = novaBubble = new BrowserWindow({
    ...bounds, title: "Nova", show: false, frame: false, alwaysOnTop: true,
    resizable: false, skipTaskbar: true, backgroundColor: "#1c1917",
    ...(process.platform === "darwin" ? { type: "panel" as const } : {}),
    webPreferences: {
      preload: join(currentDir, "nova-bubble-preload.cjs"), contextIsolation: true,
      nodeIntegration: false, sandbox: true, devTools: !app.isPackaged, webviewTag: false,
    },
  });
  if (process.platform === "darwin") bubble.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  bubble.setContentProtection(true);
  bubble.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  bubble.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedAppNavigation(url)) event.preventDefault();
  });
  bubble.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "Escape") {
      event.preventDefault();
      hideNovaBubble();
    }
  });
  const id = bubble.webContents.id;
  const stopCall = () => stopNovaCall();
  const release = () => {
    stopCall();
    novaWindowSession.release(id, () => { void novaService?.handle({ action: "stop" }); });
  };
  bubble.on("hide", stopCall);
  bubble.on("close", stopCall);
  bubble.webContents.once("destroyed", release);
  bubble.webContents.on("render-process-gone", () => bubble.destroy());
  bubble.webContents.on("did-start-navigation", ({ isSameDocument, isMainFrame }) => {
    if (!isSameDocument && isMainFrame) {
      novaBubbleReady = false;
      release();
    }
  });
  let positionSave: ReturnType<typeof setTimeout> | undefined;
  bubble.on("move", () => {
    clearTimeout(positionSave);
    if (novaBubbleAnchored) return;
    const { x, y } = bubble.getBounds();
    const destination = screen.getDisplayMatching(bubble.getBounds());
    positionSave = setTimeout(() => {
      if (novaBubbleAnchored) return;
      void writeFile(join(app.getPath("userData"), `nova-bubble-${destination.id}.json`), JSON.stringify({ x, y }))
        .catch(error => console.warn("[nova] Could not save bubble position", error));
    }, 300);
  });
  bubble.on("closed", () => {
    discardNovaScreenOwner?.(id);
    novaBubble = undefined;
    novaBubbleReady = false;
    novaElementPreview = undefined;
  });
  if (app.isPackaged) await bubble.loadFile(join(app.getAppPath(), "dist/index.html"), { hash: "/nova-bubble" });
  else await bubble.loadURL(`${devServerUrl}/#/nova-bubble`);
  return bubble;
}

async function showOrToggleNovaBubble() {
  if (novaBubbleOpening) return;
  if (novaBubble?.isVisible()) {
    sendNovaWindowEvent(novaBubble, "nova-bubble-toggle");
    return;
  }
  novaBubbleOpening = true;
  novaBubbleTogglePending = true;
  try {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { x, y, width, height } = display.workArea;
    const w = Math.min(width, 360), h = Math.min(height, 420);
    const path = join(app.getPath("userData"), `nova-bubble-${display.id}.json`);
    let position = { x: x + width - w - 16, y: y + height - h - 16 };
    try {
      const saved = JSON.parse(await readFile(path, "utf8"));
      if (Number.isInteger(saved.x) && Number.isInteger(saved.y)) position = saved;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[nova] Could not read bubble position", error);
    }
    const bounds = {
      x: Math.max(x, Math.min(x + width - w, position.x)),
      y: Math.max(y, Math.min(y + height - h, position.y)),
      width: w, height: h,
    };
    const bubble = await ensureNovaBubble(bounds);
    novaBubbleAnchored = false;
    bubble.setBounds(bounds);
    bubble.show();
    if (novaBubbleReady && novaBubbleTogglePending) {
      novaBubbleTogglePending = false;
      sendNovaWindowEvent(bubble, "nova-bubble-toggle");
    }
  } catch (error) {
    novaBubble?.destroy();
    console.warn("[nova] Could not open the floating window", error);
    new Notification({ title: "Nova", body: "The floating window could not open. Open Nova from the OpenAdminOS command palette." }).show();
  } finally {
    novaBubbleOpening = false;
  }
}

async function registerNovaKey(startup = false, saved?: import("@openadminos/agent-sdk").NovaProfileView) {
  const revision = ++novaRegistrationRevision;
  try {
    const view = saved ?? await store?.handleNovaProfile({ action: "get" });
    if (revision !== novaRegistrationRevision) return;
    if (view) {
      const pickerKey = process.platform === "darwin" ? view.effective.elementPickerShortcut ?? null : null;
      const novaKey = view.effective.globalShortcut === undefined ? DEFAULT_NOVA_KEY : view.effective.globalShortcut;
      if (novaKey && novaKey === novaElementPickerShortcut.activeKey) novaElementPickerShortcut.update(null);
      novaWindowShortcut.update(novaKey);
      if (pickerKey && pickerKey === novaWindowShortcut.activeKey) {
        novaElementPickerShortcut.update(null);
        novaElementPickerShortcut.error = NOVA_PICKER_KEY_CONFLICT;
      } else {
        novaElementPickerShortcut.update(pickerKey);
      }
      if (!pickerKey) {
        ++pickerRevision;
        stopNovaPickerHelper();
      }
    }
  } catch (error) {
    if (revision !== novaRegistrationRevision) return;
    console.warn("[nova] Could not update the shortcut", error);
    novaWindowShortcut.error = "Nova could not read or apply the shortcut. Open Settings, Nova, to try again.";
  }
  sendNovaWindowEvent(mainWindow, "nova-shortcut-registration");
  sendNovaWindowEvent(novaBubble, "nova-shortcut-registration");
  if (!startup || !novaWindowShortcut.error || novaStartupNotification) return;
  const changeShortcut = () => {
    void openMainWindow("/settings/nova?target=nova-system-shortcut").catch(error => console.warn("[nova] Could not open shortcut settings", error));
  };
  novaStartupNotification = new Notification({
    title: "Nova shortcut unavailable",
    body: novaWindowShortcut.error,
    actions: [{ type: "button", text: "Change shortcut" }],
  });
  novaStartupNotification.on("click", changeShortcut);
  novaStartupNotification.on("action", changeShortcut);
  novaStartupNotification.show();
}

async function createCompanionWindow(): Promise<BrowserWindow> {
  if (companionWindow && !companionWindow.isDestroyed()) {
    return companionWindow;
  }

  const initialThemeColors =
    NATIVE_THEME_COLORS[nativeTheme.shouldUseDarkColors ? "dark" : "light"];
  companionWindow = new BrowserWindow({
    width: COMPANION_WINDOW_WIDTH,
    height: COMPANION_WINDOW_HEIGHT,
    minWidth: 360,
    minHeight: 520,
    maxWidth: 460,
    maxHeight: 720,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: "OpenAdminOS Menu Bar",
    backgroundColor: initialThemeColors.background,
    vibrancy: process.platform === "darwin" ? "menu" : undefined,
    visualEffectState: "active",
    webPreferences: {
      preload: join(currentDir, "preload.cjs"),
      additionalArguments: chatDateTimeArguments(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      webviewTag: false,
    },
  });

  companionWindow.on("blur", () => {
    companionWindow?.hide();
  });
  companionWindow.on("closed", () => {
    companionDraft.cancel();
    companionWindow = null;
  });
  companionWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: "deny" };
  });
  companionWindow.webContents.on("will-navigate", (event, url) => {
    if (isAllowedAppNavigation(url)) return;
    event.preventDefault();
    openExternalUrl(url);
  });

  if (app.isPackaged) {
    await companionWindow.loadFile(join(app.getAppPath(), "dist/index.html"), {
      hash: "/companion",
    });
  } else {
    await companionWindow.loadURL(`${devServerUrl}/#/companion`);
  }

  return companionWindow;
}

function createMenuBarIcon() {
  // A template image: macOS tints the glyph to match the menu bar, like
  // the other status items. The @2x file next to it is picked up
  // automatically on Retina displays.
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, "menu-bar-iconTemplate.png")
    : join(app.getAppPath(), "build/menu-bar-iconTemplate.png");
  const image = nativeImage.createFromPath(iconPath);
  image.setTemplateImage(true);
  return image;
}

function positionCompanionWindow(window: BrowserWindow): void {
  const trayBounds = menuBarTray?.getBounds();
  const currentBounds = window.getBounds();
  if (!trayBounds) return;
  const display = screen.getDisplayNearestPoint({
    x: Math.round(trayBounds.x + trayBounds.width / 2),
    y: Math.round(trayBounds.y + trayBounds.height / 2),
  });
  const padding = 8;
  const width = currentBounds.width;
  const height = currentBounds.height;
  const minX = display.workArea.x + padding;
  const maxX = display.workArea.x + display.workArea.width - width - padding;
  const x = Math.min(
    Math.max(Math.round(trayBounds.x + trayBounds.width / 2 - width / 2), minX),
    maxX,
  );
  const belowY = Math.round(trayBounds.y + trayBounds.height + 8);
  const wouldOverflow = belowY + height > display.workArea.y + display.workArea.height;
  const y = wouldOverflow
    ? Math.max(display.workArea.y + padding, trayBounds.y - height - 8)
    : belowY;
  window.setPosition(x, y, false);
}

async function toggleCompanionWindow(): Promise<void> {
  const window = await createCompanionWindow();
  if (window.isVisible()) {
    window.hide();
    return;
  }
  positionCompanionWindow(window);
  window.show();
  window.focus();
}

function createMenuBarCompanion(): void {
  if (process.platform !== "darwin" || menuBarTray) return;
  menuBarTray = new Tray(createMenuBarIcon());
  menuBarTray.setToolTip("OpenAdminOS - click for the menu bar companion");
  menuBarTray.on("click", () => {
    void toggleCompanionWindow();
  });
  menuBarTray.on("double-click", () => {
    void openMainWindow("/chat");
  });
  menuBarTray.on("right-click", () => {
    const companionLaunch = getCompanionLaunchSettings();
    menuBarTray?.popUpContextMenu(
      Menu.buildFromTemplate([
        {
          label: "Show Companion",
          click: () => {
            void toggleCompanionWindow();
          },
        },
        {
          label: "Open OpenAdminOS",
          click: () => {
            void openMainWindow("/chat");
          },
        },
        {
          label: "Schedules",
          click: () => {
            void openMainWindow("/agents?filter=scheduled");
          },
        },
        {
          label: "Settings",
          click: () => {
            void openMainWindow("/settings");
          },
        },
        { type: "separator" },
        {
          label: "Launch at Login",
          type: "checkbox",
          enabled: companionLaunch.supported,
          checked: companionLaunch.enabled,
          click: (menuItem) => {
            setCompanionLaunchEnabled(menuItem.checked);
          },
        },
        { type: "separator" },
        {
          label: "Quit OpenAdminOS",
          click: () => {
            app.quit();
          },
        },
      ]),
    );
  });
}

function createMenuBarCompanionForInteractiveLaunch(): void {
  if (process.platform === "darwin") {
    createMenuBarCompanion();
  }
}

/**
 * A notice before any window can exist. Electron shows a native box on
 * macOS and Windows; on Linux it only writes to stderr before ready, so a
 * desktop dialog tool is tried there.
 */
function showNoticeBeforeReady(title: string, text: string): void {
  dialog.showErrorBox(title, text);
  if (process.platform !== "linux") return;
  const tools: Array<[string, string[]]> = [
    ["zenity", ["--error", `--title=${title}`, `--text=${text}`, "--no-markup"]],
    ["kdialog", ["--title", title, "--error", text]],
  ];
  for (const [tool, args] of tools) {
    const result = spawnSync(tool, args, { stdio: "ignore", timeout: 600_000 });
    // The tool ran, so the notice was shown, however it was closed; a dialog
    // left open past the bound was shown too. Only a missing tool tries the next.
    if (result.status !== null || result.signal) return;
    if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") return;
  }
}

/** Phase 2 of Reset OpenAdminOS, at the top of the main script. See local-reset.ts. */
function runLocalResetAtLaunch(): LocalResetReport | undefined {
  const userDataDir = app.getPath("userData");
  try {
    const report = runPendingLocalReset({
      userDataDir,
      packaged: app.isPackaged,
      platform: process.platform,
      home: app.getPath("home"),
      env: process.env,
      // The LaunchAgent label and task name are per user, shared with any
      // other copy, so only an installed build removes them.
      removeScheduler: removeSchedulerRegistration,
    });
    if (report?.status === "completed") localResetWipedFolder = localResetFolderIdentity(userDataDir);
    if (report) {
      console.info("[local-reset] reset ran at launch", {
        status: report.status,
        failed: report.failed.map((entry) => entry.item),
        warnings: report.warnings.map((entry) => entry.item),
      });
    }
    return report;
  } catch (error) {
    console.error("[local-reset] reset at launch failed", error);
    return {
      status: "incomplete",
      finishedAt: new Date().toISOString(),
      dataFolder: userDataDir,
      failed: [{ item: userDataDir, reason: error instanceof Error ? error.message : String(error) }],
      warnings: [],
    };
  }
}

/** After a completed reset: the menu bar login item needs a ready app to change. */
function finishLocalResetAfterReady(report: LocalResetReport): void {
  // Only an installed build's own request turns off the installed login item.
  if (process.platform !== "darwin" || !app.isPackaged || pendingLocalResetBuild !== "installed") return;
  // The request may have warned about it already: this later try replaces
  // that warning, or clears it when it now succeeds.
  const others = report.warnings.filter((warning) => warning.item !== "Menu bar login item");
  try {
    // Only while the data folder is still the one the wipe emptied, with no
    // profile data back in it: a profile restored meanwhile keeps its login item.
    const userDataDir = app.getPath("userData");
    const now = localResetFolderIdentity(userDataDir);
    if (!localResetWipedFolder || !now || !sameSessionFolder(localResetWipedFolder, now) || existsSync(join(userDataDir, "state.json"))) {
      throw new Error("left on, because the data folder is no longer the one the reset emptied");
    }
    disableCompanionLoginItemForReset();
    report.warnings = others;
  } catch (error) {
    report.warnings = [...others, { item: "Menu bar login item", reason: error instanceof Error ? error.message : String(error) }];
  }
}

/**
 * Removes the per-user scheduler registration and checks that it is gone:
 * the removal helpers treat any failure as "already removed", and a reset
 * must not report a scheduler as off while it still launches the app.
 */
function removeSchedulerRegistration(guard: () => void = () => undefined, reason: "reset" | "idle" = "reset"): void {
  if (process.platform === "darwin") {
    removeMacosLaunchAgent(guard);
    const loaded = macosLaunchAgentLoaded();
    if (existsSync(macosSchedulerPlistPath()) || loaded !== "absent") {
      throw new Error(
        loaded === "unknown"
          ? "launchd did not confirm that the scheduler LaunchAgent is gone. Check it with launchctl, as described in Uninstall and reset"
          : "the scheduler LaunchAgent is still registered. Remove it with launchctl bootout, as described in Uninstall and reset",
      );
    }
  } else if (process.platform === "win32") {
    // Presence comes from the full task list (see windowsSchedulerTaskPresence).
    if (windowsSchedulerTaskPresence() === "absent") return;
    // The account first, then the task: its definition is read as late as
    // possible, and again right before the delete, which runs only when it
    // is unchanged. schtasks cannot delete on a condition, so another
    // account replacing the task between that last read and the delete is
    // the one window left (the per-user task name follow-up closes it).
    const whoami = spawnSync("whoami", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true, timeout: 5_000 });
    const account = whoami.status === 0 ? parseWhoamiUser(whoami.stdout) : undefined;
    const xml = windowsSchedulerTaskXml();
    if (!windowsTaskBelongsToThisAccount(xml === undefined ? undefined : windowsTaskBinary(xml), app.getPath("home"), {
      taskUserId: windowsTaskUserId(xml),
      account,
      idleSchedulerProgram: reason === "idle" && xml && windowsTaskRunsScheduler(xml, BACKGROUND_SCHEDULER_ARG)
        ? process.execPath
        : undefined,
    })) {
      throw new Error(
        `the scheduled task ${WINDOWS_SCHEDULER_TASK} could not be confirmed as this account's (its program or the account it runs as is another), so it was left in place. Check Run As User in Task Scheduler and remove it there if it is yours`,
      );
    }
    if (windowsSchedulerTaskXml() !== xml) {
      throw new Error(
        `the scheduled task ${WINDOWS_SCHEDULER_TASK} changed while it was being checked, so it was left in place. Check Run As User in Task Scheduler and remove it there if it is yours`,
      );
    }
    // The last check before the delete: the query above can take seconds.
    guard();
    removeWindowsSchedulerTask();
    const after = windowsSchedulerTaskPresence();
    if (after !== "absent") {
      throw new Error(
        after === "unknown"
          ? `Task Scheduler did not confirm that the task ${WINDOWS_SCHEDULER_TASK} is gone. Check it in Task Scheduler`
          : `the scheduled task ${WINDOWS_SCHEDULER_TASK} is still registered. Remove it in Task Scheduler`,
      );
    }
  }
}

/**
 * From the full task list, not a query by name: schtasks reports "not
 * found" and "Task Scheduler is not available" with the same exit code, in
 * the user's language, so only a list that worked can say a task is absent.
 */
function windowsSchedulerTaskPresence(): "present" | "absent" | "unknown" {
  const result = spawnSync("schtasks.exe", ["/Query", "/FO", "CSV", "/NH"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    timeout: 15_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) return "unknown";
  return windowsTaskListHas(result.stdout, WINDOWS_SCHEDULER_TASK) ? "present" : "absent";
}

/** `launchctl print` exits 113 for a service it does not know. */
const LAUNCHCTL_SERVICE_NOT_FOUND = 113;

function macosLaunchAgentLoaded(): "loaded" | "absent" | "unknown" {
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  if (uid === undefined) return "unknown";
  const result = spawnSync("launchctl", ["print", `gui/${uid}/${MACOS_SCHEDULER_LABEL}`], { stdio: "ignore", timeout: 5_000 });
  if (result.status === 0) return "loaded";
  if (result.status === LAUNCHCTL_SERVICE_NOT_FOUND) return "absent";
  return "unknown";
}

/** Turns the menu bar login item off and throws when macOS still reports it on. */
function disableCompanionLoginItemForReset(): void {
  const settings = getCompanionLaunchSettings();
  if (!settings.supported) {
    throw new Error(`macOS did not report whether it is on (${settings.detail}). Check System Settings, General, Login Items`);
  }
  if (!settings.enabled) return;
  const after = setCompanionLaunchEnabled(false);
  if (!after.supported) {
    throw new Error(`macOS did not confirm that it is off (${after.detail}). Check System Settings, General, Login Items`);
  }
  if (after.enabled) {
    throw new Error("macOS still lists it as on. Turn it off in System Settings, General, Login Items");
  }
}

function localResetInfo(): LocalResetInfo {
  const dataFolder = app.getPath("userData");
  return {
    dataFolder,
    packaged: app.isPackaged,
    platform: process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
    policyFilePresent: existsSync(join(dataFolder, MANAGED_POLICY_FILE)),
  };
}

/** Restart without the background or menu bar launch flags, so the next launch opens the window. */
function relaunchInteractive(): void {
  // app.exit skips will-quit, so the recovery profile goes here.
  removeLocalResetRecoveryProfile();
  // The relaunched process inherits this environment. The sandbox flag goes
  // back to how this launch found it, so a setting the reset removes from
  // state.json does not come back as the next launch's default.
  if (launchSandboxedCodeDefault) process.env[OPENADMINOS_MXC_FLAG] = "1";
  else delete process.env[OPENADMINOS_MXC_FLAG];
  if (process.platform === "darwin" && app.isPackaged && isBackgroundSchedulerLaunch) {
    relaunchOutsideLaunchAgent();
    return;
  }
  const target = relaunchTarget({
    platform: process.platform,
    env: process.env,
    argv: process.argv,
    execPath: process.execPath,
    dropArgs: [BACKGROUND_SCHEDULER_ARG, MENU_BAR_ARG],
  });
  if (target.execPath) {
    relaunchAppImage(target.execPath, target.args, target.extractAndRun === true);
    return;
  }
  app.relaunch(target);
  app.exit(0);
}

/**
 * A process the LaunchAgent started is in that job's process group, and
 * launchd kills the group when the job ends, so Electron's relaunch helper
 * would die with it. A detached shell (its own session and group) waits for
 * this process to exit, at most a minute, then opens the app through
 * LaunchServices as an interactive launch.
 */
function relaunchOutsideLaunchAgent(): void {
  const bundle = resolve(process.execPath, "..", "..", "..");
  const script = 'i=0; while kill -0 "$0" 2>/dev/null && [ "$i" -lt 300 ]; do sleep 0.2; i=$((i+1)); done; exec /usr/bin/open "$1"';
  try {
    const child = spawn("/bin/sh", ["-c", script, String(process.pid), bundle], { detached: true, stdio: "ignore" });
    child.unref();
    // Exit once the shell has started, or once its failure is known; the
    // marker stays either way, so a failed handoff resets at the next launch.
    child.once("spawn", () => app.exit(0));
    child.once("error", (error) => {
      console.warn("[local-reset] could not start the app again after the reset request; it resets at the next launch", error);
      app.exit(0);
    });
    setTimeout(() => app.exit(0), 2_000);
    return;
  } catch (error) {
    console.warn("[local-reset] could not start the app again after the reset request; it resets at the next launch", error);
  }
  app.exit(0);
}

/**
 * A Linux AppImage is started again by a detached shell, not Electron's
 * relaunch helper: that helper runs with no_new_privs, so the new AppImage
 * could not mount itself through the setuid fusermount. The shell waits for
 * this process to exit, at most a minute, then starts the AppImage file.
 */
function relaunchAppImage(appImage: string, args: string[], extractAndRun: boolean): void {
  try {
    accessSync(appImage, fsConstants.X_OK);
  } catch (error) {
    console.warn("[local-reset] the AppImage cannot be started again from where it was; it resets at the next launch", error);
    app.exit(0);
    return;
  }
  // It waits for this process, and in extract-and-run also for the AppImage
  // runtime that started it, which removes the extracted copy once this
  // process is gone, so the new runtime does not reuse a folder being
  // removed. Each gets its own minute at most.
  const script = 'pids="$1"; shift; for p in $pids; do i=0; while kill -0 "$p" 2>/dev/null && [ "$i" -lt 300 ]; do sleep 0.2; i=$((i+1)); done; done; exec "$@"';
  const env = { ...process.env, ...(extractAndRun ? { APPIMAGE_EXTRACT_AND_RUN: "1" } : {}) };
  try {
    const pids = appImageHandoffWaitPids(extractAndRun, process.pid, process.ppid).join(" ");
    const child = spawn("/bin/sh", ["-c", script, "sh", pids, appImage, ...args], { detached: true, stdio: "ignore", env });
    child.unref();
    child.once("spawn", () => app.exit(0));
    child.once("error", (error) => {
      console.warn("[local-reset] could not start the app again after the reset request; it resets at the next launch", error);
      app.exit(0);
    });
    setTimeout(() => app.exit(0), 2_000);
    return;
  } catch (error) {
    console.warn("[local-reset] could not start the app again after the reset request; it resets at the next launch", error);
  }
  app.exit(0);
}

/** Phase 1 of Reset OpenAdminOS. Resolves once the restart is scheduled. */
async function resetOpenAdminOS(confirmation: unknown): Promise<void> {
  if (localResetRequested) {
    throw new LocalResetRequestError("A reset is already in progress. OpenAdminOS restarts in a moment.");
  }
  localResetRequested = true;
  // The folder this reset is for is fixed now, before any check awaits:
  // a folder restored or swapped in while the checks run gets no marker.
  let committedFolder: LocalResetFolderIdentity | undefined = localResetFolderIdentity(app.getPath("userData"));
  // The scheduler and the login item are per user, not per folder: they are
  // turned off only while the data folder is still the one being reset, so
  // a profile restored meanwhile keeps its background start.
  const committedFolderGuard = () => {
    const now = localResetFolderIdentity(app.getPath("userData"));
    if (!committedFolder || !now || !sameSessionFolder(committedFolder, now)) {
      throw new Error("left on, because the data folder is no longer the one the reset was accepted for");
    }
  };
  try {
    await requestLocalReset(confirmation, {
      checkReady: async () => {
        if (!committedFolder) {
          throw new LocalResetRequestError("The reset could not start: the data folder could not be read, or it cannot be told apart from another folder on this disk. Nothing was removed.");
        }
        if (folderGoesThroughLink(app.getPath("userData"))) {
          throw new LocalResetRequestError(localResetDataFolderLinkMessage());
        }
        const policyProblem = localResetPolicyProblem(app.getPath("userData"));
        if (policyProblem) throw new LocalResetRequestError(`The reset could not start: ${policyProblem}. Nothing was removed.`);
        const blocker = await store.beginLocalReset();
        if (blocker) throw new LocalResetRequestError(blocker);
        // From here runs, Nova sends and deliveries are refused by the reset
        // flag, which a refused request lifts again.
      },
      writeMarker: async (marker) => {
        // Checked again right before each write: a data folder that has
        // become a link since the checks gets no marker, so no other
        // profile can receive a reset request.
        const dataFolder = app.getPath("userData");
        if (folderGoesThroughLink(dataFolder)) {
          throw new Error("the data folder became a link to another place");
        }
        // Both writes (the request and its warnings) go only to the folder
        // taken before the checks.
        committedFolder = await writeLocalResetMarker(dataFolder, marker, {
          expectFolder: committedFolder,
          onCommitted: () => {
            try {
              store.markLocalResetCommitted();
            } finally {
              // No update check starts after the commit: electron-updater
              // writes its staging id into the data folder through file
              // system functions it captured at load, which the guard cannot see.
              stopAutoUpdater();
            }
          },
        });
      },
      // No sign-out here: it would rewrite the token caches in place, which
      // cannot be bound to the folder the reset was accepted for. The token
      // files are removed with the data folder at the next launch, before
      // anything can read them.
      stopTenantWork: async () => {
        // The marker is written, so the reset goes ahead: no connector send
        // is approved from here on and no organization starts new work. Done
        // here, after the commit, so a refused request never declines an
        // approval or stops work.
        blockConnectorConfirmations("OpenAdminOS is resetting. Nothing was sent.");
        await store.closeAllTenantWork();
      },
      disableScheduler: async () => {
        // A development build never registered the per-user scheduler; the
        // installed app's registration is not its to remove. A process that
        // the LaunchAgent started (its window came from a later launch)
        // would be stopped by launchd mid-request if it unloaded its own
        // job: the launch that finishes the reset removes it instead.
        if (!app.isPackaged) return;
        if (process.platform === "darwin" && isBackgroundSchedulerLaunch) return;
        removeSchedulerRegistration(committedFolderGuard);
      },
      disableLoginItem: async () => {
        if (process.platform !== "darwin" || !app.isPackaged) return;
        committedFolderGuard();
        disableCompanionLoginItemForReset();
      },
      build: app.isPackaged ? "installed" : "development",
    });
  } catch (error) {
    localResetRequested = false;
    store.cancelLocalReset();
    blockConnectorConfirmations(undefined);
    throw error;
  }
  console.info("[local-reset] reset requested; restarting");
  // The reply reaches the window first, so it can say that the app restarts.
  setTimeout(() => {
    void store
      .shutdown(LOCAL_RESET_SHUTDOWN_MS)
      .catch((error: unknown) => console.warn("[local-reset] stopping background work failed", error))
      .finally(relaunchInteractive);
  }, 500);
}

/** Handlers that need no store: registered in both launch modes, the reset-incomplete window uses them. */
function registerStorelessIpcHandlers(): void {
  // No store needed; the reset-incomplete window sets its theme too.
  ipcMain.handle("openadminos:set-appearance", handleTrusted((_event, theme: unknown) => {
    const appearance = parseNativeAppearance(
      theme,
      nativeTheme.shouldUseDarkColors ? "dark" : "light",
    );
    const colors = NATIVE_THEME_COLORS[appearance.resolvedTheme];
    nativeTheme.themeSource = appearance.preference === "system" ? "system" : colors.mode;
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed()) continue;
      window.setBackgroundColor(colors.background);
      if (process.platform === "win32") {
        window.setTitleBarOverlay({
          color: colors.background,
          symbolColor: colors.textMuted,
          height: 52,
        });
      }
    }
  }));
  ipcMain.handle("openadminos:get-local-reset-info", handleTrusted(() => localResetInfo()));
  ipcMain.handle(
    "openadminos:reset-openadminos",
    handleTrusted((_event, confirmation: unknown) => {
      if (localResetReport?.status === "incomplete") {
        throw new LocalResetRequestError("The earlier reset has not finished. Choose Try again.");
      }
      return resetOpenAdminOS(confirmation);
    }),
  );
  ipcMain.handle(
    "openadminos:get-local-reset-report",
    handleTrusted(() =>
      localResetReport && (localResetReport.status === "incomplete" || !localResetReportDismissed)
        ? localResetReport
        : null,
    ),
  );
  ipcMain.handle(
    "openadminos:dismiss-local-reset-report",
    handleTrusted(() => {
      if (localResetReport?.status === "completed") localResetReportDismissed = true;
    }),
  );
  ipcMain.handle(
    "openadminos:retry-local-reset",
    handleTrusted(() => {
      if (localResetReport?.status !== "incomplete") return;
      relaunchInteractive();
    }),
  );
  ipcMain.handle(
    "openadminos:show-local-reset-data-folder",
    handleTrusted(async () => {
      // The real data folder: during recovery the app runs from a temporary profile.
      const failure = await shell.openPath(localResetReport?.dataFolder ?? app.getPath("userData"));
      if (failure) throw new Error(`The data folder could not be opened: ${failure}`);
    }),
  );
  ipcMain.handle(
    "openadminos:quit-after-incomplete-reset",
    handleTrusted(() => {
      if (localResetReport?.status !== "incomplete") return;
      removeLocalResetRecoveryProfile();
      app.exit(0);
    }),
  );
}

function registerIpcHandlers(readDevicePolicy: () => Promise<ManagedPolicyStatus | undefined>) {
  ipcMain.handle("openadminos:get-desktop-mcp-setup-status", handleTrusted(async () => {
    const setup = await store.desktopMcpSetupHelper();
    const status = "unavailableReason" in setup ? setup : {};
    if (process.platform !== "darwin") return status;
    return {
      ...status,
      permissions: desktopMcpSetupPermissions(
        app.getName(),
        systemPreferences.getMediaAccessStatus("screen") === "granted",
        systemPreferences.isTrustedAccessibilityClient(false),
      ),
    };
  }));
  ipcMain.handle("openadminos:open-desktop-mcp-client-setup", handleTrusted(async (_event, client: unknown) => {
    if (client !== "cursor" && client !== "vscode") throw new Error("Choose Cursor or Visual Studio Code.");
    const setup = await store.desktopMcpSetupHelper();
    if ("unavailableReason" in setup) return setup;
    const name = client === "cursor" ? "Cursor" : "Visual Studio Code";
    const url = desktopMcpInstallUrl(client, setup.helperPath, app.getPath("userData"));
    try {
      if (!app.getApplicationNameForProtocol(url)) {
        return { unavailableReason: `${name} isn't registered to open setup links. Install it and try again.` };
      }
      await shell.openExternal(url);
      return {};
    } catch {
      return { unavailableReason: `Could not open ${name}. Install it and try again.` };
    }
  }));
  ipcMain.handle(
    "openadminos:get-companion-snapshot",
    handleTrusted(() => getCompanionSnapshot()),
  );
  ipcMain.handle(
    "openadminos:get-companion-launch-settings",
    handleTrusted(() => getCompanionLaunchSettings()),
  );
  ipcMain.handle("openadminos:get-app-state", handleTrusted(async () => ({ ...await store.getAppState(), novaRegisteredShortcut: novaWindowShortcut.activeKey, novaCallAssistAvailable: Boolean(novaCall), novaElementPickerRegisteredShortcut: novaElementPickerShortcut.activeKey })));
  ipcMain.handle(
    "openadminos:get-scheduler-launch-settings",
    handleTrusted(() => getSchedulerLaunchSettings()),
  );
  ipcMain.handle(
    "openadminos:get-sandbox-settings",
    handleTrusted(() => getSandboxSettings()),
  );
  ipcMain.handle(
    "openadminos:get-enterprise-status",
    handleTrusted(() => enterprise?.status() ?? { active: false }),
  );
  ipcMain.handle(
    "openadminos:get-schedule-placements",
    handleTrusted(() => schedulePlacements?.view() ?? { placements: {} }),
  );
  ipcMain.handle(
    "openadminos:clear-schedule-placement",
    handleTrusted((_event: unknown, agentId: unknown) => {
      if (typeof agentId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(agentId)) throw new Error("Run it here needs an agent id.");
      // While a module is on and still offers that place, the move back goes through Where it runs.
      const kept = schedulePlacements?.get(agentId);
      const status = enterprise?.status();
      if (kept && status?.active && status.scheduleTargets?.targets.some((target) => target.id === kept.targetId)) {
        throw new Error(`${kept.label} is still offered by team features. Choose This computer in Where it runs instead.`);
      }
      schedulePlacements?.clear(agentId);
      mainWindow?.webContents.send("openadminos:enterprise-status-changed");
      return schedulePlacements?.view() ?? { placements: {} };
    }),
  );
  ipcMain.handle(
    "openadminos:get-release-diagnostics",
    handleTrusted(() => getReleaseDiagnostics()),
  );
  ipcMain.handle(
    "openadminos:export-support-bundle",
    handleTrusted((_event, input: unknown) =>
      exportSupportBundle(validateSupportBundleInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:preview-support-issue",
    handleTrusted((event, input: unknown) =>
      previewSupportIssue(event.sender, validateSupportIssuePreviewInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:submit-support-issue",
    handleTrusted((event, input: unknown) =>
      submitSupportIssue(event.sender, validateSupportIssueSubmissionInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:write-clipboard-text",
    handleTrusted((_event, text: unknown) => {
      clipboard.writeText(requireBoundedString(text, "clipboard text", 200_000));
    }),
  );
  ipcMain.handle(
    "openadminos:open-main-window",
    handleTrusted((_event, route?: unknown) =>
      openMainWindow(optionalBoundedString(route, "route", 500)),
    ),
  );
  ipcMain.handle(
    "openadminos:run-due-read-schedules",
    handleTrusted(() => runDueReadSchedules()),
  );
  ipcMain.handle(
    "openadminos:set-companion-launch-enabled",
    handleTrusted((_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("companion launch enabled must be a boolean.");
      }
      return setCompanionLaunchEnabled(enabled);
    }),
  );
  ipcMain.handle(
    "openadminos:set-scheduler-launch-enabled",
    handleTrusted((_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("scheduler enabled must be a boolean.");
      }
      return setSchedulerLaunchEnabled(enabled);
    }),
  );
  ipcMain.handle(
    "openadminos:set-sandboxed-code-enabled",
    handleTrusted((_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("sandboxed code enabled must be a boolean.");
      }
      return setSandboxedCodeEnabled(enabled);
    }),
  );
  ipcMain.handle("openadminos:list-agents", handleTrusted(() => store.listAgents()));
  ipcMain.handle(
    "openadminos:list-registry-agents",
    handleTrusted(() => store.listRegistryAgents()),
  );
  ipcMain.handle(
    "openadminos:refresh-registry",
    handleTrusted(() => store.initRegistry()),
  );
  ipcMain.handle(
    "openadminos:set-registry-source",
    handleTrusted((_event, url: unknown, options?: unknown) =>
      store.setRegistrySource(
        requireBoundedString(url, "registrySource", 500),
        validateSetRegistrySourceOptions(options),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:set-automatic-network-requests-enabled",
    handleTrusted(async (_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("Automatic network requests enabled must be a boolean.");
      }
      await store.setAutomaticNetworkRequestsEnabled(enabled);
      if (!enabled) localSpeech.cancelAutomaticDownload();
      setUpdateChecksEnabled(await store.getAutomaticNetworkRequestsEnabled());
      return store.getAppState();
    }),
  );
  ipcMain.handle(
    "openadminos:set-registry-install-counts-enabled",
    handleTrusted((_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("registry install counts enabled must be a boolean.");
      }
      return store.setRegistryInstallCountsEnabled(enabled);
    }),
  );
  ipcMain.handle("openadminos:list-providers", handleTrusted(() => store.listProviders()));
  // The first-launch model scan: each check is sent to the window that asked as it resolves.
  ipcMain.handle(
    "openadminos:model-scan",
    handleTrusted((event, scanId: unknown) => {
      // Progress carries the id of the scan that asked, so the window ignores an older run.
      const id = typeof scanId === "string" && scanId.length <= 64 ? scanId : undefined;
      return store.scanModels((probe) => {
        if (!event.sender.isDestroyed()) event.sender.send("openadminos:model-scan-progress", { scanId: id, probe });
      });
    }),
  );
  ipcMain.handle(
    "openadminos:model-scan-retry",
    handleTrusted((_event, providerId: unknown) => store.retryModelScanProbe(validateProviderId(providerId, "providerId"))),
  );
  ipcMain.handle(
    "openadminos:complete-first-run-scan",
    handleTrusted((_event, options: unknown) =>
      store.completeFirstRunScan({
        microsoftStepPending:
          typeof options === "object" && options !== null && (options as { microsoftStepPending?: unknown }).microsoftStepPending === true,
      }),
    ),
  );
  ipcMain.handle("openadminos:complete-first-run-microsoft-step", handleTrusted(() => store.completeFirstRunMicrosoftStep()));
  ipcMain.handle("openadminos:save-first-run-checkpoint", handleTrusted((_event, checkpoint: unknown) => store.saveFirstRunCheckpoint(checkpoint)));
  ipcMain.handle("openadminos:dismiss-sample-data-removed-notice", handleTrusted(() => store.dismissSampleDataRemovedNotice()));
  ipcMain.handle("openadminos:refresh-providers", handleTrusted(() => store.refreshProviders()));
  ipcMain.handle("openadminos:setup-windows-ai", handleTrusted(event =>
    store.setupWindowsAi(async action => {
      const parent = BrowserWindow.fromWebContents(event.sender);
      if (!parent || parent.isDestroyed()) return false;
      const install = action === "install";
      const result = await dialog.showMessageBox(parent, {
        type: "question", defaultId: 0, cancelId: 0,
        buttons: ["Cancel", install ? "Install helper" : "Download and prepare"],
        message: install ? "Install the Windows AI helper?" : "Prepare the Windows language model?",
        detail: install
          ? "Windows will install the signed OpenAdminOS Windows AI package for your account and check model support on this PC. This step does not download a model or send a prompt. You can remove the helper separately in Windows Settings → Apps."
          : "Windows Update may download several GB in the background. Check progress in Windows Update and manage the model in Windows Settings → System → AI components. Prompts stay on this device.",
      });
      return result.response === 1;
    }),
  ));
  ipcMain.handle(
    "openadminos:recheck-provider",
    handleTrusted((_event, providerId: unknown) => store.recheckProvider(validateProviderId(providerId, "providerId"))),
  );
  ipcMain.handle(
    "openadminos:set-active-provider-and-model",
    handleTrusted(async (_event, providerId: unknown, model: unknown) =>
      afterNovaContextChange(await store.setActiveProviderAndModel(validateProviderId(providerId, "providerId"), requireBoundedString(model, "model", 256)), { tellPanel: true }),
    ),
  );
  ipcMain.handle(
    "openadminos:start-local-runtime",
    handleTrusted((_event, providerId: unknown) => store.startLocalRuntime(validateProviderId(providerId, "providerId"))),
  );
  ipcMain.handle(
    "openadminos:test-provider",
    handleTrusted((_event, providerId: unknown, model?: unknown) =>
      store.testProvider(
        validateProviderId(providerId),
        optionalBoundedString(model, "model", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:get-azure-openai-config",
    handleTrusted(() => store.getAzureOpenAIConfig()),
  );
  ipcMain.handle(
    "openadminos:set-azure-openai-config",
    // A new Azure OpenAI resource or deployment is another endpoint: a voice session on it ends.
    handleTrusted(async (_event, input: unknown) =>
      afterNovaContextChange(await store.setAzureOpenAIConfig(validateAzureOpenAIConfigInput(input)), { tellPanel: true }),
    ),
  );
  ipcMain.handle(
    "openadminos:list-intune-chat-conversations",
    handleTrusted(() => store.listIntuneChatConversations()),
  );
  ipcMain.handle(
    "openadminos:search-intune-chat-conversations",
    handleTrusted((_event, query: unknown) =>
      store.searchIntuneChatConversations(
        requireBoundedString(query, "conversation search query", 500),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:rename-intune-chat-conversation",
    handleTrusted((_event, conversationId: unknown, title: unknown) =>
      store.renameIntuneChatConversation(
        requireBoundedString(conversationId, "conversationId", 256),
        requireBoundedString(title, "conversation title", 200),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:set-intune-chat-conversation-pinned",
    handleTrusted((_event, conversationId: unknown, pinned: unknown) => {
      if (typeof pinned !== "boolean") {
        throw new Error("conversation pinned must be a boolean.");
      }
      return store.setIntuneChatConversationPinned(
        requireBoundedString(conversationId, "conversationId", 256),
        pinned,
      );
    }),
  );
  ipcMain.handle(
    "openadminos:delete-intune-chat-conversation",
    handleTrusted((_event, conversationId: unknown) =>
      store.deleteIntuneChatConversation(
        requireBoundedString(conversationId, "conversationId", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:get-intune-chat-messages",
    handleTrusted((_event, conversationId: unknown) =>
      store.getIntuneChatMessages(
        requireBoundedString(conversationId, "conversationId", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:get-provider-destination",
    handleTrusted((_event, providerId: unknown) => store.providerDestination(validateProviderId(providerId))),
  );
  const modelCatalog = new ModelCatalogUpdates(join(app.getPath("userData"), "local-model-catalog-v1.json"));
  const manageLocalModels = (runtime: LocalModelRuntime) => new LocalModelManagement({
    // The smoke provider list is synthetic. Avoid hardware discovery and model
    // downloads when the renderer asks for local recommendations on startup.
    catalog: () => modelCatalog.current(),
    endpoint: async () => isSmokeLaunch ? undefined : store.localModelManagementEndpoint(runtime),
    readSpeeds: () => store.getLocalModelSpeeds(runtime),
    saveSpeed: (name, speed) => store.saveLocalModelSpeed(runtime, name, speed),
    recheckProvider: async () => {
      await store.recheckLocalModelProvider(runtime);
      if (runtime === "ollama") sendNovaWindowEvent(mainWindow, "ollama-model-pulled");
    },
    changed: (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("openadminos:local-model-change", snapshot);
    },
  }, runtime === "ollama" ? readOllamaDisk : readLmStudioDisk, runtime);
  const localModels = { ollama: manageLocalModels("ollama"), "lm-studio": manageLocalModels("lm-studio") };
  function localModelService(runtime: unknown) {
    if (runtime === undefined || runtime === "ollama") return localModels.ollama;
    if (runtime === "lm-studio") return localModels[runtime];
    throw new Error("Choose Ollama or LM Studio.");
  }
  ipcMain.handle("openadminos:get-local-model-recommendations",
    handleTrusted((_event, refresh: unknown, runtime: unknown) => localModelService(runtime).get(refresh === true)));
  ipcMain.handle("openadminos:refresh-local-model-catalog", handleTrusted(() => {
    if (isSmokeLaunch || Object.values(localModels).some(service => service.busy)) {
      throw new Error("Finish any local model downloads and measurements before checking the catalog.");
    }
    return modelCatalog.refresh();
  }));
  ipcMain.handle("openadminos:start-local-model-action",
    handleTrusted((_event, ref: unknown, action: unknown, runtime: unknown, version: unknown) => {
      if (modelCatalog.busy) throw new Error("Wait for the catalog check to finish, then try again.");
      if (action !== "download" && action !== "measure") throw new Error("Choose Download or Measure speed.");
      localModelService(runtime).start(requireBoundedString(ref, "catalog model", 256), action, version);
    }));
  ipcMain.handle("openadminos:cancel-local-model-action",
    handleTrusted((_event, ref: unknown, runtime: unknown) => localModelService(runtime).cancel(requireBoundedString(ref, "catalog model", 256))));
  ipcMain.handle(
    "openadminos:get-model-fit-context-window",
    handleTrusted(async (_event, providerId: unknown, model: unknown) => {
      const id = validateProviderId(providerId);
      const name = requireBoundedString(model, "model", 256);
      const { endpoint } = await store.providerTarget(id);
      return readModelFitContextWindow(id, name, endpoint);
    }),
  );
  ipcMain.handle(
    "openadminos:prepare-run-evidence-consent",
    handleTrusted((_event, conversationId: unknown, content: unknown, selection: unknown) =>
      store.prepareRunEvidenceConsent(requireBoundedString(conversationId, "conversationId", 128),
        requireBoundedString(content, "content", 20_000), parseRunSelection(selection))),
  );
  ipcMain.handle(
    "openadminos:open-run-conversation",
    handleTrusted((_event, runId: unknown) =>
      store.openRunConversation(requireBoundedString(runId, "runId", 128))),
  );
  ipcMain.handle(
    "openadminos:preview-run-evidence",
    handleTrusted((_event, conversationId: unknown, runId: unknown) =>
      store.previewRunEvidence(requireBoundedString(conversationId, "conversationId", 128), requireBoundedString(runId, "runId", 128))),
  );
  ipcMain.handle(
    "openadminos:preview-intune-chat-send",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) throw new Error("Chat preview input must be an object.");
      return store.previewIntuneChatSend({ content: requireBoundedString(input.content, "content", 20_000) });
    }),
  );
  const chatWindow = (event: IpcMainInvokeEvent) => {
    const sender = event.sender;
    if ((sender !== mainWindow?.webContents && sender !== companionWindow?.webContents) ||
        !event.senderFrame || event.senderFrame !== sender.mainFrame) {
      throw new Error("Open Chat in the desktop app to use this action.");
    }
    return sender;
  };
  ipcMain.handle("openadminos:open-companion-draft", handleTrusted((event, scope: unknown, content: unknown) => {
    if (chatWindow(event) !== companionWindow?.webContents) throw new Error("Open the menu bar to transfer a question.");
    return companionDraft.open(scope, content);
  }));
  ipcMain.handle("openadminos:take-companion-draft", handleTrusted((event, id: unknown, scope: unknown) => {
    if (chatWindow(event) !== mainWindow?.webContents) throw new Error("Open Chat in the main window.");
    return companionDraft.take(id, scope);
  }));
  ipcMain.handle("openadminos:finish-companion-draft", handleTrusted((event, id: unknown, placed: unknown) => {
    if (chatWindow(event) !== mainWindow?.webContents) throw new Error("Open Chat in the main window.");
    companionDraft.finish(id, placed);
  }));
  // Both IPC contracts share the same reservation, conversation lock and journal.
  const startWindowChat = (event: IpcMainInvokeEvent, input: unknown, streamId?: string) => {
    const sender = chatWindow(event);
    const message = validateSendIntuneChatMessageInput(input);
    if (!streamId) {
      if (message.runEvidence) throw new Error("Open the run in desktop Chat to ask about a selected result.");
      if (message.modelOverride || message.hostedProviderConsent?.modelFitOfferId !== undefined) {
        throw new ModelOverrideError("Choosing another provider for one request works only in Chat. Send the question there.");
      }
    }
    const id = streamId ?? randomUUID();
    // A detached frame cannot receive an old invoke's transcript. A new
    // trusted frame in the same window attaches by reading the snapshot.
    const frame = event.senderFrame;
    const send = (channel: string, payload: unknown, originalFrame: boolean) => {
      if (sender.isDestroyed() || !isAllowedAppNavigation(sender.getURL()) ||
          (sender !== mainWindow?.webContents && sender !== companionWindow?.webContents)) return;
      if (originalFrame && sender.mainFrame !== frame) return;
      try { sender.send(channel, payload); } catch {
        // Navigation can dispose the frame between the check and dispatch.
        // The authoritative answer is still persisted by the host.
      }
    };
    return store.startWindowChat(sender.id, id, message,
      (streamEvent: IntuneChatStreamEvent) => {
        if (streamId) send("openadminos:intune-chat-stream-event", { streamId: id, event: streamEvent }, true);
      },
      (revision) => send("openadminos:chat-attempts-changed", { streamId: id, revision }, false));
  };
  ipcMain.handle(
    "openadminos:send-intune-chat-message",
    handleTrusted((event, input: unknown) => startWindowChat(event, input)),
  );
  ipcMain.handle(
    "openadminos:stream-intune-chat-message",
    handleTrusted((event, streamId: unknown, input: unknown) =>
      startWindowChat(event, input, requireBoundedString(streamId, "streamId", 128))),
  );
  ipcMain.handle(
    "openadminos:get-chat-attempts",
    handleTrusted((event) => store.chatAttempts.snapshot(chatWindow(event).id)),
  );
  ipcMain.handle(
    "openadminos:cancel-intune-chat-stream",
    handleTrusted((event, streamId: unknown) =>
      store.chatAttempts.cancel(chatWindow(event).id, requireBoundedString(streamId, "streamId", 128))),
  );
  ipcMain.handle(
    "openadminos:list-tenant-groups",
    handleTrusted(() => store.listTenantGroups()),
  );
  ipcMain.handle(
    "openadminos:save-tenant-group",
    handleTrusted((_event, input: unknown) =>
      store.saveTenantGroup(validateTenantGroupInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:delete-tenant-group",
    handleTrusted((_event, id: unknown) =>
      store.deleteTenantGroup(requireBoundedString(id, "tenant group id", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:list-saved-multi-tenant-queries",
    handleTrusted(() => store.listSavedMultiTenantQueries()),
  );
  ipcMain.handle(
    "openadminos:preflight-multi-tenant-intune-chat",
    handleTrusted((_event, input: unknown) =>
      store.preflightMultiTenantIntuneChat(
        validatePreflightMultiTenantChatInput(input),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:run-multi-tenant-intune-chat",
    handleTrusted((_event, input: unknown) =>
      store.runMultiTenantIntuneChat(validateRunMultiTenantChatInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:stream-multi-tenant-intune-chat",
    handleTrusted((event, streamId: unknown, input: unknown) => {
      const safeStreamId = requireBoundedString(streamId, "streamId", 128);
      const controller = new AbortController();
      multiTenantChatStreamControllers.set(safeStreamId, controller);
      return store.streamMultiTenantIntuneChat(
        validateRunMultiTenantChatInput(input),
        (streamEvent: MultiTenantChatStreamEvent) => {
          event.sender.send("openadminos:multi-tenant-chat-stream-event", {
            streamId: safeStreamId,
            event: streamEvent,
          });
        },
        { signal: controller.signal },
      ).finally(() => {
        multiTenantChatStreamControllers.delete(safeStreamId);
      });
    }),
  );
  ipcMain.handle(
    "openadminos:cancel-multi-tenant-intune-chat-stream",
    handleTrusted((_event, streamId: unknown) => {
      const safeStreamId = requireBoundedString(streamId, "streamId", 128);
      multiTenantChatStreamControllers.get(safeStreamId)?.abort();
    }),
  );
  ipcMain.handle(
    "openadminos:list-multi-tenant-chat-jobs",
    handleTrusted(() => store.listMultiTenantChatJobs()),
  );
  ipcMain.handle(
    "openadminos:get-multi-tenant-chat-job",
    handleTrusted((_event, id: unknown) =>
      store.getMultiTenantChatJob(requireBoundedString(id, "jobId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:queue-multi-tenant-agent-batch",
    handleTrusted((_event, input: unknown) =>
      store.queueMultiTenantAgentBatch(
        validateQueueMultiTenantAgentBatchInput(input),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:list-multi-tenant-agent-batches",
    handleTrusted(() => store.listMultiTenantAgentBatches()),
  );
  ipcMain.handle(
    "openadminos:get-multi-tenant-agent-batch",
    handleTrusted((_event, id: unknown) =>
      store.getMultiTenantAgentBatch(requireBoundedString(id, "batchId", 128)),
    ),
  );
  const whisperBinary = process.platform === "win32" ? "whisper-server.exe" : "whisper-server";
  const builtSpeech = (name: string) => app.isPackaged
    ? join(process.resourcesPath, "native", name) : join(app.getAppPath(), "build", name);
  const vadModel = join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "electron"), "native", "nova-vad", "silero_vad.onnx");
  const localSpeech = new LocalSpeech({
    locales: [app.getSystemLocale(), app.getLocale()],
    directory: join(app.getPath("userData"), "nova-speech"),
    whisper: join(builtSpeech("nova-speech"), whisperBinary),
    asr: builtSpeech("nova-asr"),
    vad: vadModel,
  }, { automaticNetworkRequests: () => store.getAutomaticNetworkRequestsEnabled() });
  app.once("will-quit", () => localSpeech.stop());
  process.once("exit", () => localSpeech.stop());
  const nova = novaService = new NovaService(
    new SafeStorageProviderSecretStore(join(app.getPath("userData"), "providers", "secrets")).forProvider("nova"),
    () => store.getAppState(),
    (input, options) => store.streamIntuneChatMessage(input, event => options.onEvent?.(event), { ...options, voice: true }),
    novaVoiceFetch,
    { classifyCommand: (text, context, options) => store.classifyNovaCommand(text, context, options), connectors: () => store.listConnectors(), send: input => store.sendNovaConnector(input), startRun: (slug, options) => store.startRun(slug, options, { activeOrganizationOnly: true }), activeTenantId: () => store.activeTenantId(), providerEndpoint: (providerId) => store.novaProviderEndpoint(providerId), tenantLease: (tenantId, work) => store.withTenantLease(tenantId, work), profile: (tenantId) => store.novaProfile(tenantId), applyProfileProposal: (patch, assertUnchanged) => store.applyNovaProfileProposal(patch, assertUnchanged), recordVoiceConsent: input => store.recordNovaVoiceConsent(input), notes: store.novaNotesHost(), followUps: store.novaFollowUpsHost() },
    chatDateTimeLocale,
    {
      available: () => Boolean(store.documentationIndexVersion()),
      retrieve: (question) => store.retrieveDocumentation(question),
      model: (...args) => store.novaPublicModel(...args),
    },
    localSpeech,
    vadModel,
  );
  const executable = callCaptureExecutable(process.resourcesPath, app.isPackaged, app.getAppPath());
  if (executable) {
    novaCall = new NovaCallSession({
      context: () => store.novaCallContext(),
      capture: (onState, onPcm) => new CallCapture({ executable, onState, onPcm }),
      vad: signal => new NovaVad(vadModel, signal),
      transcriber: signal => localSpeech.openCallTranscriber(signal),
      retrieve: (query, signal) => store.retrieveNovaCallDocumentation(query, signal),
      changed: view => {
        const revision = ++novaCallViewRevision;
        if (novaBubble && !novaBubble.isDestroyed() && novaBubble.isVisible()) {
          novaBubble.webContents.send("openadminos:nova-call-changed", { ...view, revision });
        }
      },
    });
    powerMonitor.on("suspend", () => stopNovaCall());
    powerMonitor.on("lock-screen", () => stopNovaCall());
    const resyncCall = () => sendNovaWindowEvent(novaBubble, "nova-call-resumed");
    powerMonitor.on("resume", resyncCall);
    powerMonitor.on("unlock-screen", resyncCall);
  }
  ipcMain.handle("openadminos:nova-call", handleTrusted(async (event, request: unknown) => {
    const bubble = novaBubble;
    const call = novaCall;
    const visibility = novaCallRevision;
    const ownsVisibleBubble = () => visibility === novaCallRevision && bubble === novaBubble && bubble && !bubble.isDestroyed() &&
      bubble.isVisible() && bubble.webContents === event.sender;
    if (!call || !ownsVisibleBubble() || !isPlainRecord(request)) {
      throw new Error("Open the Nova bubble on a supported Mac to use call assist.");
    }
    if (request.action === "stop") {
      stopNovaCall();
      return { ...call.view(), revision: novaCallViewRevision };
    }
    const { effective } = await store.novaProfile();
    if (!ownsVisibleBubble() || !effective.callAssist) {
      throw new Error("Turn on call assist in Settings > Nova and open the Nova bubble.");
    }
    switch (request.action) {
      case "status": break;
      case "start": await call.start(request.confirmed === true); break;
      case "suggest": await call.suggest(); break;
      case "settings":
        await shell.openExternal("x-apple.systempreferences:com.apple.preference.security");
        break;
      default: throw new Error("Open the Nova bubble to start call assist.");
    }
    if (!ownsVisibleBubble()) return;
    return { ...call.view(), revision: novaCallViewRevision };
  }));
  const screenWindows = () => [mainWindow, novaBubble];
  const appleScreenHelper = join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "electron"),
    "native", "apple-foundation-helper", "openadminos-apple-foundation-helper");
  const novaScreen = createNovaScreenHandler(store, screenWindows, novaScreenCapture(screenWindows, appleScreenHelper));
  discardNovaScreenOwner = novaScreen.discardOwner;
  async function pickerPolicy(local: boolean) {
    const [policy, profile] = await Promise.all([
      readDevicePolicy().catch(() => { throw new Error("Nova could not read the IT policy. Check Managed policy in Settings, then retry."); }),
      store.novaProfile(),
    ]);
    if (policy?.issues.some(issue => issue.key === undefined || ["macosMcp", "novaScreen", "novaCapabilities"].includes(issue.key)))
      throw new Error("Nova could not read the IT policy for element picking. Check Managed policy in Settings, then retry.");
    if (policy?.values.macosMcp?.desktop === "off")
      throw new Error("macOS desktop access is off because of IT policy. Ask IT to enable it before picking elements.");
    const refusal = screenPolicyRefusal(policy?.values.novaScreen, true, local) ??
      screenPolicyRefusal(profile.policy?.values.novaScreen, true, local);
    if (refusal) throw new Error(refusal);
    if (!profile.effective.capabilities.screenQuestions || !novaCapabilityAllowed(profile.profile, policy, "screenQuestions")) {
      throw new Error(profile.effective.locked.capabilities.screenQuestions || policy?.values.novaCapabilities?.screenQuestions === false
        ? "Screen questions are off because of IT policy. Ask IT to enable them before picking elements."
        : "Screen questions are off. Turn them on in Settings, Nova, before picking elements.");
    }
    return { key: profile.effective.elementPickerShortcut, policy: policy?.values.macosMcp };
  }

  if (process.platform === "darwin") {
    const notify = (body: string) => new Notification({ title: "Nova element picker", body }).show();
    pickNovaElement = async () => {
      if (novaBubbleOpening || pickerQuitting) return;
      if (novaBubble?.isVisible()) {
        notify("Close the Nova panel, then start the element picker again.");
        return;
      }
      novaBubbleOpening = true;
      novaBubbleTogglePending = false;
      novaBubbleAnchored = true;
      const abort = pickerAbort = new AbortController();
      const revision = pickerRevision;
      let discard: (() => void) | undefined;
      try {
        const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
        const initial = anchoredNovaBounds({ ...display.workArea, width: 0, height: 0 }, display.workArea);
        const bubble = await ensureNovaBubble(initial).catch(() => {
          novaBubble?.destroy();
          throw new Error("Nova could not open the floating panel. Start the element picker again.");
        });
        const owner = bubble.webContents;
        const ownerId = owner.id;
        let anchor: DesktopRect | undefined;
        let macosPolicy: ManagedPolicyValues["macosMcp"];
        let policyKey: string | undefined;
        let pickedAt: bigint | undefined;
        const result = await novaScreen(owner, { action: "capture" }, async (_sender, signal) => {
          const combined = AbortSignal.any([signal, abort.signal]);
          if (combined.aborted || policyKey === undefined) return { status: "cancelled" };
          const helper = await novaPickerHelper(macosPolicy, policyKey);
          return captureNovaElement(helper, appleScreenHelper, combined, rect => {
            anchor = rect;
            if (!app.isPackaged) pickedAt = process.hrtime.bigint();
          }).catch((error: unknown) => {
            if (combined.aborted) return { status: "cancelled" as const };
            throw error;
          });
        }, async local => {
          const settings = await pickerPolicy(local);
          if (!settings.key || abort.signal.aborted || revision !== pickerRevision)
            throw new Error("The element picker was turned off. Turn it on in Settings, Nova, to pick another element.");
          const nextPolicyKey = JSON.stringify([
            [...(settings.policy?.blockedApps ?? [])].sort(), settings.policy?.browserElementPicks === true,
          ]);
          if (policyKey !== undefined && policyKey !== nextPolicyKey)
            throw new Error("The IT policy for element picking changed. Pick the element again.");
          macosPolicy = settings.policy;
          policyKey = nextPolicyKey;
        });
        if (result.status === "permission") {
          notify("Allow OpenAdminOS in System Settings, Privacy and Security, Screen Recording, then restart and try again.");
        }
        if (result.status !== "preview") return;
        discard = () => novaScreen.discardOwner(ownerId);
        if (!anchor || bubble.isDestroyed() || abort.signal.aborted) return;
        // The helper and Electron both use macOS global points here. OCR dimensions are pixels.
        const target = screen.getDisplayNearestPoint(elementCenter(anchor));
        bubble.setBounds(anchoredNovaBounds(anchor, target.workArea));
        novaElementPreview = result;
        bubble.showInactive();
        if (!app.isPackaged && pickedAt !== undefined && result.element) {
          console.info("[nova-picker]", JSON.stringify({ app: result.element.appName, contextSource: result.element.contextSource,
            pickToShowMs: Number(process.hrtime.bigint() - pickedAt) / 1e6 }));
        }
        sendNovaElementPreview();
        discard = undefined;
      } catch (error) {
        if (!abort.signal.aborted)
          notify(error instanceof Error ? error.message : "The element picker closed. Start it again.");
      } finally {
        if (discard) {
          novaElementPreview = undefined;
          discard();
        }
        pickerAbort = undefined;
        novaBubbleOpening = false;
      }
    };
  }
  ipcMain.handle("openadminos:nova-screen", handleTrusted((event, request: import("@openadminos/agent-sdk").NovaScreenRequest) =>
    novaScreen(event.sender, request)));
  let dictation: AbortController | undefined;
  ipcMain.handle("openadminos:cancel-dictation", handleTrusted(event => {
    if (event.sender === mainWindow?.webContents) dictation?.abort();
  }));
  ipcMain.handle("openadminos:dictate", handleTrusted(async (event, audio: unknown): Promise<import("@openadminos/agent-sdk").DictationResult> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Open the main OpenAdminOS window to dictate.");
    // One minute of 16-bit mono at 16 kHz, plus the WAV header and one capture batch.
    if (!(audio instanceof Uint8Array) || audio.byteLength > 44 + 32_000 * 61) throw new Error("The recording is too long. Dictate at most one minute at a time.");
    dictation?.abort();
    const current = dictation = new AbortController();
    const cancel = () => current.abort();
    event.sender.once("destroyed", cancel);
    try {
      const { text } = await localSpeech.dictate(audio, current.signal, language => {
        if (!current.signal.aborted) event.sender.send("openadminos:dictation-download", language);
      });
      return { text };
    } finally {
      event.sender.removeListener("destroyed", cancel);
      if (dictation === current) dictation = undefined;
    }
  }));
  ipcMain.handle("openadminos:nova", handleTrusted((event, input: import("@openadminos/agent-sdk").NovaRequest, streamId?: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Nova request is missing.");
    if (event.sender === novaBubble?.webContents && ["configure", "decide-action", "speech-remove", "speech-cancel", "speech-configure", "speech-preferences"].includes(input.action))
      throw new Error("Open the main OpenAdminOS window to manage voice settings, cancel a model download or review a proposed action.");
    const safeStreamId = streamId === undefined ? undefined : requireBoundedString(streamId, "Nova streamId", 128);
    const id = event.sender.id;
    if (input.action === "stop") {
      novaWindowSession.release(id, () => { void nova.handle(input); });
      return {};
    }
    if (!["status", "check", "configure", "speech-status", "speech-install", "speech-remove", "speech-cancel", "speech-configure", "speech-preferences"].includes(input.action) && novaWindowSession.owner !== id)
      throw new Error("Start Nova in this window before continuing.");
    if (input.action === "speech-configure" || input.action === "speech-install") stopNovaCall("context-changed");
    return nova.handle(input, activity => {
      if (safeStreamId && !event.sender.isDestroyed()) event.sender.send("openadminos:nova-activity", { streamId: safeStreamId, activity });
    }, input.action === "speak" && safeStreamId ? (wav, remainingText) => {
      if (!event.sender.isDestroyed()) event.sender.send("openadminos:nova-audio", { streamId: safeStreamId, wav, remainingText });
    } : undefined);
  }));
  ipcMain.handle("openadminos:nova-window", handleTrusted((event, action: unknown, payload?: unknown) =>
    handleNovaWindow(event.sender, action, payload, {
      bubble: novaBubble?.webContents,
      main: mainWindow?.webContents,
      visible: () => novaBubble?.isVisible() ?? false,
      claim: async (id, microphone) => {
        if (microphone && process.platform === "darwin" && ["denied", "restricted"].includes(systemPreferences.getMediaAccessStatus("microphone")))
          throw new Error("Microphone access was denied. Allow OpenAdminOS in your system microphone privacy settings, then start Nova again.");
        await novaWindowSession.claim(id, owner => {
          webContents.fromId(owner)?.send("openadminos:app-state-changed", { reason: "nova-window-handoff" });
        });
      },
      openMain: openMainWindow,
      transfer: (conversation) => {
        novaTransferredConversation = conversation;
        novaMainOpenPending = novaMainReadyId !== mainWindow?.webContents.id;
        if (!novaMainOpenPending) sendNovaWindowEvent(mainWindow, "nova-open-main");
      },
      hide: hideNovaBubble,
      other: async (action, fromBubble) => {
        if (action === "shortcut-error" && !fromBubble) return novaWindowShortcut.error;
        if (action === "element-picker-shortcut-error" && !fromBubble && process.platform === "darwin") {
          const state = await store.getAppState();
          const provider = activeModelProvider(state.providers.find(entry => entry.id === state.activeProviderId), state.activeModelByProviderId);
          await pickerPolicy(provider?.isLocal === true);
          return novaElementPickerShortcut.error;
        }
        if (action === "microphone-settings" && process.platform === "darwin") {
          await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone");
          return;
        }
        if (action === "ready" && fromBubble) {
          novaBubbleReady = true;
          sendNovaElementPreview();
          if (novaBubble?.isVisible() && novaBubbleTogglePending) {
            novaBubbleTogglePending = false;
            sendNovaWindowEvent(novaBubble, "nova-bubble-toggle");
          }
          return;
        }
        if (action === "hide" && fromBubble) { hideNovaBubble(); return; }
        if (action === "draft-screen-question" && fromBubble) {
          if (!(await store.activeTenantId())) throw new Error("Connect an organization before asking in Chat.");
          const question = requireBoundedString(payload, "Question", 600);
          await openMainWindow();
          novaScreenDraft = question;
          if (novaMainReadyId === mainWindow?.webContents.id) sendNovaWindowEvent(mainWindow, "nova-screen-draft");
          hideNovaBubble();
          return;
        }
        if (action === "take-screen-question" && !fromBubble) {
          const question = novaScreenDraft;
          novaScreenDraft = undefined;
          return question;
        }
        if (action === "ready-main" && !fromBubble) {
          novaMainReadyId = event.sender.id;
          if (novaScreenDraft) sendNovaWindowEvent(mainWindow, "nova-screen-draft");
          if (novaMainOpenPending) {
            novaMainOpenPending = false;
            sendNovaWindowEvent(mainWindow, "nova-open-main");
          }
          return;
        }
        if (action === "take-conversation" && !fromBubble) {
          const transferred = novaTransferredConversation;
          novaTransferredConversation = undefined;
          return transferred;
        }
        throw new Error("Unknown Nova window action.");
      },
    }),
  ));
  ipcMain.handle("openadminos:nova-profile", handleTrusted(async (_event, request: unknown) => {
    const view = await store.handleNovaProfile(request);
    if (isPlainRecord(request) && request.action === "save") {
      if (!view.effective.callAssist) stopNovaCall();
      await registerNovaKey(false, view);
    }
    return view;
  }));
  ipcMain.handle("openadminos:nova-records", handleTrusted((_event, request: unknown) => store.handleNovaRecords(request)));
  ipcMain.handle("openadminos:start-graph-cache-preload", handleTrusted((_event, options?: unknown) => store.startGraphCachePreload(validateRefreshGraphCacheOptions(options))));
  ipcMain.handle("openadminos:cancel-graph-cache-preload", handleTrusted((_event, tenantId: unknown) => store.cancelGraphCachePreload(requireBoundedString(tenantId, "tenantId", 256))));
  ipcMain.handle(
    "openadminos:refresh-graph-cache",
    handleTrusted((_event, options?: unknown) =>
      store.refreshGraphCache(validateRefreshGraphCacheOptions(options)),
    ),
  );
  ipcMain.handle(
    "openadminos:read-graph-cache-row",
    handleTrusted((_event, input: unknown) => store.readGraphCacheRow(validateCacheDetail(input))),
  );
  ipcMain.handle(
    "openadminos:browse-graph-cache",
    handleTrusted((_event, input: unknown) => store.browseGraphCache(validateCachePage(input))),
  );
  ipcMain.handle(
    "openadminos:get-graph-cache-status",
    handleTrusted((_event, tenantId?: unknown) =>
      store.getGraphCacheStatus(optionalBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-drift-timeline",
    handleTrusted((_event, input: unknown) =>
      store.getDriftTimeline(validateDriftTimelineInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-drift-entry-detail",
    handleTrusted((_event, input: unknown) =>
      store.getDriftEntryDetail(validateDriftEntryDetailInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-drift-object-history",
    handleTrusted((_event, input: unknown) =>
      store.getDriftObjectHistory(validateDriftObjectHistoryInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-drift-status",
    handleTrusted((_event, tenantId: unknown) =>
      store.getDriftStatus(requireBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:list-drift-baselines",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("List baselines input must be an object.");
      }
      return store.listDriftBaselines({
        tenantId: requireBoundedString(input.tenantId, "tenantId", 256),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:create-drift-baseline",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Create baseline input must be an object.");
      }
      return store.createDriftBaseline({
        tenantId: requireBoundedString(input.tenantId, "tenantId", 256),
        name: requireBoundedString(input.name, "baseline name", 80),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:rename-drift-baseline",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Rename baseline input must be an object.");
      }
      return store.renameDriftBaseline({
        tenantId: requireBoundedString(input.tenantId, "tenantId", 256),
        baselineId: requireBoundedString(input.baselineId, "baselineId", 300),
        name: requireBoundedString(input.name, "baseline name", 80),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:retire-drift-baseline",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Retire baseline input must be an object.");
      }
      return store.retireDriftBaseline({
        tenantId: requireBoundedString(input.tenantId, "tenantId", 256),
        baselineId: requireBoundedString(input.baselineId, "baselineId", 300),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:get-drift-baseline-drift",
    handleTrusted((_event, input: unknown) =>
      store.getDriftBaselineDrift(validateDriftBaselineDriftInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-drift-time-compare",
    handleTrusted((_event, input: unknown) =>
      store.getDriftTimeCompare(validateDriftTimeCompareInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-drift-tenant-compare",
    handleTrusted((_event, input: unknown) =>
      store.getDriftTenantCompare(validateDriftTenantCompareInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:start-baseline-rollback",
    handleTrusted((_event, input: unknown) =>
      store.startBaselineRollback(validateStartBaselineRollbackInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:export-drift-baseline",
    handleTrusted(async (_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Baseline export input must be an object.");
      }
      const bundle = await store.buildDriftBaselineExport({
        tenantId: requireBoundedString(input.tenantId, "tenantId", 256),
        ...(input.baselineId !== undefined
          ? { baselineId: requireBoundedString(input.baselineId, "baselineId", 300) }
          : {}),
      });
      const objectCount = bundle.resources.reduce(
        (sum, entry) => sum + entry.objects.length,
        0,
      );
      const parent = mainWindow ?? undefined;
      const defaultPath = `openadminos-baseline-${bundle.baselineName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")}-${bundle.exportedAt.slice(0, 10)}.json`;
      const dialogOptions = {
        title: "Export baseline",
        defaultPath,
        filters: [{ name: "OpenAdminOS baseline export", extensions: ["json"] }],
      };
      const result = parent
        ? await dialog.showSaveDialog(parent, dialogOptions)
        : await dialog.showSaveDialog(dialogOptions);
      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }
      await writeFile(result.filePath, JSON.stringify(bundle, null, 2), "utf8");
      return { canceled: false, filePath: result.filePath, objectCount };
    }),
  );
  ipcMain.handle(
    "openadminos:read-drift-bundle-file",
    handleTrusted(async () => {
      const parent = mainWindow ?? undefined;
      const dialogOptions = {
        title: "Open baseline export",
        filters: [{ name: "OpenAdminOS baseline export", extensions: ["json"] }],
        properties: ["openFile" as const],
      };
      const result = parent
        ? await dialog.showOpenDialog(parent, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);
      const filePath = result.filePaths[0];
      if (result.canceled || !filePath) {
        return { canceled: true };
      }
      const fileStat = await stat(filePath);
      if (fileStat.size > 25 * 1024 * 1024) {
        throw new Error("Baseline export files larger than 25 MB are not supported.");
      }
      const raw = await readFile(filePath, "utf8");
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error("This file is not valid JSON.");
      }
      return { canceled: false, bundle: validateDriftBundle(parsed) };
    }),
  );
  ipcMain.handle(
    "openadminos:get-drift-bundle-compare",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Bundle compare input must be an object.");
      }
      const compare: DriftBundleCompareInput = {
        tenantId: requireBoundedString(input.tenantId, "tenantId", 256),
        bundle: validateDriftBundle(input.bundle),
      };
      if (input.resources !== undefined) {
        compare.resources = validateDriftResourceArray(input.resources, "resources");
      }
      if (input.limit !== undefined) {
        compare.limit = requireBoundedInteger(input.limit, "bundle compare limit", 1, 5_000);
      }
      if (input.includeAssignments !== undefined) {
        if (typeof input.includeAssignments !== "boolean") {
          throw new Error("includeAssignments must be a boolean.");
        }
        compare.includeAssignments = input.includeAssignments;
      }
      return store.getDriftBundleCompare(compare);
    }),
  );
  ipcMain.handle(
    "openadminos:get-retrieval-status",
    handleTrusted(() => store.getRetrievalStatusWithUpdates()),
  );
  ipcMain.handle(
    "openadminos:set-retrieval-auto-install",
    handleTrusted(async (_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("Automatic index install must be a boolean.");
      }
      // Settings replaces its status with the reply: keep the embedding model's state in it.
      await store.setRetrievalAutoInstallEnabled(enabled);
      return store.getRetrievalStatusWithEmbedding();
    }),
  );
  ipcMain.handle(
    "openadminos:get-retrieval-auto-install",
    handleTrusted(() => store.getRetrievalAutoInstallEnabled()),
  );
  ipcMain.handle(
    "openadminos:install-retrieval-index",
    handleTrusted(async (_event, input: unknown) => {
      const record = isPlainRecord(input) ? input : {};
      // Settings replaces its status with the reply: every reply carries the embedding model's state.
      if (record.source === "download") {
        await store.installRetrievalIndex(
          typeof record.baseUrl === "string" && record.baseUrl.length > 0
            ? { baseUrl: requireBoundedString(record.baseUrl, "baseUrl", 2048) }
            : {},
        );
        return store.getRetrievalStatusWithEmbedding();
      }
      const parent = mainWindow ?? undefined;
      const options = {
        title: "Select the documentation index folder",
        properties: ["openDirectory" as const],
      };
      const picked = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      const sourceDir = picked.filePaths[0];
      if (picked.canceled || !sourceDir) return store.getRetrievalStatusWithEmbedding();
      await store.installRetrievalIndex({ sourceDir });
      return store.getRetrievalStatusWithEmbedding();
    }),
  );
  ipcMain.handle(
    "openadminos:refresh-retrieval-index",
    handleTrusted(() => store.refreshRetrievalIndex()),
  );
  ipcMain.handle("openadminos:list-machines", handleTrusted(() => store.machinesService.list()));
  ipcMain.handle("openadminos:list-machine-addresses", handleTrusted(() =>
    machinesFixture?.listMachineAddresses() ?? Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
      (entries ?? []).filter(entry => !entry.internal &&
        // Link-local IPv6 requires a zone ID that the pairing token cannot carry.
        !(entry.family === "IPv6" && entry.scopeid > 0),
      ).map(({ address, family }) => ({ name, address, family })),
    ).sort((a, b) => a.family.localeCompare(b.family))));
  ipcMain.handle("openadminos:pick-machine-pool-model", handleTrusted(async event => {
    if (machinesFixture) return machinesFixture.pickMachinePoolModel();
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: "Choose a GGUF model",
      properties: ["openFile"],
      filters: [{ name: "GGUF model", extensions: ["gguf"] }],
    };
    const result = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
    const path = result.filePaths[0];
    return result.canceled || !path ? null : inspectMachineGguf(path, true);
  }));
  ipcMain.handle("openadminos:start-machine-pool", handleTrusted((_event, input: unknown) => {
    if (!isPlainRecord(input) || typeof input.modelPath !== "string" || input.modelPath.length > 32_767 ||
        !Array.isArray(input.machineIds) || input.machineIds.length > 64 ||
        !input.machineIds.every((id: unknown) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id))) {
      throw new Error("Choose a local GGUF file and paired machines, then try again.");
    }
    return machinesFixture?.startMachinePool() ?? store.startMachinePool({ modelPath: input.modelPath, machineIds: input.machineIds });
  }));
  ipcMain.handle("openadminos:stop-machine-pool", handleTrusted(() => machinesFixture?.stopMachinePool() ?? store.machinePool.stop()));
  ipcMain.handle("openadminos:get-machine-pool-status", handleTrusted(() => machinesFixture?.getMachinePoolStatus() ?? store.machinePool.getStatus()));
  ipcMain.handle("openadminos:get-machines-status", handleTrusted(async () => machinesFixture?.getMachinesStatus() ?? ({
    ...await store.machinesService.status(), appVersion: app.getVersion(), llamaBuild: LLAMA_BUILD,
  })));
  ipcMain.handle("openadminos:enable-machine-sharing", handleTrusted((_event, input: unknown) => {
    if (!isPlainRecord(input) || typeof input.host !== "string" || input.host.length > 253) {
      throw new Error("Enter a local network address or hostname, then turn on sharing again.");
    }
    return machinesFixture?.enableMachineSharing() ?? store.machinesService.enable(input.host);
  }));
  ipcMain.handle("openadminos:disable-machine-sharing", handleTrusted(() => machinesFixture?.disableMachineSharing() ?? store.machinesService.disable()));
  ipcMain.handle("openadminos:create-machine-pairing-token", handleTrusted(async () => {
    if (machinesFixture) return machinesFixture.createMachinePairingToken();
    const pairing = await store.machinesService.issueToken();
    return { ...pairing, qrDataUrl: await pairingQrDataUrl(pairing.token) };
  }));
  ipcMain.handle("openadminos:add-machine-from-token", handleTrusted((_event, token: unknown) => {
    if (typeof token !== "string" || token.length > 384) {
      throw new Error("Copy a new token from Share this machine, then try again.");
    }
    return store.machinesService.add(token);
  }));
  ipcMain.handle("openadminos:remove-machine", handleTrusted((_event, id: unknown) =>
    store.machinesService.remove(requireBoundedString(id, "machine id", 36))));
  ipcMain.handle(
    "openadminos:get-gateway-status",
    handleTrusted(() => store.getGatewayStatus()),
  );
  ipcMain.handle(
    "openadminos:enable-gateway",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Enable gateway input must be an object.");
      }
      return store.enableGateway({
        boundTenantId: requireBoundedString(input.boundTenantId, "boundTenantId", 256),
        ...(input.port !== undefined
          ? { port: requireBoundedInteger(input.port, "port", 1024, 65_535) }
          : {}),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:disable-gateway",
    handleTrusted(() => store.disableGateway()),
  );
  ipcMain.handle(
    "openadminos:pair-gateway-client",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) {
        throw new Error("Pair gateway client input must be an object.");
      }
      return store.pairGatewayClient({
        name: requireBoundedString(input.name, "name", 100),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:revoke-gateway-client",
    handleTrusted((_event, clientId: unknown) =>
      store.revokeGatewayClient(requireBoundedString(clientId, "clientId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:install-mcp-server",
    handleTrusted((_event, serverId: unknown, acknowledged: unknown) => {
      if (acknowledged !== undefined && typeof acknowledged !== "boolean") {
        throw new Error("Review and acknowledge portal control in the Marketplace, then install again.");
      }
      return store.installMcpServer(requireBoundedString(serverId, "serverId", 64), acknowledged === true);
    }),
  );
  ipcMain.handle(
    "openadminos:check-mcp-server",
    handleTrusted((_event, serverId: unknown) =>
      store.checkMcpServer(requireBoundedString(serverId, "serverId", 64)),
    ),
  );
  ipcMain.handle(
    "openadminos:uninstall-mcp-server",
    handleTrusted((_event, serverId: unknown) =>
      store.uninstallMcpServer(requireBoundedString(serverId, "serverId", 64)),
    ),
  );
  ipcMain.handle(
    "openadminos:set-mcp-server-enabled",
    handleTrusted((_event, serverId: unknown, enabled: unknown) => {
      if (typeof enabled !== "boolean") throw new Error("enabled must be a boolean.");
      return store.setMcpServerEnabled(requireBoundedString(serverId, "serverId", 64), enabled);
    }),
  );
  const handleDeviceControl = (channel: string, arity: number | readonly number[], call: (...args: unknown[]) => unknown) => {
    ipcMain.handle(`openadminos:${channel}`, handleTrusted((event, ...args: unknown[]) => {
      validateDeviceControlIpc(event, mainWindow?.webContents, args.length, arity);
      return call(...args);
    }));
  };
  handleDeviceControl("set-gateway-client-device-control", 2, (clientId, enabled) => {
    if (typeof clientId !== "string" || !/^client_[a-f0-9]{12}$/.test(clientId) || typeof enabled !== "boolean") {
      throw new Error("This client setting is invalid. Refresh Gateway settings and try again.");
    }
    return store.setGatewayClientDeviceControl(clientId, enabled);
  });
  handleDeviceControl("show-device-control-confirmation", 0, () => deviceControlConfirmation.show());
  ipcMain.handle("openadminos:confirmation-show-next", (event, ...args: unknown[]) =>
    deviceControlConfirmation.showNext(event, args));
  ipcMain.handle("openadminos:confirmation-decide", (event, ...args: unknown[]) =>
    deviceControlConfirmation.decide(event, args));
  for (const kind of ["approval", "click-confirmation", "action-confirmation", "capture-consent"]) {
    ipcMain.handle(`openadminos:decide-device-control-${kind}`, () => deviceControlConfirmation.refuseDecision());
  }
  handleDeviceControl("list-device-control-approvals", 0, () => deviceControlInteraction.approvals.list());
  handleDeviceControl("list-device-control-click-confirmations", 0, () => deviceControlInteraction.clicks.list());
  handleDeviceControl("list-device-control-permission-notices", 0, () => deviceControlInteraction.permissionNotices());
  handleDeviceControl("open-device-control-permission-settings", 1, permission => openDeviceControlPermissionSettings(permission));
  handleDeviceControl("recheck-device-control-permissions", 1, id => store.recheckDeviceControlPermissions(deviceControlIpcId(id)));
  handleDeviceControl("list-device-control-capture-consents", 0, () => deviceControlInteraction.captures.list());
  handleDeviceControl("list-device-control-action-confirmations", 0, () => deviceControlInteraction.actions.list());
  handleDeviceControl("list-device-control-sessions", 0, () => deviceControlInteraction.sessions());
  handleDeviceControl("stop-device-control-session", 1, (id) => deviceControlInteraction.stop(deviceControlIpcId(id)));
  handleDeviceControl("get-device-control-intro-seen", 0, () => store.getDeviceControlIntroSeen());
  handleDeviceControl("set-device-control-intro-seen", 0, () => store.setDeviceControlIntroSeen());
  ipcMain.handle("openadminos:portal-indicator-stop", (event, ...args: unknown[]) => {
    if (args.length) throw new Error("Use Stop in the device control indicator to end the session.");
    return deviceControlIndicator.stopFromRenderer(event);
  });
  ipcMain.handle(
    "openadminos:connect-sophos",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) throw new Error("Reopen Connections and enter the Sophos Central credentials.");
      return store.connectSophos({
        organizationId: requireBoundedString(input.organizationId, "organizationId", 400),
        clientId: requireBoundedString(input.clientId, "clientId", 512),
        clientSecret: requireBoundedString(input.clientSecret, "clientSecret", 4096),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:test-sophos",
    handleTrusted((_event, id: unknown) => store.testSophos(requireBoundedString(id, "organizationId", 400))),
  );
  ipcMain.handle(
    "openadminos:disconnect-sophos",
    handleTrusted((_event, id: unknown) => store.disconnectSophos(requireBoundedString(id, "organizationId", 400))),
  );
  ipcMain.handle(
    "openadminos:list-sophos-targets",
    handleTrusted((_event, id: unknown, search: unknown) => {
      if (typeof search !== "string" || search.length > 200) throw new Error("Enter a search of up to 200 characters.");
      return store.listSophosTargets(requireBoundedString(id, "organizationId", 400), search);
    }),
  );
  ipcMain.handle(
    "openadminos:prepare-sophos-change",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input) || !Array.isArray(input.targetIds) || input.targetIds.length > 50 ||
          (input.kind !== "isolate" && input.kind !== "release" && input.kind !== "scan")) {
        throw new Error("Choose a Sophos Central change and up to 50 endpoints.");
      }
      return store.prepareSophosChange({
        organizationId: requireBoundedString(input.organizationId, "organizationId", 400),
        kind: input.kind,
        targetIds: input.targetIds.map((id) => requireBoundedString(id, "endpoint ID", 36)),
        ...(input.kind === "scan" ? {} : { comment: requireBoundedString(input.comment, "isolation reason", 400) }),
      });
    }),
  );
  // Splashtop: the token arrives once with connect or rotate and never goes back to the renderer.
  ipcMain.handle(
    "openadminos:connect-splashtop",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) throw new Error("Splashtop connect input must be an object.");
      return store.connectSplashtop({
        organizationId: requireBoundedString(input.organizationId, "organizationId", 400),
        region: requireBoundedString(input.region, "region", 16) as ConnectSplashtopInput["region"],
        token: requireBoundedString(input.token, "token", 4096),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:test-splashtop",
    handleTrusted((_event, organizationId: unknown) =>
      store.testSplashtop(requireBoundedString(organizationId, "organizationId", 400)),
    ),
  );
  ipcMain.handle(
    "openadminos:rotate-splashtop-token",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) throw new Error("Splashtop token input must be an object.");
      return store.rotateSplashtopToken({
        organizationId: requireBoundedString(input.organizationId, "organizationId", 400),
        token: requireBoundedString(input.token, "token", 4096),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:disconnect-splashtop",
    handleTrusted((_event, organizationId: unknown) =>
      store.disconnectSplashtop(requireBoundedString(organizationId, "organizationId", 400)),
    ),
  );
  ipcMain.handle(
    "openadminos:list-splashtop-change-targets",
    handleTrusted((_event, organizationId: unknown, kind: unknown) =>
      store.listSplashtopChangeTargets(
        requireBoundedString(organizationId, "organizationId", 400),
        requireBoundedString(kind, "kind", 32) as SplashtopChangeKind,
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:prepare-splashtop-change",
    handleTrusted((_event, input: unknown) => {
      if (!isPlainRecord(input)) throw new Error("Splashtop change input must be an object.");
      // The host validates the kind, ids and names again before it reads Splashtop.
      return store.prepareSplashtopChange({
        ...(input as unknown as PrepareSplashtopChangeInput),
        organizationId: requireBoundedString(input.organizationId, "organizationId", 400),
      });
    }),
  );
  ipcMain.handle(
    "openadminos:get-fleet-drift-status",
    handleTrusted((_event, input: unknown) => {
      if (input !== undefined && !isPlainRecord(input)) {
        throw new Error("Fleet drift status input must be an object.");
      }
      const groupId =
        input !== undefined
          ? optionalBoundedString((input as Record<string, unknown>).groupId, "groupId", 128)
          : undefined;
      return store.getFleetDriftStatus(groupId ? { groupId } : {});
    }),
  );
  ipcMain.handle(
    "openadminos:get-graph-cache-refresh-schedule",
    handleTrusted((_event, tenantId?: unknown) =>
      store.getGraphCacheRefreshSchedule(
        optionalBoundedString(tenantId, "tenantId", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:set-graph-cache-refresh-schedule",
    handleTrusted(async (_event, input: unknown) => {
      const schedule = await store.setGraphCacheRefreshSchedule(
        validateSetGraphCacheRefreshScheduleInput(input),
      );
      if (schedule.enabled) void registerSchedulerIfReady("schedule");
      else void unregisterSchedulerIfUnused();
      return schedule;
    }),
  );
  ipcMain.handle(
    "openadminos:get-local-data-summary",
    handleTrusted((_event, tenantId?: unknown) =>
      store.getLocalDataSummary(optionalBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:clear-intune-chat-history",
    handleTrusted(() => store.clearIntuneChatHistory()),
  );
  ipcMain.handle(
    "openadminos:clear-graph-cache",
    handleTrusted((_event, tenantId?: unknown) =>
      store.clearGraphCache(optionalBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-run-history-retention-settings",
    handleTrusted(() => store.getRunHistoryRetentionSettings()),
  );
  ipcMain.handle(
    "openadminos:set-run-history-retention-settings",
    handleTrusted((_event, input: unknown) =>
      store.setRunHistoryRetentionSettings(
        validateSetRunHistoryRetentionSettingsInput(input),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:prune-run-history-now",
    handleTrusted(() => store.pruneRunHistoryNow()),
  );
  ipcMain.handle(
    "openadminos:get-drift-retention-settings",
    handleTrusted(() => store.getDriftRetentionSettings()),
  );
  ipcMain.handle(
    "openadminos:set-drift-retention-settings",
    handleTrusted((_event, input: unknown) =>
      store.setDriftRetentionSettings(
        validateSetDriftRetentionSettingsInput(input),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:prune-drift-history-now",
    handleTrusted(() => store.pruneDriftHistoryNow()),
  );
  ipcMain.handle(
    "openadminos:export-audit-log",
    handleTrusted(async (_event, input: unknown) => {
      const validated = validateExportAuditLogInput(input);
      const exported = await store.exportAuditLog(validated);
      if (!validated.saveToFile) return exported;
      return saveAuditLogExport(exported, (options) => mainWindow
        ? dialog.showSaveDialog(mainWindow, options)
        : dialog.showSaveDialog(options));
    }),
  );
  ipcMain.handle(
    "openadminos:get-audit-log-status",
    handleTrusted(() => store.getAuditLogStatus()),
  );
  ipcMain.handle("openadminos:set-redaction", handleTrusted((_event, input: unknown) => store.setRedaction(input)));
  ipcMain.handle(
    "openadminos:get-self-training-settings",
    handleTrusted(() => store.getSelfTrainingSettings()),
  );
  ipcMain.handle(
    "openadminos:get-chat-investigation-settings",
    handleTrusted(() => store.getChatInvestigationSettings()),
  );
  ipcMain.handle(
    "openadminos:set-chat-investigation-mode",
    handleTrusted((_event, mode: unknown) =>
      store.setChatInvestigationMode(validateChatInvestigationMode(mode)),
    ),
  );
  ipcMain.handle(
    "openadminos:set-self-training-enabled",
    handleTrusted((_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") {
        throw new Error("Self-training enabled must be a boolean.");
      }
      return store.setSelfTrainingEnabled(enabled);
    }),
  );
  ipcMain.handle(
    "openadminos:list-self-training-suggestions",
    handleTrusted((_event, status?: unknown) =>
      store.listSelfTrainingSuggestions(validateSelfTrainingSuggestionStatus(status)),
    ),
  );
  ipcMain.handle(
    "openadminos:approve-self-training-suggestion",
    handleTrusted((_event, id: unknown) =>
      store.approveSelfTrainingSuggestion(
        requireBoundedString(id, "self-training suggestion id", 128),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:reject-self-training-suggestion",
    handleTrusted((_event, id: unknown) =>
      store.rejectSelfTrainingSuggestion(
        requireBoundedString(id, "self-training suggestion id", 128),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:reset-self-training-suggestions",
    handleTrusted((_event, input: unknown) =>
      store.resetSelfTrainingSuggestions(validateResetSelfTrainingInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:list-workspaces",
    handleTrusted((_event, tenantId?: unknown) =>
      store.listWorkspaces(optionalBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:get-workspace",
    handleTrusted((_event, id: unknown) =>
      store.getWorkspace(requireBoundedString(id, "workspaceId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:create-workspace",
    handleTrusted((_event, input: unknown) =>
      store.createWorkspace(validateCreateWorkspaceInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:update-workspace",
    handleTrusted((_event, id: unknown, input: unknown) =>
      store.updateWorkspace(
        requireBoundedString(id, "workspaceId", 128),
        validateUpdateWorkspaceInput(input),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:archive-workspace",
    handleTrusted((_event, id: unknown) =>
      store.archiveWorkspace(requireBoundedString(id, "workspaceId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:delete-workspace",
    handleTrusted((_event, id: unknown) =>
      store.deleteWorkspace(requireBoundedString(id, "workspaceId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:add-workspace-note",
    handleTrusted((_event, workspaceId: unknown, content: unknown) =>
      store.addWorkspaceNote(
        requireBoundedString(workspaceId, "workspaceId", 128),
        requireBoundedString(content, "note content", 20_000),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-workspace-note",
    handleTrusted((_event, noteId: unknown, content: unknown) =>
      store.updateWorkspaceNote(
        requireBoundedString(noteId, "noteId", 128),
        requireBoundedString(content, "note content", 20_000),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:pin-workspace-evidence",
    handleTrusted((_event, input: unknown) =>
      store.pinWorkspaceEvidence(validatePinWorkspaceEvidenceInput(input)),
    ),
  );
  ipcMain.handle(
    "openadminos:link-workspace-conversation",
    handleTrusted((_event, workspaceId: unknown, conversationId: unknown) =>
      store.linkWorkspaceConversation(
        requireBoundedString(workspaceId, "workspaceId", 128),
        requireBoundedString(conversationId, "conversationId", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:link-workspace-run",
    handleTrusted((_event, workspaceId: unknown, runId: unknown) =>
      store.linkWorkspaceRun(
        requireBoundedString(workspaceId, "workspaceId", 128),
        requireBoundedString(runId, "runId", 128),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:import-multi-tenant-result-to-workspaces",
    handleTrusted((_event, input: unknown) =>
      store.importMultiTenantResultToWorkspaces(
        validateImportMultiTenantResultToWorkspacesInput(input),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:export-workspace-dossier",
    handleTrusted((_event, id: unknown) =>
      store.exportWorkspaceDossier(requireBoundedString(id, "workspaceId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:list-connectors",
    handleTrusted(() => store.listConnectors()),
  );
  ipcMain.handle("openadminos:test-connector", handleTrusted((_event, id: unknown) =>
    store.testConnector(requireBoundedString(id, "connectorId", 128)),
  ),
  );
  ipcMain.handle(
    "openadminos:set-connector-config",
    handleTrusted((_event, id: unknown, config: unknown) =>
      store.setConnectorConfig(
        requireBoundedString(id, "connectorId", 128),
        validateJsonRecord(config, "connector config", 20_000),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:set-connector-secret",
    handleTrusted((_event, id: unknown, key: unknown, value: unknown) =>
      store.setConnectorSecret(
        requireBoundedString(id, "connectorId", 128),
        requireBoundedString(key, "connector secret key", 128),
        validateConnectorSecretValue(value),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:list-connector-teams",
    handleTrusted((_event, id: unknown) =>
      store.listConnectorTeams(requireBoundedString(id, "connectorId", 128)),
    ),
  );
  ipcMain.handle(
    "openadminos:list-connector-channels",
    handleTrusted((_event, id: unknown, teamId: unknown) =>
      store.listConnectorChannels(
        requireBoundedString(id, "connectorId", 128),
        requireBoundedString(teamId, "teamId", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:get-whatsapp-web-status",
    handleTrusted(() => store.getWhatsAppWebStatus()),
  );
  ipcMain.handle(
    "openadminos:start-whatsapp-web-login",
    handleTrusted(() => store.startWhatsAppWebLogin()),
  );
  ipcMain.handle(
    "openadminos:disconnect-whatsapp-web",
    handleTrusted(() => store.disconnectWhatsAppWeb()),
  );
  ipcMain.handle(
    "openadminos:list-whatsapp-web-groups",
    handleTrusted(() => store.listWhatsAppWebGroups()),
  );
  ipcMain.handle(
    "openadminos:send-whatsapp-web-test-message",
    handleTrusted((_event, to: unknown) =>
      store.sendWhatsAppWebTestMessage(
        requireBoundedString(to, "WhatsApp recipient", 256),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:respond-to-connector-confirm",
    handleTrusted((_event, requestId: unknown, decision: unknown) => {
      respondConnectorConfirm(
        requireBoundedString(requestId, "requestId", 128),
        validateConnectorDecision(decision),
      );
    }),
  );
  ipcMain.handle("openadminos:install-agent", handleTrusted((_event, agentId: unknown) =>
    store.installAgent(requireAgentSlug(agentId, "agentId")),
  ),
  );
  ipcMain.handle("openadminos:uninstall-agent", handleTrusted(async (_event, slug: unknown) => {
    const state = await store.uninstallAgent(requireAgentSlug(slug, "slug"));
    void unregisterSchedulerIfUnused();
    return state;
  }));
  ipcMain.handle("openadminos:get-agent-update-review", handleTrusted((_event, slug: unknown) =>
    store.getAgentUpdateReview(requireAgentSlug(slug, "slug")),
  ),
  );
  ipcMain.handle(
    "openadminos:update-agent",
    handleTrusted((_event, slug: unknown, options?: unknown) =>
      store.updateAgent(
        requireAgentSlug(slug, "slug"),
        validateAgentUpdateOptions(options),
      ),
    ),
  );
  ipcMain.handle("openadminos:set-active-provider", handleTrusted(async (_event, id: unknown) =>
    afterNovaContextChange(await store.setActiveProvider(validateProviderId(id)), { tellPanel: true }),
  ),
  );
  ipcMain.handle(
    "openadminos:dismiss-provider-auto-select-notice",
    handleTrusted(() => store.dismissProviderAutoSelectNotice()),
  );
  ipcMain.handle(
    "openadminos:dismiss-managed-policy-notice",
    handleTrusted(() => store.dismissManagedPolicyNotice()),
  );
  ipcMain.handle(
    "openadminos:set-active-model",
    handleTrusted(async (_event, providerId: unknown, model: unknown) =>
      afterNovaContextChange(await store.setActiveModel(validateProviderId(providerId), validateActiveModel(model)), { tellPanel: true }),
    ),
  );
  ipcMain.handle("openadminos:office-fullscreen", handleTrusted((event, active: unknown) => {
    if (typeof active !== "boolean" || event.sender !== mainWindow?.webContents || !officeWindowMode) throw new Error("Full screen is available in the main desktop window.");
    return officeWindowMode.set(active);
  }));
  ipcMain.handle("openadminos:office-review", handleTrusted((_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Choose a finding to review.");
    return store.reviewOfficeFinding(input as Parameters<typeof store.reviewOfficeFinding>[0]);
  }));
  ipcMain.handle("openadminos:office-ask", handleTrusted((_event, input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Choose a teammate and enter a question.");
    return store.askOfficePersona(input as Parameters<typeof store.askOfficePersona>[0]);
  }));
  ipcMain.handle("openadminos:office-save", handleTrusted(async (_event, input: unknown) => {
    const office = await store.saveOfficePersona(input);
    if (office.personas.some(p => p.enabled && (p.intervalMinutes !== null || Boolean(p.calendar) || Boolean(p.watch)))) void registerSchedulerIfReady("schedule");
    else void unregisterSchedulerIfUnused();
    return office;
  }));
  ipcMain.handle("openadminos:office-delete", handleTrusted(async (_event, id: unknown) => {
    const office = await store.deleteOfficePersona(requireBoundedString(id, "personaId", 128));
    void unregisterSchedulerIfUnused();
    return office;
  }));
  ipcMain.handle("openadminos:office-start", handleTrusted((_event, id: unknown) =>
    store.startOfficePersona(requireBoundedString(id, "personaId", 128))));
  ipcMain.handle("openadminos:office-stop", handleTrusted(async (_event, id: unknown) => {
    const office = await store.stopOfficePersona(requireBoundedString(id, "personaId", 128));
    void unregisterSchedulerIfUnused();
    return office;
  }));
  ipcMain.handle(
    "openadminos:start-run",
    handleTrusted((_event, agentSlug: unknown, options?: unknown) =>
      // A renderer start may only pin the active organization's tenant.
      store.startRun(
        requireAgentSlug(agentSlug, "agentSlug"),
        validateStartRunOptions(options),
        { activeOrganizationOnly: true },
      ),
    ),
  );
  ipcMain.handle("openadminos:get-run", handleTrusted((_event, id: unknown) =>
    store.getRun(requireBoundedString(id, "runId", 128)),
  ));
  ipcMain.handle("openadminos:mfa-account-names", handleTrusted((event, runId: unknown) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Open the MFA gap audit in the main window.");
    }
    if (runId === null) return store.cancelMfaAccountNames();
    return store.resolveMfaAccountNames(requireBoundedString(runId, "runId", 128));
  }));
  ipcMain.handle(
    "openadminos:confirm-run",
    handleTrusted((_event, runId: unknown, phrase: unknown) =>
      // Every approval from the renderer applies only in the active organization.
      store.confirmRun(
        requireBoundedString(runId, "runId", 128),
        requireBoundedString(phrase, "confirmation phrase", 500),
        { activeOrganizationOnly: true },
      ),
    ),
  );
  ipcMain.handle("openadminos:check-rbac-verification", handleTrusted((_event, runId: unknown, action: unknown) => {
    if (action !== "read" && action !== "close") throw new Error("Select Check again or Close as unverified.");
    return store.checkRbacVerification(requireBoundedString(runId, "runId", 128), action);
  }));
  ipcMain.handle("openadminos:reject-run", handleTrusted((_event, runId: unknown) =>
    store.rejectRun(requireBoundedString(runId, "runId", 128), { activeOrganizationOnly: true }),
  ),
  );
  ipcMain.handle("openadminos:mark-run-reviewed", handleTrusted((_event, runId: unknown) =>
    store.markRunReviewed(requireBoundedString(runId, "runId", 128)),
  ));
  ipcMain.handle("openadminos:list-incident-notes", handleTrusted((_event, scope: unknown) =>
    store.listIncidentNotes(requireBoundedString(scope, "scope", 2048)),
  ));
  ipcMain.handle("openadminos:save-incident-note", handleTrusted((_event, scope: unknown, runId: unknown, note: unknown, revision: unknown) =>
    store.saveIncidentNote(requireBoundedString(scope, "scope", 2048), requireBoundedString(runId, "runId", 128),
      note === null ? null : requireBoundedString(note, "note", 2000),
      revision === undefined ? undefined : requireBoundedString(revision, "revision", 64)),
  ));
  ipcMain.handle("openadminos:review-run-delivery", handleTrusted((_event, runId: unknown, stepId: unknown) =>
    store.reviewRunDelivery(requireBoundedString(runId, "runId", 128), requireBoundedString(stepId, "stepId", 128)),
  ));
  ipcMain.handle("openadminos:cancel-run", handleTrusted((_event, runId: unknown) =>
    store.cancelRun(requireBoundedString(runId, "runId", 128)),
  ),
  );
  ipcMain.handle("openadminos:list-tenants", handleTrusted(() => store.listTenants()));
  ipcMain.handle(
    "openadminos:get-requested-scopes",
    handleTrusted(() => store.listRequestedScopes()),
  );
  ipcMain.handle("openadminos:connect-tenant", handleTrusted(async (_event, input?: unknown) => {
    const state = await store.connectTenant(validateConnectTenantOptions(input));
    void registerSchedulerIfReady("tenant");
    return afterNovaContextChange(state, { tellPanel: true });
  }));
  ipcMain.handle(
    "openadminos:add-tenant-access",
    handleTrusted((_event, tenantId: unknown, partIds: unknown) => {
      const checked = validatePartIds(partIds, "partIds");
      if (checked.length === 0) throw new Error("Select at least one service part.");
      return store.addTenantAccess(
        requireBoundedString(tenantId, "tenantId", 256),
        checked,
      );
    }),
  );
  ipcMain.handle(
    "openadminos:refresh-tenant-grants",
    handleTrusted((_event, tenantId: unknown) =>
      store.refreshTenantGrants(requireBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:retry-tenant-license-check",
    handleTrusted((_event, tenantId: unknown) =>
      store.retryTenantLicenseCheck(requireBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  // Aborts the host operation: its signal reaches MSAL and the Graph fetch.
  ipcMain.handle(
    "openadminos:cancel-tenant-check",
    handleTrusted((_event, tenantId: unknown) =>
      store.cancelTenantCheck(requireBoundedString(tenantId, "tenantId", 256)),
    ),
  );
  ipcMain.handle(
    "openadminos:cancel-connect-tenant",
    handleTrusted(() => store.cancelConnectTenant()),
  );
  // A Nova voice session belongs to one organization, its connection and
  // one reasoning provider: a change to any of them ends it, and a hosted
  // start in progress checks again before it sends anything. The panel
  // closes its audio itself when the active organization changes; for the
  // other changes it is told.
  const afterNovaContextChange = async <T,>(state: T, options: { tellPanel: boolean }): Promise<T> => {
    novaTransferredConversation = undefined;
    stopNovaCall("context-changed");
    sendNovaWindowEvent(novaBubble, "nova-context-changed");
    try {
      const ended = await novaService?.sessionContextChanged();
      if (ended && options.tellPanel) {
        sendNovaWindowEvent(mainWindow, NOVA_SESSION_CONTEXT_ENDED_REASON);
        sendNovaWindowEvent(novaBubble, NOVA_SESSION_CONTEXT_ENDED_REASON);
      }
    } catch (error) {
      console.warn("[nova] the voice session could not be checked after a change of organization, connection or provider", error);
    }
    return state;
  };
  const afterOrganizationSwitch = <T,>(state: T): Promise<T> => afterNovaContextChange(state, { tellPanel: false });
  ipcMain.handle("openadminos:set-active-tenant", handleTrusted(async (_event, id: unknown) =>
    afterOrganizationSwitch(await store.setActiveTenant(requireBoundedString(id, "tenantId", 256))),
  ),
  );
  ipcMain.handle("openadminos:set-active-organization", handleTrusted(async (_event, id: unknown) =>
    afterOrganizationSwitch(await store.setActiveOrganization(id === null ? null : requireBoundedString(id, "organizationId", 300))),
  ),
  );
  ipcMain.handle("openadminos:rename-organization", handleTrusted((_event, id: unknown, name: unknown) =>
    store.renameOrganization(
      requireBoundedString(id, "organizationId", 300),
      // UTF-16 length: the stored limit counts code points, each at most two units.
      requireBoundedString(name, "name", ORGANIZATION_NAME_MAX_LENGTH * 2),
    ),
  ),
  );
  ipcMain.handle("openadminos:assign-agent-schedule", handleTrusted((_event, slug: unknown, organizationId: unknown) =>
    store.assignAgentSchedule(
      requireAgentSlug(slug, "slug"),
      requireBoundedString(organizationId, "organizationId", 300),
    ),
  ),
  );
  ipcMain.handle("openadminos:dismiss-organization-migration-notice", handleTrusted(() =>
    store.dismissOrganizationMigrationNotice(),
  ));
  ipcMain.handle("openadminos:disconnect-tenant", handleTrusted(async (_event, id: unknown) => {
    // A session in the organization being disconnected ends when the tenant
    // closes, not after the cleanup.
    // The tenant closing ends it through the state change below; the check
    // runs again when Disconnect returns.
    return afterNovaContextChange(await store.disconnectTenant(requireBoundedString(id, "tenantId", 256)), { tellPanel: true });
  }),
  );
  ipcMain.handle("openadminos:retry-tenant-cleanup", handleTrusted((_event, id: unknown) =>
    store.retryTenantCleanup(requireBoundedString(id, "tenantId", 256)),
  ));
  ipcMain.handle(
    "openadminos:remove-saved-app-registration",
    handleTrusted((_event, clientId: unknown, directoryTenantId?: unknown) =>
      store.removeSavedAppRegistration(
        requireBoundedString(clientId, "clientId", 64),
        directoryTenantId === undefined || directoryTenantId === ""
          ? undefined
          : requireBoundedString(directoryTenantId, "directoryTenantId", 128),
      ),
    ),
  );
  ipcMain.handle("openadminos:get-agent-manifest", handleTrusted((_event, slug: unknown) =>
    store.getAgentManifest(requireAgentSlug(slug, "slug")),
  ),
  );
  ipcMain.handle("openadminos:directory-search", handleTrusted((_event, slug, field, tenantId, query, ids) => {
    if (!Array.isArray(ids) || ids.length > 40 || typeof query !== "string" || query.length > 160) {
      throw new Error("Enter a shorter query or look up fewer directory objects.");
    }
    return store.searchDirectory(requireAgentSlug(slug, "slug"), requireBoundedString(field, "setting", 120),
      tenantId === null ? null : requireBoundedString(tenantId, "tenantId", 256), query,
      ids.map(id => requireBoundedString(id, "directory identifier", 320)));
  }));
  ipcMain.handle("openadminos:directory-consent", handleTrusted((_event, slug, field, tenantId) =>
    store.grantDirectoryAccess(requireAgentSlug(slug, "slug"), requireBoundedString(field, "setting", 120),
      requireBoundedString(tenantId, "tenantId", 256))));
  ipcMain.handle("openadminos:agent-settings-precheck", handleTrusted((_event, slug, tenantId, settings) =>
    store.precheckAgent(requireAgentSlug(slug, "slug"), tenantId === null ? null : requireBoundedString(tenantId, "tenantId", 256),
      settings === null ? null : validateJsonRecord(settings, "agent settings", 50_000))));
  ipcMain.handle("openadminos:agent-settings-suggest", handleTrusted((_event, slug, tenantId, settings) =>
    store.suggestAgentSettings(requireAgentSlug(slug, "slug"), requireBoundedString(tenantId, "tenantId", 256),
      validateJsonRecord(settings, "agent settings", 50_000))));
  ipcMain.handle(
    "openadminos:update-agent-settings",
    handleTrusted((_event, slug: unknown, values: unknown) =>
      store.updateAgentSettings(
        requireAgentSlug(slug, "slug"),
        validateJsonRecord(values, "agent settings", 50_000),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-agent-schedule",
    handleTrusted(async (_event, slug: unknown, schedule: unknown) => {
      const validatedSchedule = validateAgentSchedule(schedule);
      const state = await store.updateAgentSchedule(
        requireAgentSlug(slug, "slug"),
        validatedSchedule,
      );
      if (validatedSchedule?.enabled === true) void registerSchedulerIfReady("schedule");
      else void unregisterSchedulerIfUnused();
      return state;
    }),
  );
  ipcMain.handle(
    "openadminos:update-agent-teams-delivery",
    handleTrusted((_event, slug: unknown, delivery: unknown) =>
      store.updateAgentTeamsDelivery(
        requireAgentSlug(slug, "slug"),
        validateAgentTeamsDelivery(delivery),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-agent-whatsapp-web-delivery",
    handleTrusted((_event, slug: unknown, delivery: unknown) =>
      store.updateAgentWhatsAppWebDelivery(
        requireAgentSlug(slug, "slug"),
        validateAgentWhatsAppWebDelivery(delivery),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-agent-outlook-delivery",
    handleTrusted((_event, slug: unknown, delivery: unknown) =>
      store.updateAgentOutlookDelivery(
        requireAgentSlug(slug, "slug"),
        validateAgentOutlookDelivery(delivery),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-agent-slack-delivery",
    handleTrusted((_event, slug: unknown, delivery: unknown) =>
      store.updateAgentSlackDelivery(
        requireAgentSlug(slug, "slug"),
        validateAgentSlackDelivery(delivery),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-agent-discord-delivery",
    handleTrusted((_event, slug: unknown, delivery: unknown) =>
      store.updateAgentDiscordDelivery(
        requireAgentSlug(slug, "slug"),
        validateAgentDiscordDelivery(delivery),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:update-agent-signal-delivery",
    handleTrusted((_event, slug: unknown, delivery: unknown) =>
      store.updateAgentSignalDelivery(
        requireAgentSlug(slug, "slug"),
        validateAgentSignalDelivery(delivery),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:draft-agent-manifest",
    handleTrusted((_event, prompt: unknown) =>
      store.draftAgentManifest(requireBoundedString(prompt, "prompt", 20_000)),
    ),
  );
  ipcMain.handle(
    "openadminos:validate-agent-draft",
    handleTrusted((_event, yamlSource: unknown, allowedSlug?: unknown) =>
      store.validateAgentDraft(
        requireBoundedString(yamlSource, "yamlSource", 300_000),
        allowedSlug === undefined ? undefined : requireAgentSlug(allowedSlug, "allowedSlug"),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:preflight-agent-draft",
    handleTrusted((_event, yamlSource: unknown, allowedSlug?: unknown) =>
      store.preflightAgentDraft(
        requireBoundedString(yamlSource, "yamlSource", 300_000),
        allowedSlug === undefined ? undefined : requireAgentSlug(allowedSlug, "allowedSlug"),
      ),
    ),
  );
  if (networkRehearsal) {
    ipcMain.handle("openadminos:network-rehearsal", handleTrusted((_event, action: unknown) =>
      rehearseLocally(join(app.getPath("userData"), "network-rehearsal.sqlite"), action)));
  }
  ipcMain.handle("openadminos:review-device-check", handleTrusted((_event, request: unknown) =>
    store.reviewDeviceCheck(request)));
  ipcMain.handle("openadminos:save-device-check", handleTrusted((_event, request: unknown, fingerprint: unknown) =>
    store.saveDeviceCheck(request, fingerprint)));
  ipcMain.handle("openadminos:dismiss-schedule-suggestion", handleTrusted((_event, runId: unknown) =>
    store.dismissScheduleSuggestion(requireBoundedString(runId, "runId", 256))));
  ipcMain.handle(
    "openadminos:save-agent-draft",
    handleTrusted((_event, yamlSource: unknown) =>
      store.saveAgentDraft(requireBoundedString(yamlSource, "yamlSource", 300_000)),
    ),
  );
  ipcMain.handle(
    "openadminos:update-user-agent-draft",
    handleTrusted((_event, slug: unknown, yamlSource: unknown) =>
      store.updateUserAgentDraft(
        requireAgentSlug(slug, "slug"),
        requireBoundedString(yamlSource, "yamlSource", 300_000),
      ),
    ),
  );
  ipcMain.handle("openadminos:portable-skill-status", handleTrusted(() => getPortableSkillStatus()));
  ipcMain.handle("openadminos:export-portable-skill", handleTrusted(async () => {
    const options: Electron.OpenDialogOptions = {
      title: "Export Intune device health",
      buttonLabel: "Export here",
      properties: ["openDirectory", "createDirectory"],
    };
    const result = await (mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options));
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    return exportPortableSkill(result.filePaths[0]);
  }));
  ipcMain.handle(
    "openadminos:export-agent-draft-bundle",
    handleTrusted(async (_event, yamlSource: unknown) => {
      const validatedYaml = requireBoundedString(yamlSource, "yamlSource", 300_000);
      const parent = mainWindow ?? undefined;
      const result = parent
        ? await dialog.showOpenDialog(parent, {
            title: "Export agent bundle",
            buttonLabel: "Export here",
            properties: ["openDirectory", "createDirectory"],
          })
        : await dialog.showOpenDialog({
            title: "Export agent bundle",
            buttonLabel: "Export here",
            properties: ["openDirectory", "createDirectory"],
          });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true };
      }
      return store.exportAgentDraftBundle(validatedYaml, result.filePaths[0]);
    }),
  );
  ipcMain.handle(
    "openadminos:prepare-agent-community-submission",
    handleTrusted((_event, yamlSource: unknown, metadata: unknown, allowedSlug?: unknown) =>
      store.prepareAgentCommunitySubmission(
        requireBoundedString(yamlSource, "yamlSource", 300_000),
        validateCommunitySubmissionMetadata(metadata),
        allowedSlug === undefined ? undefined : requireAgentSlug(allowedSlug, "allowedSlug"),
      ),
    ),
  );
  ipcMain.handle(
    "openadminos:submit-agent-community-submission",
    handleTrusted((_event, yamlSource: unknown, metadata: unknown, allowedSlug?: unknown) =>
      store.submitAgentCommunitySubmission(
        requireBoundedString(yamlSource, "yamlSource", 300_000),
        validateCommunitySubmissionMetadata(metadata),
        allowedSlug === undefined ? undefined : requireAgentSlug(allowedSlug, "allowedSlug"),
      ),
    ),
  );
  ipcMain.handle("openadminos:open-external", handleTrusted((_event, url: unknown) => {
    openExternalUrl(requireBoundedString(url, "url", 12_000));
  }));
  ipcMain.handle("openadminos:get-update-state", handleTrusted(() => getUpdateState()));
  ipcMain.handle("openadminos:check-for-updates-now", handleTrusted(() => checkForUpdatesNow()));
  ipcMain.handle("openadminos:apply-update-now", handleTrusted(() => applyUpdateNow()));
  ipcMain.handle(
    "openadminos:get-update-channel",
    handleTrusted(async () => getUpdateChannelSettings(await store.getUpdateChannel())),
  );
  ipcMain.handle(
    "openadminos:set-update-channel",
    handleTrusted(async (_event, channel: unknown) => {
      if (channel !== "stable" && channel !== "nightly") {
        throw new Error("Update channel must be stable or nightly.");
      }
      const unavailable = getUpdateChannelSettings(channel).unavailableReason;
      if (unavailable) {
        throw new Error(UPDATE_UNAVAILABLE_DETAIL[unavailable]);
      }
      return setUpdateChannel(channel, (next) => store.setUpdateChannel(next));
    }),
  );
  subscribeToUpdateState((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("openadminos:update-state", state);
    }
  });
  ipcMain.handle(
    "openadminos:save-text-file",
    handleTrusted(async (_event, args: unknown) => {
      const validatedArgs = validateSaveTextFileArgs(args);
      const parent = mainWindow ?? undefined;
      const result = parent
        ? await dialog.showSaveDialog(parent, {
            defaultPath: validatedArgs.suggestedName,
            filters: validatedArgs.filters,
          })
        : await dialog.showSaveDialog({
            defaultPath: validatedArgs.suggestedName,
            filters: validatedArgs.filters,
          });
      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }
      await writeFile(result.filePath, validatedArgs.content, "utf8");
      return { canceled: false, filePath: result.filePath };
    }),
  );
}

// A pending Reset OpenAdminOS, read before the lock. A scheduler wake never
// runs or resumes a reset: on macOS it is the LaunchAgent's own job, which
// the reset unloads, so it exits and leaves the reset to an interactive
// launch, and it never touches the scheduler registration meanwhile.
function pendingLocalResetBuildNow(): "installed" | "development" | "unknown" | undefined {
  try {
    const marker = readLocalResetMarker(app.getPath("userData"));
    return marker ? marker.build ?? "unknown" : undefined;
  } catch {
    return undefined;
  }
}
/** Read again under the lock below; that reading drives the wipe and the cleanup after it. */
let pendingLocalResetBuild = pendingLocalResetBuildNow();
const yieldToPendingLocalReset = Boolean(pendingLocalResetBuild && isBackgroundSchedulerLaunch);
let localResetYielding = yieldToPendingLocalReset;
if (yieldToPendingLocalReset) {
  console.info("[local-reset] a reset is pending; the scheduler wake leaves it to an interactive launch");
  app.exit(0);
}

// A scheduler registration written by a development checkout relaunches
// it every minute. That copy holds the single-instance lock, so this launch
// would hand off to it and show a blank dev window instead. Point such a
// registration (or one whose binary is gone) at this copy before taking
// the lock, and stop the other copy.
if (app.isPackaged && !isBackgroundSchedulerLaunch && !pendingLocalResetBuild) {
  try {
    if (process.platform === "darwin" && macosLaunchAgentState() === "stale") {
      writeMacosLaunchAgent();
      debugStartupLog("repointed scheduler LaunchAgent at this app");
    } else if (process.platform === "win32") {
      const xml = windowsSchedulerTaskXml();
      if (windowsTaskState(xml, existsSync) === "stale") {
        repairWindowsSchedulerTask(xml === undefined ? undefined : windowsTaskBinary(xml));
        debugStartupLog("repointed scheduler task at this app");
      }
    }
  } catch (error) {
    console.warn("[scheduler] could not repoint the OS scheduler at this app:", error);
  }
}

// A yielding scheduler wake does not take the lock either, so the
// interactive launch that finishes the reset never loses it to that wake.
const gotLock = yieldToPendingLocalReset ? false : app.requestSingleInstanceLock();
debugStartupLog("single instance lock", {
  gotLock,
  argv: process.argv,
  isBackgroundSchedulerLaunch,
  isMenuBarLaunch,
  isMacosLoginItemLaunch,
});

if (!gotLock) {
  debugStartupLog("quitting because single instance lock was not acquired");
  app.quit();
} else {
  // A pending Reset OpenAdminOS empties the data folder now: after the
  // single-instance lock, before Chromium reads Local State and before any
  // store, session or safeStorage use.
  // app.exit does not stop this script, so a yielding wake skips the wipe too.
  // A marker committed after the first reading, while another process still
  // held the lock, is caught by reading it again here.
  if (!localResetYielding) {
    pendingLocalResetBuild = pendingLocalResetBuildNow();
    if (pendingLocalResetBuild && isBackgroundSchedulerLaunch) {
      localResetYielding = true;
      console.info("[local-reset] a reset is pending; the scheduler wake leaves it to an interactive launch");
      app.exit(0);
    }
  }
  if (!localResetYielding) localResetReport = runLocalResetAtLaunch();
  // The recovery window must not write into the folder it could not reset
  // (it may be a link to a shared folder): Chromium's files and the window
  // state go to a fresh temporary profile instead. The lock stays where it
  // was taken.
  if (localResetReport?.status === "incomplete") {
    try {
      localResetRecoveryProfile = mkdtempSync(join(tmpdir(), "openadminos-reset-recovery-"));
      app.setPath("userData", localResetRecoveryProfile);
      app.on("will-quit", removeLocalResetRecoveryProfile);
      // app.exit skips will-quit; the process exit event covers every way out.
      process.once("exit", removeLocalResetRecoveryProfile);
    } catch (error) {
      removeLocalResetRecoveryProfile();
      // Without its own profile the window would write into the folder the
      // reset could not empty. No window can show yet, so this one notice is
      // native, and the launch stops.
      console.error("[local-reset] the recovery window could not get its own profile", error);
      const notice = [
        `The reset of this device has not finished, and OpenAdminOS could not create a temporary folder to show what is left (${error instanceof Error ? error.message : String(error)}). OpenAdminOS does not open until the reset finishes.`,
        "",
        "Not finished:",
        ...localResetReport.failed.map((entry) => `${entry.item}: ${entry.reason}`),
        "",
        "Uninstall and reset in the OpenAdminOS docs describes what to do. Then open OpenAdminOS again.",
      ].join("\n");
      showNoticeBeforeReady("Reset did not finish", notice);
      localResetYielding = true;
      app.exit(1);
    }
  }

  // A second instance can request a window while startup is still loading the store.
  const readyForWindows = app.whenReady().then(() => {
    if (process.platform === "linux") {
      // TODO(ugur): Restore Linux spellchecking when dictionaries can be supplied offline.
      // Electron can still download the configured dictionaries with spellcheck disabled.
      try {
        session.defaultSession.setSpellCheckerLanguages?.([]);
      } catch (error) {
        console.warn("[startup] could not clear Linux spellchecker dictionaries", error);
      }
    }
    if (!localResetYielding) installSecurityGuards();
    // Finder can reactivate an existing scheduler process without launching
    // a second instance. Listen as soon as Electron is ready, before recovery.
    app.on("activate", () => void handleLaunchRequest(false, false));
  });

  app.on("second-instance", (_event, argv) =>
    void handleLaunchRequest(argv.includes(BACKGROUND_SCHEDULER_ARG), argv.includes(MENU_BAR_ARG)));

  async function handleLaunchRequest(background: boolean, menuBar: boolean): Promise<void> {
    if (!await waitForStartup(background) || localResetYielding) return;
    if (localResetReport?.status === "incomplete") {
      if (background) return;
      if (mainWindow && !mainWindow.isDestroyed()) {
        showDockForInteractiveSession();
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      return;
    }
    if (background) {
      if (localResetRequested) return;
      void store?.fireDueSchedules();
      void store?.fireDueNovaFollowUps();
      void store?.refreshDueGraphCaches();
      return;
    }
    if (menuBar) {
      createMenuBarCompanion();
      void toggleCompanionWindow();
      return;
    }

    requestMainWindow();
  }

  let startupFile: StartupFile | undefined;
  const initializing = readyForWindows.then(async () => {
    debugStartupLog("app ready");
    chatDateTimeLocale.locale = supportedChatLocale(app.getLocale()) ?? "en-US";
    // In dev the app runs from the unsigned `electron` binary, so macOS
    // shows the default Electron logo in the dock. Override it with the
    // production icon so the dev window looks like the shipped app.
    // Packaged builds get the icon from the bundle's Info.plist and
    // don't need this.
    if (process.platform === "darwin" && !app.isPackaged && app.dock) {
      try {
        app.dock.setIcon(join(currentDir, "../../build/icon.png"));
      } catch {
        // Non-fatal: dock icon is cosmetic in dev.
      }
    }

    if (localResetYielding) return;
    registerStorelessIpcHandlers();
    if (localResetReport?.status === "incomplete") {
      // The app stays closed until the reset finishes, so old data is never
      // mixed with new. A background wake only waits for the next launch.
      if (isBackgroundSchedulerLaunch) {
        app.exit(0);
        return;
      }
      showDockForInteractiveSession();
      // Nothing else runs in this mode, so closing the window quits, on macOS too.
      app.on("window-all-closed", () => app.quit());
      // No window state is saved: the temporary profile is removed on the way out.
      await createWindow({ show: true, route: LOCAL_RESET_INCOMPLETE_ROUTE, persistState: false });
      return;
    }
    if (localResetReport?.status === "completed") finishLocalResetAfterReady(localResetReport);

    const userDataDir = app.getPath("userData");
    const tokenStore = new SafeStorageTokenCacheStore(join(userDataDir, DEFAULT_TOKEN_CACHE_FILE));
    // Token cache files are named by canonical (lower case) client ID; see
    // token-cache-files.ts. Files named with another letter case before
    // that are moved onto the canonical name, or kept as legacy caches
    // when the canonical file already exists.
    const defaultPartition = tokenCachePartition(undefined);
    const tokenStoreFor = (partition: string) =>
      new SafeStorageTokenCacheStore(
        join(userDataDir, tokenCacheFileName(partition, defaultPartition)),
      );
    const legacyTokenCacheFiles = await adoptLegacyTokenCacheFiles(
      userDataDir,
      defaultPartition,
    ).catch((error: unknown) => {
      console.warn(
        `[tokens] token cache files named with another client ID letter case could not be checked: ${error instanceof Error ? error.message : String(error)}`,
      );
      return new Map<string, string[]>();
    });
    const legacyTokenStoresFor = (partition: string) =>
      (legacyTokenCacheFiles.get(partition) ?? []).map(
        (path) => new SafeStorageTokenCacheStore(path),
      );
    seedIntuneChatSmokeState(userDataDir);
    seedReportIssueSmokeState(userDataDir);
    try {
      await seedScreenshotCaptureState(userDataDir);
    } catch (error) {
      if (isScreenshotCaptureLaunch) {
        failScreenshotCapture(error);
        return;
      }
      throw error;
    }

    // Read IT policy before providers or public references start. Windows
    // desktop control checks for policy changes while it has a live session.
    // Smoke and capture launches use their fixtures.
    const readDevicePolicy = () => loadManagedPolicy({
      paths: resolveManagedPolicyPaths({ packaged: app.isPackaged }),
      providerIds: providerCatalog.map((provider) => provider.id),
      publicReferenceIds: MCP_CATALOG.map((entry) => entry.id),
    });
    const managedPolicy =
      isDeviceControlCapture ? deviceControlCapturePolicy
        : isFirstRunCapture || isIntuneChatSmokeLaunch || isReportIssueSmokeLaunch || isScreenshotCaptureLaunch
        ? undefined
        : await readDevicePolicy().catch((error: unknown) => {
            console.error("[policy] the IT policy file could not be read", error);
            return undefined;
          });
    if (managedPolicy) {
      console.info("[policy] IT policy file applied", {
        files: managedPolicy.files.filter((file) => file.found).map((file) => file.path),
        keys: Object.keys(managedPolicy.values),
        locked: managedPolicy.locked,
        problems: managedPolicy.issues.length,
      });
    }

    installConnectorConfirmBridge({
      getMainWindow: () => mainWindow,
      connectorNameLookup: (id) =>
        listRegisteredConnectors().find((d) => d.id === id)?.name ?? id,
      connectorConfigLookup: (id) => store.getConnectorConfigCached(id),
    });

    const settingsCaptureGraph = isRbacCapture && isHardenerSettingsCapture ? await hardenerCaptureGraph() : undefined;
    startupFile = "openadminos.db";
    store = new AppStateStore({
      filePath: join(userDataDir, "state.json"),
      chatDateTimeLocale,
      // Network failures name the system proxy, which OpenAdminOS's own requests do not use.
      resolveProxy: (url) => session.defaultSession.resolveProxy(url),
      tokenStore,
      tokenStoreFor,
      legacyTokenStoresFor,
      userDataPath: userDataDir,
      userAgentsDir: join(userDataDir, "agents"),
      // Only packaged production builds report installs to the public
      // stats aggregator. Dev/CLI builds default to the empty string,
      // which disables the POST entirely.
      statsApiUrl: app.isPackaged
        ? process.env.OPENAGENTS_STATS_API ?? undefined
        : process.env.OPENAGENTS_STATS_API ?? "",
      appVersion: app.getVersion(),
      allowDevRegistrySource:
        !app.isPackaged && process.env.OPENADMINOS_ALLOW_DEV_REGISTRY_SOURCE === "1",
      sandboxedCodeDefault: launchSandboxedCodeDefault,
      ...(managedPolicy ? { managedPolicy } : {}),
      deviceControlInteraction,
      desktopControlEnvironment: {
        appPath: app.getAppPath(), isPackaged: app.isPackaged,
        isAppFocused: () => BrowserWindow.getFocusedWindow() !== null,
        ...(!(isIntuneChatSmokeLaunch || isReportIssueSmokeLaunch || isScreenshotCaptureLaunch) ? {
          async readPolicy() {
            const status = await readDevicePolicy();
            // The desktop cannot tell whether an unreadable file adds a restriction.
            if (status?.issues.some(issue => issue.key === undefined)) {
              return { windowsMcp: { desktop: "off" as const }, macosMcp: { desktop: "off" as const } };
            }
            return status?.values;
          },
        } : {}),
      },
      ...(process.platform === "darwin" ? { macosVersion: process.getSystemVersion() } : {}),
      ...(isDeviceControlCapture ? { deviceControlPlatform: "win32", deviceControlCapture: true } : {}),
      openBrowser: async (url: string) => {
        await shell.openExternal(url);
      },
      onRunFinished: (run) => {
        void maybeShowRunNotification(run);
      },
      onStateChanged: (info) => {
        if (info.reason === ONE_TIME_SCHEDULE_CONSUMED) void unregisterSchedulerIfUnused();
        if (info.reason === "agent-schedule-changed") schedulerCleanup.keep();
        mainWindow?.webContents.send("openadminos:app-state-changed", info);
        sendNovaWindowEvent(novaBubble, info.reason);
        if (info.reason === TENANT_CLOSING_REASON) {
          stopNovaCall("context-changed");
          void novaService?.sessionContextChanged().then((ended) => {
            if (ended) {
              sendNovaWindowEvent(mainWindow, NOVA_SESSION_CONTEXT_ENDED_REASON);
              sendNovaWindowEvent(novaBubble, NOVA_SESSION_CONTEXT_ENDED_REASON);
            }
          }, (error: unknown) => console.warn("[nova] the voice session could not be checked after a Disconnect", error));
        }
        // A hosted voice session given instructions or notes that changed ends now, not at its next question.
        if (info.reason === "nova-profile-changed" || info.reason === "nova-records-changed") {
          void novaService?.revalidateHostedSession().then((ended) => {
            if (ended) {
              sendNovaWindowEvent(mainWindow, NOVA_SESSION_ENDED_REASON);
              sendNovaWindowEvent(novaBubble, NOVA_SESSION_ENDED_REASON);
            }
          }, (error: unknown) => console.warn("[nova] the voice session could not be checked after a settings change", error));
        }
      },
      ...(isFirstRunCapture
        ? {
            providerListFactory: () => createFirstRunCaptureProviders(),
          }
        : isIntuneChatSmokeLaunch || isScreenshotCaptureLaunch
        ? {
            graphFactory: () => settingsCaptureGraph ?? createIntuneChatSmokeGraph(),
            llmFactory: () => createIntuneChatSmokeLlm(),
            providerListFactory: () => createSmokeProviders(),
            ...(isChatThreadSmoke ? {
              interactiveSignIn: async ({ scopes }) => ({
                account: { homeAccountId: "smoke-home-account", tenantId: "smoke-tenant", username: "admin@smoke.invalid" },
                scopes: [...(scopes ?? [])],
              } as import("@azure/msal-node").AuthenticationResult),
            } : {}),
          }
        : isReportIssueSmokeLaunch
        ? { providerListFactory: () => createSmokeProviders("report-smoke-model") }
        : {}),
    });
    // Installed before any await, so no scheduler signal can fire a schedule kept as running elsewhere.
    installSchedulePlacements(userDataDir);
    startupFile = "state.json";
    await store.removeLegacyTelemetryState().catch(() =>
      console.warn("[upgrade] removing legacy telemetry state failed"),
    );
    // The policy's provider, model and registration are in state before the window reads it.
    await store.applyManagedPolicy().catch(() =>
      console.error("[policy] applying the IT policy file failed"),
    );
    // A disconnect whose cleanup did not finish resumes first, before any
    // scheduler, Agent Team tick, gateway or delivery worker starts.
    await store.resumeTenantCleanups().catch(() =>
      console.warn("[tenant-lifecycle] resuming cleanup failed"),
    );
    // Pilot mode was removed: a sample tenant from an earlier version is
    // removed once, with its runs, conversations, cache and organization.
    await store.removeLegacySampleData().catch(() =>
      console.warn("[upgrade] removing the sample data failed"),
    );
    await store.recoverInterruptedRuns();
    startupFile = "openadminos.db";
    store.recoverInterruptedChat();
    startupFile = "state.json";
    applySandboxedCodeEnabled(await store.getSandboxedCodeEnabled());
    startupFile = undefined;
    registerIpcHandlers(readDevicePolicy);
    if (!isScreenshotCaptureLaunch) void registerNovaKey(true).catch(error => console.warn("[nova] Could not report shortcut startup status", error));
    void startEnterprise(userDataDir).catch((error: unknown) => {
      console.error("[enterprise] team features could not be checked, they stay off", error);
    });
    void store.processPendingRunDeliveries();
    void store.machinesService.start().catch(() => {
      console.error("[machines] Could not load the saved machine settings. Open Machine Settings to retry.");
    });
    void store.startGatewayIfEnabled().catch((error) => {
      console.error("[gateway] failed to start on launch", error);
    });
    // Fetch or update the documentation index in the background. Never
    // blocks startup and never raises a dialog; Settings shows the state.
    void store.autoInstallRetrievalIndex();
    // Not on the launch right after a reset: it would download a model into
    // the local runtime's own store before the admin chose anything again.
    if (localResetReport?.status !== "completed") void store.autoInstallEmbeddingModel();
    debugStartupLog("registered ipc handlers");
    Menu.setApplicationMenu(buildAppMenu());
    const companionOnlyLaunch =
      isMenuBarLaunch || isMacosLoginItemLaunch || wasOpenedByMacosLoginItem();
    debugStartupLog("launch mode", {
      companionOnlyLaunch,
      isBackgroundSchedulerLaunch,
      isMenuBarLaunch,
      isMacosLoginItemLaunch,
    });
    if ((isBackgroundSchedulerLaunch || companionOnlyLaunch) && app.dock) {
      app.dock.hide();
    }
    if (process.platform === "darwin" && !isBackgroundSchedulerLaunch) {
      createMenuBarCompanion();
      debugStartupLog("created menu bar companion", {
        hasTray: Boolean(menuBarTray),
      });
    }
    if (!isBackgroundSchedulerLaunch) {
      if (companionOnlyLaunch) {
        void createCompanionWindow();
        debugStartupLog("created hidden companion window");
      } else {
        const smokeRoute = isIntuneChatSmokeLaunch
          ? "/chat"
          : isReportIssueSmokeLaunch
            ? "/chat"
            : undefined;
        await launchMainWindow(smokeRoute, "startup");
        debugStartupLog("created main window");
      }
    }
    // Fetch registry index in the background after the window is ready.
    // Falls back to local filesystem agents until the fetch completes.
    void refreshRegistryInBackground("startup");
    // Events a failed append missed in an earlier session are recorded
    // now, not only with the next change.
    void store.recordAuditLogAtStartup().catch((error) => {
      console.warn("[audit] startup record failed:", error);
    });
    void store.pruneRunHistory("startup").catch((error) => {
      console.warn("[run-history] startup prune failed:", error);
    });
    void store.pruneDriftHistory("startup").catch((error) => {
      console.warn("[drift-history] startup prune failed:", error);
    });
    startAutoUpdater(
      () => mainWindow ?? undefined,
      await store.getUpdateChannel(),
      await store.getAutomaticNetworkRequestsEnabled(),
    );

    // Agent scheduler: for normal visible launches, wait for the
    // regular minute tick instead of immediately catching up. Immediate
    // catch-up can touch the MSAL token cache and trigger a macOS
    // Keychain prompt before the user has done anything. Hidden
    // background launches are explicitly scheduler work, so they catch
    // up immediately.
    if (isBackgroundSchedulerLaunch) {
      void store.fireDueSchedules();
      void store.fireDueNovaFollowUps();
      void store.refreshDueGraphCaches();
    }
    // One Office coordinator owns all persona work, independent of the renderer.
    // Avoid accumulating ticks while a provider probe or queue operation is slow.
    let officeTickPending = false;
    const tickOffice = async () => {
      // After a reset request the stores are closing; nothing new starts.
      if (officeTickPending || localResetRequested) return;
      officeTickPending = true;
      try {
        await store.tickOffice();
      } catch (error) {
        store.reportOfficeError(error);
        console.error("[office] coordinator tick failed:", error);
      } finally {
        officeTickPending = false;
      }
    };
    void tickOffice();
    setInterval(() => { void tickOffice(); }, 2_000);
    const SCHEDULER_TICK_MS = 60_000;
    setInterval(() => {
      if (localResetRequested) return;
      void store.fireDueSchedules();
      void store.fireDueNovaFollowUps();
      void store.refreshDueGraphCaches();
      void store.processPendingRunDeliveries();
      void store.pruneRunHistory("scheduler").catch((error) => {
        console.warn("[run-history] scheduler prune failed:", error);
      });
      void store.pruneDriftHistory("scheduler").catch((error) => {
        console.warn("[drift-history] scheduler prune failed:", error);
      });
    }, SCHEDULER_TICK_MS);

    // Periodic registry refresh: every 6 hours, silently re-fetch the
    // remote index so users sitting on the app for days stay current.
    // Failures are silent. The user only sees errors when they
    // explicitly click the Refresh button in Agent Hub.
    const REGISTRY_TICK_MS = 6 * 60 * 60 * 1000;
    setInterval(() => {
      void refreshRegistryInBackground("interval");
    }, REGISTRY_TICK_MS);

    // Focus-triggered refresh: when the user re-activates the app
    // after >1h of being unfocused, pull the index in case anything
    // landed in the meantime. Cheap; bounded by the 1h gate.
    const FOCUS_REFRESH_THRESHOLD_MS = 60 * 60 * 1000;
    app.on("browser-window-focus", () => {
      const elapsed = Date.now() - lastBackgroundRefreshAt;
      if (elapsed < FOCUS_REFRESH_THRESHOLD_MS) return;
      void refreshRegistryInBackground("focus");
    });
  });

  const waitForStartup = desktopStartup(initializing, !isBackgroundSchedulerLaunch, (error, interactive) => {
    const message = startupFailureMessage(startupFile, error);
    console.error("[startup]", message);
    try {
      // An unattended scheduler wake must never block on a modal dialog.
      if (interactive) {
        const title = "OpenAdminOS could not start";
        const notice = startupFile ? `${message}\n\n${app.getPath("userData")}` : message;
        if (app.isReady()) dialog.showErrorBox(title, notice);
        else showNoticeBeforeReady(title, notice);
      }
    } finally {
      app.releaseSingleInstanceLock();
      app.exit(1);
    }
  });
}

app.on("before-quit", beforeQuit({
  stopNovaCall: () => {
    novaCallRevision++;
    return novaCall?.stopForQuit();
  },
  stopDeviceControl: () => store?.stopDeviceControlForQuit(),
  quit: () => app.quit(),
}));

app.on("will-quit", () => {
  deviceControlIndicator.close();
  deviceControlConfirmation.close();
  pickerQuitting = true;
  stopNovaPickerHelper();
  globalShortcut.unregisterAll();
  store?.stopEmbeddingModelDownload();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
