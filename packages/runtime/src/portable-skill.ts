import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DEVICE_HEALTH_QUESTIONS, type AgentRunResult, type DeviceHealthResult, type RunContext } from "@openadminos/agent-sdk";
import { runIsolatedPowerShell } from "./portable-sandbox.js";
import { fenceTenantData, stripTenantDataFences, withTenantDataInstructions } from "./tenant-data.js";

// This is a built-in package, not an interpreter for arbitrary skill directories.
// Review changes to the instructions, input fixture and executable bytes together.
const pins = {
  "SKILL.md": "777f4a26df910b613265e32c27fea1457a9680eef92cfd884353877d8a2d29df",
  "fixtures/devices.json": "8a99108ebd50b1df0a241e95ac559fa06154a6239ac405061880accc4c4d3181",
  "references/contract.md": "b10b97ab1e929a9b72a53f365d7a79bc725ee1bb5a7efd6ce18655bdd9573abc",
  "scripts/compliance.ps1": "da41ec8ad0520a5b3cef6e95997e3511a75c9b28bc9bc932f813d3960d04bf19",
  "scripts/stale-sync.ps1": "93c6d1d396db8afd308d9b161d3557d8a68974aeb0174ce64dc3423e3f3f3e2d",
} as const;
type FileName = keyof typeof pins;
type Skill = Readonly<{
  digest: string;
  files: readonly Readonly<{ name: FileName; content: string }>[];
}>;
const verified = new WeakSet<Skill>();
const integrityError = "The bundled Intune device health skill is missing or changed. Reinstall OpenAdminOS to restore the reviewed files.";

export function loadPortableSkill(directory: string): Skill {
  const names = Object.keys(pins) as FileName[];
  const digest = createHash("sha256");
  try {
    for (const subdir of ["", "fixtures", "references", "scripts"]) {
      const path = join(directory, subdir);
      if (!lstatSync(path).isDirectory()) throw new Error();
      const expected = new Set(names.filter(name => !subdir || name.startsWith(subdir + "/"))
        .map(name => name.split("/")[subdir ? 1 : 0]!));
      const entries = readdirSync(path);
      if (entries.length !== expected.size || entries.some(entry => !expected.has(entry))) throw new Error();
    }
    const files = names.map(name => {
      const path = join(directory, name);
      if (!lstatSync(path).isFile()) throw new Error();
      const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > 64 * 1024) throw new Error();
        const bytes = readFileSync(fd);
        const actual = createHash("sha256").update(bytes).digest("hex");
        if (actual !== pins[name]) throw new Error();
        digest.update(name + "\0" + actual + "\n");
        return Object.freeze({ name, content: bytes.toString("utf8") });
      } finally {
        closeSync(fd);
      }
    });
    const skill = Object.freeze({ digest: digest.digest("hex"), files: Object.freeze(files) });
    verified.add(skill);
    return skill;
  } catch {
    throw new Error(integrityError);
  }
}

function file(skill: Skill, name: FileName): string {
  return skill.files.find(entry => entry.name === name)!.content;
}

type PlanItem = { name: "stale-sync"; days: number } | { name: "compliance" };
type Device = { id: string; deviceName: string; lastSyncDateTime: string | null; complianceState: string };
type StaleSync = NonNullable<DeviceHealthResult["staleSync"]>;
type Counts = Record<string, number>;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function modelChoice(text: string): Record<string, unknown> | undefined {
  try {
    const choice: unknown = JSON.parse(text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? text);
    if (record(choice) && Object.keys(choice).length === 1) return choice;
  } catch {
    // Prose, a partial response and multiple JSON objects are invalid choices.
  }
}

function parsePlan(text: string): PlanItem[] | undefined {
  const plan = modelChoice(text);
  if (!Array.isArray(plan?.tools) || plan.tools.length > 2) return;
  const items: PlanItem[] = [];
  for (const tool of plan.tools) {
    if (!record(tool) || items.some(item => item.name === tool.name)) return;
    if (tool.name === "compliance" && Object.keys(tool).length === 1) {
      items.push({ name: "compliance" });
    } else if (tool.name === "stale-sync" && Object.keys(tool).length === 2 &&
        typeof tool.days === "number" && Number.isInteger(tool.days) && tool.days >= 1 && tool.days <= 3650) {
      items.push({ name: "stale-sync", days: tool.days });
    } else return;
  }
  return items;
}

async function ask(ctx: RunContext, system: string, prompt: string): Promise<string> {
  ctx.signal?.throwIfAborted();
  const reply = await ctx.llm.complete({
    system: withTenantDataInstructions(system), prompt, temperature: 0, maxTokens: 512, signal: ctx.signal,
  });
  ctx.signal?.throwIfAborted();
  return stripTenantDataFences(reply.text).replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").trim();
}

