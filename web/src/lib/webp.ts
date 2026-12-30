export function readWebpDimensions(data: Buffer) {
  if (data.toString("ascii", 0, 4) !== "RIFF" || data.toString("ascii", 8, 12) !== "WEBP") {
    return;
  }

  // The first WebP chunk carries the canvas size. Its payload starts at byte 20.
  switch (data.toString("ascii", 12, 16)) {
    case "VP8X":
      if (data.length < 30) return;
      return {
        width: data.readUIntLE(24, 3) + 1,
        height: data.readUIntLE(27, 3) + 1,
      };
    case "VP8L": {
      if (data.length < 25 || data[20] !== 0x2f) return;
      const packed = data.readUInt32LE(21);
      return {
        width: (packed & 0x3fff) + 1,
        height: ((packed >>> 14) & 0x3fff) + 1,
      };
    }
    case "VP8 ":
      if (data.length < 30 || data.readUIntBE(23, 3) !== 0x9d012a) return;
      return {
        width: data.readUInt16LE(26) & 0x3fff,
        height: data.readUInt16LE(28) & 0x3fff,
      };
  }
}
