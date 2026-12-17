import type { ProviderSummary } from "@openadminos/agent-sdk";
import { pairedInferenceCopy } from "./trust";
import type { SplashtopChangeKind } from "../shared/openAdminOS";

/** Copy for the Splashtop service on Connections, the connect step and Plan a change. */
export const SPLASHTOP_COPY = {
  name: "Splashtop",
  rowSummaryOff: "Splashtop Enterprise computers, users, sessions and logs, with an API token.",
  connect: "Connect Splashtop",
  connectTitle: "Connect Splashtop",
  connectSubtitle: (organization: string) => `Splashtop Open API for ${organization}`,
  rotateTitle: "Rotate the Splashtop token",
  rotateSubtitle: (host: string) => `The new token is checked at ${host} before it replaces the old one`,
  needsHeading: "What it needs",
  needs: [
    "Splashtop Enterprise. The Open API is not available on other plans.",
    "A Web API token created by a Team Owner or Super Admin in my.splashtop.com > Account Settings > Web API Tokens.",
    "The region of your Splashtop account. A token works only on its own region's host.",
  ],
  regionLabel: "Region",
  tokenLabel: "API token",
  tokenPlaceholder: "Paste the token",
  goesHeading: "Where it goes",
  goes: (host: string, organization: string, provider?: ProviderSummary) => [
    `The token is kept in this device's secure storage for ${organization} only, and sent only to ${host} over HTTPS. No other host and no MCP server sees it.`,
    provider?.id === "machines"
      ? `Model requests can include Splashtop data that Chat reads. ${pairedInferenceCopy(provider)}`
      : "Splashtop data that Chat reads stays on this device and goes to the model like other organization data. With a hosted model it leaves the device to that provider.",
    "Changes such as reboot or delete are never made from Chat. Plan a change prepares them, and each one waits in Runs for your typed confirmation.",
  ],
  checking: (host: string) => `Checking the token at ${host}`,
  connectAction: "Check and connect",
  rotateAction: "Check and replace",
  cancel: "Cancel",
  connected: "Connected",
  connectedFacts: (host: string, teamId: number, account: string | undefined) =>
    [host, `team ${teamId}`, ...(account ? [account] : [])].join(", "),
  lastChecked: (when: string) => `Last checked ${when}`,
  partOff: "Not reached by this token",
  manage: "Manage",
  manageLabel: "Manage Splashtop",
  test: "Test",
  testing: "Testing",
  testOk: (host: string) => `Splashtop answered at ${host}. The token works.`,
  rotate: "Rotate token",
  planChange: "Plan a change",
  disconnect: "Disconnect",
  disconnectTitle: "Disconnect Splashtop",
  disconnectBody: (organization: string) =>
    `This deletes the Splashtop API token of ${organization} from this device and stops Chat from reading Splashtop. Nothing is sent to Splashtop. The token stays valid in my.splashtop.com until you delete it there.`,
  disconnectAction: "Disconnect Splashtop",
  failed: (detail: string) => `Splashtop was not changed.${detail ? ` ${detail}` : ""}`,
  notInBuild: "This build of OpenAdminOS cannot connect Splashtop. Update the app, then try again.",
  needsMicrosoft365: "Connect Microsoft 365 first. An organization is created by its Microsoft 365 connection; Splashtop then connects to it.",
  /** In the Disconnect organization list of what is deleted. */
  organizationDisconnectItem: "The Splashtop API token of this organization (it stays valid in my.splashtop.com until you delete it there)",

  planTitle: "Plan a Splashtop change",
  planSubtitle: (team: string) => `For ${team}. Nothing changes until you confirm the plan in Runs.`,
  planKindLabel: "Change",
  planKinds: {
    "reboot-computers": "Reboot computers",
    "rename-computers": "Rename computers",
    "delete-computers": "Delete computers from the team",
    "disable-users": "Disable users",
    "end-sessions": "End active sessions",
  } satisfies Record<SplashtopChangeKind, string>,
  rebootOptionLabel: "Reboot",
  rebootNormal: "Restart the computer",
  rebootStreamer: "Restart only the Splashtop Streamer",
  loadingTargets: "Reading from Splashtop",
  noTargets: "Splashtop lists nothing this change can target.",
  targetsLimit: (limit: number) => `Choose up to ${limit}. Each one is read again when the plan is built.`,
  filterLabel: "Filter",
  newName: (name: string) => `New name for ${name}`,
  selected: (count: number) => `${count} selected`,
  prepare: "Prepare plan",
  preparing: "Building the plan",
  prepared: "The plan is in Runs and waits for your typed confirmation.",
} as const;
