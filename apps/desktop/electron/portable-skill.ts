import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PortableSkillStatus } from "@openadminos/agent-sdk";
import { bundledDeviceHealthSkill, checkPowerShellIsolation, portablePowerShellSetupCommand } from "@openadminos/runtime";

let checking: Promise<PortableSkillStatus> | undefined;

export function getPortableSkillStatus(): Promise<PortableSkillStatus> {
  // Share an in-flight check between adjacent review surfaces. Never reuse
  // a previous success for execution or for a user-requested retry.
  return checking ??= inspectSkill().finally(() => { checking = undefined; });
}

async function inspectSkill(): Promise<PortableSkillStatus> {
  const { files } = bundledDeviceHealthSkill();
  const status = await checkPowerShellIsolation();
  return {
    ...status,
    ...(!status.ready && portablePowerShellSetupCommand ? { setupCommand: portablePowerShellSetupCommand } : {}),
    files: [...files],
  };
}

/** Export only reviewed package bytes, never settings, run output or live data. */
export async function exportPortableSkill(parent: string) {
  const skill = bundledDeviceHealthSkill();
  const directoryPath = join(parent, "intune-device-health");
  try {
    await mkdir(directoryPath, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("An intune-device-health folder already exists here. Choose a different folder to keep both copies.");
    }
    throw new Error("Cannot create the skill folder. Choose a folder you can write to.");
  }
  try {
    const folders = new Set(skill.files.map(file => dirname(file.name)));
    for (const folder of folders) {
      if (folder !== ".") await mkdir(join(directoryPath, folder), { mode: 0o700 });
    }
    for (const file of skill.files) {
      await writeFile(join(directoryPath, file.name), file.content, { flag: "wx", mode: 0o600 });
    }
    return { canceled: false, directoryPath };
  } catch {
    await rm(directoryPath, { recursive: true, force: true });
    throw new Error("Could not save all skill files. Check free disk space or choose a different folder.");
  }
}
