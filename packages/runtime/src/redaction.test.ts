import { parseAgentTemplate, runAgentTemplate } from "./agent-template.js";
import { createSandboxBroker } from "./sandbox-broker.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REDACTION_CATEGORIES, REDACTION_EXAMPLES, type LlmOptions, type RedactionCategories, type RedactionCategory, type RedactionDisclosure, type RunLlmApi, type RunContext,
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
  registrations: [{ isMfaRegistered: true, isMfaCapable: false, isPasswordlessCapable: null }],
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
  posture: ['"passkeyEnabled":true', '"storageRequireEncryption":true', '"fido2Enabled":true',
    '"isMfaRegistered":true', '"isMfaCapable":false', '"isPasswordlessCapable":null'],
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

test("posture withholds registration details without hiding counts or unrelated flags", () => {
  const details = {
    isMfaRegistered: false, isMfaCapable: true, isPasswordlessCapable: null,
    isSsprEnabled: true, isSsprRegistered: true, isSsprCapable: false,
    isSystemPreferredAuthenticationMethodEnabled: true, methodsRegistered: ["mobilePhone"],
    methodsEnabled: ["mobilePhone"], methodsTargeted: ["softwareOneTimePasscode"],
    methodsReady: ["voice"], methodsActive: ["phone"],
    systemPreferredAuthenticationMethods: ["push"], userPreferredMethodForSecondaryAuthentication: "sms",
    defaultMfaMethod: "sms", isAdmin: false,
  };
  const counts = { mfaRegisteredCount: 18, mfaCapableCount: 9, totalUserCount: 20, isMfaRegistered: { true: 18, false: 2 } };
  const other = { isEnabled: true, isRegistered: false, isCapable: false, isAdmin: true };
  const payload = {
    rows: [details, { ISMFACAPABLE: "false" }], counts, other,
    embedded: JSON.stringify({ credentialUserRegistrationDetails: [other] }),
  };
  const prompt = JSON.stringify(payload);
  const system = JSON.stringify({ isMfaRegistered: null });
  const disclosure: RedactionDisclosure = { calls: [], replacements: [] };
  const session = new HostedRedactionSession({ categories: flags("users"), redactSecrets, disclosure });
  const sent = session.prepare({ prompt, system });
  const masked = (row: object) => Object.fromEntries(Object.keys(row).map(key => [key, "[withheld: posture]"]));
  assert.deepEqual(JSON.parse(sent.prompt), {
    rows: [masked(details), masked({ ISMFACAPABLE: false })], counts, other,
    embedded: JSON.stringify({ credentialUserRegistrationDetails: [masked(other)] }),
  });
  assert.equal(sent.system, '{"isMfaRegistered":"[withheld: posture]"}');
  assert.equal(disclosure.withheld, Object.keys(details).length + Object.keys(other).length + 2);
  assert.deepEqual(disclosure.replacements, []);
  assert.deepEqual(new HostedRedactionSession({ categories: flags("posture"), redactSecrets }).prepare({ prompt, system }), { prompt, system });
  const legacy = { "@odata.context": "$metadata#reports/credentialUserRegistrationDetails", value: [{ ...other, authMethods: ["sms"] }] };
  const page = JSON.parse(session.prepare({ prompt: JSON.stringify(legacy) }).prompt);
  assert.deepEqual(page.value, legacy.value.map(masked));
  const invalidCounts = { isMfaCapable: { true: "person", false: 2 }, isSsprEnabled: { user: 1 } };
  assert.deepEqual(JSON.parse(session.prepare({ prompt: JSON.stringify(invalidCounts) }).prompt), masked(invalidCounts));
});

test("person cues separate names from adjacent actions and keep distinct people apart", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const prompt = "Mark White and Ana María García signed in. Show me Grant McDonald’s devices.\nUser: София Петрова";
  const sent = session.prepare({ prompt, system: "Compare MARK WHITE with grant mcdonald." });
  assert.equal(sent.prompt, "USER_1 and USER_2 signed in. Show me USER_3’s devices.\nUser: USER_4");
  assert.equal(sent.system, "Compare USER_1 with USER_3.");
  assert.equal(session.restore(sent.prompt), prompt);
});

