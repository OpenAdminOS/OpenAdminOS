import { cliFailure, type CliFailure } from "./cli-provider.js";
import { cliExecutablePath, cliSpawn, killCliProcess } from "./cli-invocation.js";
import { cliWatchdogLimits, startCliWatchdog, type CliWatchdogLimits } from "./cli-watchdog.js";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type {
  LlmCompletion,
  LlmOptions,
  LlmStreamChunk,
  LlmTokenUsage,
  RunLlmApi,
} from "@openadminos/agent-sdk";

export interface ClaudeCodeProviderOptions {
  binaryPath?: string;
  /** Stops the probe and kills its CLI process, for the first-launch scan timeout. */
  signal?: AbortSignal;
  homePath?: string;
  defaultModel?: string;
  /** Longest one request may run in total. */
  timeoutMs?: number;
  /** Longest the CLI may stay silent before the request is ended. */
  idleTimeoutMs?: number;
}

export interface ClaudeCodeProbeResult {
  installed: boolean;
  ready: boolean;
  failure?: CliFailure;
  version?: string;
  binaryPath?: string;
  authPath: string;
  models: string[];
  defaultModel?: string;
  detail?: string;
}

interface ClaudeCodeStreamEvent {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  error?: string;
  total_cost_usd?: number;
  message?: {
    model?: string;
    content?: Array<{
      type?: string;
      text?: string;
    }>;
  };
  usage?: {
    input_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  };
}

// Partial messages stream every token, so a long silence means a stall.
const DEFAULT_IDLE_TIMEOUT_MS = 90_000;
const DEFAULT_TIMEOUT_MS = 15 * 60_000;
const MIN_CLAUDE_CODE_VERSION = "2.1.200";
const DEFAULT_CLAUDE_CODE_MODEL = "claude-sonnet-5";
const CLAUDE_CODE_MODELS = [
  "claude-fable-5",
  "claude-opus-4-8",
  DEFAULT_CLAUDE_CODE_MODEL,
  "claude-haiku-4-5-20251001",
];

const CLAUDE_CODE_ENV_ALLOWLIST = new Set([
  "ALL_PROXY",
  "all_proxy",
  "APPDATA",
  "COMSPEC",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "HTTPS_PROXY",
  "https_proxy",
  "HTTP_PROXY",
  "http_proxy",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LOGNAME",
  "NODE_EXTRA_CA_CERTS",
  "NO_PROXY",
  "no_proxy",
  "PATH",
  "Path",
  "PATHEXT",
  "SSL_CERT_DIR",
  "SSL_CERT_FILE",
  "SystemRoot",
  "TEMP",
  "TERM",
  "TMP",
  "TMPDIR",
  "USER",
  "USERNAME",
  "USERPROFILE",
  "WINDIR",
]);

