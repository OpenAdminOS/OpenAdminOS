import { providerCatalog, type MachineModelServer, type ProviderSummary } from "@openadminos/agent-sdk";
import { listMachineModels, machineFailureCopy, type MachineModelRoute } from "@openadminos/runtime";

import { directFetch } from "../retrieval/direct-fetch.js";
import { validPairId } from "./config.js";
import { POOL_ALIAS } from "./llama-process.js";
import type { MachinePool } from "./pool.js";
import { isModelServer } from "./protocol.js";
import type { MachinesService } from "./service.js";

const BASE = providerCatalog.find(entry => entry.id === "machines")!;
const HELP = "No paired machine is offering a model. Pair a machine or start its local model server, then refresh providers.";
const SERVER_NAMES: Record<MachineModelServer, string> = { ollama: "Ollama", "lm-studio": "LM Studio", lemonade: "Lemonade" };

export class MachinesProvider {
  constructor(private readonly service: MachinesService, private readonly pool: MachinePool) {}

  async check(signal?: AbortSignal): Promise<ProviderSummary> {
    const records = (await this.service.list()).filter(machine => machine.role === "worker");
    const routes = await Promise.all(records.flatMap(machine => {
      if (machine.status !== "online") return [];
      return [...new Set(machine.hello?.readyServers ?? [])].map(async server => {
        try {
          signal?.throwIfAborted();
          const tunnel = await this.service.openTunnel(machine.id, server);
          const models = await listMachineModels(server, tunnel.port, directFetch, signal);
          return models.map(model => ({
            id: `${machine.id}~${server}/${model}`,
            label: `${model} · ${machine.name} · ${SERVER_NAMES[server]}`,
            names: [machine.name],
          }));
        } catch {
          return machineFailureCopy({ kind: "server", name: machine.name, server });
        }
      });
    }));
    signal?.throwIfAborted();
    const modelRoutes = routes.flatMap(route => typeof route === "string" ? [] : route);
    const failure = routes.find((route): route is string => typeof route === "string");
    const pool = this.pool.getStatus();
    if (pool.state === "running" && pool.model) {
      modelRoutes.push({ id: `pool/${pool.model}`, label: `${pool.model} · Pooled (Preview)`, names: pool.machineNames });
    }

    return {
      ...BASE,
      status: modelRoutes.length ? "connected" : failure || pool.error ? "error" : "not-installed",
      models: modelRoutes.map(route => route.id),
      modelLabels: Object.fromEntries(modelRoutes.map(route => [route.id, route.label])),
      remoteMachines: [...new Set(modelRoutes.flatMap(route => route.names))],
      remoteMachinesByModel: Object.fromEntries(modelRoutes.map(route => [route.id, route.names])),
      ...(modelRoutes.length === 0 ? { detail: pool.error ?? failure ?? HELP } : {}),
      ...(modelRoutes.length && (pool.error || failure) ? { capabilityWarning: pool.error ?? failure } : {}),
      ...(modelRoutes.length === 0 && (failure || pool.error) ? { checkFailed: true } : {}),
    };
  }

  async route(id: string): Promise<MachineModelRoute> {
    const slash = id.indexOf("/");
    const prefix = id.slice(0, slash);
    const model = id.slice(slash + 1);
    if (slash < 1 || !model) throw new Error(HELP);
    if (prefix === "pool") {
      const active = this.pool.getRoute();
      if (active?.model === model) return { ...active, model: POOL_ALIAS, server: "pool" };
      throw new Error(this.pool.getStatus().error ?? "This pooled model is not running. Start the selected pool again, then retry.");
    }
    const [pairId, server, extra] = prefix.split("~");
    if (!validPairId(pairId) || !isModelServer(server) || extra !== undefined) throw new Error(HELP);
    const machine = (await this.service.list()).find(entry => entry.id === pairId && entry.role === "worker");
    if (!machine || machine.status !== "online") {
      throw new Error(`${machine?.name ?? "The paired machine"} is offline. Check that it is awake and sharing, then retry.`);
    }
    const tunnel = await this.service.openTunnel(pairId, server);
    return { server, model, name: machine.name, port: tunnel.port };
  }
}
