export interface HardwareReading<T> {
  value?: T;
  source: string;
}

export interface HardwareProfile {
  appleSilicon?: boolean;
  cpu: HardwareReading<string>;
  ramBytes: HardwareReading<number>;
  freeDiskBytes: HardwareReading<number>;
  gpu: {
    kind: "unified" | "discrete" | "unknown";
    name?: string;
    cores?: HardwareReading<number>;
    memoryBytes: HardwareReading<number>;
    bandwidthGBps: HardwareReading<number>;
  };
  ramBandwidthGBps: HardwareReading<number>;
}
