import { NOT_CONNECTED_COPY } from "../copy/chat";
import {
  BASELINE_SCOPES,
  OPENADMINOS_APP_CLIENT_ID,
  adminConsentUrl,
  formatServiceList,
  servicePartById,
  servicesOfParts,
  type ConnectTenantOptions,
  type IntuneChatNotConnected,
  type TenantRecord,
} from "../shared/openAdminOS";

/** Build the same request for setup, sign-in recovery, and Chat. */
export function adminApprovalMessage(
  request: Pick<IntuneChatNotConnected, "reason" | "partIds">,
  tenant: TenantRecord | undefined,
  attemptedRegistration?: ConnectTenantOptions["appRegistration"],
): string {
  const { partIds, reason } = request;
  const scopes = new Set(partIds.flatMap((id) =>
    servicePartById(id)?.scopes.map((scope) => scope.name) ?? [],
  ));
  if (reason === "no-tenant") {
    for (const scope of BASELINE_SCOPES) scopes.add(scope);
  }
  const directory = attemptedRegistration?.directoryTenantId ?? (reason !== "no-tenant" ? tenant?.id : undefined);
  const link = adminConsentUrl({
    clientId: attemptedRegistration?.clientId ?? tenant?.appRegistration?.clientId ?? OPENADMINOS_APP_CLIENT_ID,
    partIds,
    ...(directory ? { tenant: directory } : {}),
    ...(attemptedRegistration ? { useConfiguredPermissions: true } : {}),
  });
  return NOT_CONNECTED_COPY.adminMessage({
    services: formatServiceList(servicesOfParts(partIds).map((service) => service.title)) || "Microsoft 365",
    permissions: [...scopes].join(", ") || BASELINE_SCOPES.join(", "),
    link,
    configuredPermissions: Boolean(attemptedRegistration),
  });
}