async function chooseChecks(ctx: RunContext, instructions: string, question: string): Promise<PlanItem[]> {
  // An explicit numeric day count is part of the user's request. A model
  // copying the example's default must not silently change the cutoff.
  const days = new Set(Array.from(question.matchAll(/(?:^|[\s(>:=])([+-]?\d+(?:[.,]\d+)?)\s*[+-]?\s*(?:days?|d)\b/gi),
    match => Number(match[1])));
  const [requested] = days;
  if (days.size > 1 || (requested !== undefined && (!Number.isInteger(requested) || requested < 1 || requested > 3650))) {
    throw new Error("Specify one sync threshold in whole days from 1 through 3650.");
  }
  const system = `${instructions}

Return one JSON object only. For sync use {"tools":[{"name":"stale-sync","days":${requested ?? 30}}]} with the requested days. For compliance use {"tools":[{"name":"compliance"}]}. For both include both objects in tools. For unsupported requests use {"tools":[]}. No other keys, commands or explanations.`;
  // The preset buttons promise specific checks. Verify those too, so a
  // syntactically valid but incomplete plan cannot silently skip a check.
  const preset = question === DEVICE_HEALTH_QUESTIONS.both ? ["stale-sync", "compliance"]
    : question === DEVICE_HEALTH_QUESTIONS.compliance ? ["compliance"]
    : question === DEVICE_HEALTH_QUESTIONS.stale ? ["stale-sync"] : undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const hint = (requested === undefined ? "" : ` Include stale-sync with days set to ${requested}.`) +
      (preset ? ` Include exactly these checks: ${preset.join(", ")}.` : "");
    const prompt = attempt ? `Reply again using exactly the JSON format in the instructions.${hint} Question: ${question}` : question;
    const items = parsePlan(await ask(ctx, system, prompt));
    if (!preset && items?.length === 0) throw new Error("Ask about stale device syncs, compliance counts or both. This skill cannot change devices.");
    if (items && (!preset || (items.length === preset.length && items.every(item => preset.includes(item.name)))) &&
        (requested === undefined || items.some(item => item.name === "stale-sync" && item.days === requested))) return items;
    if (!attempt) ctx.log("warn", "The model returned an invalid choice. Requesting the tool selection again.");
  }
  throw new Error("The model could not select a valid device check. Specify a whole number of days from 1 to 3650 or ask for compliance counts, then run again.");
}

const path = "/deviceManagement/managedDevices";
const select = "id,deviceName,lastSyncDateTime,complianceState";
const invalidPage = "Intune returned an incomplete or invalid device list. Retry the run to read all pages.";
const stateLabels: Record<string, string> = {
  compliant: "compliant", noncompliant: "noncompliant", conflict: "in conflict",
  error: "with errors", inGracePeriod: "in a grace period", configManager: "managed by Configuration Manager",
  unknown: "unknown",
};
const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:\d\d)$/;

function device(row: unknown): Device {
  if (!record(row) || typeof row.id !== "string" || !row.id) throw new Error(invalidPage);
  return {
    id: row.id,
    deviceName: typeof row.deviceName === "string" ? row.deviceName : "",
    lastSyncDateTime: typeof row.lastSyncDateTime === "string" && timestamp.test(row.lastSyncDateTime)
      ? row.lastSyncDateTime : null,
    complianceState: typeof row.complianceState === "string" && Object.hasOwn(stateLabels, row.complianceState)
      ? row.complianceState : "unknown",
  };
}

// The generic Graph adapter reads one page. Only the paging parameters may
// vary. Never follow a new endpoint or widen the reviewed projection.
function continuation(link: unknown): Record<string, string> {
  if (typeof link !== "string" || !URL.canParse(link)) throw new Error(invalidPage);
  const url = new URL(link);
  if (url.origin !== "https://graph.microsoft.com" || url.pathname !== "/beta" + path ||
      url.username || url.password || url.hash) throw new Error(invalidPage);
  const query: Record<string, string> = { $select: select };
  for (const [key, value] of url.searchParams) {
    if (key === "$select" && value === select) continue;
    if (!/^\$(?:skiptoken|skip|top)$/i.test(key) || !value || Object.hasOwn(query, key)) throw new Error(invalidPage);
    query[key] = value;
  }
  if (!Object.keys(query).some(key => /^\$skip(?:token)?$/i.test(key))) throw new Error(invalidPage);
  return query;
}

