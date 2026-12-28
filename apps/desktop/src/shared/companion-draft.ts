import { activeOrganizationOf, hostedOllamaDestination, providerForModel, resolveProviderDefaultModel, type AppState } from "./openAdminOS.js";

/** Compared only inside the app. Neither the scope nor the question belongs in a route. */
export function companionDraftScope(state: AppState): string | null {
  const tenant = state.tenants.find(entry => entry.id === state.activeTenantId);
  const organization = activeOrganizationOf(state);
  const endpoint = state.providers.find(entry => entry.id === state.activeProviderId);
  const model = resolveProviderDefaultModel(endpoint, state.activeModelByProviderId).model;
  const provider = providerForModel(endpoint, model);
  if (!tenant || !organization || !provider || provider.status !== "connected" ||
      (state.activeOrganizationId && state.activeOrganizationId !== organization.id)) return null;
  return JSON.stringify([
    organization.id, tenant.id, tenant.homeAccountId, tenant.connectionId,
    provider.id, model, provider.isLocal, hostedOllamaDestination(provider, model), provider.remoteMachines,
  ]);
}
