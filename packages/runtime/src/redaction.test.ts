import { parseAgentTemplate, runAgentTemplate } from "./agent-template.js";
import { createSandboxBroker } from "./sandbox-broker.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REDACTION_CATEGORIES, REDACTION_EXAMPLES, type LlmOptions, type RedactionCategories, type RedactionCategory, type RunLlmApi, type RunContext,
} from "@openadminos/agent-sdk";
import {
  HostedRedactionResidueError, HostedRedactionSession, REDACTION_POSTURE_FIELDS,
  collectRedactionValues, withHostedRedaction, type RedactionEntry, type RedactionValue,
} from "./redaction.js";
import { fenceTenantData } from "./tenant-data.js";

const flags = (disabled?: RedactionCategory | "all") => Object.fromEntries(
  REDACTION_CATEGORIES.map(category => [category, disabled !== "all" && disabled !== category]),
) as RedactionCategories;
const redactSecrets = (text: string) => text.replace(/\bsk-contoso-[A-Za-z0-9]+\b/g, "[redacted-secret]");

const fixture = {
  users: { displayName: "Adele Vance", userPrincipalName: "adele.vance@contoso.com" },
  managedDevices: { deviceName: "CONTOSO-LT-0042", serialNumber: "CTSO-SN-0042", imei: "123456789012345", ipAddress: "192.0.2.42", wiFiMacAddress: "02:1B:44:11:3A:B7", ipAddressV6: "2001:db8::4242" },
  groups: { displayName: "Contoso Enrollment Review" },
  applications: { displayName: "Contoso Inventory Portal" },
  deviceCompliancePolicies: { displayName: "Contoso Compliance Baseline", storageRequireEncryption: true, settings: { settingValue: "Require encryption" } },
  deviceManagementScripts: { displayName: "Contoso Inventory Script", scriptContent: "Get-Item ContosoInventory\nGet-Date" },
  deviceHealthScripts: { displayName: "Contoso Inventory Check", detectionScriptContent: Buffer.from("Get-Item ContosoDetection").toString("base64"), remediationScriptContent: "Get-Item ContosoRemediation" },
  certificate: { subjectName: "CN=Contoso Enrollment", issuer: "CN=Contoso Controlling CA", thumbprint: "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6A1B2", serialNumber: "CTSO-CRT-042" },
  organization: { displayName: "Contoso Endpoint Administration", verifiedDomains: [{ name: "contoso.onmicrosoft.com" }, { name: "contoso-admin.example" }], id: "d3daa1fb-b66e-4400-8d55-834c5938b249" },
  namedLocations: { displayName: "Contoso East Annex" },
  authenticationMethodsPolicy: { passkeyEnabled: true, fido2Enabled: true, state: "enabled" },
};
const canaries: Record<RedactionCategory, readonly string[]> = {
  users: Object.values(fixture.users),
  devices: [fixture.managedDevices.deviceName],
  groups: [fixture.groups.displayName],
  apps: [fixture.applications.displayName],
  policies: [fixture.deviceCompliancePolicies.displayName],
  scripts: [...Object.values(fixture.deviceManagementScripts), ...Object.values(fixture.deviceHealthScripts)],
  certificates: Object.values(fixture.certificate),
  organization: [fixture.organization.displayName, ...fixture.organization.verifiedDomains.map(domain => domain.name), fixture.namedLocations.displayName],
  network: [fixture.managedDevices.ipAddress, fixture.managedDevices.wiFiMacAddress, fixture.managedDevices.ipAddressV6],
  hardwareIds: [fixture.managedDevices.serialNumber, fixture.managedDevices.imei],
  objectIds: [fixture.organization.id],
  posture: ['"passkeyEnabled":true', '"storageRequireEncryption":true', '"fido2Enabled":true'],
};
const values: RedactionValue[] = [];
collectRedactionValues(fixture, "", value => values.push(value));
const spellings = (value: string) => [...new Set([value, value.toLowerCase()].flatMap(form => [
  form, encodeURIComponent(form), Buffer.from(form).toString("base64"),
]))];

test("all category switches cover synthetic fields and use verified examples", () => {
  assert.deepEqual(Object.keys(canaries).sort(), [...REDACTION_CATEGORIES].sort());
  for (const category of REDACTION_CATEGORIES) {
    const example = REDACTION_EXAMPLES[category];
    const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
    const text = session.prepare({ prompt: JSON.stringify({ [example.field]: example.before }) }).prompt;
    assert.equal(JSON.parse(text)[example.field], example.after, category);
  }
  assert.ok(REDACTION_POSTURE_FIELDS.includes("authenticationMethodConfigurations"));
  assert.ok(REDACTION_POSTURE_FIELDS.includes("passkeyEnabled"));
});

