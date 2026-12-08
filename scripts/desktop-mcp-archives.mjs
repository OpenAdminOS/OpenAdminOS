import { crc32, deflateRawSync, gzipSync } from "node:zlib";

// Compress ZIP entries deterministically with fixed DOS timestamps (1980-01-01)
// and Unix permissions. The same bytes can be assembled on any runner.
export function zip(entries) {
  const files = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;

  for (const { name, bytes, mode = 0o644 } of entries) {
    const path = Buffer.from(name);
    const deflated = deflateRawSync(bytes, { level: 9 });
    const useDeflate = deflated.length < bytes.length;
    const payload = useDeflate ? deflated : bytes;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(path.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // Unix, ZIP 2.0
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE((0o100000 | mode) * 0x10000, 38);
    central.writeUInt32LE(offset, 42);

    files.push(local, path, payload);
    directory.push(central, path);
    offset += local.length + path.length + payload.length;
    directorySize += central.length + path.length;
  }

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
}

export function tarGz(entries) {
  const blocks = [];
  for (const { name, bytes, mode = 0o644 } of entries) {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, "ascii");
    const octal = (value, offset, width) => {
      header.write(value.toString(8).padStart(width - 1, "0"), offset, width - 1, "ascii");
    };
    octal(mode, 100, 8);
    octal(0, 108, 8); // uid
    octal(0, 116, 8); // gid
    octal(bytes.length, 124, 12);
    octal(0, 136, 12); // mtime
    header.fill(0x20, 148, 156);
    header.write("0", 156, "ascii"); // regular file
    header.write("ustar\0" + "00", 257, "ascii");
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
    blocks.push(header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  const gzip = gzipSync(Buffer.concat(blocks));
  gzip[9] = 255; // OS-independent gzip header
  return gzip;
}