test("notes can contain escaped line breaks, decomposed accents and registration JSON after prose", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const name = "Ame\u0301lie Lefevre";
  const prompt = JSON.stringify({ note: `Support ticket\n${name} needs access.\nReport: {"isMfaRegistered":true,"isMfaCapable":false}` });
  const sent = session.prepare({ prompt, system: "Look up Jane Doe vs Maria Garcia." });
  assert.equal(JSON.parse(sent.prompt).note, 'Support ticket\nUSER_1 needs access.\nReport: {"isMfaRegistered":"[withheld: posture]","isMfaCapable":"[withheld: posture]"}');
  assert.equal(session.restore("USER_1"), name);
  assert.equal(sent.system, "Look up USER_2 vs USER_3.");
});

test("encoded name spellings share one token without changing the surrounding text", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const prompt = "Check Priya\u00a0Kapoor's sign-in problem. Ask Pri\u00adya Kapoor or Priya&nbsp;Kapoor.";
  const system = JSON.stringify({ notes: ["For Priya&#160;Kapoor.", "Ask Pr\u200biya Kapo&#111;r."] });
  const sent = session.prepare({ prompt, system });
  assert.equal(sent.prompt, "Check USER_1's sign-in problem. Ask USER_1 or USER_1.");
  assert.deepEqual(JSON.parse(sent.system!), { notes: ["For USER_1.", "Ask USER_1."] });
  assert.equal(session.restore("USER_1"), "Priya Kapoor");
  assert.equal(session.prepare({ prompt: "Find Nor&#97; Walsh." }).prompt, "Find USER_2.");
  assert.equal(session.prepare({ prompt: "Find Nor&amp;#97;%2520Walsh." }).prompt, "Find USER_2.");
  assert.equal(session.prepare({ prompt: "Check priya\tKapoor." }).prompt, "Check USER_1.");
  assert.equal(session.prepare({ prompt: "Review Contoso\u202fFalcon. How do I deploy it?" }).prompt,
    "Review USER_3. How do I deploy it?");
  const url = "Explain https://learn.example/?q=for%20Fabrikam%20Falcon&tag=A%20B";
  assert.equal(session.prepare({ prompt: url }).prompt, "Explain https://learn.example/?q=for%20USER_4&tag=A%20B");
  assert.equal(session.prepare({ prompt: "Ask %C3%89lise%20Dubois." }).prompt, "Ask USER_5.");
  assert.equal(session.restore("USER_5"), "Élise Dubois");
  assert.deepEqual(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt, system }), { prompt, system });
});

test("pasted rows, wrapped repetitions and form queries keep unrelated fields unchanged", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const suffix = "한국".normalize("NFD");
  const prompt = "First\tLast\tPhone\r\nPriya\tKapoor\t\r\nLee\tChan\t\t42\n" + suffix;
  assert.equal(session.prepare({ prompt }).prompt, "First\tLast\tPhone\r\nUSER_1\t\r\nUSER_2\t\t42\n" + suffix);
  const wrapped = "Ask Priya\r\nKapoor, priya  kapoor, Priya\t\tKapoor and Priya\u00a0 Kapoor.";
  assert.equal(session.prepare({ prompt: wrapped }).prompt, "Ask USER_1, USER_1, USER_1 and USER_1.");
  assert.equal(session.restore("USER_1 / USER_2"), "Priya Kapoor / Lee Chan");
  const query = "https://learn.example/?q=for+Fabrikam+Falcon&n=a+b";
  assert.equal(session.prepare({ prompt: query }).prompt, "https://learn.example/?q=for+USER_3&n=a+b");
  assert.equal(session.prepare({ prompt: "Alice\nSmith" }).prompt, "Alice\nSmith");
  assert.equal(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt }).prompt, prompt);
});

test("tab-separated full names stay distinct, even with other columns in the row", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const first = "Priya Kapoor\tErik Holm";
  const second = "Priya Kapoor\tErik Holm\tBerlin";
  assert.equal(session.prepare({ prompt: first }).prompt, "USER_1\tUSER_2");
  assert.equal(session.prepare({ prompt: second }).prompt, "USER_1\tUSER_2\tBerlin");
  assert.equal(session.restore("USER_2, USER_1"), "Erik Holm, Priya Kapoor");
  assert.equal(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt: second }).prompt, second);
});

