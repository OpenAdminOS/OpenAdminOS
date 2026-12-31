import { load as parseYaml } from "js-yaml";

import type {
  AgentAuthor,
  AgentCategory,
  AgentConnectorRequirement,
  AgentMode,
  AgentExecution,
  AgentModule,
  AgentTier,
  RequiredEntraTier,
  AgentRunResult,
  GraphOperation,
  GraphStep,
  LlmStep,
  ManagedDeviceRecord,
  MapStep,
  ReadAgentModule,
  RunContext,
  AgentTemplate,
  TemplateSetting,
  ConnectorStep,
  TemplateStep,
  TransformStep,
  WriteAction,
  WriteAgentModule,
  WriteActionTemplate,
  WritePlan,
  WriteStep,
  WriteLimits,
} from "@openadminos/agent-sdk";
import {
  AVAILABLE_SERVICES,
  isDeviceCheck,
  DIRECTORY_PICKER_SCOPES,
  settingSelectionError,
  assertWritePlanLimits,
  scopesNotCoveredByServices,
  servicesForScopes,
  writeLimitsValidationIssue,
  type ServiceId,
} from "@openadminos/agent-sdk";

import { PROMPT_INSTRUCTION_ROOTS, renderDeep, renderTemplate, renderPromptTemplate, topBuckets, type TemplateContext } from "./template-engine.js";
import { stripTenantDataFences, withTenantDataInstructions } from "./tenant-data.js";
import { compactConditionalAccessPolicies } from "./ca-compact.js";
import { confirmationPhraseProblem } from "./confirmation-phrase.js";
import { requestWithReceipt } from "./graph-adapter.js";

export class ManifestValidationError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "ManifestValidationError";
    this.path = path;
  }
}

/**
 * Parse an agent template from YAML (or JSON) text. Throws
 * ManifestValidationError on schema violations.
 */
export function parseAgentTemplate(source: string): AgentTemplate {
  const raw = parseYaml(source);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ManifestValidationError("root", "manifest must be a YAML object");
  }
  const data = raw as Record<string, unknown>;

  const descriptor = requireObject(data, "descriptor");
  const skills = requireArray(data, "skills");
  const definition = requireObject(data, "definition");
  const execution =
    data.execution === undefined
      ? undefined
      : validateExecution(data.execution, "execution");

  for (const field of ["id", "name", "description", "version", "category", "mode"] as const) {
    if (typeof descriptor[field] !== "string" || (descriptor[field] as string).length === 0) {
      throw new ManifestValidationError(`descriptor.${field}`, "must be a non-empty string");
    }
  }
  if (descriptor.changes !== undefined && (typeof descriptor.changes !== "string" ||
      !descriptor.changes.trim() || descriptor.changes.length > 300)) {
    throw new ManifestValidationError("descriptor.changes", "must be a short summary of the update");
  }
  const mode = descriptor.mode;
  if (mode !== "read" && mode !== "write") {
    throw new ManifestValidationError(
      "descriptor.mode",
      `expected "read" or "write", got ${JSON.stringify(mode)}`,
    );
  }

  if (descriptor.tier !== undefined) {
    if (descriptor.tier !== "agent" && descriptor.tier !== "dashboard") {
      throw new ManifestValidationError(
        "descriptor.tier",
        `expected "agent" or "dashboard", got ${JSON.stringify(descriptor.tier)}`,
      );
    }
  }

  const limitsIssue = writeLimitsValidationIssue(descriptor.writeLimits, mode);
  if (limitsIssue) {
    throw new ManifestValidationError(`descriptor.${limitsIssue.path}`, limitsIssue.message);
  }

  if (descriptor.requiresEntraTier !== undefined) {
    const t = descriptor.requiresEntraTier;
    if (t !== "free" && t !== "p1" && t !== "p2") {
      throw new ManifestValidationError(
        "descriptor.requiresEntraTier",
        `expected "free", "p1", or "p2", got ${JSON.stringify(t)}`,
      );
    }
  }

  if (descriptor.services !== undefined) {
    const available = new Set<string>(AVAILABLE_SERVICES.map((service) => service.id));
    const services = descriptor.services;
    // An empty list is checked against the declared scopes once the
    // skills are parsed: only agents that read no Graph data may use it.
    if (!Array.isArray(services)) {
      throw new ManifestValidationError("descriptor.services", "must be a list of services");
    }
    for (const [index, service] of services.entries()) {
      if (typeof service !== "string" || !available.has(service)) {
        throw new ManifestValidationError(
          `descriptor.services[${index}]`,
          `expected one of ${[...available].map((id) => JSON.stringify(id)).join(", ")}, got ${JSON.stringify(service)}`,
        );
      }
    }
    if (new Set(services).size !== services.length) {
      throw new ManifestValidationError("descriptor.services", "must not list a service twice");
    }
  }

  if (skills.length === 0) {
    throw new ManifestValidationError("skills", "must contain at least one skill");
  }

  const validated: TemplateStep[] = skills.map((skill, idx) => {
    if (!skill || typeof skill !== "object" || Array.isArray(skill)) {
      throw new ManifestValidationError(`skills[${idx}]`, "must be an object");
    }
    return validateSkill(skill as Record<string, unknown>, `skills[${idx}]`, execution?.kind === "script");
  });

  const writeSteps = validated.filter(
    (step): step is WriteStep => step.format === "write",
  );
  if (mode === "write" && writeSteps.length === 0) {
    throw new ManifestValidationError(
      "skills",
      'write-mode agents must declare at least one step with format: "write"',
    );
  }
  if (mode === "read" && writeSteps.length > 0) {
    throw new ManifestValidationError(
      "skills",
      'read-mode agents cannot declare a write step; set descriptor.mode to "write"',
    );
  }
  if (writeSteps.length > 1 && execution?.kind !== "script") {
    throw new ManifestValidationError(
      "skills",
      "v0.1 supports at most one write step per agent template",
    );
  }

  // Read agents must declare a result template; write agents don't (the
  // runtime emits a standardised result from the apply phase).
  if (mode === "read") {
    if (!definition.result || typeof definition.result !== "object") {
      throw new ManifestValidationError("definition.result", "must be an object for read agents");
    }
    const resultDef = definition.result as Record<string, unknown>;
    if (typeof resultDef.summary !== "string") {
      throw new ManifestValidationError("definition.result.summary", "must be a string");
    }
  }

  validateSettingDefinitions(definition.settings);
  const template: AgentTemplate = {
    descriptor: descriptor as AgentTemplate["descriptor"],
    ...(execution ? { execution } : {}),
    skills: validated,
    definition: definition as AgentTemplate["definition"],
  };
  if (Array.isArray(descriptor.services)) {
    // Every declared scope must belong to a declared service, so run
    // preflight checks the services the agent really needs. Baseline
    // sign-in scopes, such as User.Read, need no service; a scope the
    // registry does not map is never covered.
    const services = descriptor.services as ServiceId[];
    const uncovered = scopesNotCoveredByServices(collectScopes(template), services);
    if (uncovered.length > 0) {
      const suggested = servicesForScopes(uncovered);
      const suggest = suggested.length > 0 ? `; these scopes belong to ${suggested.join(", ")}` : "";
      throw new ManifestValidationError(
        "descriptor.services",
        services.length === 0
          ? `must list at least one service when the agent declares Graph scopes (${uncovered.join(", ")})`
          : `[${services.join(", ")}] does not cover ${uncovered.join(", ")}${suggest}`,
      );
    }
  }
  return template;
}

function validateSettingDefinitions(raw: unknown) {
  if (raw === undefined) return;
  if (!Array.isArray(raw)) throw new ManifestValidationError("definition.settings", "must be an array");
  const ids = new Set(raw.map(setting => setting?.id));
  for (const [index, setting] of (raw as TemplateSetting[]).entries()) {
    const path = `definition.settings[${index}]`;
    const fail = (field: string, message: string): never => {
      throw new ManifestValidationError(`${path}.${field}`, message);
    };
    if (!setting || typeof setting !== "object") fail("id", "must be a setting object");
    const { options, picker, multiple } = setting;
    if (picker !== undefined && !Object.hasOwn(DIRECTORY_PICKER_SCOPES, picker)) fail("picker", "unknown directory picker");
    if (options !== undefined && (
      !Array.isArray(options) || !options.length ||
      options.some(option => !option || typeof option.value !== "string" || !option.value.trim() ||
        option.value !== option.value.trim() || option.value.includes(",") || typeof option.label !== "string" || !option.label.trim() ||
        (option.description !== undefined && typeof option.description !== "string")) ||
      new Set(options.map(option => option.value)).size !== options.length
    )) fail("options", "must list unique values with labels");
    if (picker && options) fail("picker", "cannot be combined with options");
    if ((picker || options || multiple !== undefined) && setting.type !== "string") fail("type", "selection settings must be strings");
    if (multiple !== undefined && typeof multiple !== "boolean") fail("multiple", "must be a boolean");
    if ((picker || options) && setting.default !== undefined &&
        (typeof setting.default !== "string" || settingSelectionError(setting, setting.default))) {
      fail("default", "must be a valid selection");
    }
    for (const field of ["showWhen", "requiredWhen"] as const) {
      const condition = setting[field];
      if (condition === undefined) continue;
      const includes = Array.isArray(condition?.includes) ? condition.includes : [condition?.includes];
      if (!condition || !ids.has(condition.setting) || condition.setting === setting.id ||
          !includes.length || includes.some(value => typeof value !== "string" || !value.trim())) {
        fail(field, "must reference another setting and list the values that activate it");
      }
    }
  }
}

