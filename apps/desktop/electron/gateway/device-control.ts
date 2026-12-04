import { randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import { desktopTools } from "../device-control/desktop/tools.js";
import { PORTAL_TOOLS } from "../device-control/tools.js";
import { DEVICE_CONTROL_DECISION_MS } from "../device-control/interaction.js";
import { gatewayRefusal } from "../device-control/origin.js";
import type { GatewayClientIdentity } from "./server.js";

export interface GatewayDeviceTool {
  name: string;
  description: string;
  schema: z.ZodType;
  call(input: unknown, signal: AbortSignal): Promise<CallToolResult>;
}

export function deviceControlToolName(name: unknown): name is string {
  return typeof name === "string" &&
    (Object.hasOwn(PORTAL_TOOLS, name) || Object.hasOwn(desktopTools, name) || name === "device_control_status");
}

function textResult(status: string, note: string, requestId?: string, code?: string): CallToolResult {
  const structuredContent = { status, ...(requestId ? { requestId } : {}), ...(code ? { code } : {}) };
  return { structuredContent, content: [{ type: "text", text: JSON.stringify({ ...structuredContent, note }) }] };
}

interface PendingCall {
  clientId: string;
  controller: AbortController;
  deadline: number;
  result: Promise<CallToolResult>;
  finish(result: CallToolResult): void;
  expiry: ReturnType<typeof setTimeout>;
}

export const DEVICE_CONTROL_RATE_COPY = "This paired client reached 60 device control calls in one minute. Wait a minute, then try again.";

// TODO(ugur): confirm 50 second long-poll plus device_control_status
const LONG_POLL_MS = 50_000;
const EXPIRED = "This device control request expired. Ask the client to try again.";
const CANCELLED = "The device control request was cancelled. Ask the admin before trying again.";

export class GatewayDeviceRequests {
  private readonly pending = new Map<string, PendingCall>();
  private readonly calls = new Map<string, number[]>();

  constructor(private readonly refused: (client: GatewayClientIdentity, tool: string, reason: string) => void) {}

  admit(client: GatewayClientIdentity, tool: string, now = Date.now()): boolean {
    for (const [id, timestamps] of this.calls) {
      if ((timestamps.at(-1) ?? 0) <= now - 60_000) this.calls.delete(id);
    }
    const calls = (this.calls.get(client.id) ?? []).filter(time => time > now - 60_000);
    if (calls.length >= 60) {
      this.refused(client, tool, "rate-limit");
      return false;
    }
    calls.push(now);
    this.calls.set(client.id, calls);
    return true;
  }

  async start(client: GatewayClientIdentity, tool: GatewayDeviceTool, input: unknown): Promise<CallToolResult> {
    const id = randomUUID();
    const controller = new AbortController();
    const deadline = Date.now() + DEVICE_CONTROL_DECISION_MS;
    let complete!: PendingCall["finish"];
    const result = new Promise<CallToolResult>(resolve => { complete = resolve; });
    let finished = false;
    const finish: PendingCall["finish"] = value => {
      if (finished) return;
      finished = true;
      complete(value);
    };
    const expiry = setTimeout(() => {
      this.pending.delete(id);
      if (!finished) {
        finish(textResult("expired", EXPIRED));
        controller.abort();
        try {
          this.refused(client, tool.name, "request-expired");
        } catch {
          // Expiry still stops the core if the audit store cannot write.
        }
      }
    }, DEVICE_CONTROL_DECISION_MS);
    expiry.unref?.();
    this.pending.set(id, { clientId: client.id, controller, deadline, result, finish, expiry });
    void Promise.resolve().then(() => tool.call(input, controller.signal)).then(finish, error => {
      const refusal = gatewayRefusal(error);
      this.refused(client, tool.name, refusal.code);
      if (["allow-timeout", "click-timeout", "confirmation-expired", "capture-timeout"].includes(refusal.code)) finish(textResult("expired", refusal.message));
      else if (["allow-denied", "click-confirmation", "confirmation-cancelled", "capture-skipped", "session-ended"].includes(refusal.code)) {
        finish(textResult("cancelled", refusal.message));
      } else {
        finish({ ...textResult("refused", refusal.message, undefined, refusal.code), isError: true });
      }
    }).catch(() => {
      finish({ ...textResult("refused", "The device control decision could not be saved. Check the audit log in OpenAdminOS before trying again."), isError: true });
    });
    return this.wait(id, result);
  }

  hasRequest(client: GatewayClientIdentity): boolean {
    return [...this.pending.values()].some(pending => pending.clientId === client.id);
  }

  status(client: GatewayClientIdentity, id: string): Promise<CallToolResult> {
    const pending = this.pending.get(id);
    if (pending?.clientId !== client.id) {
      this.refused(client, "device_control_status", "request-unavailable");
      return Promise.resolve(textResult("expired", EXPIRED));
    }
    return this.wait(id, pending.result, pending.deadline);
  }

  cancel(clientId?: string): void {
    for (const [id, pending] of this.pending) {
      if (clientId && pending.clientId !== clientId) continue;
      pending.finish(textResult("cancelled", CANCELLED));
      pending.controller.abort();
      clearTimeout(pending.expiry);
      this.pending.delete(id);
    }
  }

  private async wait(id: string, result: Promise<CallToolResult>, deadline = Date.now() + DEVICE_CONTROL_DECISION_MS) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiting = new Promise<CallToolResult>(resolve => {
      timer = setTimeout(() => resolve(Date.now() >= deadline
        ? textResult("expired", EXPIRED)
        : textResult("waiting", "Waiting for the admin in OpenAdminOS. Call device_control_status with this requestId.", id)),
      Math.min(LONG_POLL_MS, Math.max(0, deadline - Date.now())));
      timer.unref?.();
    });
    try {
      return await Promise.race([result, waiting]);
    } finally {
      clearTimeout(timer);
    }
  }
}
