import {
  ConnectorAuthError,
  ConnectorRateLimitError,
  ConnectorRemoteError,
  ConnectorScopeError,
  connectorFailedToConnect,
  type TenantSession,
} from "@openadminos/agent-sdk";

import { TEAMS_CONNECTOR_ID, qualifyGraphScope } from "./descriptor.js";

const MAX_RETRY_AFTER_SECONDS = 60;

interface TeamsGraphFetchInput {
  method: "GET" | "POST";
  path: string;
  scopes: string[];
  capabilityId: string;
  body?: unknown;
}

export interface TeamsGraphClient {
  fetch<T>(input: TeamsGraphFetchInput): Promise<T>;
}

export interface CreateTeamsGraphClientOptions {
  tenant: TenantSession;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  timeoutMs?: number;
}

/**
 * Lightweight Graph fetch wrapper specific to Teams endpoints. Mints a
 * scoped token per call via `tenant.acquireTokenForScopes`, applies
 * bounded retries for Graph throttling and idempotent GET failures, and translates
 * Graph error responses into the typed `ConnectorError` subclasses the
 * runtime expects.
 *
 * Per-capability incremental consent is handled implicitly: the
 * runtime's `TenantSession.acquireTokenForScopes` falls back to
 * interactive MSAL when silent acquisition fails. From this layer's
 * perspective, scope acquisition is opaque — it just gets a token or a
 * `ConnectorAuthError`.
 */
export function createTeamsGraphClient(
  options: CreateTeamsGraphClientOptions,
): TeamsGraphClient {
  const baseUrl = options.baseUrl ?? "https://graph.microsoft.com/beta";
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxRetries = options.maxRetries ?? 3;
  const timeoutMs = options.timeoutMs ?? 30_000;

  return {
    async fetch<T>(input: TeamsGraphFetchInput): Promise<T> {
      const qualifiedScopes = input.scopes.map(qualifyGraphScope);
      let attempt = 0;

      while (true) {
        attempt += 1;

        let token: string;
        try {
          token = await options.tenant.acquireTokenForScopes(qualifiedScopes);
        } catch (cause) {
          throw new ConnectorAuthError(
            `Failed to acquire token for Teams scopes ${input.scopes.join(", ")}.`,
            {
              connectorId: TEAMS_CONNECTOR_ID,
              capabilityId: input.capabilityId,
              cause,
            },
          );
        }

        const controller = new AbortController();

        const headers: Record<string, string> = {
          authorization: `Bearer ${token}`,
          accept: "application/json",
        };
        if (input.body !== undefined) {
          headers["content-type"] = "application/json";
        }

        const requestInit: RequestInit = {
          method: input.method,
          redirect: input.method === "POST" ? "error" : "follow",
          headers,
          signal: controller.signal,
        };
        if (input.body !== undefined) {
          requestInit.body = JSON.stringify(input.body);
        }

        // A custom transport may leave the body pending even after its signal aborts.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(controller.signal.reason);
          }, timeoutMs);
          timer.unref();
        });
        let response: Response | undefined;
        let body = "";
        try {
          response = await Promise.race([fetchImpl(`${baseUrl}${input.path}`, requestInit), deadline]);
          if (response.ok) {
            if (response.status === 204) return undefined as T;
            return (await Promise.race([response.json(), deadline])) as T;
          }
          if ([401, 403, 429].includes(response.status)) {
            // These statuses are actionable from headers alone.
            void response.body?.cancel().catch(() => undefined);
          } else {
            body = await Promise.race([response.text(), deadline]);
          }
        } catch (cause) {
          const timedOut = controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError");
          const notSent = !response && !timedOut && connectorFailedToConnect(cause);
          const detail = timedOut
            ? `timed out after ${timeoutMs}ms`
            : notSent ? "could not connect"
            : response ? "returned an unreadable response" : `failed: ${describe(cause)}`;
          const uncertain = input.method === "POST" && !notSent;
          const advice = uncertain ? " Check Teams before resending. The message may have been posted." : "";
          throw new ConnectorRemoteError(
            `Teams Graph request ${detail} (${input.path}).${advice}`,
            {
              connectorId: TEAMS_CONNECTOR_ID,
              capabilityId: input.capabilityId,
              recovery: uncertain ? "fatal" : "retry",
              cause,
            },
          );
        } finally {
          clearTimeout(timer);
        }

        if (response.status === 401) {
          throw new ConnectorAuthError(
            "Microsoft Graph rejected the Teams access token (HTTP 401). Reconnect the tenant.",
            {
              connectorId: TEAMS_CONNECTOR_ID,
              capabilityId: input.capabilityId,
            },
          );
        }

        if (response.status === 403) {
          throw new ConnectorScopeError(
            "Microsoft Graph rejected the request (HTTP 403). The signed-in admin lacks the required Teams scopes.",
            {
              connectorId: TEAMS_CONNECTOR_ID,
              capabilityId: input.capabilityId,
              missingScopes: input.scopes,
            },
          );
        }

        if (response.status === 429) {
          const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
          if (attempt < maxRetries) {
            await sleep((retryAfter ?? 2) * 1000);
            continue;
          }
          throw new ConnectorRateLimitError(
            "Microsoft Graph rate-limited the Teams request (HTTP 429). Retry exhausted.",
            {
              connectorId: TEAMS_CONNECTOR_ID,
              capabilityId: input.capabilityId,
              retryAfterMs: (retryAfter ?? 2) * 1000,
            },
          );
        }

        if (input.method === "GET" && response.status >= 500 && attempt < maxRetries) {
          const retryAfter = parseRetryAfter(response.headers.get("retry-after")) ?? 2;
          await sleep(retryAfter * 1000);
          continue;
        }

        throw new ConnectorRemoteError(
          `Microsoft Graph responded with HTTP ${response.status} for ${input.path}: ${truncate(body, 200)}`,
          {
            connectorId: TEAMS_CONNECTOR_ID,
            capabilityId: input.capabilityId,
            recovery: input.method === "GET" && response.status >= 500 ? "retry" : "fatal",
            statusCode: response.status,
          },
        );
      }
    },
  };
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const asNumber = Number.parseFloat(value);
  if (Number.isFinite(asNumber)) {
    return Math.min(Math.max(asNumber, 0), MAX_RETRY_AFTER_SECONDS);
  }
  const asDate = Date.parse(value);
  if (Number.isFinite(asDate)) {
    return Math.min(
      Math.max(0, Math.ceil((asDate - Date.now()) / 1000)),
      MAX_RETRY_AFTER_SECONDS,
    );
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}