test("compound given names and surnames stay masked across cells in Chat and typed Nova", () => {
  for (const [row, fullName, suffix] of [
    ["Anna Maria\tKapoor", "Anna Maria Kapoor", ""],
    ["Ana\tGarcía López", "Ana García López", ""],
    ["María José\tGarcía", "María José García", ""],
    ["Priya\tKapoor Singh", "Priya Kapoor Singh", "\t42"],
    ["Jean Pierre\tDubois", "Jean Pierre Dubois", "\tSales"],
    ["Priya\tKapoor", "Priya Kapoor", ""],
  ] as const) {
    for (const encode of [(s: string) => s, (s: string) => JSON.stringify({ currentRequest: s })]) {
      const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
      const header = "First\tLast\r\n";
      const prompt = encode(header + row + suffix);
      const sent = session.prepare({ prompt }).prompt;
      assert.equal(sent, encode(header + "USER_1" + suffix));
      assert.equal(session.restore(sent), encode(header + fullName + suffix));
      assert.equal(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt }).prompt, prompt);
    }
  }
});

test("other export columns do not expose part of a name in Chat or typed Nova", () => {
  for (const [row, masked, restored] of [
    ["1001\tAnna Maria\tKapoor", "1001\tUSER_1", "1001\tAnna Maria Kapoor"],
    ["Anna Maria\tKapoor\tHuman Resources", "USER_1\tHuman Resources", "Anna Maria Kapoor\tHuman Resources"],
    ["Ana\tGarcía López\tHuman Resources", "USER_1\tHuman Resources", "Ana García López\tHuman Resources"],
    ["Anna Maria\tKapoor\tuser1@example.test", "USER_2\tUSER_1", "Anna Maria Kapoor\tuser1@example.test"],
    ["user1@example.test\tAna\tGarcía López", "USER_1\tUSER_2", "user1@example.test\tAna García López"],
    ["1001\tPriya\tKapoor\t42", "1001\tUSER_1\t42", "1001\tPriya Kapoor\t42"],
    ["Priya Kapoor\tErik Holm\tAnna Maria\tKapoor", "USER_1\tUSER_2\tUSER_3", "Priya Kapoor\tErik Holm\tAnna Maria Kapoor"],
  ] as const) {
    for (const encode of [(s: string) => s, (s: string) => JSON.stringify({ currentRequest: s })]) {
      const disclosure: RedactionDisclosure = { calls: [], replacements: [] };
      const session = new HostedRedactionSession({ categories: flags(), redactSecrets, disclosure });
      const prompt = encode("Export\n" + row);
      const sent = session.prepare({ prompt }).prompt;
      assert.equal(sent, encode("Export\n" + masked));
      assert.equal(session.restore(sent), encode("Export\n" + restored));
      assert.deepEqual(disclosure.replacements.map(entry => entry.token).sort(), masked.match(/USER_\d+/g)?.sort());
      assert.equal(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt }).prompt, prompt);
    }
  }
});

test("repeated display names and longer runs of name cells leave no part visible", () => {
  for (const row of [
    "Priya Kapoor\tPriya\tKapoor",
    "Priya Kapoor\tKapoor\tPriya",
    "Priya\tKapoor\tPriya Kapoor",
    "user1@example.test\tPriya Kapoor\tPriya\tKapoor",
    "1001\tAnna Maria Kapoor\tAnna Maria\tKapoor\tHuman Resources",
    "Ana García López\tGarcía López\tAna",
    "Jean\tPierre\tDubois\tSales",
    "Berlin\tAnna Maria\tKapoor",
    "New York\tPriya\tKapoor",
  ]) {
    for (const encode of [(s: string) => s, (s: string) => JSON.stringify({ currentRequest: s })]) {
      const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
      const prompt = encode(row);
      const sent = session.prepare({ prompt }).prompt;
      assert.doesNotMatch(sent, /Priya|Kapoor|Anna|Maria|Ana|García|López|Jean|Pierre|Dubois|user1@example\.test/, row);
      if (row === "Priya Kapoor\tPriya\tKapoor") assert.equal(sent, encode("USER_1\tUSER_1"));
      assert.equal(session.restore(sent).replace(/\\t|\t/g, " "), encode(row.replaceAll("\t", " ")), row);
    }
  }
});

