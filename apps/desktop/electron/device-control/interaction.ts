import { randomUUID } from "node:crypto";
import type {
  ActiveDeviceControlSession, DeviceControlApproval, DeviceControlClickConfirmation,
} from "@openadminos/agent-sdk";
import { DeviceControlRefusal } from "./refusal.js";
import { systemClock, type SessionClock } from "./write-gate.js";

export const DEVICE_CONTROL_DECISION_MS = 120_000;

type Outcome = "accept" | "reject" | "timeout" | "session-ended";

interface Pending<T> {
  item: T;
  sessionId: string;
  finish(outcome: Outcome): void;
}

class PendingDecisions<T extends { id: string; expiresAt: string }> {
  private readonly pending = new Map<string, Pending<T>>();
  constructor(private readonly clock: SessionClock, private readonly changed: () => void) {}

  request(fields: Omit<T, "id" | "expiresAt">, sessionId: string): Promise<Outcome> {
    const id = randomUUID();
    const expiresAt = new Date(this.clock.now() + DEVICE_CONTROL_DECISION_MS).toISOString();
    const item = { ...fields, id, expiresAt } as T;
    return new Promise((resolve) => {
      const finish = (outcome: Outcome) => {
        if (!this.pending.delete(id)) return;
        cancel();
        resolve(outcome);
        this.changed();
      };
      const cancel = this.clock.schedule(() => finish("timeout"), DEVICE_CONTROL_DECISION_MS);
      this.pending.set(id, { item, sessionId, finish });
      this.changed();
    });
  }

  list(): T[] {
    return [...this.pending.values()].map(({ item }) => structuredClone(item));
  }

  decide(id: string, accepted: boolean): void {
    const pending = this.pending.get(id);
    if (!pending) throw new DeviceControlRefusal("decision-expired", "This portal request has expired. Ask Chat to open the portal again.");
    if (Date.parse(pending.item.expiresAt) <= this.clock.now()) {
      pending.finish("timeout");
      throw new DeviceControlRefusal("decision-expired", "This portal request has expired. Ask Chat to open the portal again.");
    }
    pending.finish(accepted ? "accept" : "reject");
  }

  cancel(sessionId?: string): void {
    for (const pending of this.pending.values()) {
      if (!sessionId || sessionId === pending.sessionId) pending.finish("session-ended");
    }
  }
}

export class DeviceControlInteraction {
  readonly approvals: PendingDecisions<DeviceControlApproval>;
  readonly clicks: PendingDecisions<DeviceControlClickConfirmation>;
  private active?: ActiveDeviceControlSession;
  private stopActive?: () => Promise<void>;
  bounds?: Electron.Rectangle;

  constructor(private readonly changed: () => void, clock = systemClock) {
    this.approvals = new PendingDecisions(clock, changed);
    this.clicks = new PendingDecisions(clock, changed);
  }

  sessions(): ActiveDeviceControlSession[] {
    return this.active ? [structuredClone(this.active)] : [];
  }

  setSession(session: ActiveDeviceControlSession, stop: () => Promise<void>, bounds?: Electron.Rectangle): void {
    this.active = session;
    this.stopActive = stop;
    this.bounds = bounds;
    this.changed();
  }

  clearSession(id: string): void {
    if (this.active?.id === id) {
      this.active = undefined;
      this.stopActive = undefined;
      this.bounds = undefined;
    }
    this.approvals.cancel(id);
    this.clicks.cancel(id);
    this.changed();
  }

  async stopCurrent(): Promise<void> {
    if (this.active) await this.stop(this.active.id);
  }

  async stop(id: string): Promise<void> {
    if (this.active?.id !== id || !this.stopActive) {
      throw new DeviceControlRefusal("session-ended", "The portal session has ended. Ask Chat to open the portal again.");
    }
    await this.stopActive();
  }

  async approve(fields: Omit<DeviceControlApproval, "id" | "expiresAt">): Promise<boolean> {
    const result = await this.approvals.request(fields, fields.sessionId);
    if (result === "timeout") throw new DeviceControlRefusal("allow-timeout", "The Allow request expired after two minutes. Ask Chat to open the portal again.");
    return result === "accept";
  }

  async confirm(fields: Omit<DeviceControlClickConfirmation, "id" | "expiresAt">): Promise<boolean> {
    const result = await this.clicks.request(fields, fields.session.id);
    if (result === "timeout") throw new DeviceControlRefusal("click-timeout", "The click confirmation expired after two minutes. Take a new snapshot before trying again.");
    return result === "accept";
  }
}

export function deviceControlIpcId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)) {
    throw new Error("This portal request is invalid. Refresh Chat and try again.");
  }
  return value;
}

export function deviceControlIpcDecision<T extends string>(value: unknown, accept: T, reject: T): boolean {
  if (value !== accept && value !== reject) throw new Error("Choose one of the actions shown on the portal request.");
  return value === accept;
}
