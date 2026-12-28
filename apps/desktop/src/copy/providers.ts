import { PROVIDER_STATUS_LABELS } from "../shared/provider-status";

export const PROVIDER_DETECTION_COPY = {
  /** Label above hosted providers found ready on this device. */
  detectedLabel: "Detected on this device",
  /**
   * Explains why a detected hosted provider is not selected on its own.
   * The per-provider description carries the data-residency line.
   */
  detectedHostedNote:
    "Hosted providers are never selected automatically. Select one to send tenant context to it.",
  useDetected: (providerName: string) => `Use ${providerName}`,
  /** One-time Chat notice after a local provider was selected automatically. */
  autoSelectedNotice: (providerName: string) =>
    `Using ${providerName} on this device. Change it in Settings.`,
  autoSelectedNoticeDismiss: "Dismiss",
  autoSelectedNoticeSettings: "Open provider settings",
} as const;

/**
 * What each provider is called wherever the admin chooses a model. For a
 * CLI tool the name is the tool; where prompts go is the provider, on its
 * own line ("Claude Code", "Prompts leave this device through Claude Code; location set by your account").
 */
export const PROVIDER_TOOL_NAMES: Readonly<Partial<Record<string, string>>> = {
  ollama: "Ollama",
  "lm-studio": "LM Studio",
  lemonade: "Lemonade",
  machines: "Your machines",
  "apple-foundation": "Apple Intelligence",
  "windows-ai": "Windows AI",
  anthropic: "Claude Code",
  openai: "Codex",
  copilot: "GitHub Copilot CLI",
  gemini: "Gemini CLI",
  "azure-openai": "Azure OpenAI",
};

/** The choice of what answers in Chat, shared by the scan and Chat (mockup 32, section B). */
export const MODEL_CHOICE_COPY = {
  groupLabel: "What answers in Chat",
  signInInTerminal: (name: string) => `Sign in to ${name} in a terminal, then check again.`,
  copySignInCommand: "Copy sign-in command",
  signInCommandCopied: "Sign-in command copied.",
  signInCommandCopyFailed: "Could not copy the command. Select and copy it manually.",
  checkAgain: "Check again",
  thenCheckAgain: "then check again.",
  thenTestInSettings: "then test it in Settings, Providers.",
  couldNotCheckLine: (name: string) => `${name} did not answer. Retry to check it again.`,
  unavailableLine: (name: string) => `${name} cannot answer with its current settings. Settings, Providers shows why.`,
  checkedAgainNotOffered: (name: string) => `${name} was checked again and is not offered here. All providers shows its state.`,
  /** Gemini's sign-in is known only from a request, so only Test clears a failed one. */
  geminiTestHint: "A failed Gemini request clears only after a Test in Settings, Providers.",
  checkAgainUnavailable: "Checking again is not available in this build. Use Refresh providers in Settings, Providers.",
  notCheckedLine: (name: string) => `${name} is set to an endpoint outside this device, so it was not checked here. Check it in Settings, Providers.`,
  localReady: (model: string | undefined) => (model ? `On this device. Answers with ${model}.` : "On this device."),
  localStart: (id: string) =>
    id === "lm-studio" ? "On this device. OpenAdminOS starts its server." : "On this device. OpenAdminOS starts it for you.",
  localGetModel: "On this device. Get OpenAdmin 8B, a model trained for Intune and Entra work.",
  localLoadModel: "On this device. Load a model in LM Studio, then scan again.",
  /**
   * Lemonade runs as a system service on macOS and Linux, so OpenAdminOS does
   * not start it; `hint` is the main process's command for this OS.
   */
  localStartLemonade: (hint: string | undefined) => `On this device. ${hint ?? "Start Lemonade Server, then scan again."}`,
  localDownloadLemonadeModel: "On this device. Download a chat model in Lemonade, then scan again.",
  chooseModel: "Choose a model",
  openChat: "Open Chat",
  continue: "Continue",
  use: (name: string) => `Use ${name}`,
  startAndOpen: (name: string) => `Start ${name} and open Chat`,
  startAndContinue: (name: string) => `Start ${name} and continue`,
  start: (name: string) => `Start ${name}`,
  getOpenAdmin: "Get OpenAdmin 8B",
  getOpenAdminNote: "Shows the one command that downloads it with Ollama.",
  scanAgain: "Scan again",
  keepsRunning: (name: string) => `${name} keeps running after you quit OpenAdminOS.`,
  usesSignIn: (name: string) => `Uses your ${name} sign-in. No API key is stored.`,
  usesAzure: "Uses the Azure OpenAI settings saved on this device.",
} as const;

