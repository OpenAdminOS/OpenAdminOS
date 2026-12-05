import type {
  DeviceControlActionConfirmation, DeviceControlApproval, DeviceControlCaptureConsent, DeviceControlClickConfirmation,
} from "@openadminos/agent-sdk";

type Presentation<T, Keys extends keyof T> = Pick<T, Keys | Extract<"id" | "expiresAt", keyof T>> & {
  gateway: boolean;
};

type ApprovalBase = Presentation<DeviceControlApproval, "mcp" | "mode" | "provider">;
export type ApprovalReviewFields = ApprovalBase & (
  | { surface: "desktop"; target: DeviceControlActionConfirmation["target"] }
  | { surface: "portal"; portal: { name: string }; organization: { name: string } }
);
export type ClickReviewFields = Presentation<DeviceControlClickConfirmation, "url" | "name" | "role" | "verb"> & {
  portal: { name: string };
  mcp: DeviceControlClickConfirmation["session"]["mcp"];
};
export type ActionReviewFields = Presentation<DeviceControlActionConfirmation,
  "target" | "mcp" | "verb" | "role" | "name" | "fileName" | "fileType" | "text" | "key" |
  "screenshot" | "screenshotFocus" | "noCaptureReason" | "requiresTypedPhrase" | "typedPhrase">;
export type CaptureReviewFields = Presentation<DeviceControlCaptureConsent, "target" | "mcp" | "screenshot" | "provider">;

export type ConfirmationItem = { clientName?: string } & (
  | { kind: "approval"; fields: ApprovalReviewFields }
  | { kind: "click"; fields: ClickReviewFields }
  | { kind: "action"; fields: ActionReviewFields }
  | { kind: "capture"; fields: CaptureReviewFields }
);

export interface ConfirmationState {
  item: ConfirmationItem | undefined;
  count: number;
  revision: number;
  gate: number;
  focused: boolean;
}

// TODO(ugur): confirm the 600 ms enable delay
export const CONFIRMATION_ENABLE_DELAY_MS = 600;

export interface ConfirmationBridge {
  list(listener: (state: ConfirmationState) => void): () => void;
  decide(id: string, gate: number, decision: "allow" | "deny" | "confirm" | "cancel" | "send" | "skip", phrase?: string): Promise<void>;
  showNext(): Promise<ConfirmationState>;
}
