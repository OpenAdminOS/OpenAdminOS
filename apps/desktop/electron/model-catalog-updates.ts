import { randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import type { LocalModelCatalogStatus } from "@openadminos/agent-sdk";
import { directFetch } from "./retrieval/direct-fetch.js";
import { describeNetworkFailure } from "./network-failure.js";
import {
  BUNDLED_CATALOG_VERSION, MODEL_CATALOG_LIMIT, MODEL_CATALOG_PUBLIC_KEY, verifyModelCatalog,
  type SignedModelCatalog,
} from "./model-catalog-format.js";

const source = "https://raw.githubusercontent.com/OpenAdminOS/OpenAdminOS/main/models/catalog-v1.json";
const rejected = "The model catalog failed signature or content checks. Keep using the current catalog and check for an app update.";

async function download(fetchCatalog: typeof directFetch) {
  const signal = AbortSignal.timeout(15_000);
  const response = await fetchCatalog(source, { signal, redirect: "error", credentials: "omit" });
  if (response.status !== 200 || !response.body || Number(response.headers.get("content-length")) > MODEL_CATALOG_LIMIT) {
    await response.body?.cancel();
    throw new Error("Missing or oversized response.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MODEL_CATALOG_LIMIT) throw new Error("Oversized response.");
      chunks.push(value);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** Manual checks only. The cached envelope is verified again at every launch.
 * Keep even an expired version as the rollback floor, never as an active catalog. */
export class ModelCatalogUpdates {
  private cached?: SignedModelCatalog;
  private warning?: string;
  private loaded = false;
  private checking = false;

  constructor(private readonly file: string, private readonly key = MODEL_CATALOG_PUBLIC_KEY,
    private readonly fetchCatalog = directFetch, private readonly now = Date.now) {}

  current(): LocalModelCatalogStatus {
    const bundled = { version: BUNDLED_CATALOG_VERSION, canRefresh: Boolean(this.key) };
    if (!this.key) return bundled;
    if (!this.loaded) {
      this.loaded = true;
      try {
        const stat = statSync(this.file);
        if (!stat.isFile() || stat.size > MODEL_CATALOG_LIMIT) throw new Error(rejected);
        this.cached = verifyModelCatalog(readFileSync(this.file, "utf8"), this.key);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          this.warning = "The saved catalog could not be verified. Using the bundled catalog. Check for an update.";
        }
      }
    }
    const cached = this.cached;
    if (!cached || cached.version <= bundled.version) return { ...bundled, warning: this.warning };
    if (cached.expiresAt <= this.now() || cached.publishedAt > this.now()) {
      return { ...bundled, warning: "The saved catalog is outside its validity period. Check the system clock and check for an update." };
    }
    return { version: cached.version, canRefresh: true, signed: { models: cached.models, expiresAt: cached.expiresAt } };
  }

  get busy() { return this.checking; }

  async refresh() {
    if (!this.key) throw new Error("This build has no model catalog signing key. Update OpenAdminOS to update the bundled catalog.");
    if (this.checking) throw new Error("A catalog check is already running. Wait for it to finish.");
    this.checking = true;
    try {
      this.current();
      const raw = await download(this.fetchCatalog).catch(async (error: unknown) => {
        throw new Error(await describeNetworkFailure({ what: "The model catalog", url: source, error })
          ?? "Could not read the catalog from raw.githubusercontent.com. Check the connection and try again.");
      });
      let next: SignedModelCatalog;
      try {
        next = verifyModelCatalog(raw, this.key);
      } catch {
        throw new Error(rejected);
      }
      if (next.publishedAt > this.now() || next.expiresAt <= this.now()) {
        throw new Error("The new catalog is outside its validity period. Check the system clock and retry.");
      }
      if (next.version === this.cached?.version && JSON.stringify(next) === JSON.stringify(this.cached)) return;
      if (next.version <= Math.max(this.cached?.version ?? 0, BUNDLED_CATALOG_VERSION)) {
        throw new Error("Catalog version is stale or conflicting. Keep using the current catalog and check again later.");
      }
      const temporary = this.file + "." + randomUUID();
      try {
        await writeFile(temporary, raw, { mode: 0o600, flag: "wx", flush: true });
        await rename(temporary, this.file);
      } catch {
        await rm(temporary, { force: true }).catch(() => undefined);
        throw new Error("Could not save the verified catalog. Check free disk space and access to the app data folder, then retry.");
      }
      this.cached = next;
      this.warning = undefined;
    } finally {
      this.checking = false;
    }
  }
}
