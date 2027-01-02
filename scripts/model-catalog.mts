// Contributor tooling only. The desktop never handles the signing key.
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { localModelCatalog } from "@openadminos/agent-sdk";
import {
  BUNDLED_CATALOG_VERSION, CATALOG_DOMAIN, MODEL_CATALOG_PUBLIC_KEY,
  validateModelCatalog, verifyModelCatalog,
} from "../apps/desktop/electron/model-catalog-format.ts";

const [command, revision, expiration] = process.argv.slice(2);
if (command === "verify") {
  if (!MODEL_CATALOG_PUBLIC_KEY) throw new Error("Pin the catalog public key before verifying a release.");
  const catalog = verifyModelCatalog(readFileSync(0, "utf8"), MODEL_CATALOG_PUBLIC_KEY);
  if (catalog.version <= BUNDLED_CATALOG_VERSION || catalog.publishedAt > Date.now() || catalog.expiresAt <= Date.now()) {
    throw new Error("Catalog is stale or outside its validity period.");
  }
  console.log(`Verified catalog v${catalog.version} with ${catalog.models.length} models.`);
} else if (command === "sign" || command === "fixture") {
  const version = Number(revision);
  if (!(version > BUNDLED_CATALOG_VERSION)) throw new Error("Choose a version above the bundled and last published versions.");
  const catalog = {
    schema: 1 as const, version, publishedAt: Date.now(), expiresAt: Date.parse(expiration!), models: localModelCatalog,
  };
  validateModelCatalog(catalog);
  const payload = JSON.stringify(catalog);
  if (command === "sign" && !MODEL_CATALOG_PUBLIC_KEY) throw new Error("Pin the catalog public key before signing a release.");
  const key = createPrivateKey(readFileSync(0));
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Signing requires an Ed25519 key.");
  const publicKey = command === "fixture"
    ? createPublicKey(key).export({ type: "spki", format: "pem" }).toString()
    : MODEL_CATALOG_PUBLIC_KEY!;
  const signature = sign(null, Buffer.from(CATALOG_DOMAIN + payload), key).toString("base64url");
  const raw = JSON.stringify({ payload, signature }) + "\n";
  verifyModelCatalog(raw, publicKey);
  process.stdout.write(raw);
} else {
  throw new Error("Use sign VERSION EXPIRY_DATE with a private key on stdin, or verify with the signed catalog on stdin.");
}