function requireObject(obj: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = obj[key];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ManifestValidationError(key, "must be an object");
  }
  return value as Record<string, unknown>;
}

function requireArray(obj: Record<string, unknown>, key: string): unknown[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    throw new ManifestValidationError(key, "must be an array");
  }
  return value;
}

function validateSkill(skill: Record<string, unknown>, path: string, isScript: boolean): TemplateStep {
  for (const field of ["id", "format", "label"] as const) {
    if (typeof skill[field] !== "string" || (skill[field] as string).length === 0) {
      throw new ManifestValidationError(`${path}.${field}`, "must be a non-empty string");
    }
  }
  const settings = skill.settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new ManifestValidationError(`${path}.settings`, "must be an object");
  }

  switch (skill.format) {
    case "graph": {
      const { scopes, optionalScopes } = settings as Record<string, unknown>;
      if (scopes !== undefined && (!Array.isArray(scopes) || scopes.some(scope => typeof scope !== "string"))) {
        throw new ManifestValidationError(`${path}.settings.scopes`, "must be an array of strings");
      }
      if (optionalScopes !== undefined && (!Array.isArray(optionalScopes) ||
          optionalScopes.length === 0 || optionalScopes.some(scope => typeof scope !== "string"))) {
        throw new ManifestValidationError(`${path}.settings.optionalScopes`, "must be a non-empty array of strings");
      }
      // Preserve legacy runtime manifests that omit step scopes.
      const usesOptionalScopesOnly = optionalScopes !== undefined && !scopes?.length;
      if ((scopes?.length === 0 || usesOptionalScopesOnly) && !(isScript && optionalScopes !== undefined)) {
        throw new ManifestValidationError(`${path}.settings.scopes`,
          "must contain at least one scope unless a script agent declares optionalScopes");
      }
      return skill as unknown as GraphStep;
    }
    case "transform": {
      const transform = settings as Record<string, unknown>;
      if (transform.kind === "filter-device-inventory" &&
          (typeof transform.source !== "string" || !isDeviceCheck(transform.check))) {
        throw new ManifestValidationError(`${path}.settings`, "Review the device inventory source and filters.");
      }
      return skill as unknown as TransformStep;
    }
    case "llm":
      return skill as unknown as LlmStep;
    case "map":
      validateMapStepSettings(settings as Record<string, unknown>, `${path}.settings`, isScript);
      return skill as unknown as MapStep;
    case "write": {
      const write = settings as Record<string, unknown>;
      validateWriteStepSettings(write, `${path}.settings`);
      if (isScript && (write.kind !== "graph-write" || !Array.isArray(write.scopes) ||
          write.scopes.length === 0 || !write.scopes.every(scope => typeof scope === "string" && scope.trim()))) {
        throw new ManifestValidationError(`${path}.settings`, "script writes must declare graph-write and its Graph scopes");
      }
      return skill as unknown as WriteStep;
    }
    case "connector":
      validateConnectorStepSettings(settings as Record<string, unknown>, `${path}.settings`);
      return skill as unknown as ConnectorStep;
    default:
      throw new ManifestValidationError(
        `${path}.format`,
        `unknown format: ${JSON.stringify(skill.format)}`,
      );
  }
}

function validateExecution(value: unknown, path: string): AgentExecution {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ManifestValidationError(path, "must be an object");
  }
  const execution = value as Record<string, unknown>;
  const kind = execution.kind;
  if (kind === "template") {
    assertOnlyKnownKeys(execution, ["kind"], path);
    return { kind: "template" };
  }
  if (kind !== "script") {
    throw new ManifestValidationError(
      `${path}.kind`,
      `expected "template" or "script", got ${JSON.stringify(kind)}`,
    );
  }
  assertOnlyKnownKeys(
    execution,
    ["kind", "sandbox", "entrypoint", "containment", "timeoutMs"],
    path,
  );
  if (execution.sandbox !== "mxc") {
    throw new ManifestValidationError(
      `${path}.sandbox`,
      `expected "mxc", got ${JSON.stringify(execution.sandbox)}`,
    );
  }
  if (
    typeof execution.entrypoint !== "string" ||
    execution.entrypoint.length === 0 ||
    execution.entrypoint.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(execution.entrypoint) ||
    execution.entrypoint.split(/[\\/]/).includes("..")
  ) {
    throw new ManifestValidationError(
      `${path}.entrypoint`,
      "must be a relative path inside the agent directory",
    );
  }
  if (
    execution.containment !== undefined &&
    !isKnownExecutionContainment(execution.containment)
  ) {
    throw new ManifestValidationError(
      `${path}.containment`,
      `unknown MXC containment backend ${JSON.stringify(execution.containment)}`,
    );
  }
  if (
    execution.timeoutMs !== undefined &&
    (typeof execution.timeoutMs !== "number" ||
      execution.timeoutMs < 1 ||
      !Number.isInteger(execution.timeoutMs))
  ) {
    throw new ManifestValidationError(`${path}.timeoutMs`, "must be a positive integer");
  }
  return {
    kind: "script",
    sandbox: "mxc",
    entrypoint: execution.entrypoint,
    ...(execution.containment
      ? {
          containment: execution.containment as Extract<
            AgentExecution,
            { kind: "script" }
          >["containment"],
        }
      : {}),
    ...(typeof execution.timeoutMs === "number"
      ? { timeoutMs: execution.timeoutMs }
      : {}),
  } as AgentExecution;
}

function assertOnlyKnownKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  path: string,
): void {
  const allowed = new Set(keys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new ManifestValidationError(`${path}.${key}`, "unknown field");
    }
  }
}

function isKnownExecutionContainment(value: unknown): boolean {
  return (
    value === "process" ||
    value === "vm" ||
    value === "microvm" ||
    value === "processcontainer" ||
    value === "windows_sandbox" ||
    value === "wslc" ||
    value === "lxc" ||
    value === "hyperlight" ||
    value === "seatbelt" ||
    value === "isolation_session" ||
    value === "bubblewrap"
  );
}

function validateMapStepSettings(
  settings: Record<string, unknown>,
  path: string,
  isScript: boolean,
): void {
  if (typeof settings.source !== "string" || settings.source.length === 0) {
    throw new ManifestValidationError(`${path}.source`, "must be a non-empty string");
  }
  if (typeof settings.as !== "string" || !/^[a-z][a-z0-9_]*$/.test(settings.as)) {
    throw new ManifestValidationError(`${path}.as`, "must be a lowercase identifier (e.g. 'row')");
  }
  if (!Array.isArray(settings.do) || settings.do.length === 0) {
    throw new ManifestValidationError(`${path}.do`, "must be a non-empty array of skills");
  }
  for (const [i, sub] of (settings.do as unknown[]).entries()) {
    if (!sub || typeof sub !== "object" || Array.isArray(sub)) {
      throw new ManifestValidationError(`${path}.do[${i}]`, "must be a skill object");
    }
    validateSkill(sub as Record<string, unknown>, `${path}.do[${i}]`, isScript);
  }
  if (settings.limit !== undefined) {
    if (typeof settings.limit !== "number" || settings.limit < 1 || !Number.isInteger(settings.limit)) {
      throw new ManifestValidationError(`${path}.limit`, "must be a positive integer");
    }
  }
}

function validateConnectorStepSettings(
  settings: Record<string, unknown>,
  path: string,
): void {
  if (typeof settings.connector !== "string" || settings.connector.length === 0) {
    throw new ManifestValidationError(`${path}.connector`, "must be a non-empty string");
  }
  if (typeof settings.capability !== "string" || settings.capability.length === 0) {
    throw new ManifestValidationError(`${path}.capability`, "must be a non-empty string");
  }
  if (!settings.args || typeof settings.args !== "object" || Array.isArray(settings.args)) {
    throw new ManifestValidationError(`${path}.args`, "must be an object");
  }
}

