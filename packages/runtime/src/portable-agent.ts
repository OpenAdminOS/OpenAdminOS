import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  isPortableSkill, type AgentSummary, type PortableSkillSlug,
  type ReadAgentModule, type RegistryAgentSummary,
} from "@openadminos/agent-sdk";
import { loadPortableSkill, runPortableSkill } from "./portable-skill.js";
import { checkPowerShellIsolation } from "./portable-sandbox.js";

const packagePath = "skills/intune-device-health";

export function bundledDeviceHealthSkill() {
  // Never search the working directory, user agents or the OTA registry.
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const root = resources && existsSync(join(resources, "app.asar"))
    ? resources
    : resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  return loadPortableSkill(join(root, packagePath));
}

// This is the app's permission declaration. Nothing in a skill file can
// change it, ask for a different endpoint, or select a credential.
export function portableAgent(slug: PortableSkillSlug): RegistryAgentSummary {
  const sample = slug === "device-health-sample";
  return {
    id: slug, slug, registryId: slug, registryPath: packagePath,
    name: sample ? "Device health · sample" : "Intune device health",
    description: sample
      ? "Try the PowerShell skill with six fictional devices. No Intune connection needed."
      : "Find devices with stale Intune check-ins and summarize device compliance using two read-only PowerShell tools.",
    version: "1.0.0", category: "devices", tier: "agent", mode: "read",
    author: { name: "OpenAdminOS", verified: true },
    requiresEntraTier: "free",
    services: sample ? [] : ["intune"],
    scopes: sample ? [] : ["DeviceManagementManagedDevices.Read.All"],
    graphOperations: sample ? [] : [{
      method: "GET", path: "/deviceManagement/managedDevices",
      select: ["id", "deviceName", "lastSyncDateTime", "complianceState"],
    }],
  };
}

export function portableAgentModule(agent: AgentSummary | RegistryAgentSummary): ReadAgentModule {
  if (!isPortableSkill(agent.slug)) throw new Error("Choose a bundled PowerShell skill in Agents.");
  const approved = portableAgent(agent.slug);
  const skill = bundledDeviceHealthSkill();
  if (agent.id !== approved.id || agent.mode !== "read" || agent.registryPath !== packagePath ||
      agent.version !== approved.version || agent.connectors?.length ||
      !isDeepStrictEqual(agent.scopes, approved.scopes) ||
      !isDeepStrictEqual(agent.services, approved.services) ||
      !isDeepStrictEqual(agent.graphOperations, approved.graphOperations) ||
      !("installedAt" in agent) || agent.provenance?.source !== "bundled" ||
      agent.provenance.skillSha256 !== skill.digest) {
    throw new Error("The installed PowerShell skill changed. Remove it, then review and add the bundled skill again in Agents.");
  }
  return {
    ...approved,
    mode: "read",
    async run(ctx) {
      if (!["ollama", "lm-studio", "lemonade", "apple-foundation", "windows-ai"].includes(ctx.providerId) || ctx.officeTask) {
        throw new Error("Run the PowerShell skill manually with a model on this device.");
      }
      await ctx.step("Check PowerShell isolation", "Test the isolated runner before reading any devices.", async () => {
        const status = await checkPowerShellIsolation(ctx.signal);
        if (!status.ready) throw new Error(status.detail);
      });
      return runPortableSkill(ctx, skill, approved.slug === "device-health-sample");
    },
  };
}