test("tab-separated names in a quoted JSON export or Nova field keep the original quoting", () => {
  const record = (text: string) => JSON.stringify({ note: text, path: "C:\\temp\\new" });
  for (const wrap of [
    (s: string) => JSON.stringify(s),
    (s: string) => JSON.stringify(JSON.stringify(s)),
    (s: string) => JSON.stringify({ currentRequest: s }),
    (s: string) => JSON.stringify({ currentRequest: "Check " + s }),
  ]) {
    const prompt = wrap(record("Anna Maria\tKapoor\tuser1@example.test"));
    const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
    const sent = session.prepare({ prompt }).prompt;
    assert.equal(sent, wrap(record("USER_2\tUSER_1")));
    assert.equal(session.restore(sent), wrap(record("Anna Maria Kapoor\tuser1@example.test")));
    const plain = new HostedRedactionSession({ categories: flags(), redactSecrets });
    assert.equal(plain.prepare({ prompt: wrap(record("Priya Kapoor")) }).prompt, wrap(record("USER_1")));
    assert.equal(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt }).prompt, prompt);
  }
});

test("literal backslashes in a JSON path are not spreadsheet boundaries", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const prompt = JSON.stringify({ currentRequest: "C:\\temp\\new for Priya Kapoor" });
  const sent = session.prepare({ prompt }).prompt;
  assert.equal(sent, JSON.stringify({ currentRequest: "C:\\temp\\new for USER_1" }));
  assert.equal(session.restore(sent), prompt);
});

test("typed Nova keeps separate pseudonyms for two people in adjacent cells", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const prompt = JSON.stringify({ currentRequest: "for Priya Kapoor\tErik Holm\tBerlin" });
  const sent = session.prepare({ prompt }).prompt;
  assert.equal(sent, JSON.stringify({ currentRequest: "for USER_1\tUSER_2\tBerlin" }));
  assert.equal(session.restore(sent), prompt);
});

test("a known group can wrap across lines or tabs independently of the Users switch", () => {
  const values: RedactionValue[] = [{ kind: "GROUP", value: "Sales Berlin" }];
  const prompt = "Sales\nBerlin and Sales\t\tBerlin";
  const session = new HostedRedactionSession({ categories: flags("users"), values, redactSecrets });
  assert.equal(session.prepare({ prompt }).prompt, "GROUP_1 and GROUP_1");
  assert.equal(session.restore("GROUP_1"), "Sales Berlin");
  assert.equal(new HostedRedactionSession({ categories: flags("groups"), values, redactSecrets }).prepare({ prompt }).prompt, prompt);
});

test("posture redaction preserves quoting in JSON copied from logs", () => {
  const item = { isMfaRegistered: false, note: 'stray } " and [', isMfaCapable: true };
  for (const data of [item, [item]]) {
    const prompt = "Payload " + JSON.stringify(JSON.stringify(data)) + " (logged)";
    const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
    const output = session.prepare({ prompt }).prompt;
    const safe = { ...item, isMfaRegistered: "[withheld: posture]", isMfaCapable: "[withheld: posture]" };
    assert.equal(output, "Payload " + JSON.stringify(JSON.stringify(Array.isArray(data) ? [safe] : safe)) + " (logged)");
    assert.equal(new HostedRedactionSession({ categories: flags("posture"), redactSecrets }).prepare({ prompt }).prompt, prompt);
    for (const prefix of ["  ", "\n\t"]) {
      const quoted = JSON.stringify(prefix + JSON.stringify(data));
      const twice = JSON.stringify(quoted);
      const sent = session.prepare({ prompt: quoted, system: twice });
      assert.deepEqual(JSON.parse(JSON.parse(sent.prompt)), Array.isArray(data) ? [safe] : safe);
      assert.equal(JSON.parse(sent.system!), sent.prompt);
    }
  }
});

