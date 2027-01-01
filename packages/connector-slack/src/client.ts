import {
  ConnectorAuthError,
  ConnectorRateLimitError,
  ConnectorRemoteError,
  ConnectorScopeError,
  connectorFailedToConnect,
} from "@openadminos/agent-sdk";

import { SLACK_CONNECTOR_ID } from "./descriptor.js";

export interface SlackClient {
  authTest(): Promise<void>;
  postMessage(input: { channel: string; text: string }): Promise<{ channel: string; ts: string }>;
}

export interface CreateSlackClientOptions {
  botToken: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

export function createSlackClient(options: CreateSlackClientOptions): SlackClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl ?? "https://slack.com/api";
  const timeoutMs = options.timeoutMs ?? 30_000;

  async function call<T>(
    method: string,
    body?: Record<string, unknown>,
  ): Promise<T> {
    const controller = new AbortController();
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
    let text = "";
    let payload: { ok?: boolean; error?: string } | undefined;
    try {
      response = await Promise.race([fetchImpl(`${baseUrl}/${method}`, {
        method: "POST",
        redirect: method === "chat.postMessage" ? "error" : "follow",
        headers: {
          authorization: `Bearer ${options.botToken}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body ?? {}),
        signal: controller.signal,
      }), deadline]);
      if (response.ok) {
        payload = (await Promise.race([response.json(), deadline])) as { ok?: boolean; error?: string };
      } else if (response.status === 429) {
        void response.body?.cancel().catch(() => undefined);
      } else {
        text = await Promise.race([response.text(), deadline]);
      }
    } catch (cause) {
      const timedOut = controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError");
      const notSent = !response && !timedOut && connectorFailedToConnect(cause);
      const detail = timedOut
        ? `timed out after ${timeoutMs}ms`
        : notSent ? "could not connect"
        : response ? "returned an unreadable response" : `failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      const uncertain = method === "chat.postMessage" && !notSent;
      const advice = uncertain ? " Check Slack before resending. The message may have been posted." : "";
      throw new ConnectorRemoteError(
        `Slack request ${detail} (${method}).${advice}`,
        {
          connectorId: SLACK_CONNECTOR_ID,
          capabilityId: method,
          recovery: uncertain ? "fatal" : "retry",
          cause,
        },
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      throw new ConnectorRateLimitError("Slack rate-limited the request.", {
        connectorId: SLACK_CONNECTOR_ID,
        capabilityId: method,
        retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
      });
    }
    if (!response.ok) {
      throw new ConnectorRemoteError(
        `Slack responded with HTTP ${response.status}: ${text.slice(0, 200)}`,
        {
          connectorId: SLACK_CONNECTOR_ID,
          capabilityId: method,
          recovery: method !== "chat.postMessage" && response.status >= 500 ? "retry" : "fatal",
          statusCode: response.status,
        },
      );
    }

    if (payload?.ok !== true) {
      throwSlackApiError(method, payload?.error ?? "unknown_error");
    }
    return payload as T;
  }

  return {
    async authTest(): Promise<void> {
      await call<{ ok: boolean }>("auth.test");
    },
    async postMessage(input): Promise<{ channel: string; ts: string }> {
      const payload = await call<{ channel?: string; ts?: string }>("chat.postMessage", {
        channel: input.channel,
        text: input.text,
        unfurl_links: false,
        unfurl_media: false,
      });
      if (!payload?.channel || !payload.ts) {
        throw new ConnectorRemoteError(
          "Slack chat.postMessage returned no channel or timestamp.",
          {
            connectorId: SLACK_CONNECTOR_ID,
            capabilityId: "send-message",
            recovery: "fatal",
          },
        );
      }
      return { channel: payload.channel, ts: payload.ts };
    },
  };
}

function throwSlackApiError(method: string, code: string): never {
  if (code === "invalid_auth" || code === "not_authed" || code === "token_revoked") {
    throw new ConnectorAuthError(`Slack authentication failed: ${code}.`, {
      connectorId: SLACK_CONNECTOR_ID,
      capabilityId: method,
    });
  }
  if (code === "missing_scope" || code === "not_allowed_token_type") {
    throw new ConnectorScopeError(`Slack rejected the request: ${code}.`, {
      connectorId: SLACK_CONNECTOR_ID,
      capabilityId: method,
      missingScopes: ["chat:write"],
    });
  }
  throw new ConnectorRemoteError(`Slack rejected the request: ${code}.`, {
    connectorId: SLACK_CONNECTOR_ID,
    capabilityId: method,
    recovery: "fatal",
  });
}

function parseRetryAfterMs(value: string | null): number {
  if (!value) return 2_000;
  const seconds = Number.parseFloat(value);
  return Number.isFinite(seconds) ? Math.max(1, seconds) * 1000 : 2_000;
}