function validateWriteStepSettings(
  settings: Record<string, unknown>,
  path: string,
): void {
  if (typeof settings.kind !== "string" || settings.kind.length === 0) {
    throw new ManifestValidationError(`${path}.kind`, "must be a non-empty string");
  }
  if (!actionHandler(settings.kind)) {
    throw new ManifestValidationError(
      `${path}.kind`,
      `unknown action kind "${settings.kind}". Supported in v0.1: ${Object.keys(ACTION_HANDLERS).join(", ")}`,
    );
  }
  if (typeof settings.source !== "string" || settings.source.length === 0) {
    throw new ManifestValidationError(`${path}.source`, "must be a non-empty string");
  }
  const phraseProblem = confirmationPhraseProblem(settings.confirmationPhrase, {
    template: true,
  });
  if (phraseProblem) {
    throw new ManifestValidationError(`${path}.confirmationPhrase`, phraseProblem);
  }
  if (!settings.actionTemplate || typeof settings.actionTemplate !== "object") {
    throw new ManifestValidationError(`${path}.actionTemplate`, "must be an object");
  }
  const tmpl = settings.actionTemplate as Record<string, unknown>;
  if (typeof tmpl.label !== "string" || tmpl.label.length === 0) {
    throw new ManifestValidationError(`${path}.actionTemplate.label`, "must be a non-empty string");
  }

  // graph-write requires a Graph request template. Other kinds (e.g.
  // the legacy retire-managed-device) have their own contract and
  // their handler reads from metadata directly.
  if (settings.kind === "graph-write") {
    if (!tmpl.request || typeof tmpl.request !== "object") {
      throw new ManifestValidationError(
        `${path}.actionTemplate.request`,
        'graph-write requires `request: { method, path, body? }`',
      );
    }
    const req = tmpl.request as Record<string, unknown>;
    const method = req.method;
    if (
      method !== "POST" &&
      method !== "PATCH" &&
      method !== "PUT" &&
      method !== "DELETE"
    ) {
      throw new ManifestValidationError(
        `${path}.actionTemplate.request.method`,
        'must be one of "POST", "PATCH", "PUT", "DELETE"',
      );
    }
    if (typeof req.path !== "string" || !req.path.startsWith("/")) {
      throw new ManifestValidationError(
        `${path}.actionTemplate.request.path`,
        'must be a Graph path starting with "/"',
      );
    }
  }
}

// ─── Pipeline state shared by read + write paths ───────────────────────────

type PipelineState = Record<string, { output: unknown }>;

/**
 * Build the settings map the templating engine sees during a run. Starts
 * from each declared setting's `default` and layers `overrides` on top
 * — typically `ctx.settings`, the host's persisted install-time map.
 * Unknown keys in `overrides` are ignored so a stale persisted value
 * (e.g. a setting renamed in a newer manifest version) never leaks
 * through.
 */
function resolveSettings(
  manifest: AgentTemplate,
  overrides?: Record<string, unknown>,
): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const def of manifest.definition.settings ?? []) {
    if (def.default !== undefined) {
      settings[def.id] = def.default;
    }
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, def.id)) {
      const value = overrides[def.id];
      if (value !== undefined) {
        settings[def.id] = value;
      }
    }
  }
  return settings;
}

function makeTemplateCtx(
  manifest: AgentTemplate,
  settings: Record<string, unknown>,
  pipeline: PipelineState,
  ctx: RunContext,
): TemplateContext {
  const instructions = {
    settings,
    ctx: {
      providerId: ctx.providerId,
      model: ctx.model,
      agentId: ctx.agent.id,
    },
    descriptor: manifest.descriptor,
    task: { ...ctx.officeTask, evidenceJson: JSON.stringify(ctx.officeTask?.evidence ?? []) },
  };
  return {
    ...instructions,
    [PROMPT_INSTRUCTION_ROOTS]: instructions,
    ...pipeline,
  };
}

/**
 * Run pipeline steps until the optional `stopBefore` predicate matches.
 * Returns the pipeline state at the stop point. Each step is wrapped in
 * ctx.step so failures surface with step granularity.
 */
async function runPipelineUpTo(
  manifest: AgentTemplate,
  ctx: RunContext,
  stopBefore: (step: TemplateStep) => boolean = () => false,
): Promise<{ pipeline: PipelineState; settings: Record<string, unknown> }> {
  const settings = resolveSettings(manifest, ctx.settings);
  const pipeline: PipelineState = {};

  for (const skill of manifest.skills) {
    if (stopBefore(skill)) break;
    const templateCtx = (): TemplateContext =>
      makeTemplateCtx(manifest, settings, pipeline, ctx);

    await ctx.step(skill.label, skill.detail, async () => {
      const output = await runSkill(skill, ctx, templateCtx);
      pipeline[skill.id] = { output };
    });
  }

  return { pipeline, settings };
}

// ─── Read-agent path ──────────────────────────────────────────────────────

/**
 * Execute a read-mode agent template against a live RunContext. Throws if
 * the manifest is write-mode (use runAgentTemplatePlan / Apply instead).
 */
export async function runAgentTemplate(
  manifest: AgentTemplate,
  ctx: RunContext,
): Promise<AgentRunResult> {
  if (manifest.descriptor.mode !== "read") {
    throw new Error(
      `runAgentTemplate: manifest "${manifest.descriptor.id}" is a write agent; call runAgentTemplatePlan/Apply.`,
    );
  }

  const { pipeline, settings } = await runPipelineUpTo(manifest, ctx);
  const finalCtx = makeTemplateCtx(manifest, settings, pipeline, ctx);

  const resultDef = manifest.definition.result;
  if (!resultDef) {
    throw new Error(
      `runAgentTemplate: manifest "${manifest.descriptor.id}" is missing definition.result.`,
    );
  }

  const summary = String(renderTemplate(resultDef.summary, finalCtx) ?? "");
  const dataRaw = resultDef.data ? renderDeep(resultDef.data, finalCtx) : undefined;

  return {
    summary: summary.trim(),
    ...(dataRaw !== undefined ? { result: dataRaw } : {}),
  };
}

// ─── Write-agent path: plan + apply ───────────────────────────────────────

/**
 * Run the pipeline up to (and including) the single write step, render the
 * action template once per source item, and return a WritePlan. The runtime
 * stamps the plan on the RunRecord and pauses for typed confirmation.
 */
export async function runAgentTemplatePlan(
  manifest: AgentTemplate,
  ctx: RunContext,
): Promise<WritePlan> {
  if (manifest.descriptor.mode !== "write") {
    throw new Error(
      `runAgentTemplatePlan: manifest "${manifest.descriptor.id}" is not a write agent.`,
    );
  }

  const writeStepIdx = manifest.skills.findIndex((s) => s.format === "write");
  if (writeStepIdx < 0) {
    throw new Error(
      `runAgentTemplatePlan: manifest "${manifest.descriptor.id}" has no write step.`,
    );
  }
  const writeStep = manifest.skills[writeStepIdx] as WriteStep;

  // Run every step before the write step so its `source` expression has
  // something to resolve against.
  const { pipeline, settings } = await runPipelineUpTo(
    manifest,
    ctx,
    (step) => step === writeStep,
  );

  // Now build the plan inside its own ctx.step so the user sees a step
  // labelled with the write step's label (matching the find-inactive path).
  return ctx.step(writeStep.label, writeStep.detail, async () => {
    const settingsCtx = makeTemplateCtx(manifest, settings, pipeline, ctx);
    const sourceArray = renderTemplate(writeStep.settings.source, settingsCtx);
    if (!Array.isArray(sourceArray)) {
      throw new Error(
        `write step "${writeStep.id}": source must resolve to an array (got ${typeof sourceArray}).`,
      );
    }

    const actions: WriteAction[] = sourceArray.map((item, index) => {
      const perItemCtx: TemplateContext = {
        ...settingsCtx,
        item,
        items: sourceArray,
        index,
      };
      return renderActionFromTemplate(
        writeStep.settings.actionTemplate,
        writeStep.settings.kind,
        index,
        perItemCtx,
      );
    });

    assertWritePlanLimits({ actions }, manifest.descriptor.writeLimits);

    // Confirmation phrase + plan summary template see the full action set.
    const planCtx: TemplateContext = {
      ...settingsCtx,
      items: sourceArray,
      actions,
    };
    const confirmationPhrase = String(
      renderTemplate(writeStep.settings.confirmationPhrase, planCtx) ?? "",
    );
    const phraseProblem = confirmationPhraseProblem(confirmationPhrase);
    if (phraseProblem) {
      throw new Error(
        `Agent "${manifest.descriptor.id}" returned an unsafe confirmation phrase: ${phraseProblem}.`,
      );
    }
    const summary = writeStep.settings.summary
      ? String(renderTemplate(writeStep.settings.summary, planCtx) ?? "")
      : `${manifest.descriptor.name} prepared ${actions.length} action${actions.length === 1 ? "" : "s"}.`;

    // Already-installed guest manifests declare perGuestRationale as the
    // output of an ordered map. Use it only for display, after rendering the
    // requests and phrase. Equal lengths alone cannot establish the pairing.
    if (manifest.descriptor.id === "stale-guest-cleanup" && actions.length > 0) {
      const rationale = manifest.definition.result?.data?.perGuestRationale;
      const reasons = typeof rationale === "string" ? renderTemplate(rationale, settingsCtx) : undefined;
      const sameSource = manifest.skills.some((step) =>
        step.format === "map" && pipeline[step.id]?.output === reasons &&
        renderTemplate(step.settings.source, settingsCtx) === sourceArray,
      );
      if (!sameSource || !Array.isArray(reasons) || reasons.length !== actions.length) {
        throw new Error("The explanations could not be matched to the guest accounts. Update the agent and run it again.");
      }
      for (const [index, action] of actions.entries()) {
        const reason = reasons[index]?.text;
        if (typeof reason !== "string" || !reason.trim()) {
          throw new Error("A guest explanation is missing. Run the agent again to review all proposed changes.");
        }
        action.description = reason.trim();
      }
    }

    ctx.log(
      "info",
      `Plan ready: ${actions.length} action${actions.length === 1 ? "" : "s"} of kind "${writeStep.settings.kind}".`,
    );

    return {
      summary,
      confirmationPhrase,
      actions,
    };
  });
}

