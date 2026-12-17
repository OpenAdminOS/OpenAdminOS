import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { DeviceControlOrigin } from "@openadminos/agent-sdk";
import {
  CONFIRMATION_ENABLE_DELAY_MS, type ConfirmationItem, type ConfirmationState,
} from "../../src/shared/device-control-confirmation.js";
import {
  type DeviceControlInteraction, deviceControlIpcDecision, deviceControlIpcId, deviceControlIpcPhrase,
} from "./interaction.js";

type PendingDecision = NonNullable<ReturnType<DeviceControlInteraction["nextDecision"]>>;
type Sender = Pick<IpcMainInvokeEvent, "sender" | "senderFrame">;

export type ConfirmationAudit =
  | { outcome: "refused"; reason: "untrusted-renderer" }
  | { outcome: "accepted" | "declined"; decisionSource: "confirmation-window"; requestId: string; kind: PendingDecision["kind"]; origin: DeviceControlOrigin };

const reopened = "Open the confirmation window from Chat or the gateway drawer and try again.";

function cap(value: string, limit = 256): string {
  const clean = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ");
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1)}…`;
}

function png(value: string): string {
  return /^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(value) ? value : "";
}

export function confirmationPresentation(request: PendingDecision): ConfirmationItem {
  const { item } = request;
  const base = { id: item.id, expiresAt: item.expiresAt, gateway: item.origin.kind === "gateway" };
  const app = ({ image, name }: { image: string; name: string }) => ({ kind: "app" as const, image: cap(image), name: cap(name) });
  const mcp = <T extends { id: "windows" | "macos"; name: string }>(value: T) => ({ id: value.id, name: cap(value.name) });
  const clientName = item.origin.kind === "gateway" ? cap(item.origin.clientName) : undefined;
  switch (request.kind) {
    case "approval": {
      const { item } = request;
      const provider = { name: cap(item.provider.name), kind: item.provider.kind, destination: item.provider.destination && cap(item.provider.destination) };
      const common = { ...base, mcp: mcp(item.mcp), mode: item.mode, provider };
      return { kind: "approval", clientName, fields: item.surface === "desktop"
        ? { ...common, surface: "desktop", target: app(item.target) }
        : { ...common, surface: "portal", portal: { name: cap(item.portal.name) }, organization: { name: cap(item.organization.name) } } };
    }
    case "click": {
      const { item } = request;
      const url = URL.canParse(item.url) ? new URL(item.url) : null;
      const page = url?.host ? `${url.host}${url.pathname}` : item.url.split(/[?#]/, 1)[0];
      return { kind: "click", clientName, fields: { ...base, mcp: mcp(item.session.mcp), portal: { name: cap(item.portal.name) },
        url: cap(page), name: cap(item.name), role: cap(item.role), verb: item.verb } };
    }
    case "action": {
      const { item } = request;
      return { kind: "action", clientName, fields: { ...base, target: app(item.target), mcp: item.mcp && mcp(item.mcp),
        verb: item.verb, role: item.role && cap(item.role), name: item.name && cap(item.name),
        fileName: item.fileName && cap(item.fileName), fileType: item.fileType && cap(item.fileType), key: item.key && cap(item.key),
        text: item.text?.slice(0, 2000), screenshot: item.screenshot && png(item.screenshot), screenshotFocus: item.screenshotFocus,
        noCaptureReason: item.noCaptureReason, requiresTypedPhrase: item.requiresTypedPhrase,
        typedPhrase: item.typedPhrase && item.typedPhrase.length <= 4096 ? item.typedPhrase : undefined } };
    }
    case "capture": {
      const { item } = request;
      return { kind: "capture", clientName, fields: { ...base, target: app(item.target), mcp: item.mcp && mcp(item.mcp),
        screenshot: png(item.screenshot), provider: { kind: item.provider.kind, name: cap(item.provider.name), destination: cap(item.provider.destination) } } };
    }
  }
}

export class DeviceControlConfirmationWindow {
  private window?: BrowserWindow;
  private loaded = false;
  private count = 0;
  private item?: ConfirmationItem;
  private revision = 0;
  private gate = 0;
  private enabledAt = Infinity;

  constructor(
    private readonly interaction: DeviceControlInteraction,
    private readonly url: string,
    private readonly createWindow: () => BrowserWindow,
    private readonly audit: (entry: ConfirmationAudit) => void,
    private readonly now = () => performance.now(),
  ) {}

  get captureWindow(): BrowserWindow | undefined {
    return this.window;
  }

  sync(): void {
    const next = this.interaction.nextDecision();
    const count = this.interaction.pendingDecisionCount;
    const added = count > this.count;
    const changed = count !== this.count || next?.item.id !== this.item?.fields.id;
    this.count = count;
    if (next?.item.id !== this.item?.fields.id) {
      this.item = next && confirmationPresentation(next);
      this.resetGate();
    }
    if (!next) this.close();
    else if (added && !this.window) void this.show().catch(error => console.error("[device-control] Confirmation window failed", error));
    else if (changed) this.publish();
  }

  async show(): Promise<void> {
    if (!this.count) return;
    if (this.window) {
      if (this.loaded) this.window.focus();
      return;
    }
    const window = this.createWindow();
    this.window = window;
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-frame-navigate", event => event.preventDefault());
    window.webContents.on("will-redirect", event => event.preventDefault());
    window.webContents.on("before-input-event", (event, input) => {
      if (input.key === "Enter" || input.code === "NumpadEnter") event.preventDefault();
    });
    window.on("focus", () => { this.resetGate(); this.publish(); });
    window.on("blur", () => { this.resetGate(); this.publish(); });
    window.once("closed", () => {
      this.window = undefined;
      this.loaded = false;
      this.resetGate();
    });
    window.webContents.once("render-process-gone", () => window.destroy());
    try {
      await window.loadURL(this.url);
      if (this.window !== window) return;
      this.loaded = true;
      window.show();
      window.focus();
      this.resetGate();
      this.publish();
    } catch (error) {
      if (this.window !== window) return;
      window.destroy();
      throw new Error(`The confirmation window could not open. ${reopened}`, { cause: error });
    }
  }

  close(): void {
    this.window?.destroy();
  }

  isSender(event: Sender): boolean {
    const contents = this.window?.webContents;
    return !!contents && event.sender === contents && event.senderFrame === contents.mainFrame && event.senderFrame?.url === this.url;
  }

  showNext(event: Sender, args: unknown[]): ConfirmationState {
    if (!this.isSender(event) || args.length !== 0) throw new Error(reopened);
    return this.state();
  }

  refuseDecision(): never {
    this.recordAudit({ outcome: "refused", reason: "untrusted-renderer" });
    throw new Error(`Only the confirmation window can decide device control requests. ${reopened}`);
  }

  decide(event: Sender, args: unknown[]): void {
    if (!this.isSender(event)) this.refuseDecision();
    if (args.length !== 4) throw new Error(`This decision is invalid. ${reopened}`);
    const [rawId, gate, decision, rawPhrase] = args;
    const id = deviceControlIpcId(rawId);
    const current = this.interaction.nextDecision();
    if (!current || current.item.id !== id) {
      throw new Error("This request is no longer first in the queue. Review the current request or ask for it again.");
    }
    if (gate !== this.gate || !this.window?.isFocused() || this.now() < this.enabledAt) {
      throw new Error("Wait for the decision buttons to become available, then try again.");
    }
    if (rawPhrase !== undefined && (current.kind !== "action" || decision !== "confirm")) {
      throw new Error(`This decision does not take a confirmation phrase. ${reopened}`);
    }
    const record = (accepted: boolean) => () => this.recordAudit({
      outcome: accepted ? "accepted" : "declined", decisionSource: "confirmation-window", requestId: id, kind: current.kind, origin: current.item.origin,
    });
    switch (current.kind) {
      case "approval": {
        const accepted = deviceControlIpcDecision(decision, "allow", "deny");
        return this.interaction.approvals.decide(id, accepted, undefined, record(accepted));
      }
      case "click": {
        const accepted = deviceControlIpcDecision(decision, "confirm", "cancel");
        return this.interaction.clicks.decide(id, accepted, undefined, record(accepted));
      }
      case "action": {
        const accepted = deviceControlIpcDecision(decision, "confirm", "cancel");
        return this.interaction.decideAction(id, accepted, deviceControlIpcPhrase(rawPhrase), record(accepted));
      }
      case "capture": {
        const accepted = deviceControlIpcDecision(decision, "send", "skip");
        return this.interaction.captures.decide(id, accepted, undefined, record(accepted));
      }
    }
  }

  private recordAudit(entry: ConfirmationAudit): void {
    try {
      this.audit(entry);
    } catch (error) {
      throw new Error("The decision could not be written to the audit log. Check app data folder permissions and free space, then try again.", { cause: error });
    }
  }

  private resetGate(): void {
    this.gate++;
    this.enabledAt = this.loaded && this.window?.isFocused() ? this.now() + CONFIRMATION_ENABLE_DELAY_MS : Infinity;
  }

  private state(): ConfirmationState {
    return { item: this.item, count: this.count, revision: this.revision, gate: this.gate, focused: this.loaded && !!this.window?.isFocused() };
  }

  private publish(): void {
    this.revision++;
    if (this.loaded) this.window?.webContents.send("openadminos:confirmation-list", this.state());
  }
}
