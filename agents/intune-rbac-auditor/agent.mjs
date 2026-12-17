import { writeFile } from "node:fs/promises";
import { broker } from "./broker.mjs";
import { buildAudit } from "./access.mjs";
import { collectEvidence } from "./collect.mjs";

const resultIndex = process.argv.indexOf("--result");
const resultPath = resultIndex >= 0 ? process.argv[resultIndex + 1] : undefined;
const brokerDir = process.env.OPENADMINOS_BROKER_DIR;
if (!resultPath || !brokerDir) throw new Error("Start this agent through the OpenAdminOS MXC broker.");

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
