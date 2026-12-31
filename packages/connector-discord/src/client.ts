import {
  ConnectorAuthError,
  ConnectorRateLimitError,
  ConnectorRemoteError,
  connectorFailedToConnect,
} from "@openadminos/agent-sdk";

import { DISCORD_CONNECTOR_ID } from "./descriptor.js";

export interface DiscordWebhookClient {
  healthCheck(): Promise<void>;
  sendMessage(input: { text: string; username?: string; threadId?: string }): Promise<{
    id: string;
    channelId?: string;
  }>;
}

export interface CreateDiscordWebhookClientOptions {
  webhookUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Sends message flag 4 (SUPPRESS_EMBEDS), so links in the text get no preview. */
  suppressEmbeds?: boolean;
}

export function createDiscordWebhookClient(
  options: CreateDiscordWebhookClientOptions,
): DiscordWebhookClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const baseUrl = normalizeWebhookUrl(options.webhookUrl);

  async function request<T>(method: "GET" | "POST", input?: {
    text?: string;
    username?: string;
    threadId?: string;
  }): Promise<T> {
    const url = new URL(baseUrl);
    if (method === "POST") {
      url.searchParams.set("wait", "true");
      if (input?.threadId) url.searchParams.set("thread_id", input.threadId);
    }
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
    try {
      const requestInit: RequestInit = {
        method,
        signal: controller.signal,
      };
      if (method === "POST") {
        requestInit.redirect = "error";
        requestInit.headers = { "content-type": "application/json" };
        const body: Record<string, unknown> = {
          content: input?.text ?? "",
          allowed_mentions: { parse: [] },
        };
        if (options.suppressEmbeds) body.flags = 4;
        if (input?.username) body.username = input.username;
        requestInit.body = JSON.stringify(body);
      }
      response = await Promise.race([fetchImpl(url.toString(), requestInit), deadline]);
      if (response.ok) {
        return (await Promise.race([response.json(), deadline])) as T;
      } else if ([401, 403, 404, 429].includes(response.status)) {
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
      const uncertain = method === "POST" && !notSent;
      const advice = uncertain ? " Check Discord before resending. The message may have been posted." : "";
      throw new ConnectorRemoteError(
        `Discord webhook request ${detail}.${advice}`,
        {
          connectorId: DISCORD_CONNECTOR_ID,
          capabilityId: method === "POST" ? "send-message" : "health-check",
          recovery: uncertain ? "fatal" : "retry",
          cause,
        },
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401 || response.status === 403 || response.status === 404) {
      throw new ConnectorAuthError(
        `Discord webhook rejected the request (HTTP ${response.status}). Check the webhook URL.`,
        {
          connectorId: DISCORD_CONNECTOR_ID,
          capabilityId: method === "POST" ? "send-message" : "health-check",
        },
      );
    }
    if (response.status === 429) {
      throw new ConnectorRateLimitError("Discord rate-limited the webhook request.", {
        connectorId: DISCORD_CONNECTOR_ID,
        capabilityId: method === "POST" ? "send-message" : "health-check",
        retryAfterMs: parseRetryAfterMs(response.headers.get("retry-after")),
      });
    }
    throw new ConnectorRemoteError(
      `Discord webhook responded with HTTP ${response.status}: ${text.slice(0, 200)}`,
      {
        connectorId: DISCORD_CONNECTOR_ID,
        capabilityId: method === "POST" ? "send-message" : "health-check",
        recovery: method !== "POST" && response.status >= 500 ? "retry" : "fatal",
        statusCode: response.status,
      },
    );
  }

  return {
    async healthCheck(): Promise<void> {
      await request("GET");
    },
    async sendMessage(input): Promise<{ id: string; channelId?: string }> {
      const payload = await request<{ id?: string; channel_id?: string }>("POST", input);
      if (!payload?.id) {
        throw new ConnectorRemoteError(
          "Discord webhook returned no message id.",
          {
            connectorId: DISCORD_CONNECTOR_ID,
            capabilityId: "send-message",
            recovery: "fatal",
          },
        );
      }
      return {
        id: payload.id,
        ...(payload.channel_id ? { channelId: payload.channel_id } : {}),
      };
    },
  };
}

function normalizeWebhookUrl(value: string): string {
  const trimmed = value.trim();
  if (!/^https:\/\/discord(?:app)?\.com\/api\/webhooks\//.test(trimmed)) {
    throw new ConnectorAuthError(
      "Discord connector requires a Discord webhook URL.",
      { connectorId: DISCORD_CONNECTOR_ID },
    );
  }
  return trimmed;
}

function parseRetryAfterMs(value: string | null): number {
  if (!value) return 2_000;
  const seconds = Number.parseFloat(value);
  return Number.isFinite(seconds) ? Math.max(1, seconds) * 1000 : 2_000;
}
