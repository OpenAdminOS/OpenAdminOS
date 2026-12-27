import { createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign, X509Certificate } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { atomicRename } from "../atomic-rename.js";
import { DataFolderSealedError, dataFolderSealed } from "../data-folder-seal.js";
import { requireOsSecureStorage } from "../secret-store.js";

export interface MachineIdentity {
  cert: string;
  key: string;
  fingerprint: string;
}

interface IdentityStorage {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
}

export function machineIdentityStorage(path: string): IdentityStorage {
  const ensureWritable = () => { if (dataFolderSealed()) throw new DataFolderSealedError(); };
  return {
    async get() {
      ensureWritable();
      let ciphertext: Buffer;
      try {
        ciphertext = await readFile(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
      const { safeStorage } = await import("electron");
      return requireOsSecureStorage(safeStorage).decryptString(ciphertext);
    },
    async set(_key, value) {
      const { safeStorage } = await import("electron");
      const ciphertext = requireOsSecureStorage(safeStorage).encryptString(value);
      const temp = `${path}.${randomUUID()}.tmp`;
      ensureWritable();
      await mkdir(dirname(path), { recursive: true });
      try {
        ensureWritable();
        await writeFile(temp, ciphertext, { mode: 0o600, flag: "wx" });
        await atomicRename(temp, path, { beforeAttempt: ensureWritable });
      } finally {
        if (!dataFolderSealed()) await rm(temp, { force: true });
      }
    },
  };
}

/** Store the key and certificate together to avoid a partially saved identity. */
export async function loadMachineIdentity(storage: IdentityStorage): Promise<MachineIdentity> {
  const saved = await storage.get("identity");
  if (saved !== undefined) {
    const { cert, key } = JSON.parse(saved) as Pick<MachineIdentity, "cert" | "key">;
    if (!new X509Certificate(cert).checkPrivateKey(createPrivateKey(key))) {
      throw new Error("The machine certificate and key do not match.");
    }
    return { cert, key, fingerprint: certificateFingerprint(cert) };
  }
  const identity = createMachineIdentity();
  await storage.set("identity", JSON.stringify({ cert: identity.cert, key: identity.key }));
  return identity;
}

export function certificateFingerprint(cert: string | Buffer): string {
  return new X509Certificate(cert).fingerprint256.replaceAll(":", "").toLowerCase();
}

/** Minimal self-signed X.509 node identity. Hostnames are authenticated by the pin. */
export function createMachineIdentity(now = Date.now()): MachineIdentity {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  // ecdsa-with-SHA256 and commonName, respectively.
  const signatureAlgorithm = sequence(der(0x06, Buffer.from("2a8648ce3d040302", "hex")));
  const name = sequence(der(0x31, sequence(
    der(0x06, Buffer.from("550403", "hex")),
    der(0x0c, Buffer.from("OpenAdminOS paired machine")),
  )));
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x3f) | 0x40;
  const tbs = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    signatureAlgorithm,
    name,
    sequence(time(now - 86_400_000), time(now + 20 * 365 * 86_400_000)),
    name,
    publicKey.export({ type: "spki", format: "der" }),
  );
  const certificate = sequence(tbs, signatureAlgorithm, der(0x03, Buffer.concat([
    Buffer.from([0]), sign("sha256", tbs, privateKey),
  ])));
  const base64 = certificate.toString("base64").match(/.{1,64}/g)!.join("\n");
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    fingerprint: certificateFingerprint(certificate),
  };
}

function sequence(...parts: Buffer[]): Buffer {
  return der(0x30, Buffer.concat(parts));
}

function der(tag: number, content: Buffer): Buffer {
  const size: number[] = [];
  if (content.length < 128) size.push(content.length);
  else {
    for (let length = content.length; length > 0; length >>= 8) size.unshift(length & 255);
    size.unshift(0x80 | size.length);
  }
  return Buffer.concat([Buffer.from([tag, ...size]), content]);
}

function time(ms: number): Buffer {
  const date = new Date(ms);
  const text = date.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const year = date.getUTCFullYear();
  return year >= 1950 && year < 2050
    ? der(0x17, Buffer.from(`${text.slice(2)}Z`, "ascii"))
    : der(0x18, Buffer.from(`${text}Z`, "ascii"));
}