test("uncached names in prose, tenant notes and system text share locally restorable user tokens", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  const prompt = "Can Zoë O’Neill and Anne-Marie de la Cruz sign in? Check Zoë O’Neill’s account.";
  const system = JSON.stringify({ notes: ["Assigned to İpek Yılmaz.", "Ask Jean-Luc Picard or Mary J. Watson.", "Zoë O’Neill"] });
  const sent = session.prepare({ prompt, system });
  assert.equal(sent.prompt, "Can USER_1 and USER_2 sign in? Check USER_1’s account.");
  assert.deepEqual(JSON.parse(sent.system!), { notes: ["Assigned to USER_3.", "Ask USER_4 or USER_5.", "USER_1"] });
  assert.equal(session.restore(sent.prompt), prompt);
  assert.equal(session.restore(sent.system!), system);
  assert.equal(session.prepare({ prompt: "zoë o’neill / Anne-Marie%20de%20la%20Cruz" }).prompt, "USER_1 / USER_2");
  assert.deepEqual(new HostedRedactionSession({ categories: flags("users"), redactSecrets }).prepare({ prompt, system }), { prompt, system });
});

test("name detection keeps common admin phrases, commands and known non-user objects intact", () => {
  const prompt = [
    "Show me Microsoft Entra ID, Conditional Access, Windows Hello for Business and Security Defaults.",
    "Check Microsoft Graph, Azure Active Directory, Global Administrator and Privileged Role Administrator.",
    "Review Sign-in Logs, Device Compliance, User Registration Details, Temporary Access Pass and Company Portal.",
    "List Enterprise Applications and Service Principals. Compare Windows Update and Microsoft Defender for Endpoint.",
    "Check Google Chrome and Adobe Acrobat. Review Project Falcon in the Help Desk.",
    "Use Claude Code or GitHub Copilot. Read the PowerShell script and run Get-MgUser.",
    "Microsoft Release Communications is unavailable. Try Fresh Start or Wipe. Read Splashtop.",
    "Alice\nSmith\nUSER_3 DEVICE_2 POLICY_1",
  ].join("\n");
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  assert.equal(session.prepare({ prompt }).prompt, prompt);
  const cached: RedactionValue[] = [{ kind: "APP", value: "Fabrikam Orion" }];
  const input = { prompt: '{"groupName":"Phoenix Delta"}', system: "Check Fabrikam Orion and Phoenix Delta." };
  const known = (disabled?: RedactionCategory) => new HostedRedactionSession({ categories: flags(disabled), values: cached, redactSecrets }).prepare(input);
  assert.equal(known().system, "Check APP_1 and GROUP_1.");
  assert.equal(known("apps").system, "Check Fabrikam Orion and GROUP_1.");
  assert.deepEqual(known("groups"), { prompt: input.prompt, system: "Check APP_1 and Phoenix Delta." });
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

test("restores Microsoft admin Graph literals without injecting a second query parameter", () => {
  const session = new HostedRedactionSession({ categories: flags(), redactSecrets });
  session.prepare({ prompt: JSON.stringify({ userPrincipalName: "o'neal&x=y@example.invalid" }) });
  const reply = session.restore(JSON.stringify({ tool: "microsoft_graph_get", params: {
    relativeUrl: "/users?$filter=userPrincipalName eq 'USER_1'",
  } }));
  assert.equal(JSON.parse(reply).params.relativeUrl, "/users?$filter=userPrincipalName eq 'o%27%27neal%26x%3Dy%40example.invalid'");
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
  await assert.rejects(llm.complete({ prompt: "%7B%22isMfaCapable%22%3Afalse%7D" }), HostedRedactionResidueError);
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

test("learning a new prose name does not rebuild the tenant matchers", () => {
  let reads = 0;
  const cached: RedactionValue[] = [{ kind: "DEVICE", get value() { reads++; return "CONTOSO-LT-042"; } }];
  const session = new HostedRedactionSession({ categories: flags(), values: cached, redactSecrets });
  assert.equal(session.prepare({ prompt: "Check Priya Kapoor." }).prompt, "Check USER_1.");
  assert.ok(reads > 0);
  reads = 0;
  assert.equal(session.prepare({ prompt: "Check Nora Walsh and Priya Kapoor." }).prompt, "Check USER_2 and USER_1.");
  assert.equal(reads, 0);
  assert.equal(session.prepare({ prompt: "CONTOSO-LT-042 and Nora Walsh." }).prompt, "DEVICE_1 and USER_2.");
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
