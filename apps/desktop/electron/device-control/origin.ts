import type { DeviceControlOrigin, DeviceControlOriginFields } from "@openadminos/agent-sdk";
import type { AuditLogEventSeed } from "../audit-log.js";
import { DeviceControlRefusal } from "./refusal.js";

export function originFields(origin: DeviceControlOrigin): DeviceControlOriginFields {
  return origin.kind === "chat" ? { origin, conversationId: origin.conversationId } : { origin };
}

export function originKey(origin: DeviceControlOrigin): string {
  return origin.kind === "chat" ? `chat:${origin.conversationId}` : `gateway:${origin.clientId}`;
}

export function gatewayAudit(event: AuditLogEventSeed, origin: DeviceControlOrigin, tenantId?: string): AuditLogEventSeed {
  if (origin.kind === "chat") return event;
  return {
    ...event, source: "gateway", initiator: "gateway", tenantId: event.tenantId ?? tenantId,
    details: { ...event.details, clientId: origin.clientId, clientName: origin.clientName },
  };
}

export function gatewayRefusal(error: unknown): DeviceControlRefusal {
  if (!(error instanceof DeviceControlRefusal)) {
    return new DeviceControlRefusal("device-control-failed", "The device control request could not finish. Check OpenAdminOS before trying again.");
  }
  if (error.code === "allow-denied") {
    return new DeviceControlRefusal(error.code, "The admin did not allow this in OpenAdminOS.");
  }
  const message = error.message.replace(/Ask Chat[^.]*\./gi, "Ask the client to try again.")
    .replace(/listed in Chat/g, "listed by the gateway")
    .replace(/the notice in Chat/g, "Requests from paired clients")
    .replace(/asking Chat/g, "asking the client");
  return new DeviceControlRefusal(error.code, message);
}

export function otherDeviceControlSession(): DeviceControlRefusal {
  return new DeviceControlRefusal("other-session", "Another session is using device control. Ask the admin to stop it in OpenAdminOS, then try again.");
}
