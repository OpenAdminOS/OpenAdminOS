import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { Server as McpServer } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ToolSchema, type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { HostedRedactionResidueError } from "@openadminos/runtime";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

import { DEVICE_CONTROL_RATE_COPY, deviceControlToolName, type GatewayDeviceRequests, type GatewayDeviceTool } from "./device-control.js";

import {
  GATEWAY_REDACTION_RESIDUE, GATEWAY_UNKNOWN_PSEUDONYM, redactGatewayResult, restoreGatewayArguments,
  type GatewayRedactionContext,
} from "./redaction.js";

/** The paired client a request authenticated as. */
export interface GatewayClientIdentity {
  id: string;
  name: string;
  deviceControl?: boolean;
}

export type GatewayAuthResult =
  | { kind: "client"; client: GatewayClientIdentity }
  /** The shared token from before per-client pairing. */
  | { kind: "legacy-token" }
  | { kind: "unknown" }
  /** The gateway is off or unbound now, whatever the token. */
  | { kind: "gateway-off" }
  /** The gateway is bound to another tenant than this listener serves. */
  | { kind: "other-organization" };

export type GatewayProposalResult =
  | {
      outcome: "queued" | "already-waiting";
      runId: string;
      confirmationPhrase: string;
    }
  | {
      outcome: "refused";
      reason: "pending-limit" | "rejected-cooldown";
      message: string;
      retryAfter?: string;
    };

export const GATEWAY_LEGACY_TOKEN_COPY =
  "This client uses the shared gateway token from an earlier OpenAdminOS version. That token no longer works, because each client now has its own token. In OpenAdminOS, open Settings, Gateway, enter a name for this client and select Pair client, then replace the token in this client's MCP configuration with the one shown.";

export const GATEWAY_UNKNOWN_TOKEN_COPY =
  "This gateway token is not paired with OpenAdminOS, or the client was revoked. In OpenAdminOS, open Settings, Gateway, enter a name for this client and select Pair client, then put the token shown in this client's MCP configuration as a Bearer token.";

export const GATEWAY_OFF_COPY =
  "The OpenAdminOS gateway is off, so it accepts no requests. Turning the gateway off, or disconnecting the organization it was bound to, revokes every paired client. In OpenAdminOS, open Settings, Gateway, select the organization and turn on Enable gateway, then pair this client again and put the new token in this client's MCP configuration.";

export const GATEWAY_OTHER_ORGANIZATION_COPY =
  "The OpenAdminOS gateway is now bound to another organization, so this connection no longer works. In OpenAdminOS, open Settings, Gateway, check the bound tenant, then pair this client again and put the new token in this client's MCP configuration.";

/** The status, code and copy of each refused authentication. */
const GATEWAY_REFUSALS: Record<Exclude<GatewayAuthResult["kind"], "client">, { status: number; code: string; error: string }> = {
  "legacy-token": { status: 401, code: "legacy-shared-token", error: GATEWAY_LEGACY_TOKEN_COPY },
  unknown: { status: 401, code: "unpaired-token", error: GATEWAY_UNKNOWN_TOKEN_COPY },
  "gateway-off": { status: 403, code: "gateway-off", error: GATEWAY_OFF_COPY },
  "other-organization": { status: 403, code: "gateway-other-organization", error: GATEWAY_OTHER_ORGANIZATION_COPY },
};

export interface GatewayHost {
  /** Human-readable tenant label for tool descriptions and errors. */
  tenantName(): Promise<string>;
  withRedaction<T>(client: GatewayClientIdentity, work: (context: GatewayRedactionContext) => T): Promise<T>;
  auditRedaction(client: GatewayClientIdentity, tool: string, enabled: boolean, replacementCount: number): void;
  executeReadTool(name: string, input: Record<string, unknown>): Promise<unknown>;
  proposeWritePlan(client: GatewayClientIdentity, input: {
    title: string;
    actions: Array<{
      method: "POST" | "PATCH" | "PUT" | "DELETE";
      path: string;
      body?: Record<string, unknown>;
      label: string;
    }>;
  }): Promise<GatewayProposalResult>;
  /** Status of a proposal; only the client that made it can read it. */
  getProposalStatus(client: GatewayClientIdentity, runId: string): Promise<
    | { found: false }
    | { found: true; status: string; summary?: string; error?: string }
  >;
  /**
   * Check, when a tool runs, that `client` may still act: the gateway is
   * on, bound to this listener's tenant, and the client still paired.
   * The request was authenticated from its headers, before its body
   * arrived, so this reads the config again.
   */
  authorize(client: GatewayClientIdentity): Promise<GatewayAuthResult>;
  deviceControl?: {
    tools(client: GatewayClientIdentity): Promise<GatewayDeviceTool[]>;
    requests: GatewayDeviceRequests;
    requested(client: GatewayClientIdentity, tool: string): void;
    refused(client: GatewayClientIdentity, tool: string, reason: string): void;
  };
  log(message: string, metadata?: Record<string, unknown>): void;
}