async function liveDevices(ctx: RunContext): Promise<Device[]> {
  let query: Record<string, string> = { $select: select };
  const rows: Device[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    ctx.signal?.throwIfAborted();
    const page = await ctx.graph.request({ method: "GET", path, query, signal: ctx.signal });
    ctx.signal?.throwIfAborted();
    if (!record(page) || !Array.isArray(page.value)) throw new Error(invalidPage);
    if (rows.length + page.value.length > 100_000) break;
    for (const row of page.value) rows.push(device(row));
    if (page["@odata.nextLink"] == null) return rows;
    query = continuation(page["@odata.nextLink"]);
    const token = JSON.stringify(query);
    if (seen.has(token)) throw new Error(invalidPage);
    seen.add(token);
  }
  throw new Error("The device list exceeded 1,000 pages or 100,000 devices. No partial counts were used. Review the full inventory in Intune.");
}

const invalidOutput = "PowerShell returned an invalid device report. Run the skill again after checking PowerShell in OpenAdminOS.";
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

async function toolOutput(ctx: RunContext, script: string, input: { devices: unknown[]; asOf?: string; days?: number }) {
  ctx.signal?.throwIfAborted();
  const text = await runIsolatedPowerShell(script, JSON.stringify(input), ctx.signal);
  ctx.signal?.throwIfAborted();
  let output: unknown;
  try { output = JSON.parse(text); } catch { throw new Error(invalidOutput); }
  if (!record(output) || output.total !== input.devices.length) throw new Error(invalidOutput);
  return output;
}

async function staleSync(ctx: RunContext, skill: Skill, rows: Device[], asOf: string, days: number): Promise<StaleSync> {
  const output = await toolOutput(ctx, file(skill, "scripts/stale-sync.ps1"), {
    asOf, days, devices: rows.map(({ lastSyncDateTime }) => ({ lastSyncDateTime })),
  });
  const { indices, stale, unknown } = output;
  if (Object.keys(output).length !== 5 || output.days !== days || !Array.isArray(indices) ||
      !count(stale) || !count(unknown) || stale !== indices.length || stale + unknown > rows.length) throw new Error(invalidOutput);
  const devices = indices.map((index, i) => {
    if (!count(index) || index >= rows.length || (i > 0 && index <= indices[i - 1])) throw new Error(invalidOutput);
    const { id, deviceName, lastSyncDateTime } = rows[index]!;
    if (!lastSyncDateTime) throw new Error(invalidOutput);
    return { id, deviceName, lastSyncDateTime };
  });
  return { days, stale, unknown, devices };
}

async function compliance(ctx: RunContext, skill: Skill, rows: Device[]): Promise<Counts> {
  const output = await toolOutput(ctx, file(skill, "scripts/compliance.ps1"), {
    devices: rows.map(({ complianceState }) => ({ complianceState })),
  });
  if (Object.keys(output).length !== 2 || !record(output.counts)) throw new Error(invalidOutput);
  const counts: Counts = {};
  for (const [state, value] of Object.entries(output.counts)) {
    if (!Object.hasOwn(stateLabels, state) || !count(value) || !value) throw new Error(invalidOutput);
    counts[state] = value;
  }
  if (Object.values(counts).reduce((a, b) => a + b, 0) !== rows.length) throw new Error(invalidOutput);
  return counts;
}

// Neither the counts nor the recommendation text come from the model. Offer
// only checks supported by the completed tools, never raw inventory rows.
async function suggestCheck(
  ctx: RunContext, question: string, sample: boolean, total: number, sync?: StaleSync, counts?: Counts,
): Promise<string> {
  if (!total) return "If you expected devices, verify the active organization and check the managed device list in Intune.";
  const options = new Map<string, string>();
  if (sync?.stale) options.set("stale-sync", sample
    ? "Compare the listed sync times with the sample date. A device exactly at the cutoff counts as stale."
    : "Review the last successful sync and enrollment status of each listed device in Intune before treating it as inactive.");
  if (sync?.unknown) options.set("unknown-sync",
    "Check the missing or unreliable sync times separately. Devices with unknown sync times are excluded from the stale count.");
  if (counts?.noncompliant) options.set("noncompliant", sample
    ? "Find the noncompliant device in the sample records. Its compliance state alone cannot identify the failing policy."
    : "Open a noncompliant device in Intune and review its per-setting compliance report to identify the failing requirement.");
  if (counts?.inGracePeriod) options.set("grace-period",
    "Review the grace period separately. A device still in its grace period has a distinct compliance state.");
  if (counts?.conflict || counts?.error) options.set("policy-status",
    "Check the per-setting compliance report for policy conflicts or evaluation errors.");
  if (counts?.unknown) options.set("unknown-compliance",
    "Check whether devices with unknown compliance have reported a policy evaluation. Their compliance is still undetermined.");
  if (counts?.configManager) options.set("configuration-manager",
    "Review the Configuration Manager compliance report for devices assessed there.");
  if (!options.size) return sync
    ? "All recorded syncs are inside the requested window. Review the threshold against your expected check-in frequency."
    : "All returned devices are marked compliant. Check that the assigned policies cover the requirements you intended.";
  const first = options.values().next().value!;
  if (options.size === 1) return first;
  const evidence = { sample, total, compliance: counts,
    staleSync: sync && { days: sync.days, stale: sync.stale, unknown: sync.unknown } };
  const system = `Select the most relevant next check for the question and results. Return exactly one JSON object with one key "id". Allowed replies:
${Array.from(options.keys(), id => JSON.stringify({ id })).join("\n")}
No explanations or other keys.`;
  let reply: string;
  try {
    reply = await ask(ctx, system, `${question}\n${fenceTenantData(evidence, "intune-device-health")}`);
  } catch {
    ctx.signal?.throwIfAborted();
    ctx.log("warn", "The model could not suggest a follow-up. Check the on-device provider before running again.");
    return `Model unavailable for the follow-up. OpenAdminOS suggests this check based on the results. ${first}`;
  }
  const id = modelChoice(reply)?.id;
  if (typeof id === "string" && options.has(id)) return options.get(id)!;
  ctx.log("warn", "The model did not select an available check. OpenAdminOS used the first check supported by the results.");
  return `OpenAdminOS fallback · ${first}`;
}

