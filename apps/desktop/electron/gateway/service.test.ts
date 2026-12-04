import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { describe, it } from "node:test";
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { GatewayDeviceRequests, type GatewayDeviceTool } from "./device-control.js";

import type { RunRecord, WritePlan } from "@openadminos/agent-sdk";

import { GatewayProposalRefusedError } from "../runs.js";
import {
  GATEWAY_LEGACY_TOKEN_COPY,
  GATEWAY_OFF_COPY,
  GATEWAY_OTHER_ORGANIZATION_COPY,
  GATEWAY_UNKNOWN_TOKEN_COPY,
} from "./server.js";
import {
  buildProposalPlan,
  GATEWAY_TENANT_NOT_CONNECTED_COPY,
  GatewayService,
  type GatewayAuditEvent,
  type GatewayConfig,
  type GatewayServiceHost,
} from "./service.js";

/** Lets other queued work run, so overlapping calls interleave at every await. */
const yieldTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

function makeGateway(options: {
  config?: Partial<GatewayConfig>;
  legacyToken?: string;
  queue?: GatewayServiceHost["queueExternalProposal"];
  /** Called when a request has authenticated, before its body is read. */
  onAuthenticated?: () => void;
  executeReadTool?: GatewayServiceHost["executeReadTool"];
  deviceControl?: GatewayServiceHost["deviceControl"];
  /** Tenants connected and open in the state file; tenant-1 by default. */
  connectedTenants?: string[];
} = {}) {
  let config: GatewayConfig = { enabled: false, port: 0, clients: [], ...options.config };
  const connectedTenants = new Set(options.connectedTenants ?? ["tenant-1"]);
  let legacyToken = options.legacyToken;
  const queued: Array<Parameters<GatewayServiceHost["queueExternalProposal"]>[0]> = [];
  const audit: GatewayAuditEvent[] = [];
  const host: GatewayServiceHost = {
    readConfig: async () => {
      const snapshot = structuredClone(config);
      await yieldTurn();
      return snapshot;
    },
    // Like the host, the read, change and write happen under one lock.
    updateConfig: async (change) => {
      await yieldTurn();
      config = structuredClone(change(structuredClone(config), {
        tenantConnected: (tenantId) => connectedTenants.has(tenantId),
      }));
      return structuredClone(config);
    },
    readLegacyToken: async () => {
      await yieldTurn();
      return legacyToken;
    },
    clearLegacyToken: async () => {
      await yieldTurn();
      legacyToken = undefined;
    },
    tenantName: async () => {
      options.onAuthenticated?.();
      return "Contoso";
    },
    executeReadTool: options.executeReadTool ?? (async () => ({})),
    queueExternalProposal:
      options.queue ??
      (async (input) => {
        queued.push(input);
        return {
          run: { id: `run-${queued.length}`, plan: input.plan } as RunRecord,
          alreadyWaiting: false,
        };
      }),
    getRun: async () => undefined,
    recordAudit: (event) => audit.push(event),
    deviceControl: options.deviceControl,
    log: () => undefined,
  };
  const service = new GatewayService(host);
  /** Writes the config as another writer of the state file would, such as Disconnect. */
  const writeConfig = (change: (current: GatewayConfig) => GatewayConfig) => {
    config = structuredClone(change(structuredClone(config)));
  };
  return { service, queued, audit, config: () => config, writeConfig, connectedTenants, legacyToken: () => legacyToken };
}

/** Disconnect's change to the gateway config: off, unbound, no clients. */
const disconnected = ({ boundTenantId: _removed, ...config }: GatewayConfig): GatewayConfig =>
  ({ ...config, enabled: false, clients: [] });

