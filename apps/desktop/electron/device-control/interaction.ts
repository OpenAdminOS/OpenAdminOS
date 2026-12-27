import { randomUUID } from "node:crypto";
import type {
  DeviceControlOrigin, DeviceControlOriginFields, DeviceControlPermission, DeviceControlPermissionNotice, DeviceControlPermissions, ActiveDeviceControlSession, DeviceControlCaptureConsent, DeviceControlApproval, DeviceControlClickConfirmation, DeviceControlActionConfirmation,
} from "@openadminos/agent-sdk";
import { originFields, originKey } from "./origin.js";
import { DeviceControlRefusal } from "./refusal.js";
import { systemClock, type SessionClock } from "./write-gate.js";

export const DEVICE_CONTROL_DECISION_MS = 120_000;

export type DeviceControlDecisionOutcome = "accept" | "reject" | "timeout" | "session-ended";

type DecisionFields<T> = T extends unknown ? Omit<T, "id" | "expiresAt"> : never;

interface Pending<T> {
  item: T;
  sessionId: string;
  finish(outcome: DeviceControlDecisionOutcome): void;
}

class PendingDecisions<T extends { id: string; expiresAt: string }> {
  private readonly pending = new Map<string, Pending<T>>();
  constructor(private readonly clock: SessionClock, private readonly changed: (id: string, pending: boolean) => void, private readonly expired: string) {}

  request(fields: DecisionFields<T>, sessionId: string): Promise<DeviceControlDecisionOutcome> {
    const id = randomUUID();
    const expiresAt = new Date(this.clock.now() + DEVICE_CONTROL_DECISION_MS).toISOString();
    const item = { ...fields, id, expiresAt } as unknown as T;
    return new Promise((resolve) => {
      const finish = (outcome: DeviceControlDecisionOutcome) => {
        if (!this.pending.delete(id)) return;
        cancel();
        resolve(outcome);
        this.changed(id, false);
      };
      const cancel = this.clock.schedule(() => finish("timeout"), DEVICE_CONTROL_DECISION_MS);
      this.pending.set(id, { item, sessionId, finish });
      this.changed(id, true);
    });
  }

  list(): T[] {
    return [...this.pending.values()].map(({ item }) => structuredClone(item));
  }

  get(id: string): T | undefined {
    return this.pending.get(id)?.item;
  }

  decide(id: string, accepted: boolean, validate?: (item: T) => void, beforeDecision?: () => void): void {
    const pending = this.pending.get(id);
    if (!pending) throw new DeviceControlRefusal("decision-expired", this.expired);
    if (Date.parse(pending.item.expiresAt) <= this.clock.now()) {
      pending.finish("timeout");
      throw new DeviceControlRefusal("decision-expired", this.expired);
    }
    if (accepted) validate?.(pending.item);
    beforeDecision?.();
    pending.finish(accepted ? "accept" : "reject");
  }

  cancel(sessionId?: string): void {
    for (const pending of this.pending.values()) {
      if (!sessionId || sessionId === pending.sessionId) pending.finish("session-ended");
    }
  }
}

type PendingKind = "approval" | "click" | "action" | "capture";

export class DeviceControlInteraction {
  readonly approvals: PendingDecisions<DeviceControlApproval>;
  readonly clicks: PendingDecisions<DeviceControlClickConfirmation>;
  readonly actions: PendingDecisions<DeviceControlActionConfirmation>;
  readonly captures: PendingDecisions<DeviceControlCaptureConsent>;
  private readonly decisionOrder = new Map<string, PendingKind>();
  private readonly permissions = new Map<string, { notice: DeviceControlPermissionNotice; required: Set<DeviceControlPermission> }>();
  private active?: ActiveDeviceControlSession;
  private stopActive?: (reason?: "app-quit") => Promise<void>;
  bounds?: Electron.Rectangle;

  constructor(private readonly changed: () => void, clock = systemClock) {
    const track = (kind: PendingKind) => (id: string, pending: boolean) => {
      if (pending) this.decisionOrder.set(id, kind);
      else this.decisionOrder.delete(id);
      changed();
    };
    this.approvals = new PendingDecisions(clock, track("approval"), "This Allow request has expired. Ask Chat to open the app or portal again.");
    this.clicks = new PendingDecisions(clock, track("click"), "This portal request has expired. Ask Chat to open the portal again.");
    this.actions = new PendingDecisions(clock, track("action"), "The confirmation expired. Ask Chat to prepare the action again.");
    this.captures = new PendingDecisions(clock, track("capture"), "The capture request expired. Ask Chat to try again.");
  }

  get pendingDecisionCount(): number {
    return this.decisionOrder.size;
  }

  nextDecision() {
    const next = this.decisionOrder.entries().next().value;
    if (!next) return;
    const [id, kind] = next;
    switch (kind) {
      case "approval": return { kind, item: this.approvals.get(id)! };
      case "click": return { kind, item: this.clicks.get(id)! };
      case "action": return { kind, item: this.actions.get(id)! };
      case "capture": return { kind, item: this.captures.get(id)! };
    }
  }

