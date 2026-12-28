import { createPublicKey, verify } from "node:crypto";
import { catalogQuantRef, type CatalogModel, type ModelQuant } from "@openadminos/agent-sdk";

// TODO(ugur): Pin the maintainer's dedicated Ed25519 SPKI public key before enabling publication.
// Never accept a key from the feed, cache, renderer, or environment.
export const MODEL_CATALOG_PUBLIC_KEY: string | undefined = undefined;
export const MODEL_CATALOG_LIMIT = 512 * 1024;
export const BUNDLED_CATALOG_VERSION = 1;
export const CATALOG_DOMAIN = "openadminos-local-model-catalog-v1\n";

export interface SignedModelCatalog {
  schema: 1;
  version: number;
  publishedAt: number;
  expiresAt: number;
  models: readonly CatalogModel[];
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Invalid model catalog.");
}

function fields(value: unknown, allowed: string) {
  check(value && typeof value === "object" && !Array.isArray(value));
  const names = allowed.split(" ");
  check(Object.keys(value).every(key => names.includes(key)));
}

function text(value: unknown, pattern = /^[ -~]+$/): asserts value is string {
  check(typeof value === "string" && value.length <= 160 && value.trim() && pattern.test(value));
}

function integer(value: number, max: number) {
  check(Number.isSafeInteger(value) && value > 0 && value <= max);
}

function unique(seen: Set<string>, value: string) {
  const key = value.toLowerCase();
  check(!seen.has(key));
  seen.add(key);
}

function validateQuant(quant: ModelQuant, refs: Set<string>) {
  fields(quant, "name bytes downloadBytes ollama manifestDigest lmStudio format");
  integer(quant.bytes, 1e12);
  integer(quant.downloadBytes, 1e12);
  check(quant.downloadBytes >= quant.bytes);
  const mlx = quant.format === "mlx";
  check(mlx || quant.format === undefined || quant.format === "gguf");
  check((mlx ? ["4-bit", "MXFP4/Q8"] : ["Q4_K_M", "Q8_0", "MXFP4"]).includes(quant.name));

  if (quant.ollama !== undefined) {
    check(!mlx && quant.lmStudio === undefined);
    // A dotted first path component can select an arbitrary Ollama registry.
    text(quant.ollama, /^(?:[a-z0-9][a-z0-9_-]*\/)?[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/i);
    check(!/cloud/i.test(quant.ollama) && !quant.ollama.includes("..") && !/^localhost\/|^library\//i.test(quant.ollama));
    text(quant.manifestDigest, /^[a-f0-9]{64}$/);
    unique(refs, quant.ollama);
  } else {
    check(quant.manifestDigest === undefined && quant.lmStudio);
    fields(quant.lmStudio, "model quantization");
    text(quant.lmStudio.model, /^https:\/\/huggingface\.co\/[a-zA-Z0-9][\w-]*\/[a-zA-Z0-9][\w.-]*$/);
    check(!quant.lmStudio.model.includes(".."));
    check(quant.lmStudio.quantization === (mlx ? undefined : quant.name));
    unique(refs, catalogQuantRef(quant, "lm-studio")!);
  }
}

// Only called on parsed JSON. Limit both the IPC payload and work per hardware probe.
export function validateModelCatalog(catalog: SignedModelCatalog) {
  fields(catalog, "schema version publishedAt expiresAt models");
  check(catalog.schema === 1);
  integer(catalog.version, Number.MAX_SAFE_INTEGER);
  integer(catalog.publishedAt, Number.MAX_SAFE_INTEGER);
  integer(catalog.expiresAt, Number.MAX_SAFE_INTEGER);
  check(catalog.publishedAt < catalog.expiresAt && catalog.expiresAt - catalog.publishedAt <= 90 * 86_400_000);
  check(Array.isArray(catalog.models) && catalog.models.length > 0 && catalog.models.length <= 200);
  const ids = new Set<string>();
  const refs = new Set<string>();
  const keys = new Set<string>();
  for (const model of catalog.models) {
    fields(model, "id displayName family paramsTotal paramsActive nLayers nKvHeads headDim slidingWindow maxContext ollamaContextPin lmStudioKey licence toolCalling quants sources");
    text(model.id, /^[a-z0-9][a-z0-9.:/_-]*$/i);
    unique(ids, model.id);
    text(model.displayName);
    text(model.family);
    integer(model.paramsTotal, 1e13);
    if (model.paramsActive !== undefined) integer(model.paramsActive, model.paramsTotal);
    integer(model.nLayers, 512);
    integer(model.nKvHeads, 256);
    integer(model.headDim, 1024);
    integer(model.maxContext, 2 ** 22);
    if (model.ollamaContextPin !== undefined) integer(model.ollamaContextPin, model.maxContext);
    if (model.lmStudioKey !== undefined) {
      text(model.lmStudioKey, /^[a-z0-9][\w-]*\/[a-z0-9][\w.-]*$/i);
      unique(keys, model.lmStudioKey);
    }
    if (model.slidingWindow !== undefined) {
      fields(model.slidingWindow, "tokens layers");
      const { tokens, layers } = model.slidingWindow;
      integer(tokens, model.maxContext);
      check(Array.isArray(layers) && layers.length <= model.nLayers && new Set(layers).size === layers.length);
      for (const layer of layers) check(Number.isInteger(layer) && layer >= 0 && layer < model.nLayers);
    }
    fields(model.licence, "spdx osi");
    text(model.licence.spdx, /^[a-zA-Z0-9.+-]+$/);
    check(typeof model.licence.osi === "boolean");
    fields(model.toolCalling, "nativeTemplate evalPassRate evalSuite");
    const { nativeTemplate, evalPassRate, evalSuite } = model.toolCalling;
    check(typeof nativeTemplate === "boolean");
    if (evalPassRate !== undefined || evalSuite !== undefined) {
      check(typeof evalPassRate === "number" && evalPassRate >= 0 && evalPassRate <= 1);
      text(evalSuite);
    }
    check(Array.isArray(model.sources) && model.sources.length >= 2 && model.sources.length <= 32);
    for (const url of model.sources) {
      text(url, /^https:\/\/(?:huggingface\.co|lmstudio\.ai|ollama\.com|registry\.ollama\.ai|github\.com)\/[\w./:-]+$/);
      check(!url.includes(".."));
    }
    check(Array.isArray(model.quants) && model.quants.length > 0 && model.quants.length <= 16);
    for (const quant of model.quants) {
      validateQuant(quant, refs);
      if (quant.ollama?.toLowerCase() === "openadminos/openadmin-8b:latest") check(model.ollamaContextPin === 16_384);
    }
  }
}

export function verifyModelCatalog(raw: string, publicKey: string): SignedModelCatalog {
  check(Buffer.byteLength(raw) <= MODEL_CATALOG_LIMIT);
  const envelope = JSON.parse(raw);
  fields(envelope, "payload signature");
  const { payload, signature } = envelope;
  check(typeof payload === "string");
  text(signature, /^[\w-]{86}$/);
  const bytes = Buffer.from(signature, "base64url");
  const key = createPublicKey(publicKey);
  check(key.asymmetricKeyType === "ed25519" && bytes.toString("base64url") === signature
    && verify(null, Buffer.from(CATALOG_DOMAIN + payload), key, bytes));
  const catalog: SignedModelCatalog = JSON.parse(payload);
  check(JSON.stringify(catalog) === payload);
  validateModelCatalog(catalog);
  return catalog;
}