/** Sends one MCP request with `token` to a listener on `port`. */
async function gatewayRequest(port: number | undefined, token: string, method = "tools/list", params: object = {}) {
  const response = await fetch(`http://127.0.0.1:${port}/`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { status: response.status, body: await response.json() as unknown };
}

const proposalInput = {
  title: "Rename policy",
  actions: [{
    method: "PATCH" as const,
    path: "/deviceManagement/deviceCompliancePolicies/policy-1",
    body: { displayName: "Renamed" },
    label: "Rename compliance policy",
  }],
};

describe("gateway client pairing", () => {
  it("gives each client its own token, keeps only its hash, and revokes it at once", async () => {
    const { service, config } = makeGateway();
    await service.enable({ boundTenantId: "tenant-1", port: 0 });
    try {
      const claude = await service.pairClient({ name: "  Claude Code " });
      const codex = await service.pairClient({ name: "Codex" });
      assert.equal(claude.client.name, "Claude Code");
      assert.notEqual(claude.token, codex.token);
      assert.ok(!JSON.stringify(config()).includes(claude.token), "the raw token is never stored");
      assert.ok(!JSON.stringify(claude.status).includes("tokenHash"), "hashes stay out of the public status");
      assert.deepEqual(await service.authenticate(claude.token, "tenant-1"), {
        kind: "client",
        client: { id: claude.client.id, name: "Claude Code" },
      });
      assert.deepEqual(await service.authenticate(codex.token, "tenant-1"), {
        kind: "client",
        client: { id: codex.client.id, name: "Codex" },
      });
      assert.deepEqual(await service.authenticate("not-a-paired-token", "tenant-1"), { kind: "unknown" });

      await service.revokeClient(claude.client.id);
      assert.deepEqual(await service.authenticate(claude.token, "tenant-1"), { kind: "unknown" });
      assert.equal((await service.authenticate(codex.token, "tenant-1")).kind, "client");

      await assert.rejects(service.pairClient({ name: "codex" }), /A client named codex is already paired/);
      await assert.rejects(service.pairClient({ name: "   " }), /Enter a client name/);
    } finally {
      await service.stop();
    }
  });

  it("refuses the shared token of earlier versions with a pair-again message", async () => {
    const legacy = "legacy-shared-token-from-0.7-abcdefghijkl";
    const { service, config, legacyToken } = makeGateway({
      legacyToken: legacy,
      config: {
        enabled: true,
        boundTenantId: "tenant-1",
        clients: [{ deviceControl: false, id: "client_old", name: "Claude Code", createdAt: "2026-08-28T10:00:00.000Z" }],
      },
    });
    await service.startIfEnabled();
    try {
      assert.equal(legacyToken(), undefined, "the raw shared token leaves safeStorage");
      assert.match(config().legacyTokenHash ?? "", /^[0-9a-f]{64}$/);
      assert.deepEqual(await service.authenticate(legacy, "tenant-1"), { kind: "legacy-token" });
      const status = await service.getStatus();
      assert.deepEqual(status.clients, [
        { id: "client_old", name: "Claude Code", createdAt: "2026-08-28T10:00:00.000Z", needsPairing: true, deviceControl: false },
      ]);

      // Pairing again under the same name replaces the old record.
      const paired = await service.pairClient({ name: "Claude Code" });
      assert.equal((await service.getStatus()).clients.length, 1);
      assert.equal((await service.authenticate(paired.token, "tenant-1")).kind, "client");

      const port = (await service.getStatus()).listeningPort;
      for (const [token, code, copy] of [
        [legacy, "legacy-shared-token", GATEWAY_LEGACY_TOKEN_COPY],
        ["never-issued", "unpaired-token", GATEWAY_UNKNOWN_TOKEN_COPY],
      ] as const) {
        const response = await fetch(`http://127.0.0.1:${port}/`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: "{}",
        });
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { error: copy, code });
      }
    } finally {
      await service.stop();
    }
  });

  it("takes the proposing client's name from its record and records refusals in the audit log", async () => {
    let refuse = false;
    const queued: Array<{ clientId: string; clientName: string; plan: WritePlan }> = [];
    const { service, audit } = makeGateway({
      queue: async (input) => {
        if (refuse) {
          throw new GatewayProposalRefusedError("pending-limit", "Claude Code already has 5 proposals waiting.", { planDigest: "d".repeat(64) });
        }
        queued.push(input);
        return { run: { id: "run-1", plan: input.plan } as RunRecord, alreadyWaiting: false };
      },
    });
    const client = { id: "client_1", name: "Claude Code" };
    const accepted = await service.propose("tenant-1", client, proposalInput);
    assert.deepEqual(accepted, { outcome: "queued", runId: "run-1", confirmationPhrase: "APPLY 1 CHANGE" });
    assert.equal(queued[0]?.clientId, "client_1");
    assert.match(queued[0]!.plan.summary, /^Claude Code proposes 1 change/);
    assert.equal(audit.length, 0);

    refuse = true;
    const refused = await service.propose("tenant-1", client, proposalInput);
    assert.equal(refused.outcome, "refused");
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.type, "gateway.proposal.refused");
    assert.deepEqual(
      { clientId: audit[0]?.details.clientId, reason: audit[0]?.details.reason },
      { clientId: "client_1", reason: "pending-limit" },
    );
  });

  it("keeps a revoke and a pairing that overlap", async () => {
    const { service, config } = makeGateway();
    await service.enable({ boundTenantId: "tenant-1", port: 0 });
    try {
      const first = await service.pairClient({ name: "Claude Code" });
      const [, second] = await Promise.all([
        service.revokeClient(first.client.id),
        service.pairClient({ name: "Codex" }),
      ]);
      assert.deepEqual(config().clients.map((client) => client.name), ["Codex"]);
      assert.deepEqual(await service.authenticate(first.token, "tenant-1"), { kind: "unknown" });
      assert.equal((await service.authenticate(second.token, "tenant-1")).kind, "client");

      const paired = await Promise.all(["Intune helper", "Splunk", "Copilot"].map((name) => service.pairClient({ name })));
      assert.deepEqual(config().clients.map((client) => client.name).sort(), ["Codex", "Copilot", "Intune helper", "Splunk"]);
      for (const { token } of paired) assert.equal((await service.authenticate(token, "tenant-1")).kind, "client");
    } finally {
      await service.stop();
    }
  });

  it("does not let the move of an earlier shared token undo a pairing made at the same time", async () => {
    const legacy = "legacy-shared-token-from-0.7-abcdefghijkl";
    // Start the pairing at each point of the move, so one of them lands
    // between the move's read and its write.
    for (let turns = 0; turns < 6; turns += 1) {
      const { service, config, legacyToken } = makeGateway({
        legacyToken: legacy,
        config: { enabled: true, boundTenantId: "tenant-1" },
      });
      const pairLater = async () => {
        for (let turn = 0; turn < turns; turn += 1) await yieldTurn();
        return service.pairClient({ name: "Claude Code" });
      };
      const [, paired] = await Promise.all([service.getStatus(), pairLater()]);
      assert.equal(legacyToken(), undefined);
      assert.match(config().legacyTokenHash ?? "", /^[0-9a-f]{64}$/);
      assert.deepEqual(config().clients.map((client) => client.name), ["Claude Code"], `pairing after ${turns} turns`);
      assert.equal((await service.authenticate(paired.token, "tenant-1")).kind, "client");
    }
  });

  it("refuses the earlier shared token as such before anything else read the config", async () => {
    const legacy = "legacy-shared-token-from-0.7-abcdefghijkl";
    const { service, legacyToken } = makeGateway({ legacyToken: legacy, config: { enabled: true, boundTenantId: "tenant-1" } });
    assert.deepEqual(await service.authenticate(legacy, "tenant-1"), { kind: "legacy-token" });
    assert.equal(legacyToken(), undefined);
  });

  it("revokes every client when the gateway is disabled", async () => {
    const { service } = makeGateway();
    await service.enable({ boundTenantId: "tenant-1", port: 0 });
    const paired = await service.pairClient({ name: "Claude Code" });
    const status = await service.disable();
    assert.deepEqual(status.clients, []);
    assert.deepEqual(await service.authenticate(paired.token, "tenant-1"), { kind: "gateway-off" });
  });

  it("refuses a token that was valid once the listener's gateway is off, unbound or bound elsewhere", async () => {
    for (const [change, kind, status, code, copy] of [
      [(config: GatewayConfig) => ({ ...config, enabled: false }), "gateway-off", 403, "gateway-off", GATEWAY_OFF_COPY],
      [({ boundTenantId: _removed, ...config }: GatewayConfig) => config, "gateway-off", 403, "gateway-off", GATEWAY_OFF_COPY],
      [(config: GatewayConfig) => ({ ...config, boundTenantId: "tenant-2" }), "other-organization", 403, "gateway-other-organization", GATEWAY_OTHER_ORGANIZATION_COPY],
    ] as const) {
      const { service, writeConfig } = makeGateway();
      await service.enable({ boundTenantId: "tenant-1", port: 0 });
      try {
        const paired = await service.pairClient({ name: "Claude Code" });
        const port = (await service.getStatus()).listeningPort;
        const before = await gatewayRequest(port, paired.token);
        assert.equal(before.status, 200, JSON.stringify(before.body));

        // The change lands behind the service, as a Disconnect writes it,
        // and leaves the paired record and the listener in place.
        writeConfig(change);
        assert.deepEqual(await service.authenticate(paired.token, "tenant-1"), { kind });
        assert.deepEqual(await gatewayRequest(port, paired.token), { status, body: { error: copy, code } });
      } finally {
        await service.stop();
      }
    }
  });

  it("refuses a tool call from a client revoked, or a gateway turned off or rebound, after its request authenticated", async () => {
    const proposeCall = { name: "propose_write_plan", arguments: proposalInput };
    const readCall = { name: "graph_get", arguments: { path: "/users" } };
    const statusCall = { name: "get_proposal_status", arguments: { runId: "run-1" } };
    for (const [label, call, change, code, copy] of [
      ["revoked, propose", proposeCall, "revoke", "unpaired-token", GATEWAY_UNKNOWN_TOKEN_COPY],
      ["revoked, read", readCall, "revoke", "unpaired-token", GATEWAY_UNKNOWN_TOKEN_COPY],
      ["revoked, status", statusCall, "revoke", "unpaired-token", GATEWAY_UNKNOWN_TOKEN_COPY],
      ["off, propose", proposeCall, (config: GatewayConfig) => ({ ...config, enabled: false }), "gateway-off", GATEWAY_OFF_COPY],
      ["unbound, read", readCall, ({ boundTenantId: _removed, ...config }: GatewayConfig) => config, "gateway-off", GATEWAY_OFF_COPY],
      ["rebound, propose", proposeCall, (config: GatewayConfig) => ({ ...config, boundTenantId: "tenant-2" }), "gateway-other-organization", GATEWAY_OTHER_ORGANIZATION_COPY],
    ] as const) {
      let authenticated!: () => void;
      const reachedBody = new Promise<void>((resolve) => { authenticated = resolve; });
      const reads: string[] = [];
      const { service, queued, writeConfig } = makeGateway({
        onAuthenticated: () => authenticated(),
        executeReadTool: async (_tenantId, name) => {
          reads.push(name);
          return {};
        },
      });
      await service.enable({ boundTenantId: "tenant-1", port: 0 });
      try {
        const paired = await service.pairClient({ name: "Claude Code" });
        const port = (await service.getStatus()).listeningPort;
        // Send the headers now and the body only after the change, as a
        // client that trickles its body would.
        const pending = new Promise<{ status: number; body: string }>((resolve, reject) => {
          const outgoing = httpRequest({
            host: "127.0.0.1",
            port,
            method: "POST",
            path: "/",
            headers: {
              authorization: `Bearer ${paired.token}`,
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
            },
          }, (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (chunk: string) => { body += chunk; });
            response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
          });
          outgoing.on("error", reject);
          outgoing.flushHeaders();
          void reachedBody.then(async () => {
            if (change === "revoke") await service.revokeClient(paired.client.id);
            else writeConfig(change);
            outgoing.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: call }));
          });
        });
        const response = await pending;
        assert.equal(response.status, 200, label);
        const result = (JSON.parse(response.body) as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
        assert.equal(result.isError, true, label);
        assert.deepEqual(JSON.parse(result.content[0]!.text), { error: copy, code }, label);
        assert.deepEqual(queued, [], `${label}: nothing was queued`);
        assert.deepEqual(reads, [], `${label}: nothing was read`);
      } finally {
        await service.stop();
      }
    }
  });

  it("forwards cache paging, filters and projection through MCP", async () => {
    const calls: unknown[] = [];
    const { service } = makeGateway({ executeReadTool: async (tenantId, name, args) => {
      calls.push({ tenantId, name, args });
      return { totalCount: 216 };
    } });
    await service.enable({ boundTenantId: "tenant-1", port: 0 });
    try {
      const { token } = await service.pairClient({ name: "Cache client" });
      const port = (await service.getStatus()).listeningPort;
      const args = { resource: "mobileApps", offset: 50, where: { appPlatform: "Windows", availableInCompanyPortal: true }, select: ["id"] };
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "query_cache", arguments: args } }),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls, [{ tenantId: "tenant-1", name: "query_cache", args }]);
    } finally {
      await service.stop();
    }
  });

  it("runs a tool call from a client that is still paired", async () => {
    const { service, queued } = makeGateway();
    await service.enable({ boundTenantId: "tenant-1", port: 0 });
    try {
      const paired = await service.pairClient({ name: "Claude Code" });
      assert.deepEqual(await service.authorizeClient(paired.client, "tenant-1"), {
        kind: "client",
        client: { id: paired.client.id, name: "Claude Code" },
      });
      const port = (await service.getStatus()).listeningPort;
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${paired.token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "propose_write_plan", arguments: proposalInput } }),
      });
      const result = (await response.json() as { result: { isError?: boolean } }).result;
      assert.notEqual(result.isError, true);
      assert.equal(queued.length, 1);
    } finally {
      await service.stop();
    }
  });

  it("refuses to bind the gateway to a tenant that is not connected, and writes nothing", async () => {
    const { service, config } = makeGateway({ connectedTenants: ["tenant-1"] });
    const before = structuredClone(config());
    await assert.rejects(service.enable({ boundTenantId: "tenant-gone", port: 0 }), { message: GATEWAY_TENANT_NOT_CONNECTED_COPY });
    assert.deepEqual(config(), before, "the config is unchanged");
    const status = await service.getStatus();
    assert.equal(status.enabled, false);
    assert.equal(status.running, false);
    assert.equal(status.boundTenantId, undefined);
  });

  it("starts no listener when a Disconnect lands while the gateway is being enabled", async () => {
    // Land the Disconnect at each point of the enable, so one of them falls
    // between the enable's write and its listener start.
    for (let turns = 0; turns < 12; turns += 1) {
      const { service, config, writeConfig, connectedTenants } = makeGateway();
      const disconnectLater = async () => {
        for (let turn = 0; turn < turns; turn += 1) await yieldTurn();
        connectedTenants.delete("tenant-1");
        writeConfig(disconnected);
        await service.stop();
      };
      try {
        // A Disconnect that lands before the enable's write refuses it.
        const enabling = service.enable({ boundTenantId: "tenant-1", port: 0 }).catch((error: unknown) => {
          assert.equal((error as Error).message, GATEWAY_TENANT_NOT_CONNECTED_COPY);
        });
        await Promise.all([enabling, disconnectLater()]);
        const status = await service.getStatus();
        assert.equal(status.running, config().enabled, `Disconnect after ${turns} turns`);
      } finally {
        await service.stop();
      }
    }
  });
});