export interface GatewayServerOptions {
  port: number;
  /**
   * Resolve a presented Bearer token, reading the current config, so a
   * gateway turned off, unbound or bound elsewhere refuses the request.
   */
  authenticate(token: string): Promise<GatewayAuthResult>;
}

export interface RunningGatewayServer {
  port: number;
  close(): Promise<void>;
}

const READ_TOOL_INPUTS: Record<string, z.ZodRawShape> = {
  list_cached_resources: {
    staleAfterHours: z.number().optional(),
  },
  query_cache: {
    resource: z.string(),
    filters: z.array(z.record(z.string(), z.unknown())).optional(),
    sort: z.record(z.string(), z.unknown()).optional(),
    limit: z.number().optional(),
    offset: z.number().int().nonnegative().optional(),
    where: z.record(z.string(), z.unknown()).optional(),
    select: z.array(z.string()).optional(),
  },
  graph_get: {
    path: z.string(),
    query: z.record(z.string(), z.string()).optional(),
  },
  query_drift: {
    resource: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    top: z.number().optional(),
  },
};

const RPC_DEVICE_HEADER = z.object({
  method: z.string(),
  params: z.object({ name: z.string().optional() }).optional(),
});
const DEVICE_STATUS_INPUT = z.strictObject({ requestId: z.uuid() });
const DEVICE_CONTROL_OFF = "Device control is off for this client. Ask the admin to enable it in Gateway settings.";
const DEVICE_CONTROL_UNAVAILABLE = "This device control tool is unavailable. Check the Marketplace install, active organization and IT policy in OpenAdminOS, then refresh the tool list.";

