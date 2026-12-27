import type { CliFailure } from "./cli-provider.js";
import {
  appendCodexOutputTail,
  CodexCliError,
  codexEventReason,
  describeCodexFailure,
  sanitizeCodexDiagnostic,
} from "./codex-failure.js";
import { cliExecutablePath, cliSpawn, killCliProcess } from "./cli-invocation.js";
import { cliWatchdogLimits, startCliWatchdog, type CliWatchdogLimits } from "./cli-watchdog.js";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type {
  LlmCompletion,
  LlmOptions,
  LlmStreamChunk,
  LlmTokenUsage,
  RunLlmApi,
} from "@openadminos/agent-sdk";

export interface CodexProviderOptions {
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

export interface CodexProbeResult {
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

interface CodexModelsCache {
  models?: Array<{
    slug?: string;
    visibility?: string;
    supported_in_api?: boolean;
  }>;
}

// `codex exec --json` prints whole items, not tokens, so one long reply is
// silent until it completes. The silence limit matches the old total limit.
const DEFAULT_IDLE_TIMEOUT_MS = 180_000;
const DEFAULT_TIMEOUT_MS = 15 * 60_000;
const CODEX_ENV_ALLOWLIST = new Set([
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

export function createCodexLlm(options: CodexProviderOptions = {}): RunLlmApi {
  const homePath = expandHome(options.homePath ?? process.env.CODEX_HOME ?? "~/.codex");
  const defaultModel = options.defaultModel;
  const limits = cliWatchdogLimits({
    idleMs: options.idleTimeoutMs,
    maxMs: options.timeoutMs,
    defaults: { idleMs: DEFAULT_IDLE_TIMEOUT_MS, maxMs: DEFAULT_TIMEOUT_MS },
    env: { idleMs: "OPENADMINOS_CODEX_IDLE_TIMEOUT_MS", maxMs: "OPENADMINOS_CODEX_TIMEOUT_MS" },
  });
  let binaryPathPromise: Promise<string> | undefined;

  return {
    available: true,
    defaultModel,
    acceptsImages: async () => true,
    async complete(opts: LlmOptions): Promise<LlmCompletion> {
      let last: LlmStreamChunk | undefined;
      for await (const chunk of this.stream(opts)) {
        last = chunk;
      }
      if (!last) {
        throw new Error("Codex CLI returned no final assistant message.");
      }
      return { text: last.accumulated, model: last.model, ...(last.tokenUsage ? { tokenUsage: last.tokenUsage } : {}) };
    },
    async *stream(opts: LlmOptions): AsyncIterable<LlmStreamChunk> {
      const model = opts.model ?? defaultModel;
      const tempDir = await mkdtemp(join(tmpdir(), "openadminos-codex-"));
      const outputPath = join(tempDir, "last-message.txt");
      try {
        await writeFile(outputPath, "", "utf8");
        const imagePaths = [];
        for (const [index, image] of (opts.images ?? []).entries()) {
          const path = join(tempDir, `capture-${index}.png`);
          await writeFile(path, Buffer.from(image.base64, "base64"), { mode: 0o600, flag: "wx" });
          imagePaths.push(path);
        }
        const binaryPath = await (binaryPathPromise ??= resolveCodexBinary(options.binaryPath).catch((error) => {
          binaryPathPromise = undefined;
          throw error;
        }));
        yield* runCodexExecStream({
          binaryPath,
          homePath,
          cwd: tempDir,
          outputPath,
          model,
          prompt: formatPrompt(opts),
          imagePaths,
          limits,
          signal: opts.signal,
        });
      } finally {
        await rm(tempDir, { recursive: true, force: true, maxRetries: 3 });
      }
    },
  };
}

export async function probeCodexLlm(
  options: CodexProviderOptions = {},
): Promise<CodexProbeResult> {
  const homePath = expandHome(options.homePath ?? process.env.CODEX_HOME ?? "~/.codex");
  const authPath = join(homePath, "auth.json");

  const binaryProbe = await probeCodexBinary(options.binaryPath, options.signal);
  const { versionResult } = binaryProbe;

  if (versionResult.exitCode !== 0) {
    const failure = new CodexCliError(describeCodexFailure(versionResult));
    return {
      installed: versionResult.exitCode !== "spawn-error",
      ready: false,
      authPath,
      models: [],
      failure: failure.failure,
      detail: failure.message,
    };
  }

  const version = parseVersion(versionResult.stdout || versionResult.stderr);
  const { provider } = await readCodexProviderConfig(homePath);
  const authResult = !provider || provider.requiresOpenaiAuth ? await runProcess({
    binaryPath: binaryProbe.binaryPath,
    args: ["login", "status"],
    timeoutMs: 5_000,
    ownGroup: true,
    ...(options.signal ? { signal: options.signal } : {}),
    env: { CODEX_HOME: homePath },
  }) : undefined;
  if (authResult && authResult.exitCode !== 0) {
    const failure = new CodexCliError(describeCodexFailure({
      ...authResult,
      stdout: authResult.stdout || (authResult.exitCode === 1 && !authResult.stderr ? "Not logged in." : ""),
    }));
    return {
      failure: failure.failure,
      installed: true,
      ready: false,
      version,
      binaryPath: binaryProbe.binaryPath,
      authPath,
      models: [],
      detail: failure.message,
    };
  }

  const modelMetadata = await readCodexModelMetadata(homePath);
  return {
    installed: true,
    ready: true,
    version,
    binaryPath: binaryProbe.binaryPath,
    authPath,
    models: modelMetadata.models,
    ...(modelMetadata.defaultModel ? { defaultModel: modelMetadata.defaultModel } : {}),
    detail: provider
      ? `Connected via ${provider.name}`
      : version ? `Codex CLI ${version}` : "Codex CLI is installed and authenticated.",
  };
}

export function createCodexProcessEnv(input: {
  source?: NodeJS.ProcessEnv;
  overrides?: NodeJS.ProcessEnv;
} = {}): NodeJS.ProcessEnv {
  const source = input.source ?? process.env;
  const env: NodeJS.ProcessEnv = {};

  for (const key of CODEX_ENV_ALLOWLIST) {
    const value = source[key];
    if (typeof value === "string" && value.length > 0) {
      env[key] = value;
    }
  }

  for (const [key, value] of Object.entries(input.overrides ?? {})) {
    if (key !== "CODEX_HOME" && !CODEX_ENV_ALLOWLIST.has(key)) continue;
    if (typeof value === "string" && value.length > 0) {
      env[key] = value;
    }
  }

  // The CLI runs headless inside the app: nothing it does should open a
  // window. With no EDITOR/VISUAL in the scrubbed environment it falls
  // back to the OS default handler, which on Windows pops the file open
  // in Notepad in front of the user. Point both at a no-op and mark the
  // session non-interactive.
  env.EDITOR = process.platform === "win32" ? "cmd /c exit 0" : "/usr/bin/true";
  env.VISUAL = env.EDITOR;
  env.CI = "1";

  return env;
}

async function resolveCodexBinary(preferredBinaryPath?: string): Promise<string> {
  const probe = await probeCodexBinary(preferredBinaryPath);
  if (probe.versionResult.exitCode === 0) return probe.binaryPath;
  throw new CodexCliError(describeCodexFailure(probe.versionResult));
}

async function probeCodexBinary(preferredBinaryPath?: string, signal?: AbortSignal): Promise<{
  binaryPath: string;
  versionResult: Awaited<ReturnType<typeof runProcess>>;
}> {
  let last:
    | {
        binaryPath: string;
        versionResult: Awaited<ReturnType<typeof runProcess>>;
      }
    | undefined;

  for (const binaryPath of codexBinaryCandidates(preferredBinaryPath)) {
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
      binaryPath: preferredBinaryPath ?? "codex",
      versionResult: {
        exitCode: "spawn-error",
        stdout: "",
        stderr: "Codex CLI (`codex`) is not installed or not on PATH.",
      },
    }
  );
}

function codexBinaryCandidates(preferredBinaryPath?: string): string[] {
  const candidates = [
    preferredBinaryPath,
    process.env.OPENADMINOS_CODEX_BINARY,
    "codex",
    process.platform === "darwin"
      ? "/Applications/Codex.app/Contents/Resources/codex"
      : undefined,
  ];
  return candidates.filter((candidate, index): candidate is string => {
    return Boolean(candidate) && candidates.indexOf(candidate) === index;
  });
}

function formatPrompt(opts: LlmOptions): string {
  if (!opts.system) return opts.prompt;
  return `${opts.system.trim()}\n\nUser request:\n${opts.prompt}`;
}

async function readCodexModelMetadata(
  homePath: string,
): Promise<{ models: string[]; defaultModel?: string }> {
  const [models, defaultModel] = await Promise.all([
    readCodexModelsCache(join(homePath, "models_cache.json")),
    readCodexDefaultModel(join(homePath, "config.toml")),
  ]);

  return {
    models,
    ...(defaultModel ? { defaultModel } : {}),
  };
}

async function readCodexModelsCache(filePath: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as CodexModelsCache;
    const seen = new Set<string>();
    const models: string[] = [];
    for (const model of parsed.models ?? []) {
      const slug = model.slug?.trim();
      if (!slug || seen.has(slug)) continue;
      if (model.visibility && model.visibility !== "list") continue;
      if (model.supported_in_api === false) continue;
      seen.add(slug);
      models.push(slug);
    }
    return models;
  } catch {
    return [];
  }
}

async function readCodexDefaultModel(filePath: string): Promise<string | undefined> {
  try {
    const config = await readFile(filePath, "utf8");
    const match = config.match(/^model\s*=\s*"([^"]+)"/m);
    return match?.[1]?.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function* runCodexExecStream(input: {
  binaryPath: string;
  homePath: string;
  cwd: string;
  outputPath: string;
  model?: string;
  prompt: string;
  imagePaths: string[];
  limits: CliWatchdogLimits;
  signal?: AbortSignal;
}): AsyncIterable<LlmStreamChunk> {
  const { authStore, provider } = await readCodexProviderConfig(input.homePath);
  let homePath = input.homePath;
  if (provider) {
    // Use a private, per-request home so credentials stay out of argv and
    // Codex loads only the selected provider, without the user's tools or instructions.
    homePath = await mkdtemp(join(input.cwd, "home-"));
    await writeFile(join(homePath, "config.toml"), provider.config, { mode: 0o600 });
    if (provider.requiresOpenaiAuth) {
      const auth = await readFile(join(input.homePath, "auth.json")).catch(missingCodexFile);
      if (auth) await writeFile(join(homePath, "auth.json"), auth, { mode: 0o600 });
    }
  }
  const env = createCodexProcessEnv({ overrides: { CODEX_HOME: homePath } });
  if (provider?.envKey && !Object.hasOwn(env, provider.envKey)) {
    const value = process.env[provider.envKey];
    if (value) env[provider.envKey] = value;
  }
  const args = [
    "exec",
    // Keep existing authentication, but do not import terminal-user agents,
    // MCP servers, plugins or hooks into an app-owned completion.
    ...(provider ? [] : ["--ignore-user-config"]),
    "--ignore-rules",
    ...(authStore ? ['--config', `cli_auth_credentials_store="${authStore}"`] : []),
    "--ephemeral",
    "--skip-git-repo-check",
    "-s",
    "read-only",
    "--json",
    ...(input.model ? ["--model", input.model] : []),
    "--config",
    'model_reasoning_effort="low"',
    ...[
      'project_doc_max_bytes=0',
      'skills.include_instructions=false',
      'features.skip_host_skill_discovery=true',
      'features.hooks=false',
      'features.plugins=false',
      'features.apps=false',
      'features.shell_tool=false',
      'features.unified_exec=false',
      'features.code_mode_host=false',
      'features.code_mode=false',
      'features.browser_use=false',
      'features.browser_use_external=false',
      'features.in_app_browser=false',
      'features.computer_use=false',
      'features.image_generation=false',
      `features.view_image=${input.imagePaths.length > 0}`,
      'features.memories=false',
      'features.skill_search=false',
      'features.tool_suggest=false',
      'features.workspace_dependencies=false',
      'features.multi_agent=false',
      'features.multi_agent_v2=false',
      'web_search="disabled"',
      'approval_policy="never"',
    ].flatMap(value => ['--config', value]),
    ...input.imagePaths.flatMap(path => ["-i", path]),
    "--output-last-message",
    input.outputPath,
    "-",
  ];
  const spawned = cliSpawn(input.binaryPath, args, {
    cwd: input.cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (spawned.error) {
    throw new CodexCliError(describeCodexFailure({ exitCode: "spawn-error", stderr: spawned.error.message }));
  }
  const child = spawned.child;

  let stdout = "";
  let stderr = "";
  let plainOutput = "";
  const events: string[] = [];
  const captureOutput = (line: string) => {
    const event = parseCodexJsonLine(line);
    if (!event && line.trim()) plainOutput = appendCodexOutputTail(plainOutput, line + "\n");
    const reason = codexEventReason(event);
    if (reason) {
      const safe = sanitizeCodexDiagnostic(reason, input.prompt);
      events.push(safe.length > 2048 ? safe.slice(0, 2045) + "..." : safe);
      if (events.length > 4) events.shift();
    }
    return event;
  };
  let accumulated = "";
  let tokenUsage: LlmTokenUsage | undefined;
  let yielded = false;
  let closed = false;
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
  const model = input.model ?? "codex-default";
  let spawnError: Error | undefined;
  const closePromise = new Promise<number | null>((resolveResult) => {
    child.on("error", (error) => { spawnError = error; });
    child.on("close", (code) => {
      closed = true;
      resolveResult(code);
    });
  });
  const watchdog = startCliWatchdog("Codex CLI", input.limits, () => {
    if (!closed) child.kill("SIGKILL");
  });

  try {
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr = appendCodexOutputTail(stderr, String(chunk));
    });
    // A CLI that rejects its arguments can close stdin before reading the prompt.
    // Wait for its exit diagnostics instead of surfacing the pipe error.
    child.stdin.on("error", () => undefined);
    child.stdin.end(input.prompt);

    if (!child.stdout) {
      throw new Error("Codex CLI did not expose stdout.");
    }

    child.stdout.setEncoding("utf8");
    for await (const raw of child.stdout) {
      watchdog.touch();
      stdout += String(raw);
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop() ?? "";
      for (const line of lines) {
        const event = captureOutput(line);
        if (!event) continue;
        tokenUsage = codexTokenUsage(event) ?? tokenUsage;
        const next = extractCodexAssistantText(event);
        if (!next) continue;
        if (next.kind === "delta") {
          accumulated += next.text;
        } else {
          if (accumulated.length > 0 && next.text.startsWith(accumulated)) {
            accumulated = next.text;
          } else if (accumulated.length === 0) {
            accumulated = next.text;
          } else if (next.text !== accumulated) {
            accumulated = next.text;
          }
        }
        yielded = true;
        // The consumer's time between chunks is not the CLI's silence.
        watchdog.pauseIdle();
        yield {
          delta: next.kind === "delta" ? next.text : accumulated,
          accumulated,
          done: false,
          model,
        };
        watchdog.touch();
      }
    }
    // The output has ended; only the hard cap bounds the wait for the exit.
    watchdog.endOutput();

    tokenUsage = codexTokenUsage(captureOutput(stdout)) ?? tokenUsage;
    const exitCode = await closePromise;
    watchdog.clear();

    if (exitCode !== 0) {
      if (input.signal?.aborted) {
        throw new Error("Codex CLI request stopped by user.");
      }
      const stopped = watchdog.error();
      if (stopped) throw stopped;
      throw new CodexCliError(describeCodexFailure({
        exitCode: spawnError ? "spawn-error" : exitCode,
        events,
        stderr: spawnError?.message ?? stderr,
        stdout: plainOutput,
        model: input.model,
        prompt: input.prompt,
      }));
    }

    const finalText = (await readFile(input.outputPath, "utf8").catch(() => "")).trim() || accumulated.trim();
    if (!finalText) {
      throw new Error("Codex CLI returned no final assistant message.");
    }
    yield {
      delta: yielded && finalText.startsWith(accumulated)
        ? finalText.slice(accumulated.length)
        : finalText,
      accumulated: finalText,
      done: true,
      model,
      ...(tokenUsage ? { tokenUsage } : {}),
    };
  } finally {
    watchdog.clear();
    input.signal?.removeEventListener("abort", abortFromCaller);
    // A consumer that stops reading early leaves no CLI behind.
    if (!closed) {
      child.kill("SIGKILL");
      if (provider || input.imagePaths.length) await closePromise;
    }
  }
}

function missingCodexFile(error: NodeJS.ErrnoException): undefined {
  if (error.code !== "ENOENT") throw error;
  return undefined;
}

async function readCodexProviderConfig(homePath: string) {
  const config = await readFile(join(homePath, "config.toml"), "utf8").catch(missingCodexFile) ?? "";
  const [root = "", ...tables] = ("\n" + config).split(/(?=^[ \t]*\[\[?[^\r\n\]]+\]\]?[ \t]*(?:#.*)?\r?$)/m);
  const authStore = root.match(/^[ \t]*cli_auth_credentials_store\s*=\s*["'](file|keyring|auto|ephemeral)["']/m)?.[1];
  const profileName = codexConfigString(root, "profile");
  const profile = profileName ? tables.find((table) => {
    const path = codexTablePath(table, "profiles");
    return path?.[0] === profileName && path[1] === "";
  }) : undefined;
  const id = codexConfigString(profile ?? "", "model_provider") ??
    codexConfigString(root, "model_provider") ?? "openai";
  if (id === "openai") return { authStore };

  const providerTables = tables.filter((table) => codexTablePath(table, "model_providers")?.[0] === id);
  const provider = providerTables.find((table) => codexTablePath(table, "model_providers")?.[1] === "") ?? "";
  return {
    authStore,
    provider: {
      name: codexConfigString(provider, "name") ?? id,
      requiresOpenaiAuth: /^[ \t]*requires_openai_auth[ \t]*=[ \t]*true[ \t]*(?:#.*)?\r?$/m.test(provider),
      envKey: codexConfigString(provider, "env_key"),
      config: `model_provider = ${JSON.stringify(id)}\n${providerTables.join("")}`,
    },
  };
}

function codexConfigString(section: string, key: string): string | undefined {
  const match = section.match(new RegExp(`^[ \\t]*${key}[ \\t]*=[ \\t]*(?:"([^"\\r\\n]+)"|'([^'\\r\\n]+)')`, "m"));
  return match?.[1] ?? match?.[2];
}

function codexTablePath(section: string, table: string): [string, string] | undefined {
  const match = section.match(new RegExp(`^[ \\t]*\\[\\s*${table}\\s*\\.\\s*(?:"([^"]+)"|'([^']+)'|([\\w-]+))([^\\]\\r\\n]*)\\]`));
  if (!match) return undefined;
  const [, basic, literal, bare, suffix = ""] = match;
  const key = basic ?? literal ?? bare;
  return key ? [key, suffix.trim()] : undefined;
}

function parseCodexJsonLine(line: string): unknown | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

function codexTokenUsage(event: unknown): LlmTokenUsage | undefined {
  if (!event || typeof event !== "object") return undefined;
  const record = event as { type?: string; usage?: { input_tokens?: number; output_tokens?: number } };
  if (record.type !== "turn.completed" || !record.usage) return undefined;
  const prompt = record.usage.input_tokens;
  const completion = record.usage.output_tokens;
  if (typeof prompt !== "number" || !Number.isFinite(prompt) || prompt < 0 ||
      typeof completion !== "number" || !Number.isFinite(completion) || completion < 0) return undefined;
  return { promptTokens: prompt, completionTokens: completion, totalTokens: prompt + completion };
}

function extractCodexAssistantText(event: unknown): { kind: "delta" | "message"; text: string } | undefined {
  if (!event || typeof event !== "object") return undefined;
  const record = event as Record<string, unknown>;
  const type = typeof record.type === "string" ? record.type : "";
  const item = record.item && typeof record.item === "object" ? record.item as Record<string, unknown> : undefined;
  const itemType = typeof item?.type === "string" ? item.type : "";

  if (type.includes("delta")) {
    const text = stringField(record, "delta") ?? stringField(record, "text") ?? stringField(item, "delta") ?? stringField(item, "text");
    return text ? { kind: "delta", text } : undefined;
  }
  if (type === "item.completed" && itemType === "agent_message") {
    const text = stringField(item, "text");
    return text ? { kind: "message", text } : undefined;
  }
  if (type.includes("agent_message")) {
    const text = stringField(record, "text") ?? stringField(record, "delta") ?? stringField(item, "text") ?? stringField(item, "delta");
    return text ? { kind: type.includes("delta") ? "delta" : "message", text } : undefined;
  }
  return undefined;
}

function stringField(record: Record<string, unknown> | undefined, field: string): string | undefined {
  const value = record?.[field];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

async function runProcess(input: {
  binaryPath: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdin?: string;
  timeoutMs: number;
  /** A probe runs in its own process group, killed as a group on abort or timeout. */
  ownGroup?: boolean;
  /** Kills the process when aborted, so a timed-out probe leaves nothing running. */
  signal?: AbortSignal;
}): Promise<{ exitCode: number | "spawn-error"; stdout: string; stderr: string }> {
  return new Promise((resolveResult) => {
    if (input.signal?.aborted) {
      resolveResult({ exitCode: -1, stdout: "", stderr: "The check was stopped before it started." });
      return;
    }
    const spawned = cliSpawn(input.binaryPath, input.args, {
      cwd: input.cwd,
      env: createCodexProcessEnv({ overrides: input.env }),
      ...(input.ownGroup && process.platform !== "win32" ? { detached: true } : {}),
      stdio: ["pipe", "pipe", "pipe"],
    });
    if (spawned.error) {
      resolveResult({ exitCode: "spawn-error", stdout: "", stderr: spawned.error.message });
      return;
    }
    const child = spawned.child;

    let stdout = "";
    let stderr = "";
    let settled = false;
    const abort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killCliProcess(child, input.ownGroup === true);
      resolveResult({ exitCode: -1, stdout, stderr: "Codex CLI check was stopped." });
    };
    if (input.signal?.aborted) queueMicrotask(abort);
    else input.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      input.signal?.removeEventListener("abort", abort);
      killCliProcess(child, input.ownGroup === true);
      resolveResult({
        exitCode: -1,
        stdout,
        stderr: `Codex CLI timed out after ${input.timeoutMs}ms.\n${stderr}`,
      });
    }, input.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout = appendCodexOutputTail(stdout, String(chunk));
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr = appendCodexOutputTail(stderr, String(chunk));
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", abort);
      resolveResult({ exitCode: "spawn-error", stdout, stderr: error.message });
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", abort);
      resolveResult({ exitCode: code ?? -1, stdout: stdout.trim(), stderr: stderr.trim() });
    });

    if (input.stdin !== undefined) {
      child.stdin.end(input.stdin);
    } else {
      child.stdin.end();
    }
  });
}

function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return resolve(homedir(), value.slice(2));
  return resolve(value);
}

function parseVersion(output: string): string | undefined {
  return output.match(/\b(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)\b/)?.[1];
}