describe("gateway proposal plan builder", () => {
  it("validates paths against the Graph catalog and marks deletes destructive", () => {
    const { plan, requiredScopes } = buildProposalPlan({
      title: "Tighten compliance",
      clientName: "Claude Code",
      actions: [
        {
          method: "PATCH",
          path: "/deviceManagement/deviceCompliancePolicies/policy-1",
          body: { displayName: "Renamed" },
          label: "Rename compliance policy",
        },
        {
          method: "DELETE",
          path: "/deviceManagement/deviceCompliancePolicies/policy-2",
          label: "Delete stale policy",
        },
      ],
    });

    assert.equal(plan.actions.length, 2);
    assert.equal(plan.confirmationPhrase, "APPLY 2 CHANGES");
    assert.match(plan.summary, /Claude Code proposes 2 changes/);
    const del = plan.actions.find((action) => action.request?.method === "DELETE");
    assert.equal(del?.severity, "destructive");
    assert.ok(
      requiredScopes.some((scope) => /ReadWrite/.test(scope)),
      "should collect write scopes from the catalog",
    );
  });

  it("rejects unknown Graph endpoints instead of forwarding them", () => {
    assert.throws(
      () =>
        buildProposalPlan({
          title: "Sneaky",
          clientName: "Unknown client",
          actions: [
            {
              method: "POST",
              path: "/not/a/real/graph/path",
              label: "Do something undocumented",
            },
          ],
        }),
      /not a known Microsoft Graph endpoint/,
    );
  });

  it("uses singular confirmation copy for a single change", () => {
    const { plan } = buildProposalPlan({
      title: "One change",
      clientName: "Codex",
      actions: [
        {
          method: "PATCH",
          path: "/deviceManagement/deviceCompliancePolicies/policy-1",
          label: "Update policy",
        },
      ],
    });
    assert.equal(plan.confirmationPhrase, "APPLY 1 CHANGE");
  });
});