function renderActionFromTemplate(
  template: WriteActionTemplate,
  kind: string,
  index: number,
  templateCtx: TemplateContext,
): WriteAction {
  const label = String(renderTemplate(template.label, templateCtx) ?? "");
  const action: WriteAction = {
    id: `${kind}:${index}`,
    kind,
    label,
    severity: template.severity ?? "destructive",
  };
  if (template.description) {
    const description = String(renderTemplate(template.description, templateCtx) ?? "");
    if (description.length > 0) action.description = description;
  }
  if (template.metadata) {
    const rendered: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(template.metadata)) {
      rendered[key] = renderTemplate(value, templateCtx);
    }
    action.metadata = rendered;
  }
  if (template.request) {
    // Render the request template against the per-item context so the
    // plan carries a concrete `{ method, path, body? }` for each
    // action. `renderDeep` walks the body recursively so nested
    // string leaves are templated; non-string leaves pass through.
    const renderedPath = String(
      renderTemplate(template.request.path, templateCtx) ?? "",
    );
    action.request = {
      method: template.request.method,
      path: renderedPath,
    };
    if (template.request.body !== undefined) {
      action.request.body = renderDeep(template.request.body, templateCtx);
    }
  }
  return action;
}

/**
 * Iterate the approved plan's actions. Each action is dispatched to its
 * registered kind handler. Per-action failures are non-fatal: they land in
 * `result.failed[]` and the run still completes. The handler chooses
 * whether to call real Graph (when ctx.realWrites) or emit a simulated
 * step.
 */
