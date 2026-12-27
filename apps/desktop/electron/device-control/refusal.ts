export class DeviceControlRefusal extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "DeviceControlRefusal";
  }
}