function buildMcpServer(
  host: GatewayHost,
  tenantLabel: string,
  client: GatewayClientIdentity,
  deviceTools: GatewayDeviceTool[],
  statusRequested: boolean,
): McpServer {
  const server = new McpServer({
    name: "openadminos-gateway",
    version: "0.5.0",
  }, { capabilities: { tools: { listChanged: true } } });

  const tools = new Map<string, {
    definition: Tool;
    schema: z.ZodType;
    call(input: unknown): Promise<CallToolResult>;
  }>();
  const registerTool = <S extends z.ZodType>(
    name: string, description: string, schema: S, call: (input: z.output<S>) => Promise<CallToolResult>,
    advertisedSchema: z.ZodType = schema,
  ) => {
    const { $schema: _dialect, ...inputSchema } = z.toJSONSchema(advertisedSchema, { io: "input" });
    tools.set(name, { definition: { name, description, inputSchema: ToolSchema.shape.inputSchema.parse(inputSchema) }, schema, call });
  };

  const toolResult = (value: unknown) => ({
    content: [
      { type: "text" as const, text: JSON.stringify(value, null, 2) },
    ],
  });

  const errorResult = (error: string, code?: string) => ({
    ...toolResult({ error, ...(code ? { code } : {}) }), isError: true,
  });

  async function authorize(deviceTool?: string) {
    const auth = await host.authorize(client);
    if (auth.kind === "client") {
      if (!deviceTool || auth.client.deviceControl) return;
      host.deviceControl?.refused(client, deviceTool, "device-control-off");
      return errorResult(DEVICE_CONTROL_OFF);
    }
    if (deviceTool) host.deviceControl?.refused(client, deviceTool, auth.kind);
    host.log("gateway tool call refused", { reason: auth.kind, clientId: client.id });
    const refusal = GATEWAY_REFUSALS[auth.kind];
    return errorResult(refusal.error, refusal.code);
  }

  const readToolDescriptions: Record<string, string> = {
    list_cached_resources:
      "List the connected tenant's cached Graph resources with row counts, freshness, and errors.",
    query_cache:
      "Query cached tenant rows in pages of up to 50. Use nextOffset while hasMore is true. Read-only.",
    graph_get:
      "Perform a validated read-only Microsoft Graph GET within the gateway's scope allowlist.",
    query_drift:
      "Read the tenant's local configuration drift timeline. Read-only.",
  };

  for (const [name, shape] of Object.entries(READ_TOOL_INPUTS)) {
    registerTool(name, readToolDescriptions[name]!, z.object(shape),
      async input => {
        host.log(`gateway read tool ${name}`, { name, clientId: client.id });
        return toolResult(await host.executeReadTool(name, input));
      },
    );
  }

  registerTool(
    "propose_write_plan",
    "Propose Microsoft Graph write actions for this tenant. The proposal is queued inside OpenAdminOS and applies ONLY after a human reviews the plan and types the confirmation phrase in the desktop app. This tool cannot apply changes.",
    z.object({
      title: z.string().min(3).max(200),
      actions: z
        .array(
          z.object({
            method: z.enum(["POST", "PATCH", "PUT", "DELETE"]),
            path: z.string().min(2).max(1024),
            body: z.record(z.string(), z.unknown()).optional(),
            label: z.string().min(1).max(300),
          }),
          )
          .min(1)
          .max(50),
    }),
    async input => {
      host.log("gateway write proposal", {
        clientId: client.id,
        actionCount: input.actions.length,
      });
      // The proposing client is the authenticated one; a name in the
      // body is not part of the schema and never reaches the plan.
      const proposal = await host.proposeWritePlan(client, {
        title: input.title,
        actions: input.actions,
      });
      if (proposal.outcome === "refused") {
        return {
          ...toolResult({
            status: "refused",
            reason: proposal.reason,
            note: proposal.message,
            ...(proposal.retryAfter ? { retryAfter: proposal.retryAfter } : {}),
          }),
          isError: true,
        };
      }
      const confirm = `A human must review this plan in OpenAdminOS and type "${proposal.confirmationPhrase}" before anything is applied. Poll get_proposal_status for the outcome.`;
      return toolResult({
        runId: proposal.runId,
        status:
          proposal.outcome === "already-waiting"
            ? "already-awaiting-confirmation"
            : "awaiting-confirmation",
        note:
          proposal.outcome === "already-waiting"
            ? `An identical proposal from this client is already waiting for review, so no new one was queued. ${confirm}`
            : confirm,
      });
    },
  );

  registerTool(
    "get_proposal_status",
    "Check the status of a previously proposed write plan (awaiting-confirmation, running, completed, failed, or rejected).",
    z.object({ runId: z.string().min(1).max(200) }),
    async input => {
      const status = await host.getProposalStatus(client, input.runId);
      if (!status.found) {
        return toolResult({ found: false, note: "This client has no proposal with this id. Each client sees only the proposals it made." });
      }
      return toolResult(status);
    },
  );

  const control = host.deviceControl;
  if (control && client.deviceControl) {
    for (const tool of deviceTools) {
      registerTool(tool.name, `${tool.description} Every session needs the admin's Allow in OpenAdminOS.`, tool.schema, async input => {
        const current = await control.tools(client);
        const available = current.find(candidate => candidate.name === tool.name);
        if (!available) {
          control.refused(client, tool.name, "device-control-unavailable");
          return errorResult(DEVICE_CONTROL_UNAVAILABLE);
        }
        return control.requests.start(client, available, input);
      });
    }
    if (deviceTools.length || statusRequested || control.requests.hasRequest(client)) {
      registerTool(
        "device_control_status",
        "Wait for a pending device control request from this paired client. Every session needs the admin's Allow in OpenAdminOS.",
        DEVICE_STATUS_INPUT, async ({ requestId }) => control.requests.status(client, requestId),
        z.strictObject({ requestId: z.string().describe("Request ID from the waiting result.") }),
      );
    }
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      const result = await host.withRedaction(client, context => redactGatewayResult(
        client.id, context, "tools/list", {}, { content: [], structuredContent: { tenantDisplayName: tenantLabel } }, () => {},
      ));
      const label = result.structuredContent?.tenantDisplayName;
      return { tools: [...tools.values()].map(({ definition }) => ({
        ...definition,
        description: Object.hasOwn(READ_TOOL_INPUTS, definition.name) ? `${definition.description} Tenant: ${label}.` : definition.description,
      })) };
    } catch {
      return { tools: [...tools.values()].map(({ definition }) => definition) };
    }
  });

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const name = params.name;
    const tool = tools.get(name);
    if (!tool) return errorResult("This gateway tool is unavailable. Refresh the tool list and choose a listed tool.");
    const deviceTool = deviceControlToolName(name) ? name : undefined;
    const refused = await authorize(deviceTool);
    if (refused) return refused;
    let enabled = false;
    let replacementCount = 0;
    const execute = async (): Promise<CallToolResult> => {
      try {
        const input = await host.withRedaction(client, context => {
          enabled = context.settings.enabled;
          return restoreGatewayArguments(client.id, context, name, params.arguments ?? {});
        });
        const parsed = input === undefined ? undefined : tool.schema.safeParse(input);
        let result: CallToolResult;
        if (!parsed?.success) {
          if (deviceTool) control?.refused(client, name, input ? "invalid-input" : "unknown-pseudonym");
          result = errorResult(input ? "These tool arguments are invalid. Use the fields and limits listed for this tool." : GATEWAY_UNKNOWN_PSEUDONYM);
        } else {
          const beforeCall = await authorize(deviceTool);
          if (beforeCall) return beforeCall;
          try {
            result = await tool.call(parsed.data);
          } catch (error) {
            result = errorResult(error instanceof Error ? error.message : "The tool did not finish. Check OpenAdminOS and try again.");
          }
        }
        const afterCall = await authorize(deviceTool);
        if (afterCall) return afterCall;
        return await host.withRedaction(client, context => {
          enabled = context.settings.enabled;
          return redactGatewayResult(client.id, context, name, input ?? {}, result, count => { replacementCount += count; });
        });
      } catch (error) {
        if (error instanceof HostedRedactionResidueError) return errorResult(GATEWAY_REDACTION_RESIDUE, "redaction-residue");
        return await authorize(deviceTool) ??
          errorResult("OpenAdminOS could not prepare this tool result for the client. Check Settings > Privacy > Redaction and try again.");
      }
    };
    const result = await execute();
    try {
      host.auditRedaction(client, name, enabled, replacementCount);
    } catch {
      return errorResult("OpenAdminOS could not save the gateway audit record. Check app data folder permissions and free space, then try again.");
    }
    return result;
  });

  return server;
}

