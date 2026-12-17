import { open, stat } from "node:fs/promises";
import { basename, extname, isAbsolute } from "node:path";

import type { MachinePoolModel } from "@openadminos/agent-sdk";

const FILE_ERROR = "The selected file is not a readable GGUF model. Pick a GGUF file on this machine and try again.";
const PREVIEW_HEADER_BYTES = 1024 ** 2;
const VALUE_BYTES = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
const STRING = 8;
const ARRAY = 9;
const UINT32 = 4;

/** Read the layer count from little-endian v2/v3 GGUF metadata when it fits in the preview window. */
export function ggufLayerCount(header: Buffer): number | null {
  let offset = 24;
  const u32 = () => {
    const value = header.readUInt32LE(offset);
    offset += 4;
    return value;
  };
  const u64 = () => {
    const value = header.readBigUInt64LE(offset);
    offset += 8;
    if (value > BigInt(header.length)) throw new RangeError();
    return Number(value);
  };
  const string = (decode: boolean) => {
    const length = u64();
    const start = offset;
    offset += length;
    if (offset > header.length) throw new RangeError();
    return decode ? header.toString("utf8", start, offset) : "";
  };
  try {
    const version = header.readUInt32LE(4);
    if (version !== 2 && version !== 3) return null;
    const entries = header.readBigUInt64LE(16);
    let architecture: string | undefined;
    const counts = new Map<string, number>();
    for (let index = 0; index < entries && offset < header.length; index += 1) {
      const key = string(true);
      const type = u32();
      if (key === "general.architecture" && type === STRING) {
        architecture = string(true);
      } else if (key.endsWith(".block_count") && type === UINT32) {
        counts.set(key, u32());
      } else if (type === STRING) {
        string(false);
      } else {
        const elementType = type === ARRAY ? u32() : type;
        const count = type === ARRAY ? u64() : 1;
        const size = VALUE_BYTES[elementType];
        if (size) offset += size * count;
        else if (elementType === STRING) {
          for (let item = 0; item < count; item += 1) string(false);
        } else return null;
      }
      const layers = architecture && counts.get(architecture + ".block_count");
      if (layers) return layers;
    }
  } catch {
    // The preview may end before the metadata does. The loader reads the file itself.
  }
  return null;
}

export async function inspectMachineGguf(path: string, preview = false): Promise<MachinePoolModel> {
  if (!isAbsolute(path) || extname(path).toLowerCase() !== ".gguf") throw new Error(FILE_ERROR);
  if (/-\d{5}-of-\d{5}\.gguf$/i.test(path)) {
    throw new Error("The Preview pool needs a single GGUF file. Merge the model shards or choose a single-file model, then try again.");
  }
  try {
    if (!(await stat(path)).isFile()) throw new Error(FILE_ERROR);
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      const header = Buffer.alloc(Math.min(size, preview ? PREVIEW_HEADER_BYTES : 4));
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      if (size < 24 || bytesRead < 4 || header.toString("utf8", 0, 4) !== "GGUF") throw new Error(FILE_ERROR);
      return {
        path, name: basename(path), sizeBytes: size,
        layers: preview ? ggufLayerCount(header.subarray(0, bytesRead)) : null,
      };
    } finally {
      await file.close();
    }
  } catch {
    throw new Error(FILE_ERROR);
  }
}