for (const disabled of [undefined, ...REDACTION_CATEGORIES, "all"] as const) {
  test(`recording provider receives only allowed category data (${disabled ?? "all on"})`, async () => {
    const calls: LlmOptions[] = [];
    const base: RunLlmApi = {
      available: true,
      async complete(input) { calls.push(input); return { text: "Check DEVICE_1", model: "fixture" }; },
      async *stream() {},
    };
    const freeText = REDACTION_CATEGORIES.filter(category => category !== "posture")
      .flatMap(category => canaries[category].flatMap(spellings)).join("\n");
    const llm = withHostedRedaction(base, new HostedRedactionSession({ categories: flags(disabled), values, redactSecrets }));
    const answer = await llm.complete({
      prompt: fenceTenantData(fixture, "cache:tenant"),
      system: `Canary set\n${freeText}\npassword=sk-contoso-example123`,
    });
    const [call] = calls;
    assert.ok(call);
    for (const category of REDACTION_CATEGORIES) {
      for (const canary of canaries[category]) {
        const sent = category === "posture" ? call.prompt : call.system!;
        for (const spelling of category === "posture" ? [canary] : spellings(canary)) {
          assert.equal(sent.includes(spelling), disabled === "all" || disabled === category, `${category} ${spelling}`);
        }
      }
    }
    assert.ok(!call.system!.includes("sk-contoso-example123"));
    assert.equal(answer.text, disabled === "devices" || disabled === "all" ? "Check DEVICE_1" : "Check CONTOSO-LT-0042");
    if (disabled !== "scripts" && disabled !== "all") {
      assert.match(call.prompt, /"withheld":"script body","sha256":"[0-9a-f]{64}","bytes":\d+,"lines":2/);
    }
    if (disabled === "posture") assert.match(call.prompt, /Require encryption/);
  });
}

test("longest value wins, stored pseudonyms survive recreation, and tool JSON receives local values", async () => {
  let stored: RedactionEntry[] = [];
  const config = { categories: flags(), redactSecrets, load: () => stored, save: (entries: RedactionEntry[]) => { stored = entries; } };
  const initial = new HostedRedactionSession(config);
  const first = initial.prepare({
    prompt: JSON.stringify({ users: [{ displayName: "Adele" }, { displayName: 'Adele "Vance"' }] }),
    system: "aDeLe and adele%20%22vance%22",
  });
  assert.equal(first.system, "USER_1 and USER_2");
  const next = new HostedRedactionSession(config);
  assert.equal(next.prepare({ prompt: 'Adele "Vance"' }).prompt, "USER_2");
  const reply = next.restore('{"tool":"query_cache","params":{"where":{"displayName":"USER_2"}}}');
  assert.equal(JSON.parse(reply).params.where.displayName, 'Adele "Vance"');
  assert.equal(next.restore("USER_999"), "USER_999");
});

test("restores Graph path and filter values using the destination syntax", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  session.prepare({ prompt: '{"userPrincipalName":"adele.o\'vance@contoso.com"}' });
  const reply = session.restore(
    JSON.stringify({ tool: "graph_get", params: { path: "/users/USER_1", query: { $filter: "userPrincipalName eq 'USER_1'" } } }),
  );
  assert.equal(JSON.parse(reply).params.path, "/users/adele.o'vance%40contoso.com");
  assert.equal(JSON.parse(reply).params.query.$filter, "userPrincipalName eq 'adele.o''vance@contoso.com'");
});

test("streaming holds back partial placeholders and derives deltas from restored text", async () => {
  const mock: RunLlmApi = {
    available: true,
    async complete() { throw new Error("Unexpected complete"); },
    async *stream() {
      yield { accumulated: "Look at DEV", delta: "Look at DEV", model: "fixture", done: false };
      yield { accumulated: "Look at DEVICE_1", delta: "ICE_1", model: "fixture", done: false };
      yield { accumulated: "Look at DEVICE_1.", delta: ".", model: "fixture", done: true };
    },
  };
  const llm = withHostedRedaction(mock, new HostedRedactionSession({ categories: flags(), redactSecrets }));
  const chunks = [];
  for await (const chunk of llm.stream({ prompt: JSON.stringify(fixture.managedDevices) })) chunks.push(chunk);
  assert.deepEqual(chunks.map(chunk => chunk.delta), ["Look at ", "", "CONTOSO-LT-0042."]);
});

test("canonical residue blocks the call when it cannot be replaced safely", async () => {
  let invoked = false;
  const mock: RunLlmApi = {
    available: true,
    async complete() { invoked = true; return { text: "", model: "fixture" }; },
    async *stream() {},
  };
  const llm = withHostedRedaction(mock, new HostedRedactionSession({ categories: flags(), values, redactSecrets }));
  await assert.rejects(llm.complete({ prompt: "CONTO&#83;O-LT-0042" }), HostedRedactionResidueError);
  await assert.rejects(llm.complete({ prompt: "%7B%22passkeyEnabled%22%3Atrue%7D" }), HostedRedactionResidueError);
  assert.equal(invoked, false);
});

