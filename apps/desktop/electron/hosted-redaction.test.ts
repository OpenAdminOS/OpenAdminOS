import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DEFAULT_GRAPH_READ_SCOPE_NAMES, REDACTION_CATEGORIES, REDACTION_EXAMPLES, providerCatalog, type GraphRequestInput, type LlmOptions, type ManagedPolicyStatus, type ProviderId, type RunLlmApi } from "@openadminos/agent-sdk";
import { fenceTenantData, HostedRedactionResidueError } from "@openadminos/runtime";
import { writeMcpQuery, McpQueryWriterError } from "./intune-chat/mcp-query-writer.js";
import { mcpChatToolName } from "./intune-chat/tools.js";
import { loadManagedPolicy } from "./managed-policy.js";
import type { AppStateStore } from "./state.js";
import { createTestAppStateStore } from "../tests/app-state-store-fixture.js";

const tenant = {
  id: "c172ec9d-a47c-466f-895b-7756f2eaa5e2", displayName: "Contoso Endpoint Operations",
  username: "admin@contoso.com", homeAccountId: "contoso-account", addedAt: "2026-06-01T10:00:00.000Z",
};
const email = "adele.vance@contoso.com";
const displayName = "Adele Vance";
const deviceName = "CONTOSO-LT-0042";
const model = "contoso-fixture";
const agentSlug = "team-evidence-review";
const agent = { id: agentSlug, slug: agentSlug, name: "Evidence review", description: "Review evidence",
  mode: "read", category: "compliance", tier: "agent", requiresEntraTier: "free", scopes: [], version: "1.0.1",
  installedAt: new Date().toISOString(), author: { name: "Contoso" } };
const policyFile = "/etc/openadminos/policy.json";

async function withStore(run: (fixture: {
  open: (policy?: ManagedPolicyStatus) => AppStateStore;
  close: (store: AppStateStore) => void;
  calls: LlmOptions[];
  graphCalls: GraphRequestInput[];
  seedRun: (personaId: string) => Promise<void>;
  reply: (handler: ((input: LlmOptions) => string) | undefined) => void;
}) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-hosted-redaction-"));
  const filePath = join(dir, "state.json");
  const calls: LlmOptions[] = [];
  const graphCalls: GraphRequestInput[] = [];
  let scripted: ((input: LlmOptions) => string) | undefined;
  const stores = new Set<AppStateStore>();
  await writeFile(filePath, JSON.stringify({
    activeTenantId: tenant.id, tenants: [{ ...tenant, grantedScopes: DEFAULT_GRAPH_READ_SCOPE_NAMES }], installedAgents: [agent], runs: [],
    activeProviderId: "anthropic", providerChosenByUser: true, automaticNetworkRequestsEnabled: false,
  }));
  const answer = (input: LlmOptions) => {
    calls.push(input);
    return { text: scripted ? scripted(input) : `Reviewed ${input.prompt.match(/\bUSER_\d+\b/)?.[0] ?? email}.`, model };
  };
  const open = (managedPolicy?: ManagedPolicyStatus) => {
    const store = createTestAppStateStore({
      filePath, userDataPath: dir, statsApiUrl: "",
      tokenStore: { read: async () => "", write: async () => {} },
      graphFactory: () => ({
        listManagedDevices: async () => [], retireManagedDevice: async () => { throw new Error("Unplanned write"); },
        request: async request => {
          graphCalls.push(request);
          return { value: [{ id: "0ac6d28e-2b46-447c-9a9e-861c2b30238a", userPrincipalName: email, displayName, deviceName }] };
        },
      }),
      llmFactory: () => ({
        available: true, defaultModel: model,
        async complete(input) { return answer(input); },
        async *stream(input) {
          const value = answer(input);
          yield { delta: value.text, accumulated: value.text, done: true, model };
        },
      }),
      providerListFactory: () => providerCatalog.filter(provider => provider.id === "anthropic" || provider.id === "apple-foundation")
        .map(provider => ({ ...provider, status: "connected" as const, models: [model], defaultModel: model })),
      ...(managedPolicy ? { managedPolicy } : {}),
    });
    stores.add(store);
    return store;
  };
  const seedRun = async (personaId: string) => {
    const state = JSON.parse(await readFile(filePath, "utf8"));
    state.runs = [{ id: "contoso-run", agentSlug, providerId: "anthropic", tenantId: tenant.id,
      status: "completed", queuedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
      steps: [], logs: [], summary: `Reviewed ${email}`, result: { userPrincipalName: email },
      office: { personaId, missionId: "contoso-mission", sequence: 0, total: 1 } }];
    await writeFile(filePath, JSON.stringify(state));
  };
  const close = (store: AppStateStore) => {
    if (stores.delete(store)) store.close();
  };
  try { await run({ calls, graphCalls, open, close, seedRun, reply: handler => { scripted = handler; } }); }
  finally {
    for (const store of stores) store.close();
    await rm(dir, { recursive: true, force: true });
  }
}