export async function runAgentTemplateApply(
  manifest: AgentTemplate,
  ctx: RunContext,
  plan: WritePlan,
): Promise<AgentRunResult> {
  if (manifest.descriptor.mode !== "write") {
    throw new Error(
      `runAgentTemplateApply: manifest "${manifest.descriptor.id}" is not a write agent.`,
    );
  }

  const realWrites = ctx.realWrites;
  assertWritePlanLimits(plan, manifest.descriptor.writeLimits);
  const retiredDeviceIds: string[] = [];
  const simulatedDeviceIds: string[] = [];
  const failed: Array<{ id: string; name: string; error: string }> = [];

  if (!realWrites) {
    ctx.log(
      "warn",
      "Real Graph writes are disabled (no tenant connected or the toggle in Settings is OFF). The apply phase will emit a simulated trace instead of calling Microsoft Graph.",
    );
  }

  for (const action of plan.actions) {
    ctx.signal?.throwIfAborted();
    const handler = actionHandler(action.kind);
    if (!handler) {
      failed.push({
        id: action.id,
        name: action.label,
        error: `No handler registered for action kind "${action.kind}".`,
      });
      ctx.log("error", `Skipping ${action.label}: unknown action kind ${action.kind}.`);
      continue;
    }

    try {
      await ctx.step(action.label, action.description, async () => {
        const result = await handler(action, ctx);
        if (result.outcome === "real") {
          if (result.targetId) retiredDeviceIds.push(result.targetId);
          ctx.log("info", `Executed ${action.label} via Graph.`);
        } else {
          if (result.targetId) simulatedDeviceIds.push(result.targetId);
          ctx.log("info", `[simulated] ${action.label}; real writes disabled.`);
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.signal?.throwIfAborted();
      failed.push({ id: action.id, name: action.label, error: message });
      ctx.log("error", `Failed action "${action.label}": ${message}`);
    }
  }

  const successCount = realWrites ? retiredDeviceIds.length : simulatedDeviceIds.length;
  const total = plan.actions.length;
  const verb = realWrites ? "Executed" : "Simulated";
  const failureSuffix = failed.length > 0 ? ` ${failed.length} failed.` : "";
  const summary = `${verb} ${successCount} of ${total} action${total === 1 ? "" : "s"}.${failureSuffix}`;

  return {
    summary,
    result: {
      mode: realWrites ? "real" : "simulated",
      retiredDeviceIds,
      simulatedDeviceIds,
      failed,
      successCount,
      failureCount: failed.length,
      total,
    },
  };
}

// ─── Action-kind handler registry ─────────────────────────────────────────

interface ActionHandlerResult {
  outcome: "real" | "simulated";
  targetId?: string;
}

type ActionHandler = (action: WriteAction, ctx: RunContext) => Promise<ActionHandlerResult>;

/**
 * The handler registered for `kind`, or undefined. Only the registry's
 * own entries count, so a kind such as "constructor" or "toString" finds
 * no handler and its action is skipped, never applied.
 */
function actionHandler(kind: string): ActionHandler | undefined {
  return Object.hasOwn(ACTION_HANDLERS, kind) ? ACTION_HANDLERS[kind] : undefined;
}

/**
 * The action kind handler registry. A handler may read only the action's
 * `request` and `metadata`: the check before apply compares plans by
 * those fields (see WriteAction.kind in the SDK).
 */
const ACTION_HANDLERS: Record<string, ActionHandler> = {
  "retire-managed-device": async (action, ctx) => {
    const deviceId =
      typeof action.metadata?.deviceId === "string" ? action.metadata.deviceId : undefined;
    if (!deviceId) {
      throw new Error(
        `retire-managed-device: action "${action.id}" is missing metadata.deviceId`,
      );
    }
    if (ctx.realWrites) {
      await ctx.graph.retireManagedDevice(deviceId);
      return { outcome: "real", targetId: deviceId };
    }
    return { outcome: "simulated", targetId: deviceId };
  },
  "graph-write": async (action, ctx) => {
    const request = action.request;
    if (!request) {
      throw new Error(
        `graph-write: action "${action.id}" is missing its rendered request.`,
      );
    }
    // The targetId is whatever identifies the affected resource in the
    // run report. For graph-write we use the rendered path — it's the
    // most honest signal admins can audit against.
    const targetId = request.path;
    if (ctx.realWrites) {
      const input = {
        method: request.method,
        path: request.path,
        body: request.body,
      };
      // The desktop binds guest approval to the connection checked immediately
      // before dispatch. One receipt means one PATCH, including on HTTP 429.
      if (ctx.agent.slug === "stale-guest-cleanup" && request.method === "PATCH") {
        await requestWithReceipt(ctx.graph, input, { actionId: action.id });
      } else {
        await ctx.graph.request(input);
      }
      return { outcome: "real", targetId };
    }
    return { outcome: "simulated", targetId };
  },
};

// ─── Skill runners ────────────────────────────────────────────────────────

async function runSkill(
  skill: TemplateStep,
  ctx: RunContext,
  templateCtx: () => TemplateContext,
): Promise<unknown> {
  switch (skill.format) {
    case "graph":
      return runGraphSkill(skill, ctx, templateCtx);
    case "transform":
      return runTransformSkill(skill, ctx, templateCtx);
    case "llm":
      return runLlmSkill(skill, ctx, templateCtx);
    case "map":
      return runMapSkill(skill, ctx, templateCtx);
    case "connector":
      return runConnectorSkill(skill, ctx, templateCtx);
    case "write":
      // Write steps are executed by runAgentTemplatePlan, not here.
      throw new Error(
        `runSkill: encountered a write step ("${skill.id}") during the pipeline loop; this is a bug.`,
      );
    default: {
      const exhaustive: never = skill;
      throw new Error(`Unsupported skill format: ${JSON.stringify(exhaustive)}`);
    }
  }
}

/**
 * Iterate the resolved `source` array. For each item, run the inner
 * pipeline in a fresh child pipeline state seeded from the outer
 * template context plus the item binding. Collect each iteration's
 * final-step output into this map step's own output array. When `limit`
 * is set, items beyond the cap are skipped silently — the per-row
 * outputs array length and any consumer's `size` filter both reflect
 * the actual processed count.
 */
async function runMapSkill(
  skill: MapStep,
  ctx: RunContext,
  templateCtx: () => TemplateContext,
): Promise<unknown[]> {
  const source = renderTemplate(skill.settings.source, templateCtx());
  if (!Array.isArray(source)) {
    throw new Error(
      `map step "${skill.id}": settings.source did not resolve to an array (got ${typeof source}).`,
    );
  }
  const limit = skill.settings.limit;
  const items = typeof limit === "number" ? source.slice(0, limit) : source;
  const as = skill.settings.as;
  const results: unknown[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const childPipeline: PipelineState = {};
    const childTemplateCtx = (): TemplateContext => ({
      ...templateCtx(),
      [as]: item,
      ...childPipeline,
    });
    let lastOutput: unknown = undefined;
    for (const sub of skill.settings.do) {
      const out = await runSkill(sub, ctx, childTemplateCtx);
      childPipeline[sub.id] = { output: out };
      lastOutput = out;
    }
    results.push(lastOutput);
  }

  if (typeof limit === "number" && source.length > limit) {
    ctx.log(
      "info",
      `map step "${skill.id}" processed ${limit} of ${source.length} item(s); the rest were skipped by settings.limit.`,
    );
  }
  return results;
}

async function runConnectorSkill(
  skill: ConnectorStep,
  ctx: RunContext,
  templateCtx: () => TemplateContext,
): Promise<unknown> {
  const settings = renderDeep(skill.settings, templateCtx()) as {
    connector: string;
    capability: string;
    version?: number;
    args: Record<string, unknown>;
  };

  const connector = ctx.connectors?.[settings.connector as keyof typeof ctx.connectors];
  if (!connector) {
    if (skill.when === `ctx.connectors.${settings.connector}.available`) {
      ctx.log(
        "info",
        `Skipping connector step "${skill.id}" — connector "${settings.connector}" not available.`,
      );
      return undefined;
    }
    throw new Error(
      `connector step "${skill.id}": required connector "${settings.connector}" was not built. Declare it under \`descriptor.connectors\` or mark this step optional via \`when: ctx.connectors.${settings.connector}.available\`.`,
    );
  }

  const methodName = kebabToCamel(settings.capability);
  const capabilities = connector.capabilities as unknown as Record<string, unknown>;
  const method = capabilities[methodName];
  if (typeof method !== "function") {
    throw new Error(
      `connector step "${skill.id}": connector "${settings.connector}" does not expose capability "${settings.capability}" (looked up as method "${methodName}").`,
    );
  }

  ctx.log(
    "info",
    `Invoking ${settings.connector}.${settings.capability}@${settings.version ?? 1}`,
    { connectorStepId: skill.id },
  );
  const fn = method as (args: Record<string, unknown>) => Promise<unknown>;
  return await fn(settings.args);
}

function kebabToCamel(value: string): string {
  return value.replace(/-([a-z])/g, (_match, ch: string) => ch.toUpperCase());
}

async function runGraphSkill(
  skill: GraphStep,
  ctx: RunContext,
  templateCtx: () => TemplateContext,
): Promise<unknown> {
  const settings = renderDeep(skill.settings, templateCtx());

  if (settings.method !== "GET") {
    throw new Error(
      `graph step "${skill.id}": only GET is supported by the agent template interpreter (got ${settings.method}).`,
    );
  }

  // Legacy fast path — keep returning strongly-typed ManagedDeviceRecord
  // values for existing v0.1 agents whose downstream transforms rely on
  // those fields. Detect by the path; any divergence (extra query
  // params, $select customisations) falls through to the generic path.
  if (
    settings.path === "/deviceManagement/managedDevices" &&
    !settings.query &&
    (!settings.select || settings.select.length === 0)
  ) {
    const devices = await ctx.graph.listManagedDevices();
    ctx.log("info", `Loaded ${devices.length} managed devices.`);
    return devices as ManagedDeviceRecord[];
  }

  const query: Record<string, string> = {};
  if (settings.select && settings.select.length > 0) {
    query.$select = settings.select.join(",");
  }
  if (settings.query) {
    for (const [key, value] of Object.entries(settings.query)) {
      query[key] = String(value);
    }
  }

  const response = await requestGraphPages({
    graph: ctx.graph,
    path: settings.path,
    query: Object.keys(query).length > 0 ? query : undefined,
    headers: settings.headers,
  });

  // Graph collection endpoints wrap items in `{ value: [...] }`. The
  // paginator returns the complete bounded collection; single-entity
  // responses (for example `GET /me`) still pass through unchanged.
  const unwrapped = unwrapGraphResponse(response);
  if (Array.isArray(unwrapped)) {
    ctx.log(
      "info",
      `Loaded ${unwrapped.length} items from ${settings.method} ${settings.path}.`,
    );
  } else {
    ctx.log("info", `Loaded ${settings.method} ${settings.path}.`);
  }
  return unwrapped;
}

const MAX_GRAPH_AGENT_PAGES = 1_000;
const MAX_GRAPH_AGENT_ITEMS = 100_000;

async function requestGraphPages(input: {
  graph: RunContext["graph"];
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
}): Promise<unknown> {
  const first = await input.graph.request({
    method: "GET",
    path: input.path,
    query: input.query,
    headers: input.headers,
  });
  const firstPage = graphCollectionPage(first);
  if (!firstPage) return first;

  // `$top` controls the Graph page size. It is not a declaration that the
  // agent only needs that many objects: Graph can still return a nextLink,
  // and silently discarding it would make reports incomplete. Bound the
  // fully-paged collection with our own safety limits instead.
  const rows = firstPage.rows.slice(0, MAX_GRAPH_AGENT_ITEMS);
  let itemLimitExceeded = firstPage.rows.length > MAX_GRAPH_AGENT_ITEMS;
  let nextLink = firstPage.nextLink;
  let pageCount = 1;

  while (
    nextLink &&
    rows.length < MAX_GRAPH_AGENT_ITEMS &&
    pageCount < MAX_GRAPH_AGENT_PAGES
  ) {
    const next = graphRequestFromNextLink(nextLink);
    const payload = await input.graph.request({
      method: "GET",
      path: next.path,
      query: next.query,
      headers: input.headers,
    });
    const page = graphCollectionPage(payload);
    if (!page) {
      throw new Error(`Graph paging for ${input.path} returned a non-collection response.`);
    }
    pageCount += 1;
    const remaining = MAX_GRAPH_AGENT_ITEMS - rows.length;
    if (page.rows.length > remaining) itemLimitExceeded = true;
    rows.push(...page.rows.slice(0, remaining));
    nextLink = page.nextLink;
  }

  if (itemLimitExceeded || nextLink) {
    throw new Error(
      `Graph collection ${input.path} exceeded the safe paging limit (${MAX_GRAPH_AGENT_PAGES} pages / ${MAX_GRAPH_AGENT_ITEMS} items). Refine the agent query instead of acting on partial data.`,
    );
  }
  return { value: rows };
}

function graphCollectionPage(payload: unknown): { rows: unknown[]; nextLink?: string } | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const record = payload as Record<string, unknown>;
  if (!Array.isArray(record.value)) return undefined;
  const nextLink = record["@odata.nextLink"];
  return {
    rows: record.value,
    ...(typeof nextLink === "string" && nextLink.length > 0 ? { nextLink } : {}),
  };
}

function graphRequestFromNextLink(nextLink: string): {
  path: string;
  query?: Record<string, string>;
} {
  const url = new URL(nextLink);
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "graph.microsoft.com") {
    throw new Error("Graph returned an unsafe paging URL outside graph.microsoft.com.");
  }
  const prefix = "/beta";
  if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) {
    throw new Error("Graph returned a paging URL that is not on the required beta endpoint.");
  }
  const path = url.pathname.slice(prefix.length) || "/";
  const query: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) query[key] = value;
  return { path, ...(Object.keys(query).length > 0 ? { query } : {}) };
}

function unwrapGraphResponse(payload: unknown): unknown {
  if (
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    "value" in (payload as Record<string, unknown>)
  ) {
    const value = (payload as Record<string, unknown>).value;
    if (Array.isArray(value)) return value;
  }
  return payload;
}

async function runTransformSkill(
  skill: TransformStep,
  ctx: RunContext,
  templateCtx: () => TemplateContext,
): Promise<unknown> {
  const settings = renderDeep(skill.settings, templateCtx()) as Record<string, unknown>;
  const kind = settings.kind;

  switch (kind) {
    case "filter-device-inventory":
      return filterDeviceInventory(settings);
    case "group-by-age":
      return transformGroupByAge(skill.id, settings, ctx);
    case "filter-by-age":
      return transformFilterByAge(skill.id, settings, ctx);
    case "count-by-field":
      return transformCountByField(skill.id, settings, ctx);
    case "group-by-field":
      return transformGroupByField(skill.id, settings, ctx);
    case "sort-by":
      return transformSortBy(skill.id, settings, ctx);
    case "correlate-stale-devices":
      return transformCorrelateStaleDevices(skill.id, settings, ctx);
    case "compact-conditional-access":
      return transformCompactConditionalAccess(skill.id, settings, ctx);
    default:
      throw new Error(
        `transform "${skill.id}": unknown kind "${String(kind)}". Supported: filter-device-inventory, group-by-age, filter-by-age, count-by-field, group-by-field, sort-by, correlate-stale-devices, compact-conditional-access.`,
      );
  }
}