function bearerToken(header: string | undefined): string | undefined {
  if (!header?.startsWith("Bearer ")) return undefined;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : undefined;
}

export async function startGatewayServer(
  host: GatewayHost,
  options: GatewayServerOptions,
): Promise<RunningGatewayServer> {
  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    try {
      const presented = bearerToken(request.headers.authorization);
      const auth: GatewayAuthResult = presented
        ? await options.authenticate(presented)
        : { kind: "unknown" };
      if (auth.kind !== "client") {
        host.log("gateway request refused", { reason: auth.kind });
        const refusal = GATEWAY_REFUSALS[auth.kind];
        response.writeHead(refusal.status, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: refusal.error, code: refusal.code }));
        return;
      }
      // Stateless mode: one server + transport per request keeps every
      // request isolated; tenant scope comes from configuration.
      const tenantLabel = await host.tenantName();

      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(chunk as Buffer);
      }
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const parsedBody: unknown = rawBody.length > 0 ? JSON.parse(rawBody) : undefined;
      const control = host.deviceControl;
      const messages = (Array.isArray(parsedBody) ? parsedBody : [parsedBody]).flatMap(message => {
        const parsed = RPC_DEVICE_HEADER.safeParse(message);
        return parsed.success ? [parsed.data] : [];
      });
      const deviceCalls = messages.flatMap(({ method, params }) =>
        method === "tools/call" && deviceControlToolName(params?.name) ? [{ name: params.name }] : []);
      for (const { name } of deviceCalls) {
        if (!control) continue;
        if (!control.requests.admit(auth.client, name)) {
          response.writeHead(429, { "content-type": "application/json", "retry-after": "60" });
          response.end(JSON.stringify({ error: DEVICE_CONTROL_RATE_COPY, code: "device-control-rate-limit" }));
          return;
        }
        control.requested(auth.client, name);
      }
      const deviceTools = control && auth.client.deviceControl &&
        (deviceCalls.length || messages.some(({ method }) => method === "tools/list"))
        ? await control.tools(auth.client) : [];
      for (const { name } of deviceCalls) {
        if (!control) continue;
        const schema = name === "device_control_status" ? DEVICE_STATUS_INPUT : deviceTools.find(tool => tool.name === name)?.schema;
        if (!auth.client.deviceControl || !schema) {
          const code = auth.client.deviceControl ? "device-control-unavailable" : "device-control-off";
          control.refused(auth.client, name, code);
          response.writeHead(403, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: auth.client.deviceControl ? DEVICE_CONTROL_UNAVAILABLE : DEVICE_CONTROL_OFF, code }));
          return;
        }
        }
      const statusRequested = deviceCalls.some(({ name }) => name === "device_control_status");
      const server = buildMcpServer(host, tenantLabel, auth.client, deviceTools, statusRequested);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      response.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(request, response, parsedBody);
    } catch {
      host.log("gateway request failed");
      if (!response.headersSent) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "The gateway request failed. Check this client's connection settings and try again." }));
      } else {
        response.end();
      }
    }
  };

  const httpServer: Server = createServer((request, response) => {
    void handler(request, response);
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(options.port, "127.0.0.1", () => resolve());
  });

  const address = httpServer.address();
  const port =
    typeof address === "object" && address !== null ? address.port : options.port;
  host.log("gateway listening", { port });

  return {
    port,
    async close() {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        httpServer.closeAllConnections?.();
      });
    },
  };
}