function build(store: AppStateStore, provider: ProviderId): Promise<RunLlmApi> {
  return (store as unknown as { buildLlm(id: ProviderId, model: string): Promise<RunLlmApi> }).buildLlm(provider, model);
}

test("production build applies defaults, organization opt-out, local preferences and policy locks", async () => withStore(async ({ calls, open, close }) => {
  const store = open();
  const app = await store.getAppState();
  assert.ok(app.activeOrganizationId);
  const organizationId = app.activeOrganizationId;
  const prompt = fenceTenantData({
    userPrincipalName: email, deviceName, passkeyEnabled: true, isMfaRegistered: false, isMfaCapable: null,
    note: "Check Priya Kapoor.",
  }, "cache:fixture");
  const capture = async (target: AppStateStore, provider: ProviderId) => {
    await (await build(target, provider)).complete({ prompt, system: "password=contoso-password-unique" });
    return calls.at(-1)!;
  };
  const defaultHosted = await capture(store, "anthropic");
  assert.doesNotMatch(defaultHosted.prompt, /adele\.vance|CONTOSO-LT|Priya|Kapoor/);
  assert.match(defaultHosted.prompt, /"passkeyEnabled":true/);
  assert.match(defaultHosted.prompt, /"isMfaRegistered":false,"isMfaCapable":null/);
  assert.equal(defaultHosted.system, "password=[redacted-secret]");
  assert.equal((await capture(store, "apple-foundation")).prompt, prompt);
  await store.setRedaction({ setting: "posture", value: true });
  await store.setRedaction({ setting: "localModels", value: true });
  const local = await capture(store, "apple-foundation");
  assert.doesNotMatch(local.prompt, /adele\.vance|CONTOSO-LT|Priya|Kapoor/);
  assert.match(local.prompt, /"isMfaRegistered":"\[withheld: posture\]","isMfaCapable":"\[withheld: posture\]"/);
  await store.setRedaction({ setting: "users", value: false });
  const usersOff = await capture(store, "anthropic");
  assert.match(usersOff.prompt, /Check Priya Kapoor/);
  assert.match(usersOff.prompt, /"isMfaRegistered":"\[withheld: posture\]"/);
  await store.setRedaction({ organizationId, setting: "enabled", value: false });
  assert.equal((await capture(store, "anthropic")).prompt, prompt);
  close(store);

  const policy = await loadManagedPolicy({
    paths: [{ scope: "machine", path: policyFile }],
    providerIds: providerCatalog.map(provider => provider.id), publicReferenceIds: [],
    read: async () => Buffer.from(JSON.stringify({
      version: 1, lock: [], redaction: { forceOn: true, localModels: false, categories: { users: true, devices: false, posture: false } },
    })),
  });
  assert.deepEqual(policy?.issues, []);
  const locked = open(policy);
  const enforced = await capture(locked, "anthropic");
  assert.doesNotMatch(enforced.prompt, /adele\.vance|Priya|Kapoor/);
  assert.match(enforced.prompt, /"isMfaRegistered":false,"isMfaCapable":null/);
  assert.match(enforced.prompt, /CONTOSO-LT-0042/);
  assert.equal((await capture(locked, "apple-foundation")).prompt, prompt);
  await assert.rejects(locked.setRedaction({ organizationId, setting: "enabled", value: false }), /set by your IT department/);
  await assert.rejects(locked.setRedaction({ setting: "users", value: false }), /set by your IT department/);
  await assert.rejects(locked.setRedaction({ setting: "devices", value: true }), /set by your IT department/);
  await assert.rejects(locked.setRedaction({ setting: "localModels", value: true }), /set by your IT department/);
  await assert.rejects(locked.setRedaction({ setting: "users", value: "false" }), /valid redaction setting/);
}));