/** Match Chat's relative sync window afresh on each run. Missing sync times
 * do not fall into either window. Never drop a filter when Graph omits a column. */
function filterDeviceInventory({ source, check }: Record<string, unknown>) {
  if (!Array.isArray(source) || !isDeviceCheck(check)) {
    throw new Error("The device check has unsupported parameters. Review its filters before running again.");
  }
  const cutoff = Date.now() - (check.sync?.days ?? 0) * 86_400_000;
  return source.filter(row => {
    const field = (key: string) => {
      if (!row || !Object.hasOwn(row, key) || (row[key] !== null && typeof row[key] !== "string")) {
        throw new Error(`Intune did not return a usable ${key}. Check inventory access and retry.`);
      }
      return String(row[key] ?? "");
    };
    for (const key of check.breakdown) field(key);
    if (check.list) field("deviceName");
    if (check.excludeKioskCategory && field("deviceCategoryDisplayName").toLowerCase() === "kiosk") return false;
    if (check.platform) {
      const os = field("operatingSystem");
      if (check.platform === "Android" ? !os.toLowerCase().startsWith("android")
        : check.platform === "iOS/iPadOS" ? !["iOS", "iPadOS"].includes(os)
        : os !== check.platform) return false;
    }
    if (check.compliance && field("complianceState") !== check.compliance) return false;
    if (!check.sync) return true;
    const sync = Date.parse(field("lastSyncDateTime"));
    return check.sync.operator === "lt" ? sync < cutoff : sync >= cutoff;
  });
}

function transformGroupByField(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): Record<string, unknown[]> {
  const source = settings.source;
  const field = settings.field;
  if (!Array.isArray(source)) {
    throw new Error(`transform "${skillId}": group-by-field expects "source" to resolve to an array.`);
  }
  if (typeof field !== "string" || field.length === 0) {
    throw new Error(`transform "${skillId}": group-by-field requires "field".`);
  }
  const missingBucket =
    typeof settings.missing === "string" && settings.missing.length > 0
      ? settings.missing
      : "(unknown)";

  const result: Record<string, unknown[]> = {};
  for (const item of source as Array<Record<string, unknown>>) {
    const raw = readFieldPath(item, field);
    const bucket =
      raw === undefined || raw === null || raw === ""
        ? missingBucket
        : String(raw);
    if (!result[bucket]) result[bucket] = [];
    result[bucket].push(item);
  }
  ctx.log(
    "info",
    `Grouped ${source.length} items into ${Object.keys(result).length} buckets by "${field}".`,
  );
  return result;
}

function transformSortBy(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): unknown[] {
  const source = settings.source;
  const field = settings.field;
  if (!Array.isArray(source)) {
    throw new Error(`transform "${skillId}": sort-by expects "source" to resolve to an array.`);
  }
  if (typeof field !== "string" || field.length === 0) {
    throw new Error(`transform "${skillId}": sort-by requires "field".`);
  }
  const direction = settings.direction === "asc" ? "asc" : "desc";
  const take =
    typeof settings.take === "number" && Number.isFinite(settings.take) && settings.take > 0
      ? Math.floor(settings.take)
      : undefined;

  const sorted = [...(source as Array<Record<string, unknown>>)].sort((a, b) => {
    const av = readFieldPath(a, field);
    const bv = readFieldPath(b, field);
    if (av === bv) return 0;
    if (av === undefined || av === null) return 1;
    if (bv === undefined || bv === null) return -1;
    if (typeof av === "number" && typeof bv === "number") {
      return direction === "asc" ? av - bv : bv - av;
    }
    const as = String(av);
    const bs = String(bv);
    return direction === "asc" ? as.localeCompare(bs) : bs.localeCompare(as);
  });

  const out = take ? sorted.slice(0, take) : sorted;
  ctx.log(
    "info",
    `Sorted ${source.length} items by "${field}" ${direction}${take ? `, took top ${take}` : ""}.`,
  );
  return out;
}

/**
 * Read a possibly-nested field path off an object. Accepts dot-notation
 * paths like `signInActivity.lastSignInDateTime` so transforms can
 * operate on Graph's natural nested shapes without an extra mapping
 * step. Returns undefined when any segment is missing.
 */