export async function runPortableSkill(ctx: RunContext, skill: Skill, sample: boolean): Promise<AgentRunResult> {
  ctx.signal?.throwIfAborted();
  if (!verified.has(skill)) throw new Error(integrityError);
  if (!sample && !ctx.agent.scopes.includes("DeviceManagementManagedDevices.Read.All")) {
    throw new Error("Intune device access is missing. Connect Intune and review DeviceManagementManagedDevices.Read.All before running this skill.");
  }
  if (!ctx.llm.available) throw new Error("Choose a connected model in Settings, then run the device check again.");
  const setting = ctx.settings?.question ?? "";
  if (typeof setting !== "string" || setting.length > 500) throw new Error("Enter a device health question of up to 500 characters.");
  const question = setting.trim() || DEVICE_HEALTH_QUESTIONS.stale;
  const instructions = file(skill, "SKILL.md");
  const plan = await ctx.step("Choose device checks", "The model selects read-only tools from SKILL.md.", () =>
    chooseChecks(ctx, instructions.split("## Run the checks")[0]!, question));
  ctx.signal?.throwIfAborted();
  const { asOf, rows } = await ctx.step(sample ? "Load sample devices" : "Read Intune managed devices",
    sample ? "Fixed fictional inventory. No Graph request." : "Read all pages from Microsoft Graph.", async () => {
      if (!sample) return { rows: await liveDevices(ctx), asOf: new Date().toISOString() };
      const fixture = JSON.parse(file(skill, "fixtures/devices.json")) as { asOf: string; devices: unknown[] };
      return { rows: fixture.devices.map(device), asOf: fixture.asOf };
    });
  const total = rows.length;
  const tools = plan.map(tool => tool.name);
  const findings: { staleSync?: StaleSync; compliance?: Counts } = {};
  const facts = [`${sample ? "Sample" : "Intune"} · ${total} managed device${total === 1 ? "" : "s"}.`];
  if (!total) facts.push("No devices were returned.");
  for (const tool of plan) {
    ctx.signal?.throwIfAborted();
    if (tool.name === "stale-sync") {
      const days = tool.days;
      const age = `${days} day${days === 1 ? "" : "s"}`;
      findings.staleSync = await ctx.step("Run stale-sync.ps1", `Check the last sync against ${age} in isolated PowerShell.`,
        () => staleSync(ctx, skill, rows, asOf, days));
      if (total) facts.push(`${findings.staleSync.stale} last synced at least ${age} ago. Unknown sync time for ${findings.staleSync.unknown}.`);
    } else {
      findings.compliance = await ctx.step("Run compliance.ps1", "Count compliance states in isolated PowerShell.",
        () => compliance(ctx, skill, rows));
      if (total) facts.push(Object.entries(findings.compliance).map(([state, n]) => `${n} ${stateLabels[state]}`).join(", ") + ".");
    }
    ctx.log("info", facts.at(-1)!);
  }

  const interpretation = await ctx.step("Suggest a next check", "Choose a follow-up supported by the PowerShell results.",
    () => suggestCheck(ctx, question, sample, total, findings.staleSync, findings.compliance));
  ctx.signal?.throwIfAborted();
  return {
    summary: `${facts.join(" ")}\n\nSuggested next check · ${interpretation}`,
    result: { kind: "intune-device-health", sample, asOf, total, tools, ...findings, interpretation } satisfies DeviceHealthResult,
  };
}
