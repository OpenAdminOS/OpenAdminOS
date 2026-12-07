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

interface DeviceControlSessionBase {
  mcp: DeviceControlMcp;
  mode: "read" | "write";
  conversationId: string;
}

export type DeviceControlSessionContext = DeviceControlSessionBase & (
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

export interface DeviceControlClickConfirmation {
  id: string;
  session: Extract<ActiveDeviceControlSession, { surface: "portal" }>;
  portal: DeviceControlPortal;
  url: string;
  role: string;
  name: string;
  verb: "portal_navigate" | "portal_click" | "portal_submit";
  expiresAt: string;
}

export interface DeviceControlActionConfirmation {
  id: string;
  sessionId: string;
  conversationId: string;
  surface: "desktop";
  mcp?: DeviceControlMcp;
  target: DeviceControlApp;
  verb: "desktop_invoke" | "desktop_type" | "desktop_key" | "desktop_launch";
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

export interface DeviceControlCaptureConsent {
  id: string;
  sessionId: string;
  conversationId: string;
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

export interface DeviceControlPermissionNotice {
  kind: "permissions";
  id: string;
  conversationId: string;
  permissions: DeviceControlPermissions;
}