function readFieldPath(item: unknown, fieldPath: string): unknown {
  if (item === null || typeof item !== "object") return undefined;
  if (!fieldPath.includes(".")) {
    return (item as Record<string, unknown>)[fieldPath];
  }
  let current: unknown = item;
  for (const segment of fieldPath.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

interface GroupByAgeSpec {
  source: unknown;
  timestampField: string;
  groups: Array<{ name: string; inactiveDaysAtLeast: number }>;
  /** Optional field path kept per item instead of the whole item. */
  pick?: string;
  /** Optional field read when `timestampField` is empty on an item. */
  fallbackTimestampField?: string;
}

function transformCompactConditionalAccess(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): unknown[] {
  if (!Array.isArray(settings.source)) {
    throw new Error(`transform "${skillId}": compact-conditional-access expects "source" to resolve to an array.`);
  }
  const compact = compactConditionalAccessPolicies(settings.source);
  ctx.log("info", `Compacted ${compact.length} Conditional Access policies for review.`);
  return compact;
}

function transformGroupByAge(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): Record<string, unknown[]> {
  const spec = settings as unknown as GroupByAgeSpec;
  if (!Array.isArray(spec.source)) {
    throw new Error(`transform "${skillId}": group-by-age expects "source" to resolve to an array.`);
  }
  if (typeof spec.timestampField !== "string" || spec.timestampField.length === 0) {
    throw new Error(`transform "${skillId}": group-by-age requires "timestampField".`);
  }
  if (!Array.isArray(spec.groups) || spec.groups.length === 0) {
    throw new Error(`transform "${skillId}": group-by-age requires at least one group.`);
  }

  const now = Date.now();
  const msPerDay = 86_400_000;
  const ordered = [...spec.groups].sort(
    (a, b) => b.inactiveDaysAtLeast - a.inactiveDaysAtLeast,
  );

  const result: Record<string, unknown[]> = {};
  for (const group of spec.groups) {
    result[group.name] = [];
  }

  const pick = typeof spec.pick === "string" && spec.pick.length > 0 ? spec.pick : undefined;
  const fallback =
    typeof spec.fallbackTimestampField === "string" && spec.fallbackTimestampField.length > 0
      ? spec.fallbackTimestampField
      : undefined;
  for (const item of spec.source as Array<Record<string, unknown>>) {
    let raw = readFieldPath(item, spec.timestampField);
    if ((raw === undefined || raw === null || raw === "") && fallback) raw = readFieldPath(item, fallback);
    if (typeof raw !== "string") continue;
    const ms = new Date(raw).getTime();
    if (Number.isNaN(ms)) continue;
    const days = Math.floor((now - ms) / msPerDay);

    for (const group of ordered) {
      if (days >= group.inactiveDaysAtLeast) {
        result[group.name]!.push(pick ? readFieldPath(item, pick) ?? null : item);
        break;
      }
    }
  }

  const counts = Object.entries(result)
    .map(([name, items]) => `${name}=${items.length}`)
    .join(", ");
  ctx.log("info", `Grouped by inactivity: ${counts}.`);
  return result;
}

interface FilterByAgeSpec {
  source: unknown;
  timestampField: string;
  inactiveDaysAtLeast: number;
}

function transformFilterByAge(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): unknown[] {
  const spec = settings as unknown as FilterByAgeSpec;
  if (!Array.isArray(spec.source)) {
    throw new Error(`transform "${skillId}": filter-by-age expects "source" to resolve to an array.`);
  }
  if (typeof spec.timestampField !== "string" || spec.timestampField.length === 0) {
    throw new Error(`transform "${skillId}": filter-by-age requires "timestampField".`);
  }
  const threshold = Number(spec.inactiveDaysAtLeast);
  if (!Number.isFinite(threshold) || threshold < 0) {
    throw new Error(
      `transform "${skillId}": filter-by-age requires "inactiveDaysAtLeast" as a non-negative number.`,
    );
  }

  const now = Date.now();
  const msPerDay = 86_400_000;
  const matched: unknown[] = [];

  for (const item of spec.source as Array<Record<string, unknown>>) {
    const raw = readFieldPath(item, spec.timestampField);
    if (typeof raw !== "string") continue;
    const ms = new Date(raw).getTime();
    if (Number.isNaN(ms)) continue;
    const days = Math.floor((now - ms) / msPerDay);
    if (days >= threshold) matched.push(item);
  }

  ctx.log("info", `Filter-by-age >= ${threshold}d kept ${matched.length} of ${(spec.source as unknown[]).length}.`);
  return matched;
}

// Devices in any of these Intune managementState values are already mid-retire
// or mid-delete. Including them in a new offboarding plan would double-action.
const IN_FLIGHT_MANAGEMENT_STATES = new Set([
  "retirePending",
  "retireIssued",
  "retireFailed",
  "wipePending",
  "wipeIssued",
  "deletePending",
]);

type CorrelationStrategy = "both" | "intune-only" | "entra-only";

interface CorrelateStaleDevicesSpec {
  intuneSource: unknown;
  entraSource: unknown;
  staleDays: number | string;
  strategy: CorrelationStrategy | string;
  excludePersonalDevices?: boolean | string;
}

interface IntuneDeviceLite {
  id?: string;
  deviceName?: string;
  userPrincipalName?: string;
  operatingSystem?: string;
  osVersion?: string;
  lastSyncDateTime?: string;
  azureADDeviceId?: string;
  managementState?: string;
  complianceState?: string;
  managedDeviceOwnerType?: string;
  deviceEnrollmentType?: string;
  [key: string]: unknown;
}

interface EntraDeviceLite {
  id?: string;
  deviceId?: string;
  displayName?: string;
  accountEnabled?: boolean;
  approximateLastSignInDateTime?: string;
  operatingSystem?: string;
  trustType?: string;
  isManaged?: boolean;
  [key: string]: unknown;
}

/**
 * Join Intune managedDevices with Entra device records by
 * `azureADDeviceId === deviceId` and emit offboarding candidates.
 *
 * Output rows always preserve the Intune side as the primary identity (the
 * write step retires via the Intune deviceId) and merge in the Entra
 * timestamp + Entra object id when a match exists. Devices already in flight
 * (retirePending et al.) are dropped before the strategy filter.
 */
function transformCorrelateStaleDevices(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): unknown[] {
  const spec = settings as unknown as CorrelateStaleDevicesSpec;
  if (!Array.isArray(spec.intuneSource)) {
    throw new Error(
      `transform "${skillId}": correlate-stale-devices expects "intuneSource" to resolve to an array.`,
    );
  }
  if (!Array.isArray(spec.entraSource)) {
    throw new Error(
      `transform "${skillId}": correlate-stale-devices expects "entraSource" to resolve to an array.`,
    );
  }
  const threshold = Number(spec.staleDays);
  if (!Number.isFinite(threshold) || threshold < 0) {
    throw new Error(
      `transform "${skillId}": correlate-stale-devices requires "staleDays" as a non-negative number.`,
    );
  }
  const strategy = String(spec.strategy ?? "both") as CorrelationStrategy;
  if (
    strategy !== "both" &&
    strategy !== "intune-only" &&
    strategy !== "entra-only"
  ) {
    throw new Error(
      `transform "${skillId}": correlate-stale-devices "strategy" must be one of "both", "intune-only", "entra-only" (got "${strategy}").`,
    );
  }

  const now = Date.now();
  const msPerDay = 86_400_000;
  const thresholdMs = threshold * msPerDay;
  const excludePersonalDevices = toBoolean(spec.excludePersonalDevices);

  const entraByDeviceId = new Map<string, EntraDeviceLite>();
  for (const entry of spec.entraSource as EntraDeviceLite[]) {
    if (entry && typeof entry.deviceId === "string" && entry.deviceId.length > 0) {
      entraByDeviceId.set(entry.deviceId.toLowerCase(), entry);
    }
  }

  const ageMs = (iso: unknown): number | null => {
    if (typeof iso !== "string") return null;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return null;
    return now - ms;
  };

  const candidates: Array<Record<string, unknown>> = [];
  let inFlightSkipped = 0;
  let personalSkipped = 0;

  for (const intune of spec.intuneSource as IntuneDeviceLite[]) {
    if (!intune || typeof intune !== "object") continue;
    if (
      typeof intune.managementState === "string" &&
      IN_FLIGHT_MANAGEMENT_STATES.has(intune.managementState)
    ) {
      inFlightSkipped++;
      continue;
    }
    if (
      excludePersonalDevices &&
      typeof intune.managedDeviceOwnerType === "string" &&
      intune.managedDeviceOwnerType.toLowerCase() === "personal"
    ) {
      personalSkipped++;
      continue;
    }

    const aad = typeof intune.azureADDeviceId === "string" ? intune.azureADDeviceId.toLowerCase() : "";
    const entra = aad ? entraByDeviceId.get(aad) : undefined;

    const intuneAge = ageMs(intune.lastSyncDateTime);
    const entraAge = ageMs(entra?.approximateLastSignInDateTime);
    const intuneStale = intuneAge !== null && intuneAge >= thresholdMs;
    const entraStale = entraAge !== null && entraAge >= thresholdMs;

    let matches = false;
    switch (strategy) {
      case "intune-only":
        matches = intuneStale;
        break;
      case "entra-only":
        matches = entraStale;
        break;
      case "both":
      default:
        matches = intuneStale && entraStale;
        break;
    }
    if (!matches) continue;

    candidates.push({
      ...intune,
      entraObjectId: entra?.id ?? null,
      approximateLastSignInDateTime: entra?.approximateLastSignInDateTime ?? null,
      entraAccountEnabled: entra?.accountEnabled ?? null,
      entraTrustType: entra?.trustType ?? null,
      entraIsManaged: entra?.isManaged ?? null,
      intuneInactiveDays:
        intuneAge === null ? null : Math.max(0, Math.floor(intuneAge / msPerDay)),
      entraInactiveDays:
        entraAge === null ? null : Math.max(0, Math.floor(entraAge / msPerDay)),
      matchedStrategy: strategy,
    });
  }

  ctx.log(
    "info",
    `Correlate stale devices (strategy=${strategy}, staleDays=${threshold}): kept ${candidates.length} of ${
      (spec.intuneSource as unknown[]).length
    }; skipped ${inFlightSkipped} already in flight${
      excludePersonalDevices ? ` and ${personalSkipped} personal device(s)` : ""
    }.`,
  );

  return candidates;
}

function toBoolean(value: unknown): boolean {
  if (value === true) return true;
  if (value === false || value === undefined || value === null) return false;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1" || normalized === "yes";
  }
  return false;
}

interface CountByFieldSpec {
  source: unknown;
  field: string;
  /**
   * Optional explicit list of bucket names. When provided, the output
   * keys include these (zero-filled for absent states), plus observed values, so the
   * resulting object has a stable shape across runs — useful when the
   * downstream template renders specific keys (`{{ x.output.compliant }}`).
   * When omitted, the keys are whatever values actually appear in the
   * source array.
   */
  buckets?: string[];
  /** Optional bucket for null, absent or empty field values. */
  missingBucket?: string;
  /**
   * Optional: keep only the n largest buckets, with the rest summarized.
   * Older runtimes ignore it and return every bucket, so a manifest that
   * sets it still runs on them.
   */
  top?: number;
}

function transformCountByField(
  skillId: string,
  settings: Record<string, unknown>,
  ctx: RunContext,
): Record<string, number> {
  const spec = settings as unknown as CountByFieldSpec;
  if (!Array.isArray(spec.source)) {
    throw new Error(`transform "${skillId}": count-by-field expects "source" to resolve to an array.`);
  }
  if (typeof spec.field !== "string" || spec.field.length === 0) {
    throw new Error(`transform "${skillId}": count-by-field requires "field".`);
  }

  const result: Record<string, number> = {};
  if (Array.isArray(spec.buckets)) {
    for (const bucket of spec.buckets) {
      if (typeof bucket === "string") result[bucket] = 0;
    }
  }

  for (const item of spec.source as Array<Record<string, unknown>>) {
    const raw = readFieldPath(item, spec.field);
    // An empty string or empty array (Graph's "no risk levels") counts as
    // missing only when the manifest names a bucket for it, so agents
    // without missingBucket keep their counts.
    const empty = raw === "" || (Array.isArray(raw) && raw.length === 0);
    const missing = raw === undefined || raw === null || (empty && spec.missingBucket !== undefined);
    if (missing && !spec.missingBucket) continue;
    const key = missing ? spec.missingBucket! : typeof raw === "string" ? raw : String(raw);
    Object.defineProperty(result, key, { value: (Object.hasOwn(result, key) ? result[key]! : 0) + 1, writable: true, enumerable: true, configurable: true });
  }

  const total = (spec.source as unknown[]).length;
  if (typeof spec.top === "number" && Number.isInteger(spec.top) && spec.top > 0) {
    const bounded = topBuckets(result, spec.top);
    ctx.log("info", `Counted ${total} items by "${spec.field}" into ${Object.keys(result).length} buckets; kept the ${spec.top} largest.`);
    return bounded as Record<string, number>;
  }
  const breakdown = Object.entries(result)
    .map(([key, count]) => `${key}=${count}`)
    .join(", ");
  ctx.log(
    "info",
    `Counted ${total} items by "${spec.field}": ${breakdown || "(no matches)"}.`,
  );
  return result;
}

async function runLlmSkill(
  skill: LlmStep,
  ctx: RunContext,
  templateCtx: () => TemplateContext,
): Promise<unknown> {
  if (!ctx.llm.available) {
    // Agents are LLM-augmented automations by contract. If we reach an
    // `llm` step without a usable provider, fail loudly rather than
    // silently skipping — the headline summary depends on this step's
    // output. The host preflights `startRun` to ensure a connected
    // provider before queueing, so this should only trip in tests or
    // when the provider drops mid-run.
    throw new Error(
      `LLM step "${skill.label}" requires a connected LLM provider. Start Ollama (or pick another provider in Settings) and re-run.`,
    );
  }

  const settings = renderDeep(skill.settings, templateCtx());

  const completion = await ctx.llm.complete({
    prompt: renderPromptTemplate(skill.settings.prompt, templateCtx()),
    system: withTenantDataInstructions(skill.settings.system
      ? renderPromptTemplate(skill.settings.system, templateCtx()) : undefined),
    ...(typeof settings.temperature === "number" ? { temperature: settings.temperature } : {}),
    ...(typeof settings.maxTokens === "number" ? { maxTokens: settings.maxTokens } : {}),
  });

  const cleaned = cleanLlmText(stripTenantDataFences(completion.text));
  ctx.log(
    "info",
    `LLM step "${skill.label}" used model ${completion.model} · ${cleaned.length} chars returned.`,
  );
  if (cleaned.length === 0) {
    const promptSnippet = typeof settings.prompt === "string"
      ? settings.prompt.slice(0, 160)
      : "";
    ctx.log(
      "warn",
      `LLM step "${skill.label}" returned no usable text. Raw length: ${completion.text.length}. ` +
        `Common causes: model not pulled, model exhausted maxTokens on reasoning tags, or model returned only <think>…</think>. ` +
        `Prompt began with: ${promptSnippet}${promptSnippet.length === 160 ? "…" : ""}`,
    );
  }
  if (!cleaned) throw new Error(`LLM step "${skill.label}" returned no usable answer. Retry with a smaller task or another configured model.`);
  return {
    text: cleaned,
    model: completion.model,
  };
}

/**
 * Strip `<think>…</think>` reasoning blocks emitted by reasoning models
 * (deepseek-r1, qwen-qwq, etc.) from the visible answer. The full
 * unfiltered stream is still surfaced in the Reasoning tab via the
 * runtime's per-step thinking hook — this only affects what the agent's
 * downstream templates see as `summarize.output.text`.
 */
function cleanLlmText(raw: string): string {
  if (typeof raw !== "string") return "";
  // Remove fully-closed thinking blocks.
  let stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  // Some models emit `<think>…` and never close it within maxTokens.
  // Treat anything after a dangling `<think>` as throwaway reasoning.
  const danglingThink = stripped.search(/<think>/i);
  if (danglingThink >= 0) {
    stripped = stripped.slice(0, danglingThink);
  }
  return stripped.trim();
}

// ─── Adapter so the runtime can treat a manifest as an AgentModule ───────

export function agentTemplateToModule(manifest: AgentTemplate): AgentModule {
  if (manifest.execution?.kind === "script") {
    throw new Error(
      `Agent "${manifest.descriptor.id}" declares script execution and must be loaded through loadAgentModule().`,
    );
  }
  if (manifest.descriptor.mode === "write") {
    return buildWriteAgentModule(manifest);
  }
  return buildReadAgentModule(manifest);
}

/** The declared services, or the services the scopes need. */
function manifestServices(manifest: AgentTemplate): ServiceId[] {
  return manifest.descriptor.services
    ? [...manifest.descriptor.services]
    : servicesForScopes(collectScopes(manifest));
}

function commonMetadata(manifest: AgentTemplate) {
  const descriptor = manifest.descriptor;
  return {
    id: descriptor.id,
    slug: descriptor.id,
    name: descriptor.name,
    description: descriptor.description,
    category: descriptor.category,
    tier: descriptor.tier ?? "agent",
    requiresEntraTier: descriptor.requiresEntraTier ?? "free",
    scopes: collectScopes(manifest),
    services: manifestServices(manifest),
    author: descriptor.author,
    version: descriptor.version,
    minAppVersion: descriptor.minAppVersion,
    ...(descriptor.writeLimits ? { writeLimits: descriptor.writeLimits } : {}),
    ...(descriptor.preferredModel ? { preferredModel: descriptor.preferredModel } : {}),
    ...(manifest.execution ? { execution: manifest.execution } : {}),
  };
}

function buildReadAgentModule(manifest: AgentTemplate): ReadAgentModule {
  return {
    ...commonMetadata(manifest),
    mode: "read",
    run: (ctx) => runAgentTemplate(manifest, ctx),
  } as ReadAgentModule;
}

function buildWriteAgentModule(manifest: AgentTemplate): WriteAgentModule {
  return {
    ...commonMetadata(manifest),
    mode: "write",
    plan: (ctx) => runAgentTemplatePlan(manifest, ctx),
    apply: (ctx, plan) => runAgentTemplateApply(manifest, ctx, plan),
  } as WriteAgentModule;
}

function walkSkills(skills: TemplateStep[], visit: (skill: TemplateStep) => void): void {
  for (const skill of skills) {
    visit(skill);
    if (skill.format === "map") {
      walkSkills(skill.settings.do, visit);
    }
  }
}

function collectScopes(manifest: AgentTemplate): string[] {
  const scopes = new Set<string>();
  walkSkills(manifest.skills, (skill) => {
    if (skill.format === "graph") {
      for (const scope of skill.settings.scopes ?? []) {
        scopes.add(scope);
      }
    } else if (skill.format === "write") {
      for (const scope of skill.settings.scopes ?? []) {
        scopes.add(scope);
      }
    }
  });
  return [...scopes];
}

function collectGraphOperations(manifest: AgentTemplate): GraphOperation[] {
  const operations: GraphOperation[] = [];
  const operationByKey = new Map<string, GraphOperation>();
  const addOperation = (operation: GraphOperation): void => {
    const selectKey = [...(operation.select ?? [])].sort().join(",");
    const key = `${operation.method}\u0000${operation.path}\u0000${selectKey}`;
    const existing = operationByKey.get(key);
    if (existing) {
      if (!existing.notes && operation.notes) existing.notes = operation.notes;
      return;
    }
    operationByKey.set(key, operation);
    operations.push(operation);
  };

  walkSkills(manifest.skills, (skill) => {
    if (skill.format === "graph") {
      const operation: GraphOperation = {
        method: skill.settings.method,
        path: skill.settings.path,
        ...(manifest.execution?.kind === "script" && skill.settings.optionalScopes?.length
          ? { optionalScopes: [...skill.settings.optionalScopes] } : {}),
      };
      if (skill.settings.select && skill.settings.select.length > 0) {
        operation.select = [...skill.settings.select];
      }
      if (skill.detail) {
        operation.notes = skill.detail;
      }
      addOperation(operation);
      return;
    }

    if (skill.format !== "write") return;
    const notes = skill.detail ?? skill.label;
    if (skill.settings.kind === "graph-write") {
      const request = skill.settings.actionTemplate.request;
      if (request) {
        addOperation({
          method: request.method,
          path: request.path,
          notes,
        });
      }
      return;
    }

    if (skill.settings.kind === "retire-managed-device") {
      addOperation({
        method: "POST",
        path: "/deviceManagement/managedDevices/{id}/retire",
        notes,
      });
    }
  });
  return operations;
}

/**
 * Project a parsed manifest into the listing shape consumed by the
 * Hub / Agent Detail surfaces. This is the YAML-native replacement for
 * the old `manifest.json` projection — every field here is derivable
 * from the `descriptor` block plus the declared `skills`.
 */
export function agentTemplateToRegistrySummary(
  manifest: AgentTemplate,
): {
  id: string;
  registryId: string;
  slug: string;
  name: string;
  description: string;
  mode: AgentMode;
  category: AgentCategory;
  tier: AgentTier;
  requiresEntraTier: RequiredEntraTier;
  scopes: string[];
  services: ServiceId[];
  author: AgentAuthor;
  version: string;
  minAppVersion?: string;
  preferredModel?: string;
  execution?: AgentExecution;
  graphOperations: GraphOperation[];
  writeLimits?: WriteLimits;
  connectors?: AgentConnectorRequirement[];
} {
  const descriptor = manifest.descriptor;
  return {
    id: descriptor.id,
    registryId: descriptor.id,
    slug: descriptor.id,
    name: descriptor.name,
    description: descriptor.description,
    mode: descriptor.mode,
    category: descriptor.category,
    tier: descriptor.tier ?? "agent",
    requiresEntraTier: descriptor.requiresEntraTier ?? "free",
    scopes: collectScopes(manifest),
    services: manifestServices(manifest),
    author: descriptor.author,
    version: descriptor.version,
    minAppVersion: descriptor.minAppVersion,
    ...(descriptor.preferredModel ? { preferredModel: descriptor.preferredModel } : {}),
    ...(manifest.execution ? { execution: manifest.execution } : {}),
    graphOperations: collectGraphOperations(manifest),
    ...(descriptor.writeLimits ? { writeLimits: descriptor.writeLimits } : {}),
    ...(descriptor.connectors && descriptor.connectors.length > 0
      ? { connectors: descriptor.connectors }
      : {}),
  };
}
