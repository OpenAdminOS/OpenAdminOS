import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { buildAudit } from "./access.mjs";
import { collectEvidence } from "./collect.mjs";

const resultIndex = process.argv.indexOf("--result");
const resultPath = resultIndex >= 0 ? process.argv[resultIndex + 1] : undefined;
const brokerDir = process.env.OPENADMINOS_BROKER_DIR;
if (!resultPath || !brokerDir) throw new Error("Start this agent through the OpenAdminOS MXC broker.");

let nextId = 0;
async function broker(method, params) {
  const id = `request-${++nextId}`;
  const request = join(brokerDir, `${id}.request.json`);
  const response = join(brokerDir, `${id}.response.json`);
  await writeFile(`${request}.tmp`, JSON.stringify({ id, method, params }));
  await rename(`${request}.tmp`, request);
  while (true) {
    let payload;
    try {
      payload = JSON.parse(await readFile(response, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await delay(10);
      continue;
    }
    await unlink(response);
    if (payload.id !== id) throw new Error("Unexpected broker response ID.");
    if (!payload.ok) throw Object.assign(new Error(payload.error.message), { brokerRequestId: id });
    return payload.result;
  }
}

const settings = process.env.OPENADMINOS_AGENT_SETTINGS ? JSON.parse(process.env.OPENADMINOS_AGENT_SETTINGS) : {};
const now = Date.now();
const evidence = await collectEvidence(request => broker("graph.request", request), settings, { now });
const result = buildAudit(evidence, settings, now);
const figures = result.summary;
const fallback = `Server wipe exposure: ${figures.serverWipePrincipals} principals. Critical paths: ${figures.criticalPaths}. Coverage gaps: ${figures.coverageGaps}.`;
let summary = fallback;
try {
  const answer = await broker("llm.complete", {
    system: "Summarize the supplied figures. Use only these figures. Include coverage gaps.",
    prompt: JSON.stringify(figures),
    maxTokens: 200,
  });
  if (typeof answer?.text === "string" && answer.text.trim()) summary = answer.text.trim();
} catch {
  await broker("log", { level: "warn", message: "Model summary unavailable. Displaying computed figures." });
}
await writeFile(resultPath, JSON.stringify({ summary, result }));
