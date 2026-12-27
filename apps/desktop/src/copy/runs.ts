import { providerCatalog, providerForModel, type ProviderSummary, type RunRecord } from "@openadminos/agent-sdk";
import type { RunExecutedOn } from "../shared/openAdminOS";

/** Where a run executed: this desktop, or a sandbox on the customer's own infrastructure. */
export const RUN_LOCATION_COPY = {
  label: "Where",
  thisComputer: "This computer",
  filterAll: "Where: All",
  filterOption: (name: string) => `Where: ${name}`,
  /** Run detail line for a sandbox run; it replaces the on-device claim. */
  ranOn: (name: string, model: string) => `Ran on ${name} · local model ${model}`,
  /** Runs list boundary segment for a sandbox run. */
  sandboxBoundary: (name: string) => `local model on ${name}`,
  /** Provider fact of a sandbox run: the model server on the sandbox, not a desktop provider. */
  sandboxProvider: (name: string) => `Local model on ${name}`,
} as const;

/** The Where label: absent or desktop is this computer, a sandbox shows its name. */
export function runLocationLabel(executedOn: RunExecutedOn | undefined): string {
  return executedOn?.kind === "sandbox" ? executedOn.name : RUN_LOCATION_COPY.thisComputer;
}

/** A later model list, endpoint change or machine rename cannot relabel a saved run. */
export function historicalRunProvider(run: RunRecord, providers: readonly ProviderSummary[]): ProviderSummary | undefined {
  if (run.executedOn?.kind === "sandbox") return undefined;
  const catalog = providerCatalog.find((entry) => entry.id === run.providerId);
  const provider = providers.find((entry) => entry.id === run.providerId) ?? catalog;
  if (!provider) return undefined;
  const saved = run.modelLocation;
  if (provider.id === "machines") {
    // Older runs did not record names. Never borrow today's selected workers.
    return { ...provider, ...saved, remoteMachinesByModel: undefined,
      remoteMachines: saved?.remoteMachines ?? [], machinePoolSelected: saved?.machinePoolSelected };
  }
  if (provider.id === "ollama" && (run.ollamaCloud !== undefined || run.ollamaOffDevice)) {
    const cloud = run.ollamaCloud === true;
    return providerForModel({ ...provider, name: catalog?.name ?? provider.name, isLocal: !cloud && !run.ollamaOffDevice,
      remoteModels: cloud && run.model ? [run.model] : [] }, run.model);
  }
  return saved ? { ...provider, ...saved, remoteModels: [] } : providerForModel(provider, run.model);
}