  noticePermissions(origin: DeviceControlOrigin, permissions: DeviceControlPermissions, required: DeviceControlPermission): void {
    const key = originKey(origin);
    const current = this.permissions.get(key);
    const notice: DeviceControlPermissionNotice = {
      kind: "permissions", id: current?.notice.id ?? randomUUID(), ...originFields(origin), permissions,
    };
    const requiredPermissions = current?.required ?? new Set<DeviceControlPermission>();
    requiredPermissions.add(required);
    this.permissions.set(key, { notice, required: requiredPermissions });
    this.changed();
  }

  permissionNotices(): DeviceControlPermissionNotice[] {
    return [...this.permissions.values()].map(({ notice }) => structuredClone(notice));
  }

  async recheckPermissions(
    id: string,
    read: () => Promise<DeviceControlPermissions>,
    audit: (result: DeviceControlOriginFields & { outcome: "granted" | "denied" | "failed"; permissions?: DeviceControlPermissions }) => void,
  ): Promise<void> {
    const current = [...this.permissions.values()].find(({ notice }) => notice.id === id);
    if (!current) throw new DeviceControlRefusal("notice-missing", "This permission notice has cleared. Ask Chat to try again.");
    const { origin } = current.notice;
    const key = originKey(origin);
    let permissions: DeviceControlPermissions;
    try {
      permissions = await read();
    } catch (error) {
      audit({ ...originFields(origin), outcome: "failed" });
      throw error;
    }
    const granted = [...current.required].every(permission =>
      permissions[permission === "accessibility" ? "accessibility" : "screenRecording"] === "granted");
    audit({ ...originFields(origin), outcome: granted ? "granted" : "denied", permissions });
    if (this.permissions.get(key) === current) {
      if (granted) this.clearPermissionNotice(origin);
      else {
        current.notice = { ...current.notice, permissions };
        this.changed();
      }
    }
    if (!granted) {
      throw new DeviceControlRefusal("permission-denied", "The required permission is still off. Turn it on in System Settings, then check again.");
    }
  }

  clearPermissionNotice(origin: DeviceControlOrigin): void {
    if (this.permissions.delete(originKey(origin))) this.changed();
  }

  sessions(): ActiveDeviceControlSession[] {
    return this.active ? [structuredClone(this.active)] : [];
  }

  setSession(session: ActiveDeviceControlSession, stop: (reason?: "app-quit") => Promise<void>, bounds?: Electron.Rectangle): void {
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
    this.actions.cancel(id);
    this.captures.cancel(id);
    this.changed();
  }

  async stopCurrent(reason?: "app-quit"): Promise<void> {
    await this.stopActive?.(reason);
  }

  async stop(id: string): Promise<void> {
    if (this.active?.id !== id || !this.stopActive) {
      throw new DeviceControlRefusal("session-ended", "The device control session has ended. Ask Chat to start a new session.");
    }
    await this.stopActive();
  }

  async approve(fields: DecisionFields<DeviceControlApproval>): Promise<boolean> {
    const result = await this.approvals.request(fields, fields.sessionId);
    if (result === "timeout") throw new DeviceControlRefusal("allow-timeout", "The Allow request expired after two minutes. Ask Chat to open the portal again.");
    return result === "accept";
  }

  decideAction(id: string, confirm: boolean, phrase?: string, beforeDecision?: () => void): void {
    this.actions.decide(id, confirm, (item) => {
      if (item.requiresTypedPhrase && (!item.typedPhrase || phrase?.trim() !== item.typedPhrase)) {
        throw new DeviceControlRefusal("wrong-phrase", "Type the confirmation phrase exactly as shown, then confirm again.");
      }
    }, beforeDecision);
  }

  async confirm(fields: DecisionFields<DeviceControlClickConfirmation>): Promise<boolean> {
    const result = await this.clicks.request(fields, fields.session.id);
    if (result === "timeout") throw new DeviceControlRefusal("click-timeout", "The click confirmation expired after two minutes. Take a new snapshot before trying again.");
    return result === "accept";
  }
}

export function validateDeviceControlIpc(
  event: Pick<Electron.IpcMainInvokeEvent, "sender" | "senderFrame">,
  mainContents: Electron.WebContents | null | undefined,
  argCount: number,
  arity: number | readonly number[],
): void {
  if (!mainContents || event.sender !== mainContents || event.senderFrame !== mainContents.mainFrame) {
    throw new Error("Open the main window to review device control.");
  }
  if (typeof arity === "number" ? argCount !== arity : !arity.includes(argCount)) {
    throw new Error("This device control request is invalid. Refresh Chat and try again.");
  }
}

export function deviceControlIpcId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)) {
    throw new Error("This device control request is invalid. Refresh Chat and try again.");
  }
  return value;
}

export function deviceControlIpcDecision<T extends string>(value: unknown, accept: T, reject: T): boolean {
  if (value !== accept && value !== reject) throw new Error("Choose one of the actions shown on the device control request.");
  return value === accept;
}

export function deviceControlIpcPhrase(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value.trim())) {
    throw new Error("The confirmation phrase is invalid. Type the phrase shown in the confirmation window.");
  }
  return value;
}
