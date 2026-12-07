export interface DeviceControlPortal {
  id: string;
  name: string;
}

export interface DeviceControlSessionContext {
  mcp: { id: "windows" | "macos"; name: string };
  portal: DeviceControlPortal;
  mode: "read" | "write";
  organization: { id: string; name: string };
  conversationId: string;
}

export interface DeviceControlApproval extends DeviceControlSessionContext {
  id: string;
  sessionId: string;
  provider: { name: string; kind: "local" | "hosted"; destination?: string };
  expiresAt: string;
}

export interface ActiveDeviceControlSession extends DeviceControlSessionContext {
  id: string;
  startedAt: string;
}

export interface DeviceControlClickConfirmation {
  id: string;
  session: ActiveDeviceControlSession;
  portal: DeviceControlPortal;
  url: string;
  role: string;
  name: string;
  verb: "portal_navigate" | "portal_click" | "portal_submit";
  expiresAt: string;
}

export type DeviceControlApprovalDecision = "allow" | "deny";
export type DeviceControlClickDecision = "confirm" | "cancel";
