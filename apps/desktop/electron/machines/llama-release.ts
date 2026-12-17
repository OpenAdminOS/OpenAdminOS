import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const BUILD = "b13146";
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}`;
const ASSETS = {
  "win32-x64": {
    file: `llama-${BUILD}-bin-win-vulkan-x64.zip`,
    sha256: "58b409381586c749e74fca92e13223056a1723180e15600c27fc421a69b32257",
    directory: ".",
    suffix: ".exe",
  },
  "darwin-arm64": {
    file: `llama-${BUILD}-bin-macos-arm64.tar.gz`,
    sha256: "e00958feecabd205a904fe6a3bab7083ec39bd47ee2915cb926d810cda1f8c32",
    directory: `llama-${BUILD}`,
    suffix: "",
  },
  "linux-x64": {
    file: `llama-${BUILD}-bin-ubuntu-vulkan-x64.tar.gz`,
    sha256: "fddf8052d740f6c072e2deff3a9e8d8194a7f6a51ef57330d97eb7f51c3db331",
    directory: `llama-${BUILD}`,
    suffix: "",
  },
} as const;

const asset = ASSETS[`${process.platform}-${process.arch}` as keyof typeof ASSETS];
export const LLAMA_BUILD = asset ? BUILD : null;
export const LLAMA_INSTALL_TIMEOUT_MS = 10 * 60_000;

const UNSUPPORTED = "Pooled inference is unavailable on this system. Use Windows x64, Apple Silicon macOS or Linux x64, or route a model to one paired machine.";
const DOWNLOAD_FAILED = "The pinned llama.cpp build could not be downloaded. Check access to GitHub Releases and free space in the app data folder, then try again.";
const HASH_FAILED = "The llama.cpp download did not match its pinned SHA-256. Try again on a trusted network.";
const EXTRACT_FAILED = "The verified llama.cpp build could not be unpacked. Check that the OS tar tool is available and the app data folder is writable, then try again.";

export class LlamaDownloadDisabledError extends Error {
  constructor() {
    super("The llama.cpp download is paused because Automatic network requests is off. Turn it on in Settings, Privacy on this machine, then start the pool again. If IT manages the setting, ask IT to enable it.");
  }
}

export async function verifyLlamaArchive(path: string, expected: string): Promise<void> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest("hex") !== expected) throw new Error(HASH_FAILED);
}

export interface LlamaBinaries { rpc: string; server: string; directory: string }

export class LlamaRelease {
  private installing?: Promise<LlamaBinaries>;
  private directory?: string;
  private readonly lifetime = new AbortController();

  constructor(
    private readonly dataPath: string | undefined,
    private readonly automaticNetworkRequestsEnabled: () => Promise<boolean>,
  ) {}

  binaries(): Promise<LlamaBinaries> {
    return this.installing ??= this.install().catch(error => {
      this.installing = undefined;
      throw error;
    });
  }

  private async install(): Promise<LlamaBinaries> {
    if (!asset) throw new Error(UNSUPPORTED);
    if (!this.dataPath) throw new Error(EXTRACT_FAILED);
    const root = join(this.dataPath, "llama.cpp", BUILD);
    const archive = join(root, asset.file);
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(LLAMA_INSTALL_TIMEOUT_MS)]);
    let staging: string;
    try {
      await mkdir(root, { recursive: true, mode: 0o700 });
      staging = await mkdtemp(join(root, "verified-"));
    } catch {
      throw new Error(EXTRACT_FAILED);
    }

    try {
      // Check the bytes in the private staging directory that tar will read.
      // Never reuse extracted binaries from an earlier app session.
      const stagedArchive = join(staging, asset.file);
      if (await stat(archive).then(x => x.isFile(), () => false)) {
        await copyFile(archive, stagedArchive).catch(() => { throw new Error(EXTRACT_FAILED); });
        await verifyLlamaArchive(stagedArchive, asset.sha256).catch(async error => {
          await rm(archive, { force: true });
          throw error;
        });
      } else {
        if (!(await this.automaticNetworkRequestsEnabled())) throw new LlamaDownloadDisabledError();
        signal.throwIfAborted();
        try {
          const response = await fetch(`${RELEASE}/${asset.file}`, { signal });
          if (!response.ok || !response.body) throw new Error(DOWNLOAD_FAILED);
          await pipeline(Readable.fromWeb(response.body as import("node:stream/web").ReadableStream), createWriteStream(stagedArchive, { flags: "wx", mode: 0o600 }), { signal });
        } catch {
          throw new Error(DOWNLOAD_FAILED);
        }
        await verifyLlamaArchive(stagedArchive, asset.sha256);
        const cached = join(staging, "cache");
        await copyFile(stagedArchive, cached).then(() => rename(cached, archive)).catch(() => undefined);
      }

      const extracted = join(staging, "bin");
      try {
        await mkdir(extracted);
        const tar = process.platform === "win32"
          ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
          : "/usr/bin/tar";
        await promisify(execFile)(tar, ["-xf", stagedArchive, "-C", extracted], { signal, windowsHide: true });
        const directory = join(extracted, asset.directory);
        const rpc = join(directory, `ggml-rpc-server${asset.suffix}`);
        const server = join(directory, `llama-server${asset.suffix}`);
        if (!(await stat(rpc)).isFile() || !(await stat(server)).isFile()) throw new Error(EXTRACT_FAILED);
        await rm(stagedArchive);
        this.directory = staging;
        return { rpc, server, directory };
      } catch {
        throw new Error(EXTRACT_FAILED);
      }
    } finally {
      if (this.directory !== staging) await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  stop(): void {
    this.lifetime.abort();
    void this.installing?.then(async () => {
      if (this.directory) await rm(this.directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }).catch(() => undefined);
  }
}