for (const path of ["template", "script"] as const) {
  test(`every category switch is enforced at the ${path} agent model boundary`, async () => {
    const serialized = JSON.stringify(fixture);
    const encoded = REDACTION_CATEGORIES.filter(category => category !== "posture")
      .flatMap(category => canaries[category].flatMap(spellings)).join("\n");
    for (const disabled of [undefined, ...REDACTION_CATEGORIES, "all"] as const) {
      const calls: LlmOptions[] = [];
      const llm = withHostedRedaction({
        available: true,
        async complete(options) { calls.push(options); return { text: "Reviewed DEVICE_1", model: "fixture" }; },
        async *stream() {},
      }, new HostedRedactionSession({ categories: flags(disabled), values, redactSecrets }));
      const agent = {
        id: "contoso-redaction-test", slug: "contoso-redaction-test", name: "Contoso Review",
        description: "Review cached device information.", version: "1.0.0", category: "devices", mode: "read", scopes: [],
      };
      const ctx = {
        agent, providerId: "anthropic", realWrites: false,
        graph: { request: async () => ({ value: [fixture] }) },
        llm, log: () => undefined, step: async (_label: string, _detail: string, work: () => Promise<unknown>) => work(),
      } as unknown as RunContext;
      if (path === "template") {
        const manifest = parseAgentTemplate(JSON.stringify({
          descriptor: agent,
          skills: [
            { id: "rows", format: "graph", label: "Read rows", settings: { method: "GET", path: "/users" } },
            { id: "review", format: "llm", label: "Review rows", settings: { prompt: "{{ rows.output }}", system: encoded, maxTokens: 100 } },
          ],
          definition: { triggers: [{ id: "manual", kind: "manual" }], result: { summary: "{{ review.output.text }}" } },
        }));
        const result = await runAgentTemplate(manifest, ctx);
        assert.equal(result.summary, disabled === "devices" || disabled === "all" ? "Reviewed DEVICE_1" : "Reviewed CONTOSO-LT-0042");
      } else {
        const result = await createSandboxBroker({ agent: ctx.agent, ctx }).handle({
          id: "fixture", method: "llm.complete", params: { prompt: serialized, system: encoded },
        });
        assert.ok(result.ok, JSON.stringify(result));
        assert.deepEqual(result.result, { text: disabled === "devices" || disabled === "all" ? "Reviewed DEVICE_1" : "Reviewed CONTOSO-LT-0042", model: "fixture" });
      }
      assert.equal(calls.length, 1);
      const call = calls[0]!;
      for (const category of REDACTION_CATEGORIES) {
        for (const canary of canaries[category]) {
          const sent = category === "posture" ? call.prompt : call.system!;
          for (const spelling of category === "posture" ? [canary] : spellings(canary)) {
            assert.equal(sent.includes(spelling), disabled === "all" || disabled === category, `${path}: ${category} ${spelling}`);
          }
        }
      }
    }
  });
}

test("prepares a 20 KB prompt against 20,000 cached values within the cold and warm budgets", t => {
  const kinds = ["USER", "DEVICE", "GROUP"] as const;
  const cachedValues = Array.from({ length: 20_000 }, (_, i) => ({
    kind: kinds[i % kinds.length]!,
    value: `Contoso ${kinds[i % kinds.length]} ${i.toString().padStart(5, "0")}`,
  }));
  const session = new HostedRedactionSession({ categories: flags(), values: cachedValues, redactSecrets });
  const prefix = "Review Contoso DEVICE 00001. ";
  const prompt = prefix.padEnd(20_000, " Check the available evidence.");
  for (const [phase, limit] of [["cold", 5_000], ["warm", 1_000]] as const) {
    const start = performance.now();
    const prepared = session.prepare({ prompt });
    const elapsed = performance.now() - start;
    t.diagnostic(`${phase} prepare: ${elapsed.toFixed(1)} ms`);
    assert.match(prepared.prompt, /^Review DEVICE_1\./);
    assert.ok(elapsed < limit, `${phase} prepare took ${elapsed.toFixed(1)} ms (budget ${limit} ms)`);
  }
});

test("rebuilds matchers when the tenant cache or the saved map changes", () => {
  let cached = [{ kind: "DEVICE" as const, value: "CONTOSO-LT-0001" }];
  let loaded = [{ kind: "GROUP" as const, value: "Contoso Pilot North", token: "GROUP_1" }];
  const session = new HostedRedactionSession({ categories: flags(), values: () => cached, load: () => loaded, redactSecrets });
  assert.equal(session.prepare({ prompt: "CONTOSO-LT-0001 Contoso Pilot North" }).prompt, "DEVICE_1 GROUP_1");
  cached = [{ kind: "DEVICE", value: "CONTOSO-LT-0002" }];
  loaded = [...loaded, { kind: "GROUP", value: "Contoso Pilot South", token: "GROUP_2" }];
  assert.equal(session.prepare({ prompt: "CONTOSO-LT-0002 Contoso Pilot South" }).prompt, "DEVICE_2 GROUP_2");
});
