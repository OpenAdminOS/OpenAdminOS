import { randomUUID } from "node:crypto";
import type { ManagedPolicyValues } from "@openadminos/agent-sdk";
import { effectivePortalMode, effectivePortals } from "./policy.js";
import { DeviceControlRefusal } from "./refusal.js";
import { assertPortalPath, DeviceControlSession, type SessionOptions, type SessionStopReason } from "./session.js";
import { invalidInput, openInput, PORTAL_TOOLS, portalToolAllowed, portalToolDefinitions } from "./tools.js";
import type { PortalOrganization } from "./tenant-check.js";

export type DeviceControlOptions = Omit<SessionOptions, "organization" | "portals" | "firstPortal" | "mode" | "organizationIsActive"> & {
  policy?: ManagedPolicyValues;
  activeOrganization(): PortalOrganization | undefined;
};

export function createDeviceControl(options: DeviceControlOptions) {
  const mode = effectivePortalMode(options.platform, options.policy);
  const portals = effectivePortals(options.platform, options.policy);
  let current: DeviceControlSession | undefined;
  let generation = 0;
  let starting: Promise<DeviceControlSession> | undefined;

  async function stop(reason: SessionStopReason = "requested"): Promise<void> {
    generation++;
    const active = current ?? await starting?.catch(() => undefined);
    if (active) await active.stop(reason);
    if (current === active) current = undefined;
  }

  return {
    tools: portalToolDefinitions(mode),
    stop,
    onRealUserInput: () => stop("user-input"),
    async callTool(name: string, input: unknown = {}): Promise<string> {
      const tool = Object.hasOwn(PORTAL_TOOLS, name) ? PORTAL_TOOLS[name as keyof typeof PORTAL_TOOLS] : undefined;
      let session = current;
      let outcome = "ok";
      let element: DeviceControlSession["element"];
      let screenshotSha256: string | undefined;
      if (!tool) name = "unknown";
      try {
        if (!tool) throw new DeviceControlRefusal("tool", "This portal tool is unavailable. Use a tool from the portal tool list.");
        if (mode === "off") {
          throw new DeviceControlRefusal("portal-policy", "Portal control is off on this device. Ask IT to enable it.");
        }
        if (!portalToolAllowed(name, mode)) {
          throw new DeviceControlRefusal("read-only", "Portal policy allows reads only. Ask IT to enable portal writes to use this tool.");
        }
        if (!session || session.hasStopped) {
          if (name !== "portal_open" && session?.failure?.code === "portal-websocket") throw session.failure;
          session = undefined;
          if (name !== "portal_open") {
            throw new DeviceControlRefusal("no-session", "Open an approved portal to start a portal session.");
          }
          const parsed = openInput.safeParse(input);
          if (!parsed.success) throw invalidInput();
          assertPortalPath(parsed.data.path);
          if (!portals.includes(parsed.data.portal)) {
            throw new DeviceControlRefusal("portal-policy", "This portal is blocked by policy. Open a portal allowed by IT.");
          }
          const organization = options.activeOrganization();
          if (!organization) {
            throw new DeviceControlRefusal("organization", "Connect and select an organization before opening a portal.");
          }
          if (starting) throw new DeviceControlRefusal("busy", "A portal session is starting. Wait for it to finish.");
          const startingAt = generation;
          try {
            starting = DeviceControlSession.start({
              ...options, organization, portals, mode, firstPortal: parsed.data.portal,
              organizationIsActive: (expected) => {
                const active = options.activeOrganization();
                return active?.id === expected.id && active.tenantId === expected.tenantId && startingAt === generation;
              },
            });
            session = await starting;
            if (startingAt !== generation) {
              await session.stop("requested");
              throw new DeviceControlRefusal("session-ended", "The portal session ended. Re-open the portal to start another session.");
            }
            current = session;
          } finally {
            starting = undefined;
          }
        }
        const active = session;
        return await active.runAction(async () => {
          if (name === "portal_open") await active.requireNotSigningIn();
          else if (name !== "portal_snapshot") await active.requirePortalPage();
          try {
            return await tool.invoke(active, input);
          } finally {
            element = active.element;
            screenshotSha256 = active.screenshotSha256;
          }
        });
      } catch (error) {
        const refusal = error instanceof DeviceControlRefusal ? error :
          new DeviceControlRefusal("browser-tool", "The portal tool could not complete its action. Take a new snapshot or re-open the portal.");
        outcome = refusal.code;
        throw refusal;
      } finally {
        if (session) {
          await session.audit("tool", outcome, { tool: name, element, screenshotSha256 });
        } else {
          try {
            await options.audit({
              id: randomUUID(), timestamp: new Date(options.clock?.now() ?? Date.now()).toISOString(),
              type: "device-control.tool", source: "device-control",
              details: { mcpId: options.platform, surface: "portal", tool: name, outcome },
            });
          } catch {
            throw new DeviceControlRefusal("audit", "Portal activity could not be saved to the audit log. Check app data folder permissions and free space, then re-open the portal.");
          }
        }
      }
    },
  };
}