describe("gateway device control", () => {
  const client = { id: "client_sample", name: "Sample Client", deviceControl: true };
  const otherClient = { id: "client_other", name: "Other Client", deviceControl: true };
  const schema = z.strictObject({ windowId: z.string().min(1) });
  const image = { content: [{ type: "image", data: "c2FtcGxl", mimeType: "image/png" }] } satisfies CallToolResult;
  const tool = (call: GatewayDeviceTool["call"]): GatewayDeviceTool => ({
    name: "desktop_capture", description: "Capture a sample window.", schema, call,
  });
  const content = (result: CallToolResult) => {
    const item = result.content[0];
    assert.equal(item?.type, "text");
    return JSON.parse(item.text) as { status: string; requestId: string };
  };

  it("uses the same strict schema, requires opt-in and eligibility, and limits HTTP calls per client", async t => {
    let eligible = false;
    const invoked: unknown[] = [];
    const audited: unknown[] = [];
    const { service } = makeGateway({
      deviceControl: {
        tools: async () => eligible ? [tool(async input => { invoked.push(input); return image; })] : [],
        stop: async () => {},
        audit: (_tenant, identity, details) => { audited.push({ identity, details }); },
      },
    });
    t.after(() => service.stop());
    const status = await service.enable({ boundTenantId: "tenant-1", port: 0 });
    const paired = await service.pairClient({ name: client.name });
    const other = await service.pairClient({ name: otherClient.name });
    assert.equal(paired.client.deviceControl, false);
    const list = async () => {
      const result = await gatewayRequest(status.listeningPort, paired.token);
      assert.equal(result.status, 200);
      return (result.body as { result: { tools: { name: string; description: string }[] } }).result.tools;
    };
    eligible = true;
    assert.equal((await list()).some(entry => entry.name === "desktop_capture"), false);
    await service.setClientDeviceControl(paired.client.id, true);
    await service.setClientDeviceControl(other.client.id, true);
    eligible = false;
    assert.equal((await list()).some(entry => entry.name === "desktop_capture"), false);
    eligible = true;
    const advertised = await list();
    assert.match(advertised.find(entry => entry.name === "desktop_capture")?.description ?? "", /Every session needs the admin's Allow in OpenAdminOS/);
    assert.ok(advertised.some(entry => entry.name === "device_control_status"));
    const call = (token: string, arguments_: object) => gatewayRequest(status.listeningPort, token, "tools/call", {
      name: "desktop_capture", arguments: arguments_,
    });
    const invalid = await call(paired.token, { windowId: "", clientId: other.client.id });
    assert.deepEqual(invoked, []);
    assert.ok((invalid.body as { result?: { isError: boolean }; error?: unknown }).result?.isError ||
      (invalid.body as { error?: unknown }).error);
    const captured = await call(paired.token, { windowId: "sample" });
    assert.deepEqual((captured.body as { result: CallToolResult }).result.content, image.content);
    assert.deepEqual(invoked, [{ windowId: "sample" }]);
    for (let count = 2; count < 60; count++) {
      assert.equal((await call(paired.token, { windowId: "" })).status, 200);
    }
    const limited = await call(paired.token, { windowId: "sample" });
    assert.equal(limited.status, 429);
    assert.match(JSON.stringify(limited.body), /Wait a minute/);
    assert.equal((await call(other.token, { windowId: "sample" })).status, 200);
    assert.ok(JSON.stringify(audited).includes(paired.client.id));
    assert.ok(JSON.stringify(audited).includes("opt-in"));
    assert.ok(!JSON.stringify(audited).includes(image.content[0].data));
  });

  it("waits for the decision, isolates the request ID, and expires cancelled or abandoned work", async t => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: new Date(0) });
    const refusals: string[] = [];
    const requests = new GatewayDeviceRequests((_client, _tool, reason) => refusals.push(reason));
    t.after(() => requests.cancel());
    let finish!: (value: CallToolResult) => void;
    let signal!: AbortSignal;
    const deferred = tool((_input, requestSignal) => {
      signal = requestSignal;
      return new Promise(resolve => { finish = resolve; });
    });
    const first = requests.start(client, deferred, {});
    await Promise.resolve();
    finish(image);
    assert.deepEqual(await first, image);

    const waiting = requests.start(client, deferred, {});
    await Promise.resolve();
    t.mock.timers.tick(50_000);
    const pending = content(await waiting);
    assert.equal(pending.status, "waiting");
    assert.equal(content(await requests.status(otherClient, pending.requestId)).status, "expired");
    const poll = requests.status(client, pending.requestId);
    t.mock.timers.tick(50_000);
    assert.deepEqual(content(await poll), pending);
    const final = requests.status(client, pending.requestId);
    finish(image);
    assert.deepEqual(await final, image);

    const abandoned = requests.start(client, deferred, {});
    await Promise.resolve();
    t.mock.timers.tick(50_000);
    const abandonedId = content(await abandoned).requestId;
    const expiration = requests.status(client, abandonedId);
    t.mock.timers.tick(50_000);
    assert.equal(content(await expiration).status, "waiting");
    t.mock.timers.tick(20_000);
    assert.equal(content(await requests.status(client, abandonedId)).status, "expired");
    assert.equal(signal.aborted, true);
    assert.ok(refusals.includes("request-expired"));

    const stopped = requests.start(client, deferred, {});
    await Promise.resolve();
    requests.cancel(client.id);
    assert.equal(content(await stopped).status, "cancelled");
    assert.equal(signal.aborted, true);
  });

  for (const change of ["revoke", "disable", "switch tenant", "opt out"] as const) {
    it(`stops the device session on ${change}`, async t => {
      const stops: Array<string | undefined> = [];
      const { service } = makeGateway({
        connectedTenants: ["tenant-1", "tenant-2"],
        deviceControl: { tools: async () => [], stop: async id => { stops.push(id); }, audit() {} },
      });
      t.after(() => service.stop());
      await service.enable({ boundTenantId: "tenant-1", port: 0 });
      const { client: paired } = await service.pairClient({ name: client.name });
      await service.setClientDeviceControl(paired.id, true);
      stops.length = 0;
      if (change === "revoke") await service.revokeClient(paired.id);
      if (change === "disable") await service.disable();
      if (change === "switch tenant") await service.enable({ boundTenantId: "tenant-2" });
      if (change === "opt out") await service.setClientDeviceControl(paired.id, false);
      assert.deepEqual(stops, [change === "revoke" || change === "opt out" ? paired.id : undefined]);
    });
  }
});
