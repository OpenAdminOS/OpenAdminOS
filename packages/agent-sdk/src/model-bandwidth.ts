import type { HardwareReading } from "./hardware-profile.js";
import { MODEL_GIB } from "./model-catalog.js";

const macbookM5 = "https://www.apple.com/macbook-pro/specs/";
const support = (id: string) => `https://support.apple.com/en-us/${id}`;
type AppleSpec = [number | Readonly<Record<number, number>>, string];
const apple: Record<string, AppleSpec> = {
  // M-series memory bandwidth in GB/s, from Apple technical specifications
  // (base M1 from the documented LPDDR4X-4266 128-bit memory interface).
  // https://support.apple.com/en-us/111900
  // https://support.apple.com/en-us/111838
  // https://support.apple.com/en-us/117737
  // https://support.apple.com/en-us/121553
  // https://support.apple.com/en-us/122211
  // https://www.apple.com/macbook-pro/specs/
  // https://www.apple.com/macbook-air/specs/
  "Apple M1": [68.25, "https://en.wikipedia.org/wiki/Apple_M1#Memory"],
  "Apple M1 Pro": [200, support("111902")],
  "Apple M1 Max": [400, support("111900")],
  "Apple M1 Ultra": [800, support("111900")],
  "Apple M2": [100, support("111346")],
  "Apple M2 Pro": [200, support("111838")],
  "Apple M2 Max": [400, support("111838")],
  "Apple M2 Ultra": [800, "https://www.apple.com/newsroom/2023/06/apple-introduces-m2-ultra/"],
  "Apple M3": [100, support("117735")],
  "Apple M3 Pro": [150, support("117737")],
  "Apple M3 Max": [{ 30: 300, 40: 400 }, support("117737")],
  "Apple M3 Ultra": [819, support("122211")],
  "Apple M4": [120, support("121552")],
  "Apple M4 Pro": [273, support("121553")],
  "Apple M4 Max": [{ 32: 410, 40: 546 }, support("121553")],
  "Apple M5 Pro": [307, macbookM5],
  "Apple M5 Max": [{ 32: 460, 40: 614 }, macbookM5],
};

export function appleMemoryBandwidth(name: string | undefined, cores: number | undefined, ramBytes: number | undefined, product?: string): HardwareReading<number> {
  const appleName = name?.trim().replace(/\s+/g, " ") ?? "";
  if (appleName === "Apple M5") {
    const ramGB = (ramBytes ?? 0) / MODEL_GIB;
    const macbookAir = "https://www.apple.com/macbook-air/specs/";
    if (product === "MacBook Air") return { value: 153, source: `Apple MacBook Air M5 specifications (${macbookAir})` };
    if (product === "MacBook Pro" && (ramGB === 16 || ramGB === 24 || ramGB === 32)) {
      return { value: ramGB === 16 ? 153 : 170, source: `Apple MacBook Pro M5 specifications (${ramGB} GB configuration, ${macbookM5})` };
    }
    if (ramGB === 16 || ramGB === 24 || ramGB === 32) {
      return { value: 153, source: `Conservative M5 bandwidth from Apple MacBook specifications (device variant unknown, ${macbookAir}, ${macbookM5})` };
    }
    return { source: "The base M5 bandwidth depends on the device and memory configuration." };
  }
  const spec = apple[appleName];
  if (!spec) return { source: "No bandwidth specification in the catalog for this Apple chip." };
  const [bandwidth, url] = spec;
  const value = typeof bandwidth === "number" ? bandwidth : bandwidth[cores ?? 0];
  return value === undefined
    ? { source: "The GPU core count is required to distinguish the bandwidth of this Apple chip." }
    : { value, source: `Apple chip specifications (${appleName}, ${url})` };
}

// Desktop GeForce memory specifications. Each series table links its source specs.
// https://en.wikipedia.org/wiki/GeForce_20_series
// https://en.wikipedia.org/wiki/GeForce_30_series
// https://en.wikipedia.org/wiki/GeForce_40_series
// https://en.wikipedia.org/wiki/GeForce_50_series
const geforce: Readonly<Record<string, number>> = {
  "2060 6": 336, "2060 12": 336, "2060 SUPER": 448, "2070": 448, "2070 SUPER": 448,
  "2080": 448, "2080 SUPER": 496, "2080 TI": 616,
  "3060 8": 240, "3060 12": 360, "3070": 448, "3070 TI": 608,
  "3080 10": 760, "3080 12": 912, "3080 TI": 912, "3090": 936, "3090 TI": 1008,
  "4060": 272, "4060 TI": 288, "4070 SUPER": 504, "4070 TI": 504, "4070 TI SUPER": 672,
  "4080": 716.8, "4080 SUPER": 736, "4090": 1008,
  "5050": 320, "5060": 448, "5060 TI": 448, "5070": 672, "5070 TI": 896, "5080": 960, "5090": 1792,
};

export function nvidiaMemoryBandwidth(name: string, vramBytes: number): HardwareReading<number> {
  const sku = /^NVIDIA GeForce RTX (\d{4}(?: Ti)?(?: SUPER)?)$/i.exec(name.trim())?.[1]?.toUpperCase();
  const value = sku && (geforce[`${sku} ${Math.round(vramBytes / MODEL_GIB)}`] ?? geforce[sku]);
  return value ? { value, source: `GeForce RTX ${sku} desktop memory specifications` }
    : { source: "No verified bandwidth specification for this NVIDIA GPU configuration." };
}
