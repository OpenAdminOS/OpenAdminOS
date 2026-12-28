// Test processes only. Change the name in a private copy of the bundled blueprint.
// The production manifest, MXC gate, planning, write policy and confirmation all remain in force.
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listBuiltInRegistryAgents, setBuiltInAgentsRoot } from "@openadminos/runtime";

export async function withIsolatedRbacBlueprint(test) {
  const roleName = "e2e-openadminos-rbac-" + randomUUID();
  const root = await mkdtemp(join(tmpdir(), "openadminos-rbac-"));
  const agentsRoot = join(root, "agents");
  try {
    for (const slug of ["intune-rbac-auditor", "intune-rbac-hardener"]) {
      await cp(new URL("../agents/" + slug, import.meta.url), join(agentsRoot, slug), { recursive: true });
    }
    const blueprint = join(agentsRoot, "intune-rbac-auditor", "access.mjs");
    const source = await readFile(blueprint, "utf8");
    const name = "Server Operations (No Wipe)";
    if (source.split(name).length !== 3 || !source.includes('displayName: "' + name + '"')) {
      throw new Error("The unassigned role blueprint changed. Check its target before running the fixture.");
    }
    await writeFile(blueprint, source.replaceAll(name, roleName));
    setBuiltInAgentsRoot(agentsRoot);
    const installedAgents = listBuiltInRegistryAgents().map(agent => ({
      ...agent, installedAt: new Date().toISOString(),
    }));
    if (installedAgents.length !== 2) throw new Error("Could not load isolated Intune agents.");
    return await test({ roleName, agentsRoot, installedAgents });
  } finally {
    setBuiltInAgentsRoot(undefined);
    await rm(root, { recursive: true, force: true });
  }
}
