export interface DeviceControlPortal {
  id: string;
  name: string;
}

export interface DeviceControlApp {
  kind: "app";
  name: string;
  image: string;
}

export interface DeviceControlMcp {
  id: "windows" | "macos";
  name: string;
}

export type DeviceControlOrigin =
  | { kind: "chat"; conversationId: string }
  | { kind: "gateway"; clientId: string; clientName: string };

export type DeviceControlOriginFields =
  | { origin: Extract<DeviceControlOrigin, { kind: "chat" }>; conversationId: string }
  | { origin: Extract<DeviceControlOrigin, { kind: "gateway" }>; conversationId?: never };

interface DeviceControlSessionBase {
  mcp: DeviceControlMcp;
  mode: "read" | "write";
}

export type DeviceControlSessionContext = DeviceControlSessionBase & DeviceControlOriginFields & (
  | {
      surface: "portal";
      target: DeviceControlPortal & { kind: "portal" };
      portal: DeviceControlPortal;
      organization: { id: string; name: string };
    }
  | {
      surface: "desktop";
      target: DeviceControlApp | null;
      portal?: never;
      organization: null;
    }
);

export type DeviceControlApproval = (
  Extract<DeviceControlSessionContext, { surface: "portal" }>
  | (Extract<DeviceControlSessionContext, { surface: "desktop" }> & { target: DeviceControlApp })
) & {
  id: string;
  sessionId: string;
  provider: { name: string; kind: "local" | "hosted"; destination?: string };
  expiresAt: string;
};

export type ActiveDeviceControlSession = DeviceControlSessionContext & {
  id: string;
  startedAt: string;
};

export type DeviceControlClickConfirmation = DeviceControlOriginFields & {
  id: string;
  session: Extract<ActiveDeviceControlSession, { surface: "portal" }>;
  portal: DeviceControlPortal;
  url: string;
  role: string;
  name: string;
  verb: "portal_open" | "portal_navigate" | "portal_click" | "portal_submit" | "portal_fill" | "portal_choose" | "portal_scroll" | "portal_highlight";
  expiresAt: string;
}

export type DeviceControlActionConfirmation = DeviceControlOriginFields & {
  id: string;
  sessionId: string;
  surface: "desktop";
  mcp?: DeviceControlMcp;
  target: DeviceControlApp;
  verb: "desktop_invoke" | "desktop_type" | "desktop_key" | "desktop_launch" | "desktop_focus" | "desktop_scroll";
  role?: string;
  name?: string;
  fileName?: string;
  fileType?: string;
  text?: string;
  key?: string;
  screenshot?: string;
  noCaptureReason?: "screen-recording-denied";
  screenshotFocus?: { x: number; y: number };
  requiresTypedPhrase: boolean;
  typedPhrase?: string;
  expiresAt: string;
}

export type DeviceControlApprovalDecision = "allow" | "deny";
export type DeviceControlClickDecision = "confirm" | "cancel";

export type DeviceControlCaptureConsent = DeviceControlOriginFields & {
  id: string;
  sessionId: string;
  surface: "desktop";
  mcp?: DeviceControlMcp;
  target: DeviceControlApp;
  screenshot: string;
  provider: { name: string; kind: "hosted"; destination: string };
  expiresAt: string;
}

export type DeviceControlCaptureDecision = "send" | "skip";


export type DeviceControlPermission = "accessibility" | "screen-recording";

export interface DeviceControlPermissions {
  accessibility: "granted" | "denied";
  screenRecording: "granted" | "denied" | "unknown";
}

export type DeviceControlPermissionNotice = DeviceControlOriginFields & {
  kind: "permissions";
  id: string;
  permissions: DeviceControlPermissions;
}