/** The first-launch model scan (SPEC.md 4a, first launch). */
export const MODEL_SCAN_COPY = {
  title: "Looking for models on this device",
  subtitle:
    "Checks the model runtimes and AI tools on this device, and whether you are signed in to them. Nothing is sent to a model.",
  found: (found: number, total: number) => `${found} of ${total} found on this device`,
  chooseTitle: "Choose what answers in Chat",
  chooseBody: "Models on this device keep prompts here. Signed-in tools send prompts to their provider.",
  whatRan: "What ran",
  whereDetail: (name: string, detail: string) => `${name}: ${detail}`,
  whatRanDetail:
    "It read local files and loopback ports and ran each tool's version command; for Claude Code and Codex also their sign-in status command, which may check the sign-in with the provider.",
  listHeading: "On this device",
  progress: (done: number, total: number) => (total === 0 ? "Starting" : `${done} of ${total} checked`),
  checking: PROVIDER_STATUS_LABELS.checking,
  retry: "Retry",
  retryLabel: (name: string) => `Check ${name} again`,
  copySignInCommandLabel: (name: string) => `Copy sign-in command for ${name}`,
  announce: (name: string, summary: string) => `${name}: ${summary}.`,
  finishedAnnouncement: (outcome: string) => `Scan finished. ${outcome}`,
  ledger: (targets: readonly string[], notContacted: readonly string[] = []) =>
    `What ran: ${targets.join("; ")}.${notContacted.length > 0 ? ` Not contacted, set outside this device: ${notContacted.join("; ")}.` : ""} The Claude Code and Codex sign-in status commands may check with their provider. No prompt was sent to any model.`,
  localTitle: (model: string) => `${model} is ready on this device`,
  starting: (name: string) => `Starting ${name}`,
  startingShort: "Starting",
  started: (name: string) => `${name} started. It keeps running after you quit OpenAdminOS.`,
  localWithReferences: (toolQueries: string) => `Runs on this device. Your references get ${toolQueries}.`,
  startFailed: (name: string) => `${name} did not start. Start it yourself, then scan again.`,
  skip: "Skip scan",
  localBody: (model: string, runtime: string) => `Chat answers with ${model} in ${runtime}. You can change the model at any time.`,
  localPrompts: "Prompts and responses stay on this device.",
  hostedTitle: "A signed-in AI tool was found",
  hostedBody:
    "Choose it to send prompts to its provider, or pick a model that runs on this device.",
  continueWithoutModel: "Continue without a model",
  nothingTitle: "No model on this device yet",
  nothingBody: "Install Ollama, then run this command to get OpenAdmin 8B, a model trained for Intune and Entra work:",
  nothingRunningBody: (runtime: string) => `${runtime} is installed but not running. Start it, or get OpenAdmin 8B with:`,
  installCommand: "ollama run openadminos/openadmin-8b",
  installGuideTitle: "Set up a local model",
  openInstallLinkFailed: (url: string) => `Could not open the download page. Open ${url} in your browser.`,
  downloadOllama: "Download Ollama.",
  installOllamaSteps: (command: string) => `Start the Ollama app or run \`ollama serve\`. In a terminal, run \`${command}\` to get OpenAdmin 8B.`,
  downloadLmStudio: "Download LM Studio.",
  installLmStudioSteps: "Download and load a model in LM Studio, then start the local server from the Developer tab.",
  allProviders: "Show all providers",
  scanAgain: "Scan again",
  continueSetup: "Continue setup",
  continueToChat: "Continue to Chat",
  scanFailed: "The scan did not start.",
} as const;