test("Chat withholds individual MFA flags and restores an uncached name across streamed follow-ups", async () => withStore(async ({ calls, open, close, reply }) => {
  let store = open();
  await store.setChatInvestigationMode("always-deterministic");
  await store.setRedaction({ setting: "posture", value: true });
  const hostedProviderConsent = { tenantId: tenant.id, providerId: "anthropic" as const, model, acknowledgedAt: new Date().toISOString() };
  const name = "Nora O'Connell";
  const fields = { isMfaRegistered: true, isMfaCapable: false, mfaCapableCount: 17 };
  reply(input => `Reviewed ${input.prompt.match(/for (USER_\d+)/)?.[1]}.`);
  const first = await store.sendIntuneChatMessage({
    content: `Review these user records for ${name}.\n${JSON.stringify(fields)}`, hostedProviderConsent,
  });
  assert.equal(first.assistantMessage.status, "completed", first.assistantMessage.error);
  assert.equal(first.assistantMessage.content, `Reviewed ${name}.`);
  const token = first.assistantMessage.redaction?.replacements.find(entry => entry.value === name)?.token;
  assert.ok(token);
  assert.match(calls[0]!.prompt, /chat:answer-pack/);
  assert.match(calls[0]!.prompt, /"isMfaRegistered":"\[withheld: posture\]","isMfaCapable":"\[withheld: posture\]","mfaCapableCount":17/);
  assert.ok(first.assistantMessage.redaction?.calls.some(call => call.prompt === calls[0]!.prompt));
  close(store);

  store = open();
  const streamed: string[] = [];
  const second = await store.streamIntuneChatMessage({
    conversationId: first.conversation.id, content: "Check again for nora o'connell.", hostedProviderConsent,
  }, event => { if (event.type === "delta") streamed.push(event.content); });
  assert.equal(second.assistantMessage.status, "completed", second.assistantMessage.error);
  assert.ok(streamed.join("").includes(name));
  assert.match(calls.at(-1)!.prompt, /chat:history/);
  assert.ok(calls.at(-1)!.prompt.includes(`Check again for ${token}.`));
  for (const call of calls) {
    assert.doesNotMatch(call.prompt + call.system, /nora|connell|isMfa(?:Registered|Capable)\\?":(?:true|false)/i);
  }
}));

test("Chat keeps pasted name spellings out of provider calls without blocking dispatch", async () => withStore(async ({ calls, open, reply }) => {
  const store = open();
  await store.setChatInvestigationMode("always-deterministic");
  const hostedProviderConsent = { tenantId: tenant.id, providerId: "anthropic" as const, model, acknowledgedAt: new Date().toISOString() };
  reply(() => "Reviewed.");
  for (const content of [
    "Check Priya\u00a0Kapoor's sign-in problem",
    "Review Contoso\u00a0Falcon. How do I deploy it?",
    "Explain https://learn.example/?q=for%20Fabrikam%20Falcon",
    "Explain https://learn.example/?q=for+Fabrikam+Falcon",
    "First\tLast\tPhone\nPriya\tKapoor\t\nLee\tChan\t\t42",
    "Priya Kapoor\tErik Holm\tBerlin",
    "Check Priya\u00a0Kapoor's sign-in problem.\nError:\n\t\tat line 4",
    "Ask Priya Kapoor about this. The account of Priya\nKapoor is blocked.",
    "User Priya Kapoor cannot sign in.\nPriya\nKapoor",
    "Ask Priya Kapoor. Then Priya  Kapoor again.",
    "Check Priya\u00a0Kapoor. " + "한국".normalize("NFD"),
  ]) {
    const before = calls.length;
    const result = await store.sendIntuneChatMessage({ content, hostedProviderConsent });
    assert.equal(result.assistantMessage.status, "completed", result.assistantMessage.error);
    assert.ok(calls.length > before);
    assert.match(calls.at(-1)!.prompt, /USER_\d+/);
    for (const call of calls.slice(before)) assert.doesNotMatch(call.prompt + call.system, /Priya|Kapoor|Falcon|Fabrikam|\bLee\b|\bChan\b|Erik|Holm/i);
  }
}));

test("Chat and Nova mask both parts of a name between other export columns", async () => withStore(async ({ calls, open, reply }) => {
  const store = open();
  await store.setChatInvestigationMode("always-deterministic");
  const scope = { tenantId: tenant.id, providerId: "anthropic" as const, model, isLocal: false };
  const content = "1001\tAnna Maria\tKapoor\tuser1@example.test\n1002\tAna\tGarcía López\tHuman Resources";
  reply(() => '{"kind":"research"}');
  await store.classifyNovaCommand(content, { agents: [] }, { scope, signal: new AbortController().signal });
  assert.match(JSON.parse(calls[0]!.prompt).currentRequest, /^1001\tUSER_\d+\tUSER_\d+\n1002\tUSER_\d+\tHuman Resources$/);
  const hostedProviderConsent = { tenantId: tenant.id, providerId: scope.providerId, model, acknowledgedAt: new Date().toISOString() };
  reply(() => "Reviewed.");
  const result = await store.sendIntuneChatMessage({ content, hostedProviderConsent });
  assert.equal(result.assistantMessage.status, "completed", result.assistantMessage.error);
  assert.ok(calls.length >= 2);
  for (const call of calls) assert.doesNotMatch(call.prompt + call.system, /Anna|Maria|Kapoor|\bAna\b|García|López|user1@example\.test/);
}));

test("Chat cannot expose a posture field when truncating a long record in follow-up memory", async () => withStore(async ({ calls, open, reply }) => {
  const store = open();
  await store.setChatInvestigationMode("always-deterministic");
  await store.setRedaction({ setting: "posture", value: true });
  const hostedProviderConsent = { tenantId: tenant.id, providerId: "anthropic" as const, model, acknowledgedAt: new Date().toISOString() };
  reply(() => "Reviewed.");
  const record = JSON.stringify({ isMfaRegistered: false, passkeyEnabled: true, isMfaCapable: false, note: '}"'.repeat(700) });
  const first = await store.sendIntuneChatMessage({ content: `Review these user records.\n${record}`, hostedProviderConsent });
  assert.equal(first.assistantMessage.status, "completed", first.assistantMessage.error);
  assert.match(calls.at(-1)!.prompt, /"isMfaRegistered":"\[withheld: posture\]"/);
  const second = await store.streamIntuneChatMessage({
    conversationId: first.conversation.id, content: "Explain the earlier answer.", hostedProviderConsent,
  }, () => {});
  assert.equal(second.assistantMessage.status, "completed", second.assistantMessage.error);
  assert.match(calls.at(-1)!.prompt, /chat:history/);
  assert.match(calls.at(-1)!.prompt, /Review these user records\./);
  for (const call of calls) {
    assert.doesNotMatch(call.prompt + call.system, /(?:isMfaRegistered|isMfaCapable|passkeyEnabled)\\?":(?:true|false)/i);
  }
}));

test("Chat answer packs and history use the same local map after restarting", async () => withStore(async ({ calls, open, close }) => {
  let store = open();
  await store.setChatInvestigationMode("always-deterministic");
  const consent = { tenantId: tenant.id, providerId: "anthropic" as const, model, acknowledgedAt: new Date().toISOString() };
  const first = await store.sendIntuneChatMessage({
    content: `Which users should I review, including ${email}?`,
    hostedProviderConsent: consent,
  });
  assert.equal(first.assistantMessage.status, "completed", first.assistantMessage.error);
  assert.match(first.assistantMessage.content, /adele\.vance@contoso\.com/i);
  const firstMap = first.assistantMessage.redaction?.replacements.find(entry => entry.value === email);
  assert.ok(firstMap);
  assert.match(calls[0]!.prompt, /chat:answer-pack/);
  close(store);
  store = open();
  const streamed: string[] = [];
  const second = await store.streamIntuneChatMessage({
    conversationId: first.conversation.id, content: "Explain the earlier answer.", hostedProviderConsent: consent,
  }, event => { if (event.type === "delta") streamed.push(event.content); });
  assert.equal(second.assistantMessage.status, "completed", second.assistantMessage.error);
  assert.equal(second.assistantMessage.redaction?.replacements.find(entry => entry.value === email)?.token, firstMap.token);
  assert.match(calls.at(-1)!.prompt, /chat:history/);
  for (const call of calls) assert.doesNotMatch(call.prompt + call.system, /adele\.vance@contoso\.com|Contoso Endpoint Operations|Adele Vance/i);
  assert.match(streamed.join(" "), /adele\.vance@contoso\.com/i);
  const history = await store.getIntuneChatMessages(first.conversation.id);
  assert.ok(history.some(message => message.redaction?.replacements.some(entry => entry.value === email)));
}));

test("the investigation loop restores Graph parameters locally and redacts the next observation", async () => withStore(async ({ open, calls, graphCalls, reply }) => {
  const store = open();
  await store.setChatInvestigationMode("always-agentic");
  let loopCalls = 0;
  let token = "";
  reply(input => {
    if (!input.system?.includes("JSON protocol:")) return "tenant";
    loopCalls++;
    if (loopCalls === 1) {
      token = input.prompt.match(/directory for (USER_\d+)/)?.[1] ?? "";
      return JSON.stringify({ kind: "tenant", tool: "graph_get", params: { path: "/users", query: { $filter: `userPrincipalName eq '${token}'` } } });
    }
    return JSON.stringify({ kind: "tenant", final: true, answer: `The matching account is ${token}.` });
  });
  const result = await store.streamIntuneChatMessage({
    content: `Check the directory for ${email}. Verify the matching user record using Graph.`,
    hostedProviderConsent: { tenantId: tenant.id, providerId: "anthropic", model, acknowledgedAt: new Date().toISOString() },
  }, () => {});
  assert.equal(result.assistantMessage.status, "completed", result.assistantMessage.error);
  assert.ok(loopCalls >= 2);
  assert.ok(graphCalls.some(call => call.path === "/users" && call.query?.$filter === `userPrincipalName eq '${email}'`),
    JSON.stringify({ token, graphCalls, trace: result.assistantMessage.toolTrace }));
  assert.ok(calls.some(call => call.prompt.includes("Observation:")));
  for (const call of calls) assert.doesNotMatch(call.prompt + call.system, /adele\.vance@contoso\.com|Adele Vance|CONTOSO-LT-0042/i);
  assert.match(result.assistantMessage.content, /adele\.vance@contoso\.com/i);
}));

test("Office and Nova reasoning use the hosted redaction boundary", async () => withStore(async ({ open, calls, seedRun }) => {
  const store = open();
  const office = await store.saveOfficePersona({
    name: "Contoso reviewer", responsibility: "Review directory observations", avatar: "owl", color: "blue",
    tenantId: tenant.id, providerId: "anthropic", model, agentSlugs: [agentSlug], confirmHosted: true, intervalMinutes: null, maxMinutes: 30,
    enabled: false, instructions: `Watch for ${email}`,
  });
  const persona = office.personas[0]!;
  await seedRun(persona.id);
  const officeAnswer = await store.askOfficePersona({ id: persona.id, question: `Check the record for ${email}` });
  assert.match(officeAnswer.messages?.find(message => message.role === "assistant")?.content ?? "", /adele\.vance@contoso\.com/i);
  assert.match(calls.at(-1)!.prompt, /office:context/);
  const nova = await store.novaPublicModel("anthropic", model, undefined, false);
  assert.match((await nova.complete({ prompt: `Explain the account ${email}` })).text, /adele\.vance@contoso\.com/i);
  for (const call of calls) assert.doesNotMatch(call.prompt + call.system, /adele\.vance@contoso\.com/i);
}));

test("the public MCP query writer receives redacted text and refuses to forward a private token", async () => withStore(async ({ open, calls, reply }) => {
  const store = open();
  const llm = await build(store, "anthropic");
  const tool = {
    name: mcpChatToolName("microsoft-learn", "microsoft_docs_search"),
    serverId: "microsoft-learn", serverName: "Microsoft Learn", host: "learn.microsoft.com",
    tool: "microsoft_docs_search", description: "Read public documentation.",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
  };
  reply(input => JSON.stringify({ query: input.prompt.match(/\bUSER_\d+\b/)?.[0] }));
  await assert.rejects(writeMcpQuery({
    llm, question: `Can ${email} use passkeys?`, tool, earlierResults: [], sentQueries: [],
  }), McpQueryWriterError);
  assert.match(calls[0]!.prompt, /USER_1/);
  assert.doesNotMatch(calls[0]!.prompt + calls[0]!.system, /adele\.vance@contoso\.com/i);
}));

test("every effective category reaches each desktop text model path", async () => withStore(async ({ open, calls, seedRun, reply }) => {
  const store = open();
  await store.setRedaction({ setting: "posture", value: true });
  const state = await store.getAppState();
  assert.ok(state.activeOrganizationId);
  const organizationId = state.activeOrganizationId;
  const office = await store.saveOfficePersona({
    name: "Contoso reviewer", responsibility: "Review directory observations", avatar: "owl", color: "blue",
    tenantId: tenant.id, providerId: "anthropic", model, agentSlugs: [agentSlug], confirmHosted: true, intervalMinutes: null,
    maxMinutes: 30, enabled: false,
  });
  const personaId = office.personas[0]!.id;
  await seedRun(personaId);

  const entries = REDACTION_CATEGORIES.map(category => [category, REDACTION_EXAMPLES[category]] as const);
  const record = JSON.stringify({
    ...Object.fromEntries(entries.map(([, example]) => [example.field, example.before])),
    note: "Assigned to Maya Fischer.", isMfaRegistered: true, isMfaCapable: false,
  });
  const variants = (value: string) => [...new Set([value, value.toLowerCase()].flatMap(form => [
    form, encodeURIComponent(form), Buffer.from(form).toString("base64"),
  ]))];
  const probes = Object.fromEntries(entries.map(([category, example]) => [
    category, typeof example.before === "boolean" ? [`"${example.field}":${example.before}`] : variants(example.before),
  ]));
  probes.users!.push("Maya Fischer");
  probes.posture!.push('"isMfaRegistered":true', '"isMfaCapable":false');
  assert.deepEqual(Object.keys(probes).sort(), [...REDACTION_CATEGORIES].sort());
  const encoded = Object.entries(probes).filter(([category]) => category !== "posture").flatMap(([, values]) => values).join("\n");
  const payload = `${record}\n${encoded}`;
  assert.ok(payload.length < 2000);
  const consent = () => ({ tenantId: tenant.id, providerId: "anthropic" as const, model, acknowledgedAt: new Date().toISOString() });
  const tool = { name: mcpChatToolName("microsoft-learn", "microsoft_docs_search"), serverId: "microsoft-learn",
    serverName: "Microsoft Learn", host: "learn.microsoft.com", tool: "microsoft_docs_search",
    description: "Read public documentation.", inputSchema: { type: "object", properties: { query: { type: "string" } } } };

  for (const disabled of [undefined, ...REDACTION_CATEGORIES, "all"] as const) {
    if (disabled === "all") await store.setRedaction({ organizationId, setting: "enabled", value: false });
    else if (disabled) await store.setRedaction({ setting: disabled, value: false });

    async function check(path: string, run: () => Promise<unknown>) {
      const start = calls.length;
      await run();
      const recorded = calls.slice(start);
      assert.ok(recorded.length, path);
      for (const [category, canaries] of Object.entries(probes)) {
        const sent = recorded.map(call => call.prompt + "\n" + (call.system ?? "")).join("\n");
        for (const spelling of canaries) {
          assert.equal(sent.includes(spelling), disabled === "all" || disabled === category, `${path}: ${disabled} ${category} ${spelling}`);
        }
      }
    }

    reply(() => "The supplied evidence was reviewed.");
    await check("answer pack", async () => {
      await store.setChatInvestigationMode("always-deterministic");
      await store.sendIntuneChatMessage({
        content: `Summarize these user records:\n${payload}`, refreshIfStale: false, hostedProviderConsent: consent(),
      });
    });
    let investigations = 0;
    reply(input => {
      if (!input.system?.includes("JSON protocol:")) return "tenant";
      investigations++;
      return investigations === 1
        ? '{"kind":"tenant","tool":"list_cached_resources","params":{}}'
        : '{"kind":"tenant","final":true,"answer":"The supplied evidence was reviewed."}';
    });
    await check("investigation", async () => {
      await store.setChatInvestigationMode("always-agentic");
      await store.streamIntuneChatMessage({
        content: `Check our directory records:\n${payload}`, refreshIfStale: false, hostedProviderConsent: consent(),
      }, () => {});
    });
    assert.ok(investigations >= 2);

    reply(() => "The supplied evidence was reviewed.");
    await check("Office", () => store.askOfficePersona({ id: personaId, question: payload }));
    await check("Nova", async () => (await store.novaPublicModel("anthropic", model, undefined, false)).complete({ prompt: payload }));
    reply(() => '{"query":"how passkeys work"}');
    await check("MCP query writer", async () => writeMcpQuery({
      llm: await build(store, "anthropic"), tool, question: record, earlierResults: [{ serverName: tool.serverName, title: encoded }], sentQueries: [],
    }));

    if (disabled === "all") await store.setRedaction({ organizationId, setting: "enabled", value: true });
    else if (disabled) await store.setRedaction({ setting: disabled, value: true });
  }
}));

test("Chat saves a blocked request as a failed message with the same recovery text for send and stream", async () => withStore(async ({ open, calls }) => {
  const store = open();
  await store.setChatInvestigationMode("always-deterministic");
  const input = {
    content: "Explain this account name: adele.vance&#64;contoso.com",
    hostedProviderConsent: { tenantId: tenant.id, providerId: "anthropic" as const, model, acknowledgedAt: new Date().toISOString() },
  };
  const expected = new HostedRedactionResidueError("Claude Code").message;
  const sent = await store.sendIntuneChatMessage(input);
  const streamed = await store.streamIntuneChatMessage(input, () => undefined);
  for (const result of [sent, streamed]) {
    assert.equal(result.assistantMessage.status, "failed");
    assert.equal(result.assistantMessage.error, expected);
    assert.equal(result.assistantMessage.content, expected);
  }
  assert.equal(calls.length, 0);
}));
