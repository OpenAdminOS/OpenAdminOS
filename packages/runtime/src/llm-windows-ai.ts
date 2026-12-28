import { execFile } from "node:child_process";
import { dirname } from "node:path";
import type { LlmOptions, RunLlmApi } from "@openadminos/agent-sdk";

// Windows owns the weights and can replace Phi Silica with a newer system model.
export const WINDOWS_AI_MODEL_ID = "windows-language-model";

const failures: Record<string, string> = {
  NotReady: "The Windows language model needs to be downloaded or prepared. Open Settings → Providers → Windows AI.",
  NotSupportedOnCurrentSystem: "Windows AI is unavailable on this system. Check Windows Update, device support and your organization's AI policy.",
  NotCompatibleWithSystemHardware: "Windows AI needs compatible hardware such as a Copilot+ PC. Choose another local provider.",
  OSUpdateNeeded: "Windows AI needs a newer version of Windows. Install Windows updates and check again.",
  DisabledByUser: "The language model is disabled. Check Windows Settings → System → AI components and your AI privacy settings.",
  CapabilityMissing: "Windows has not granted access to system AI models. Check app access in Windows Settings → Privacy & security → Text and Image Generation. Check Windows Update and your organization's AI policy. Use the signed helper on a compatible PC running Windows 11 25H2 or newer.",
  PackageIdentityMissing: "Windows could not verify the running Windows AI helper. Reinstall the signed OpenAdminOS Windows AI package.",
  ActivationFailed: "Windows could not start the installed Windows AI app. Refresh providers and check app activation policy.",
  BlockedByPolicy: "Windows blocked access to AI models. Check Windows AI privacy settings or ask IT to allow access.",
  SetupFailed: "Windows could not prepare the language model. Check Windows Update, available disk space and your organization's AI policy.",
  PromptLargerThanContext: "The Windows AI context window is too small for this prompt. Shorten it or select a larger local model.",
  PromptBlockedByContentModeration: "Windows AI blocked this prompt. Review the content and rephrase your request.",
  ResponseBlockedByContentModeration: "Windows AI blocked the answer. Rephrase your request.",
  UnsupportedLanguage: "Windows AI does not support this language. Try another language or local model.",
  LanguageMismatch: "The Windows AI answer used a different language. Specify the language in your request and retry.",
  InsufficientVideoRam: "Windows AI ran out of video memory. Close other GPU applications and retry.",
  BlockedByGameMode: "Game Mode paused Windows AI. Close the game and retry.",
};
const failed = "The Windows AI helper could not complete the request. Refresh providers and check Windows Update.";
const invalid = "The Windows AI helper returned an invalid response. Update OpenAdminOS and try again.";

type Request = { command: "probe" | "prepare" } |
  { command: "complete"; system?: string; prompt: string; temperature?: number };

// Only a packaged helper selected by the host. No shell, model-specific
// environment overrides, transcript files or child stderr in user errors.
async function request(helper: string, data: Request, signal?: AbortSignal): Promise<{ state: string; text?: string }> {
  if (signal?.aborted) throw new Error("Windows AI request cancelled.");
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["SystemRoot", "WINDIR", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "TEMP", "TMP", "ProgramData"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const timeout = data.command === "prepare" ? 1_800_000 : data.command === "probe" ? 10_000 : 180_000;
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(helper, [], {
      env, cwd: dirname(helper), windowsHide: true, signal, timeout, maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout) => {
      if (signal?.aborted) reject(new Error("Windows AI request cancelled."));
      else if (error?.killed) reject(new Error(data.command === "prepare"
        ? "Windows AI setup timed out. Check progress in Windows Update, then refresh providers."
        : "Windows AI timed out. Refresh providers and try a shorter request."));
      else if (error) reject(new Error(failed));
      else resolve(stdout);
    });
    child.stdin!.on("error", () => { child.kill(); reject(new Error(failed)); });
    child.stdin!.end(JSON.stringify(data));
  });
  let reply;
  try { reply = JSON.parse(output); } catch { throw new Error(invalid); }
  if (typeof reply?.state !== "string") throw new Error(invalid);
  return reply;
}

function reason(state: string): string {
  return Object.hasOwn(failures, state) ? failures[state]! : failed;
}

export async function probeWindowsAi(helper: string, signal?: AbortSignal) {
  const { state } = await request(helper, { command: "probe" }, signal);
  if (state === "Ready") return { ready: true as const };
  if (state === "PackageIdentityMissing" || state === "ActivationFailed") throw new Error(reason(state));
  if (!Object.hasOwn(failures, state)) throw new Error(failed);
  return { ready: false as const, needsDownload: state === "NotReady", detail: reason(state) };
}

/** Only after the native confirmation dialog. Never called by detection or generation. */
export async function prepareWindowsAi(helper: string) {
  const { state } = await request(helper, { command: "prepare" });
  if (state !== "Ready") throw new Error(reason(state));
}

export function createWindowsAiLlm(resolveHelper: (signal?: AbortSignal) => Promise<string>, defaultModel = WINDOWS_AI_MODEL_ID): RunLlmApi {
  async function complete(options: LlmOptions) {
    if (options.images?.length) throw new Error("Windows AI accepts text only. Remove the image or select a vision model.");
    if ((options.model ?? defaultModel) !== WINDOWS_AI_MODEL_ID) {
      throw new Error("Windows AI only supports the Windows language model. Select it in Settings → Providers.");
    }
    const helper = await resolveHelper(options.signal);
    const reply = await request(helper, {
      command: "complete", system: options.system, prompt: options.prompt, temperature: options.temperature,
    }, options.signal);
    if (reply.state !== "Complete") throw new Error(reason(reply.state));
    if (typeof reply.text !== "string" || !reply.text.trim()) throw new Error(invalid);
    return { text: reply.text, model: WINDOWS_AI_MODEL_ID };
  }
  return {
    available: true, defaultModel, complete,
    acceptsImages: async () => false,
    // Wait for the final moderation status before exposing any text.
    async *stream(options) {
      const { text, model } = await complete(options);
      yield { model, delta: text, accumulated: text, done: true };
    },
  };
}