export function createClaudeCodeLlm(
  options: ClaudeCodeProviderOptions = {},
): RunLlmApi {
  const homePath = resolveClaudeCodeConfig(options.homePath);
  const defaultModel = options.defaultModel ?? DEFAULT_CLAUDE_CODE_MODEL;
  const limits = cliWatchdogLimits({
    idleMs: options.idleTimeoutMs,
    maxMs: options.timeoutMs,
    defaults: { idleMs: DEFAULT_IDLE_TIMEOUT_MS, maxMs: DEFAULT_TIMEOUT_MS },
    env: { idleMs: "OPENADMINOS_CLAUDE_CODE_IDLE_TIMEOUT_MS", maxMs: "OPENADMINOS_CLAUDE_CODE_TIMEOUT_MS" },
  });
  const binaryPathPromise = resolveClaudeCodeBinary(options.binaryPath);

  return {
    available: true,
    defaultModel,
    streamsIncrementally: true,
    // Completions read the same stream as `stream`, so the silence timer
    // sees every token instead of one JSON result at the end.
    acceptsImages: async () => true,
    async complete(opts: LlmOptions): Promise<LlmCompletion> {
      let last: LlmStreamChunk | undefined;
      for await (const chunk of this.stream(opts)) {
        last = chunk;
      }
      if (!last) {
        throw new Error("Claude Code returned no final assistant message.");
      }
      return {
        text: last.accumulated,
        model: last.model,
        ...(last.tokenUsage ? { tokenUsage: last.tokenUsage } : {}),
      };
    },
    async *stream(opts: LlmOptions): AsyncIterable<LlmStreamChunk> {
      const binaryPath = await binaryPathPromise;
      const tempDir = await mkdtemp(join(tmpdir(), "openadminos-claude-code-"));
      try {
        yield* runClaudeCodeStream({
          binaryPath,
          homePath,
          cwd: tempDir,
          model: opts.model ?? defaultModel,
          system: opts.system,
          prompt: opts.prompt,
          images: opts.images,
          limits,
          signal: opts.signal,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    },
  };
}

export async function probeClaudeCodeLlm(
  options: ClaudeCodeProviderOptions = {},
): Promise<ClaudeCodeProbeResult> {
  const homePath = resolveClaudeCodeConfig(options.homePath);
  const authPath = join(expandHome(homePath ?? "~/.claude"), ".credentials.json");
  const binaryProbe = await probeClaudeCodeBinary(options.binaryPath, options.signal);
  const { versionResult } = binaryProbe;

  if (versionResult.exitCode !== 0) {
    const detail = compactProcessMessage(versionResult.stderr || versionResult.stdout);
    return {
      installed: versionResult.exitCode !== "spawn-error",
      ready: false,
      authPath,
      models: [],
      detail:
        detail ||
        (versionResult.exitCode === "spawn-error"
          ? "Claude Code CLI (`claude`) is not installed or not on PATH."
          : `Claude Code CLI exited with code ${versionResult.exitCode}.`),
    };
  }

  const version = parseVersion(versionResult.stdout || versionResult.stderr);
  if (version && compareVersions(version, MIN_CLAUDE_CODE_VERSION) < 0) {
    return {
      installed: true,
      ready: false,
      version,
      binaryPath: binaryProbe.binaryPath,
      authPath,
      models: [],
      failure: "unsupported-version",
      detail: `Claude Code ${version} is installed. Update to ${MIN_CLAUDE_CODE_VERSION} or newer with \`claude update\` so OpenAdminOS can disable Claude Code tools safely.`,
    };
  }

  const authResult = await runProcess({
    binaryPath: binaryProbe.binaryPath,
    args: ["auth", "status", "--text"],
    timeoutMs: 5_000,
    ownGroup: true,
    ...(options.signal ? { signal: options.signal } : {}),
    env: createClaudeCodeProcessEnv({
      overrides: claudeCodeEnvOverrides(homePath),
    }),
  });
  if (authResult.exitCode !== 0) {
    const failure = cliFailure("Claude Code", authResult.stderr || authResult.stdout || (authResult.exitCode === 1 ? "not signed in" : "request failed"));
    return {
      installed: true,
      ready: false,
      version,
      binaryPath: binaryProbe.binaryPath,
      authPath,
      models: [],
      failure: failure.failure,
      detail: failure.failure === "signed-out" ? "Claude Code is installed. Run `claude auth login` in a terminal to authenticate." : failure.message,
    };
  }

  return {
    installed: true,
    ready: true,
    version,
    binaryPath: binaryProbe.binaryPath,
    authPath,
    models: CLAUDE_CODE_MODELS,
    defaultModel: DEFAULT_CLAUDE_CODE_MODEL,
    detail: version
      ? `Claude Code ${version}`
      : "Claude Code is installed and authenticated.",
  };
}

export function createClaudeCodeProcessEnv(input: {
  source?: NodeJS.ProcessEnv;
  overrides?: NodeJS.ProcessEnv;
} = {}): NodeJS.ProcessEnv {
  const source = input.source ?? process.env;
  const env: NodeJS.ProcessEnv = {};

  for (const key of CLAUDE_CODE_ENV_ALLOWLIST) {
    const value = source[key];
    if (typeof value === "string" && value.length > 0) {
      env[key] = value;
    }
  }

  for (const [key, value] of Object.entries(input.overrides ?? {})) {
    if (
      key !== "CLAUDE_CONFIG_DIR" &&
      key !== "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC" &&
      !CLAUDE_CODE_ENV_ALLOWLIST.has(key)
    ) {
      continue;
    }
    if (typeof value === "string" && value.length > 0) {
      env[key] = value;
    }
  }

  return env;
}

async function resolveClaudeCodeBinary(preferredBinaryPath?: string): Promise<string> {
  const probe = await probeClaudeCodeBinary(preferredBinaryPath);
  if (probe.versionResult.exitCode === 0) {
    const version = parseVersion(probe.versionResult.stdout || probe.versionResult.stderr);
    if (version && compareVersions(version, MIN_CLAUDE_CODE_VERSION) < 0) {
      throw new Error(
        `Claude Code ${version} is installed. Update to ${MIN_CLAUDE_CODE_VERSION} or newer with \`claude update\` so OpenAdminOS can disable Claude Code tools safely.`,
      );
    }
    return probe.binaryPath;
  }
  const detail = compactProcessMessage(probe.versionResult.stderr || probe.versionResult.stdout);
  throw new Error(detail || "Claude Code CLI is not installed or not executable.");
}

async function probeClaudeCodeBinary(preferredBinaryPath?: string, signal?: AbortSignal): Promise<{
  binaryPath: string;
  versionResult: Awaited<ReturnType<typeof runProcess>>;
}> {
  let last:
    | {
        binaryPath: string;
        versionResult: Awaited<ReturnType<typeof runProcess>>;
      }
    | undefined;

  for (const binaryPath of claudeCodeBinaryCandidates(preferredBinaryPath)) {
    // A stopped check tries no further binaries.
    if (signal?.aborted) break;
    const versionResult = await runProcess({
      binaryPath,
      args: ["--version"],
      timeoutMs: 5_000,
      ownGroup: true,
      ...(signal ? { signal } : {}),
    });
    const current = { binaryPath: cliExecutablePath(binaryPath), versionResult };
    if (versionResult.exitCode === 0) return current;
    last = current;
  }

  return (
    last ?? {
      binaryPath: preferredBinaryPath ?? "claude",
      versionResult: {
        exitCode: "spawn-error",
        stdout: "",
        stderr: "Claude Code CLI (`claude`) is not installed or not on PATH.",
      },
    }
  );
}

function claudeCodeBinaryCandidates(preferredBinaryPath?: string): string[] {
  const candidates = [
    preferredBinaryPath,
    process.env.OPENADMINOS_CLAUDE_CODE_BINARY,
    "claude",
    join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude"),
    process.platform === "darwin" ? "/opt/homebrew/bin/claude" : undefined,
    process.platform === "darwin" ? "/usr/local/bin/claude" : undefined,
  ];
  return candidates.filter((candidate, index): candidate is string => {
    return Boolean(candidate) && candidates.indexOf(candidate) === index;
  });
}

async function* runClaudeCodeStream(input: {
  binaryPath: string;
  homePath?: string;
  cwd: string;
  model?: string;
  system?: string;
  prompt: string;
  images?: LlmOptions["images"];
  limits: CliWatchdogLimits;
  signal?: AbortSignal;
}): AsyncIterable<LlmStreamChunk> {
  const images = input.images?.length ? input.images : undefined;
  const spawned = cliSpawn(
    input.binaryPath,
    [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      ...claudeCodeSafetyArgs(),
      ...(input.model ? ["--model", input.model] : []),
      ...(input.system ? ["--append-system-prompt", input.system] : []),
      ...(images ? ["--input-format", "stream-json"] : ["--", input.prompt]),
    ],
    {
      cwd: input.cwd,
      env: createClaudeCodeProcessEnv({
        overrides: claudeCodeEnvOverrides(input.homePath),
      }),
      stdio: [images ? "pipe" : "ignore", "pipe", "pipe"],
    },
  );
  if (spawned.error) {
    throw new Error(spawned.error.message);
  }
  const child = spawned.child;

  let stdout = "";
  let stderr = "";
  let accumulated = "";
  let finalText = "";
  let yielded = false;
  let closed = false;
  let actualModel = input.model ?? DEFAULT_CLAUDE_CODE_MODEL;
  let finalTokenUsage: LlmTokenUsage | undefined;
  const abortFromCaller = () => {
    if (!closed) {
      child.kill("SIGKILL");
    }
  };
  if (input.signal?.aborted) {
    abortFromCaller();
  } else {
    input.signal?.addEventListener("abort", abortFromCaller, { once: true });
  }
  const closePromise = new Promise<number | null>((resolveResult, rejectResult) => {
    child.on("error", rejectResult);
    child.on("close", (code) => {
      closed = true;
      resolveResult(code);
    });
  });
  const watchdog = startCliWatchdog("Claude Code", input.limits, () => {
    if (!closed) child.kill("SIGKILL");
  });

  try {
    if (images) {
      child.stdin.on("error", () => { /* The process exit reports failed input. */ });
      child.stdin.end(JSON.stringify({
        type: "user",
        session_id: "",
        parent_tool_use_id: null,
        message: {
          role: "user",
          content: [
            { type: "text", text: input.prompt },
            ...images.map(image => ({
              type: "image",
              source: { type: "base64", media_type: image.mimeType, data: image.base64 },
            })),
          ],
        },
      }) + "\n");
    }
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    if (!child.stdout) {
      throw new Error("Claude Code CLI did not expose stdout.");
    }

    child.stdout.setEncoding("utf8");
    for await (const raw of child.stdout) {
      watchdog.touch();
      stdout += String(raw);
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop() ?? "";
      for (const line of lines) {
        const event = parseClaudeCodeJson(line);
        if (!event) continue;
        const model = extractClaudeCodeModel(event);
        if (model) actualModel = model;
        const tokenUsage = tokenUsageFromClaudeEvent(event);
        if (tokenUsage) finalTokenUsage = tokenUsage;
        if (event.is_error === true || event.subtype === "error") {
          throw new Error(event.error ?? event.result ?? "Claude Code generation failed.");
        }
        const next = extractClaudeCodeStreamText(event);
        if (!next) continue;
        if (next.kind === "result") {
          finalText = next.text;
          continue;
        }
        if (next.kind === "delta") {
          accumulated += next.text;
        } else if (accumulated.length > 0 && next.text.startsWith(accumulated)) {
          accumulated = next.text;
        } else if (accumulated.length === 0) {
          accumulated = next.text;
        } else if (next.text !== accumulated) {
          accumulated = next.text;
        }
        yielded = true;
        // The consumer's time between chunks is not the CLI's silence.
        watchdog.pauseIdle();
        yield {
          delta: next.kind === "delta" ? next.text : accumulated,
          accumulated,
          done: false,
          model: actualModel,
          ...(tokenUsage ? { tokenUsage } : {}),
        };
        watchdog.touch();
      }
    }
    // The output has ended; only the hard cap bounds the wait for the exit.
    watchdog.endOutput();

    const trailingEvent = parseClaudeCodeJson(stdout);
    if (trailingEvent) {
      if (trailingEvent.is_error === true || trailingEvent.subtype === "error") {
        throw new Error(trailingEvent.error ?? trailingEvent.result ?? "Claude Code generation failed.");
      }
      actualModel = extractClaudeCodeModel(trailingEvent) ?? actualModel;
      finalTokenUsage = tokenUsageFromClaudeEvent(trailingEvent) ?? finalTokenUsage;
      const trailingText = extractClaudeCodeStreamText(trailingEvent);
      if (trailingText?.kind === "result") finalText = trailingText.text;
    }
    const exitCode = await closePromise;
    watchdog.clear();

    if (exitCode !== 0) {
      if (input.signal?.aborted) {
        throw new Error("Claude Code request stopped by user.");
      }
      const stopped = watchdog.error();
      if (stopped) throw stopped;
      const detail = stderr || stdout;
      throw new Error(
        detail
          ? `Claude Code command failed: ${truncate(detail, 500)}`
          : `Claude Code command failed with code ${exitCode}.`,
      );
    }

    const text = finalText.trim() || accumulated.trim();
    if (!text) {
      throw new Error("Claude Code returned no final assistant message.");
    }
    yield {
      delta: yielded && text.startsWith(accumulated) ? text.slice(accumulated.length) : text,
      accumulated: text,
      done: true,
      model: actualModel,
      ...(finalTokenUsage ? { tokenUsage: finalTokenUsage } : {}),
    };
  } finally {
    watchdog.clear();
    input.signal?.removeEventListener("abort", abortFromCaller);
    // A consumer that stops reading early, or a failed parse, leaves no CLI behind.
    if (!closed) child.kill("SIGKILL");
  }
}

function claudeCodeSafetyArgs(): string[] {
  return [
    "--safe-mode",
    "--no-session-persistence",
    "--permission-mode",
    "manual",
    "--tools",
    "",
    "--disallowed-tools",
    "*",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-chrome",
    "--max-turns",
    "1",
  ];
}

function claudeCodeEnvOverrides(homePath?: string): NodeJS.ProcessEnv {
  return {
    ...(homePath ? { CLAUDE_CONFIG_DIR: homePath } : {}),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
}

async function runProcess(input: {
  binaryPath: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** A probe runs in its own process group, killed as a group on abort or timeout. */
  ownGroup?: boolean;
  signal?: AbortSignal;
}): Promise<{ exitCode: number | "spawn-error"; stdout: string; stderr: string }> {
  return new Promise((resolveResult) => {
    if (input.signal?.aborted) {
      resolveResult({ exitCode: -1, stdout: "", stderr: "The check was stopped before it started." });
      return;
    }
    const spawned = cliSpawn(input.binaryPath, input.args, {
      cwd: input.cwd,
      env: input.env ?? createClaudeCodeProcessEnv(),
      ...(input.ownGroup && process.platform !== "win32" ? { detached: true } : {}),
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (spawned.error) {
      resolveResult({ exitCode: "spawn-error", stdout: "", stderr: spawned.error.message });
      return;
    }
    const child = spawned.child;

    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: {
      exitCode: number | "spawn-error";
      stdout: string;
      stderr: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", abortFromCaller);
      resolveResult(result);
    };
    const abortFromCaller = () => {
      if (settled) return;
      killCliProcess(child, input.ownGroup === true);
      finish({
        exitCode: -1,
        stdout,
        stderr: "Claude Code request stopped by user.",
      });
    };
    const timer = setTimeout(() => {
      if (settled) return;
      killCliProcess(child, input.ownGroup === true);
      finish({
        exitCode: -1,
        stdout,
        stderr: stderr || `Claude Code timed out after ${input.timeoutMs}ms.`,
      });
    }, input.timeoutMs);

    if (input.signal?.aborted) {
      abortFromCaller();
    } else {
      input.signal?.addEventListener("abort", abortFromCaller, { once: true });
    }

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => {
      finish({ exitCode: "spawn-error", stdout, stderr: error.message });
    });
    child.on("close", (code) => {
      finish({ exitCode: code ?? -1, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

function resolveClaudeCodeConfig(homePath?: string): string | undefined {
  // Setting even the default directory changes Claude's macOS Keychain namespace.
  // Leave its default unset, and preserve an explicit environment value verbatim.
  return homePath === undefined
    ? process.env.CLAUDE_CONFIG_DIR || undefined
    : expandHome(homePath);
}

function parseClaudeCodeJson(line: string): ClaudeCodeStreamEvent | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    return JSON.parse(trimmed) as ClaudeCodeStreamEvent;
  } catch {
    return undefined;
  }
}

function extractClaudeCodeResultText(event: ClaudeCodeStreamEvent): string | undefined {
  if (typeof event.result === "string" && event.result.length > 0) {
    return event.result;
  }
  return assistantContentText(event);
}

function extractClaudeCodeStreamText(
  event: ClaudeCodeStreamEvent,
): { kind: "delta" | "message" | "result"; text: string } | undefined {
  if (event.type === "result") {
    const text = extractClaudeCodeResultText(event);
    return text ? { kind: "result", text } : undefined;
  }

  const text = assistantContentText(event);
  if (!text) return undefined;
  const type = event.type ?? "";
  return {
    kind: type.includes("delta") || type.includes("partial") ? "delta" : "message",
    text,
  };
}

function assistantContentText(event: ClaudeCodeStreamEvent): string | undefined {
  const content = event.message?.content;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .map((part) => (part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join("");
  return text.length > 0 ? text : undefined;
}

function extractClaudeCodeModel(event: ClaudeCodeStreamEvent): string | undefined {
  return typeof event.message?.model === "string" && event.message.model.length > 0
    ? event.message.model
    : undefined;
}

function tokenUsageFromClaudeEvent(event: ClaudeCodeStreamEvent): LlmTokenUsage | undefined {
  const prompt =
    typeof event.usage?.input_tokens === "number"
      ? event.usage.input_tokens + (event.usage.cache_read_input_tokens ?? 0) + (event.usage.cache_creation_input_tokens ?? 0)
      : undefined;
  const completion =
    typeof event.usage?.output_tokens === "number" ? event.usage.output_tokens : undefined;
  const total =
    typeof event.usage?.total_tokens === "number" ? event.usage.total_tokens : undefined;
  const cost = typeof event.total_cost_usd === "number" && Number.isFinite(event.total_cost_usd) && event.total_cost_usd >= 0
    ? event.total_cost_usd : undefined;
  if (prompt === undefined && completion === undefined && total === undefined && cost === undefined) return undefined;
  const usage: LlmTokenUsage = {};
  if (cost !== undefined) usage.costUsd = cost;
  if (prompt !== undefined) usage.promptTokens = prompt;
  if (completion !== undefined) usage.completionTokens = completion;
  if (total !== undefined) {
    usage.totalTokens = total;
  } else if (prompt !== undefined && completion !== undefined) {
    usage.totalTokens = prompt + completion;
  }
  return usage;
}

function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return resolve(homedir(), value.slice(2));
  return resolve(value);
}

function parseVersion(output: string): string | undefined {
  const trimmed = output.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(/\b(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)\b/);
  return match?.[1] ?? trimmed.split(/\s+/).at(0);
}

function compareVersions(a: string, b: string): number {
  const left = a.split(/[.-]/).map((part) => Number.parseInt(part, 10));
  const right = b.split(/[.-]/).map((part) => Number.parseInt(part, 10));
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    if (l > r) return 1;
    if (l < r) return -1;
  }
  return 0;
}

function compactProcessMessage(value: string): string {
  const firstLine = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstLine ? truncate(firstLine, 220) : "";
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}...`;
}
