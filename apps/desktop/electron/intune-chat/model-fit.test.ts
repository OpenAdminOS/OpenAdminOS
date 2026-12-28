import { desktopToolDefinitions } from "../device-control/desktop/tools.js";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import type {
  HostedProviderChatConsent,
  IntuneChatStreamEvent,
  ManagedPolicyStatus,
  ProviderId,
  ProviderSummary,
  RunLlmApi,
} from "@openadminos/agent-sdk";

import { classifyModelFitFailure, isOllamaCloudModel, isPlaceholderModel, MODEL_FIT_RESEND, modelFitChoices, modelFitContextKey, modelSizeBillions } from "../../src/shared/model-fit.js";
import { GEMINI_DEFAULT_MODEL, isReasoningWithoutAnswerError } from "@openadminos/runtime";
import { ContextTooSmallError } from "@openadminos/agent-sdk";
import { MODEL_FIT_OFFER_TTL_MS, ModelFitOffers, ModelOverrideError, chatModelFitFailure, guardModelFitLlm, loopFailureIssue, repeatedFailureIssue, resolveChatTurnProvider, type ModelFitOffer } from "./model-fit.js";
import { IntuneChatService, type ChatServiceHost } from "./service.js";
import { IntelligenceSqliteStore } from "./sqlite-store.js";

const LOCAL_MODEL = "openadminos/openadmin-8b:latest";
// The adapter's message from PR #211, and Ollama's own HTTP 400.
const ADAPTER_ERROR = `Ollama context size too small: This request needs 40,652 tokens of context, but Ollama could only give ${LOCAL_MODEL} 16,384, usually because free memory ran out.`;
const OLLAMA_400 = 'Ollama responded with HTTP 400: {"error":"request (40652 tokens) exceeds the available context size (16384 tokens), try increasing it"}';

const ollama: ProviderSummary = {
  id: "ollama",
  name: "Ollama",
  description: "",
  isLocal: true,
  status: "connected",
  models: [LOCAL_MODEL, "gpt-oss:20b"],
};
const claude: ProviderSummary = {
  id: "anthropic",
  name: "Claude Code",
  description: "",
  isLocal: false,
  status: "connected",
  models: ["claude-sonnet-5-5"],
  defaultModel: "claude-sonnet-5-5",
  cli: { state: "ready" },
};
const codexSignedOut: ProviderSummary = {
  id: "openai",
  name: "Codex",
  description: "",
  isLocal: false,
  status: "error",
  models: [],
  cli: { state: "signed-out" },
};

function freshConsent(providerId: ProviderId, model?: string, remember?: boolean, modelFitOfferId = "fit_1"): HostedProviderChatConsent {
  return { noTenant: true, providerId, ...(model ? { model } : {}), acknowledgedAt: new Date().toISOString(), ...(remember ? { remember: true } : {}), modelFitOfferId };
}

describe("Model fit: classifying a failure", () => {
  it("recognizes a Lemonade context overflow with only the server's wording", () => {
    assert.deepEqual(classifyModelFitFailure(new Error("Lemonade error: the request exceeds the available context size"), {
      providerId: "lemonade", isLocal: true, model: "local-model",
    }), { reason: "context-too-small", providerId: "lemonade", model: "local-model" });
  });

  it("reads the numbers from the Ollama adapter's message and from Ollama's own error", () => {
    assert.deepEqual(classifyModelFitFailure(new Error(ADAPTER_ERROR), { providerId: "ollama", model: LOCAL_MODEL, isLocal: true }), {
      reason: "context-too-small",
      neededTokens: 40652,
      limitTokens: 16384,
      providerId: "ollama",
      model: LOCAL_MODEL,
    });
    const modelMax = classifyModelFitFailure(
      `Ollama context size too small: This request needs 140,000 tokens of context, but gpt-oss:20b supports at most 131,072.`,
      { providerId: "ollama", model: "gpt-oss:20b", isLocal: true },
    );
    assert.equal(modelMax?.limitTokens, 131072);
    assert.equal(modelMax?.limitIsModelMax, true);
    const raw = classifyModelFitFailure(new Error(OLLAMA_400), { providerId: "ollama", model: LOCAL_MODEL, isLocal: true });
    assert.equal(raw?.neededTokens, 40652);
    assert.equal(raw?.limitTokens, 16384);
  });

  it("reads the agent runtime's ContextTooSmallError and a run's stored failureReason (PR #214)", () => {
    const local = { providerId: "ollama" as const, model: LOCAL_MODEL, isLocal: true };
    const failure = { code: "context-too-small" as const, promptTokens: 20000, answerTokens: 100, neededTokens: 20100, limitTokens: 16384, model: LOCAL_MODEL };
    assert.deepEqual(classifyModelFitFailure(new ContextTooSmallError(failure), local), { reason: "context-too-small", neededTokens: 20100, limitTokens: 16384, providerId: "ollama", model: LOCAL_MODEL });
    // A run record keeps the failure as `failureReason`; the run host reads it before the error text.
    assert.deepEqual(classifyModelFitFailure(failure, local), { reason: "context-too-small", neededTokens: 20100, limitTokens: 16384, providerId: "ollama", model: LOCAL_MODEL });
  });

  it("prefers the failure record's reason over a wrapper's", () => {
    const local = { providerId: "ollama" as const, model: LOCAL_MODEL, isLocal: true };
    const wrapped = Object.assign(new Error("The run stopped."), { kind: "thinking-only", failure: { code: "context-too-small", neededTokens: 40652, limitTokens: 16384 } });
    assert.deepEqual(classifyModelFitFailure(wrapped, local), { reason: "context-too-small", neededTokens: 40652, limitTokens: 16384, providerId: "ollama", model: LOCAL_MODEL });
  });

  it("reads a bare typed reason and a wrapper's reason around a failure record without one", () => {
    const local = { providerId: "ollama" as const, model: LOCAL_MODEL, isLocal: true };
    assert.deepEqual(classifyModelFitFailure("context-too-small", local), { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL });
    assert.deepEqual(classifyModelFitFailure("thinking-only", local), { reason: "thinking-only", providerId: "ollama", model: LOCAL_MODEL });
    assert.equal(classifyModelFitFailure("repeated-failure", local), undefined);
    assert.equal(classifyModelFitFailure("auth-expired", local), undefined);
    const wrapped = Object.assign(new Error("The run stopped."), { kind: "context-too-small", neededTokens: 40652, failure: { stage: "plan", limitTokens: 16384 } });
    assert.deepEqual(classifyModelFitFailure(wrapped, local), { reason: "context-too-small", neededTokens: 40652, limitTokens: 16384, providerId: "ollama", model: LOCAL_MODEL });
    // A wrapper's short `limit` may count something else, so it is not read as the context limit.
    // The record's own count, under its short name, wins over a wrapper's token field.
    const both = Object.assign(new Error("The run stopped."), { neededTokens: 60000, failure: { code: "context-too-small", needed: 40000 } });
    assert.equal(classifyModelFitFailure(both, local)?.neededTokens, 40000);
    const toolLimit = Object.assign(new Error("Too many tool calls."), { limit: 25, failure: { code: "context-too-small" } });
    assert.deepEqual(classifyModelFitFailure(toolLimit, local), { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL });
  });

  it("reads the adapter's memory failure, a wrapped typed failure and the loop's reason", () => {
    const memory = classifyModelFitFailure(
      `Ollama context size too small: This request needs 40,652 tokens of context, but Ollama could not load ${LOCAL_MODEL} with 40,960, usually because free memory ran out. Ollama said: model requires more system memory`,
      { providerId: "ollama", model: LOCAL_MODEL, isLocal: true },
    );
    assert.deepEqual([memory?.neededTokens, memory?.limitTokens, memory?.limitIsMemory], [40652, 40960, true]);
    // The agent runtime's prompt fit check: a `failure` record, behind a wrapper's `cause`.
    const failure = { code: "context-too-small", promptTokens: 30000, answerTokens: 1100, neededTokens: 31100, limitTokens: 16384 };
    const wrapped = new Error("Nothing was applied: the plan could not be checked.", { cause: { code: "context-too-small", failure } });
    const fromCause = classifyModelFitFailure(wrapped, { providerId: "ollama", model: LOCAL_MODEL, isLocal: true });
    assert.deepEqual([fromCause?.neededTokens, fromCause?.limitTokens], [31100, 16384]);
    assert.equal(classifyModelFitFailure(failure, { providerId: "ollama", isLocal: true })?.limitTokens, 16384);
    // A wrapper's own code does not hide the failure record's.
    assert.equal(classifyModelFitFailure({ code: "agent-failed", failure }, { providerId: "ollama", isLocal: true })?.reason, "context-too-small");
    // Lemonade passes the llama.cpp server's own wording through.
    assert.equal(classifyModelFitFailure(new Error("Lemonade responded with HTTP 400: Context size has been exceeded."), { providerId: "lemonade", isLocal: true })?.reason, "context-too-small");
    // A sentence that only mentions a context size is not a llama.cpp context error.
    assert.equal(classifyModelFitFailure("The Graph response exceeds the available context size of the report", { providerId: "lm-studio", isLocal: true }), undefined);
    assert.equal(loopFailureIssue({ failureReason: "thinking-only" }, ollama, LOCAL_MODEL)?.reason, "thinking-only");
    // The loop's kept provider error gives the notice its numbers.
    assert.deepEqual(loopFailureIssue({ failureReason: "context-too-small", failureDetail: ADAPTER_ERROR }, ollama, LOCAL_MODEL), {
      reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL, neededTokens: 40652, limitTokens: 16384,
    });
    // The agent runtime's prompt fit message, as a bare stored run error.
    assert.deepEqual(
      classifyModelFitFailure("Error: llm.complete: This request needs about 20,100 tokens of context (20,000 for the prompt and 100 for the answer), but m accepts 16,384.", { providerId: "ollama", model: LOCAL_MODEL, isLocal: true }),
      { reason: "context-too-small", neededTokens: 20100, limitTokens: 16384, providerId: "ollama", model: LOCAL_MODEL },
    );
    assert.equal(loopFailureIssue({ failureReason: "context-too-small" }, claude, "claude-sonnet-5-5"), undefined);
  });

  it("offers a retry for an on-device investigation fallback only for eligible reasons", () => {
    for (const reason of ["no-evidence", "malformed", "unfinished"] as const) {
      const result = { failureReason: reason };
      assert.deepEqual(loopFailureIssue(result, ollama, LOCAL_MODEL), { reason, providerId: "ollama", model: LOCAL_MODEL });
      assert.equal(loopFailureIssue(result, claude, "claude-sonnet-5-5"), undefined);
      assert.equal(loopFailureIssue(result, ollama, "name:cloud"), undefined);
      assert.equal(loopFailureIssue(result, { ...ollama, remoteModels: [LOCAL_MODEL] }, LOCAL_MODEL), undefined);
      assert.deepEqual(modelFitChoices({
        issue: { reason, providerId: "ollama", model: LOCAL_MODEL },
        providers: [{ ...ollama, models: [LOCAL_MODEL, "another-model", "small:3b"] }],
      }).local.map((choice) => choice.model), ["another-model", "small:3b"]);
    }
    for (const failureReason of ["iteration-cap", "empty-answer", "provider-unavailable"]) {
      assert.equal(loopFailureIssue({ failureReason }, ollama, LOCAL_MODEL), undefined);
    }
  });

  it("reads the LM Studio adapter's messages and the newer Ollama forms, as the runtime words them", () => {
    const local = { providerId: "lm-studio" as const, model: "qwen3-8b", isLocal: true };
    const needs = classifyModelFitFailure("LM Studio context length too small: This request needs 15,857 tokens of context, but qwen3-8b is loaded in LM Studio with a context length of 4,096. Reload the model in LM Studio with a context length to at least 17,408.", local);
    assert.deepEqual([needs?.neededTokens, needs?.limitTokens], [16881, 4096]);
    const loadedOnly = classifyModelFitFailure("LM Studio context length too small: This request does not fit in the 8,192 tokens of context qwen3-8b is loaded with in LM Studio.", local);
    assert.deepEqual([loadedOnly?.reason, loadedOnly?.neededTokens, loadedOnly?.limitTokens], ["context-too-small", undefined, 8192]);
    assert.equal(classifyModelFitFailure("LM Studio context length too small: This request does not fit in the context length qwen3-8b is loaded with in LM Studio.", local)?.reason, "context-too-small");
    const ollamaLoaded = classifyModelFitFailure("Ollama context size too small: This request needs 50,000 tokens of context and did not fit in the 45,056 Ollama loaded for kept-outgrown.", { providerId: "ollama", isLocal: true });
    assert.deepEqual([ollamaLoaded?.neededTokens, ollamaLoaded?.limitTokens], [50000, 45056]);
    const kept = classifyModelFitFailure(new Error("Ollama context size too small: This request did not fit in the 45,056 token context kept from an earlier request. Ollama said: request exceeds"), { providerId: "ollama", isLocal: true });
    assert.deepEqual([kept?.reason, kept?.limitTokens], ["context-too-small", 45056]);
    // Memory forms without the "context size too small" prefix, as the runtime words them.
    for (const message of [
      `Ollama could not load ${LOCAL_MODEL} with the 45,056 token context size kept from an earlier request, usually because free memory ran out. Ollama said: model requires more system memory`,
      `Ollama failed partway through an answer from ${LOCAL_MODEL} with the 45,056 token context size kept from an earlier request, usually because free memory ran out. Ollama said: runner terminated`,
      `Ollama failed partway through an answer from ${LOCAL_MODEL} on the retry with a 45,056 token context size, usually because free memory ran out. Ollama said: runner terminated`,
    ]) {
      const issue = classifyModelFitFailure(new Error(message), { providerId: "ollama", model: LOCAL_MODEL, isLocal: true });
      assert.deepEqual([issue?.reason, issue?.limitTokens, issue?.limitIsMemory], ["context-too-small", 45056, true], message);
    }
    const wrapped = classifyModelFitFailure(`Agent failed: Ollama could not load ${LOCAL_MODEL} with the 45,056 token context size kept from an earlier request, usually because free memory ran out.`, { providerId: "ollama", isLocal: true });
    assert.equal(wrapped?.limitTokens, 45056);
    for (const wrapper of [
      "The proposal could not be checked against the tenant before applying, so nothing was applied. ",
      "Nothing was applied: ",
    ]) {
      const issue = classifyModelFitFailure(wrapper + "Ollama context size too small: This request did not fit in the 45,056 token context kept from an earlier request.", { providerId: "ollama", isLocal: true });
      assert.deepEqual([issue?.reason, issue?.limitTokens], ["context-too-small", 45056]);
    }
    const retrySize = classifyModelFitFailure("Ollama context size too small: This request did not fit in the 32,768 token context of the retry. Ollama said: x", { providerId: "ollama", isLocal: true });
    assert.equal(retrySize?.limitTokens, 32768);
    // A remote-backed model on a loopback server already sent its prompt elsewhere: no on-device offer.
    assert.equal(chatModelFitFailure(new Error(OLLAMA_400), { ...ollama, remoteModels: [LOCAL_MODEL] }, LOCAL_MODEL), undefined);
    assert.equal(chatModelFitFailure(new Error(OLLAMA_400), ollama, "gpt-oss:120b-cloud"), undefined);
    assert.equal(repeatedFailureIssue({ ...ollama, remoteModels: [LOCAL_MODEL] }, LOCAL_MODEL), undefined);
  });

  it("reads a typed failure from the runtime by its shape, and llama.cpp's error", () => {
    const typed = Object.assign(new Error("too big"), { kind: "context-too-small", needed: 9000, limit: 4096 });
    assert.equal(classifyModelFitFailure(typed, { providerId: "lm-studio", isLocal: true })?.neededTokens, 9000);
    const thinking = Object.assign(new Error("reasoning only"), { code: "thinking-only" });
    assert.equal(classifyModelFitFailure(thinking, { providerId: "ollama", isLocal: true })?.reason, "thinking-only");
    const llamaCpp = classifyModelFitFailure('HTTP 400 {"error":{"type":"exceed_context_size_error","n_prompt_tokens":20000,"n_ctx":8192}}', { providerId: "lemonade", isLocal: true });
    assert.deepEqual([llamaCpp?.neededTokens, llamaCpp?.limitTokens], [21024, 8192]);
  });

  it("reads Ollama's typed reasoning-only error through its cause, before parsing context text", () => {
    const failure = Object.assign(new Error(ADAPTER_ERROR), { name: "OllamaReasoningWithoutAnswerError" });
    assert.equal(isReasoningWithoutAnswerError(failure), true);
    const context = { providerId: "ollama", model: LOCAL_MODEL, isLocal: true } as const;
    const expected = { reason: "thinking-only", providerId: "ollama", model: LOCAL_MODEL };
    assert.deepEqual(classifyModelFitFailure(failure, context), expected);
    assert.deepEqual(classifyModelFitFailure(new Error("Nothing was applied.", { cause: failure }), context), expected);
    assert.equal(classifyModelFitFailure(failure, { ...context, isLocal: false }), undefined);
  });

  it("reads only Ollama's own reasoning-only failure messages from stored text", () => {
    const context = { providerId: "ollama", model: LOCAL_MODEL, isLocal: true } as const;
    const messages = [
      `Ollama stopped "${LOCAL_MODEL}" at the token limit while it was still reasoning, so there is no answer. Raise the token limit, shorten the request, or pick a model that answers without reasoning.`,
      `Ollama returned only reasoning from "${LOCAL_MODEL}" and no answer. Retry, or pick a model that answers without reasoning.`,
    ];
    const wrappers = [
      "",
      "The plan could not be checked against the tenant before applying, so nothing was applied. ",
      "Nothing was applied: The proposal could not be checked against the tenant before applying, so nothing was applied. ",
    ];
    for (const message of messages) {
      for (const wrapper of wrappers) {
        assert.deepEqual(classifyModelFitFailure(wrapper + message, context), { reason: "thinking-only", providerId: "ollama", model: LOCAL_MODEL });
      }
      assert.equal(classifyModelFitFailure(`Ollama responded with HTTP 500: ${message}`, context), undefined);
    }
    assert.equal(classifyModelFitFailure("Ollama stopped the request at the token limit.", context), undefined);
    assert.equal(classifyModelFitFailure(OLLAMA_400, context)?.reason, "context-too-small");
  });

  it("keeps Apple Foundation's prompt count and context size", () => {
    const apple = classifyModelFitFailure(
      "Apple Foundation context window is too small for this prompt. The prompt uses 3900 tokens before response generation; the model supports 4096 tokens total. Reduce the answer pack or switch to a larger-context provider.",
      { providerId: "apple-foundation", isLocal: true },
    );
    assert.deepEqual([apple?.neededTokens, apple?.limitTokens, apple?.limitIsModelMax], [3900, 4096, true]);
  });

  it("ignores hosted providers and errors that are not about the context", () => {
    assert.equal(classifyModelFitFailure(new Error(OLLAMA_400), { providerId: "ollama", isLocal: false }), undefined);
    assert.equal(classifyModelFitFailure(new Error("Ollama not reachable at http://127.0.0.1:11434: connect ECONNREFUSED"), { providerId: "ollama", isLocal: true }), undefined);
    assert.equal(classifyModelFitFailure(new Error("The context menu could not open"), { providerId: "ollama", isLocal: true }), undefined);
  });

  it("reads the parameter count from a model name", () => {
    assert.equal(modelSizeBillions(LOCAL_MODEL), 8);
    assert.equal(modelSizeBillions("gpt-oss:20b"), 20);
    assert.equal(modelSizeBillions("qwen3:0.6b"), 0.6);
    assert.equal(modelSizeBillions("llama3"), undefined);
  });
});

describe("Model fit: the choices", () => {
  const issue = { reason: "context-too-small" as const, providerId: "ollama" as const, model: LOCAL_MODEL, neededTokens: 40652 };
  const contextWindows = new Map([[modelFitContextKey("ollama", "gpt-oss:20b"), 65536], [modelFitContextKey("ollama", LOCAL_MODEL), 49152]]);

  it("lists only ready hosted providers and larger local models", () => {
    const choices = modelFitChoices({ issue, contextWindows, providers: [ollama, claude, codexSignedOut] });
    assert.deepEqual(choices.hosted.map((choice) => choice.providerId), ["anthropic"]);
    assert.equal(choices.hosted[0]!.model, "claude-sonnet-5-5");
    assert.deepEqual(choices.local.map((choice) => choice.model), ["gpt-oss:20b"]);
    assert.equal(choices.hostedBlockedByPolicy, false);
  });

  it("offers sized local models after a context failure on a model whose size is unknown", () => {
    const apple: ProviderSummary = { id: "apple-foundation", name: "Apple Intelligence", description: "", isLocal: true, status: "connected", models: ["system-language-model"], defaultModel: "system-language-model" };
    const choices = modelFitChoices({ issue: { reason: "context-too-small", providerId: "apple-foundation", model: "system-language-model", neededTokens: 40652 }, contextWindows, providers: [apple, ollama] });
    assert.deepEqual(choices.local.map((choice) => choice.model), ["gpt-oss:20b", LOCAL_MODEL]);
  });

  it("offers other on-device models for a reasoning-only reply without checking context or size", () => {
    const failed = "gpt-oss:20b";
    const provider = { ...ollama, models: [failed, "alias", "qwen:32b-cloud", "qwen:4b", "custom"], remoteModels: ["alias"] };
    const choices = modelFitChoices({
      issue: { reason: "thinking-only", providerId: "ollama", model: failed },
      providers: [provider, claude, codexSignedOut],
    });
    assert.deepEqual(choices.local.map(({ model, contextWindow }) => [model, contextWindow]), [["qwen:4b", undefined], ["custom", undefined]]);
    assert.deepEqual(choices.hosted.map(({ providerId }) => providerId), ["anthropic"]);
  });

  it("never offers an Ollama Cloud model as a model on this device", () => {
    assert.equal(isOllamaCloudModel("gpt-oss:120b-cloud"), true);
    assert.equal(isOllamaCloudModel("glm-4.6:cloud"), true);
    assert.equal(isOllamaCloudModel("gpt-oss:20b"), false);
    const suffix = "gpt-oss:120b-cloud";
    const alias = "qwen:32b";
    const windows = new Map(contextWindows)
      .set(modelFitContextKey("ollama", suffix), 131072)
      .set(modelFitContextKey("ollama", alias), 131072);
    const providers = [{ ...ollama, models: [...ollama.models, suffix, alias], remoteModels: [alias] }];
    const choices = modelFitChoices({ issue, contextWindows: windows, providers });
    assert.deepEqual(choices.local.map((choice) => choice.model), ["gpt-oss:20b"]);
  });

  it("requires a known request size and enough reported context for a context retry", () => {
    const windows = new Map(contextWindows).set(modelFitContextKey("ollama", "other:30b"), 16384);
    const providers = [{ ...ollama, models: [...ollama.models, "other:30b", "unknown:40b"] }];
    assert.deepEqual(modelFitChoices({ issue, providers, contextWindows: windows }).local.map(({ model, contextWindow }) => [model, contextWindow]), [["gpt-oss:20b", 65536]]);
    assert.deepEqual(modelFitChoices({ issue: { reason: issue.reason, providerId: issue.providerId, model: issue.model }, providers, contextWindows: windows }).local, []);
  });

  it("offers no hosted provider when the managed policy allows only local ones, and says the policy is why", () => {
    const policy: ManagedPolicyStatus = { files: [], values: { allowedProviders: ["ollama"] }, sources: {}, locked: [], issues: [] };
    // The main process leaves disallowed providers out of the list; even a stale one is not offered.
    const choices = modelFitChoices({ issue, providers: [ollama, claude], managedPolicy: policy });
    assert.deepEqual(choices.hosted, []);
    assert.equal(choices.hostedBlockedByPolicy, true);
    const none = modelFitChoices({ issue, providers: [ollama] });
    assert.deepEqual(none.hosted, []);
    assert.equal(none.hostedBlockedByPolicy, false);
  });
});

describe("Model fit: the per-request override", () => {
  const offer: ModelFitOffer = {
    id: "fit_1", conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined,
    anchor: { providerId: "ollama", model: LOCAL_MODEL }, failed: { providerId: "ollama", model: LOCAL_MODEL },
    reason: "context-too-small", createdAt: 0,
  };
  const base = { providers: [ollama, claude], active: ollama, activeModel: LOCAL_MODEL, nova: false, offer };
  const override = { offerId: "fit_1", providerId: "anthropic" as const, model: "claude-sonnet-5-5" };

  it("keeps the active provider without an override, and refuses a model fit acceptance on an ordinary send", () => {
    const turn = resolveChatTurnProvider({ ...base, offer: undefined, override: undefined, consent: undefined });
    assert.equal(turn.provider.id, "ollama");
    assert.equal(turn.switchedFrom, undefined);
    assert.throws(
      () => resolveChatTurnProvider({ ...base, active: claude, activeModel: "claude-sonnet-5-5", offer: undefined, override: undefined, consent: freshConsent("anthropic", "claude-sonnet-5-5") }),
      /approval was for one request/,
    );
  });

  it("refuses an override without its offer, without an acceptance, or with a remembered one", () => {
    assert.throws(() => resolveChatTurnProvider({ ...base, offer: undefined, override, consent: freshConsent("anthropic", "claude-sonnet-5-5") }), /no longer available/);
    assert.throws(() => resolveChatTurnProvider({ ...base, override, consent: undefined }), ModelOverrideError);
    assert.throws(() => resolveChatTurnProvider({ ...base, override, consent: freshConsent("anthropic", "claude-sonnet-5-5", true) }), /needs your approval for this request/);
    assert.throws(() => resolveChatTurnProvider({ ...base, override, consent: freshConsent("openai") }), /needs your approval/);
    // An acceptance of another offer, one made before this offer, or for another model does not cover it.
    assert.throws(() => resolveChatTurnProvider({ ...base, override, consent: freshConsent("anthropic", "claude-sonnet-5-5", false, "fit_other") }), /needs your approval/);
    assert.throws(() => resolveChatTurnProvider({ ...base, offer: { ...offer, createdAt: Date.now() + 60_000 }, override, consent: freshConsent("anthropic", "claude-sonnet-5-5") }), /needs your approval/);
    assert.throws(() => resolveChatTurnProvider({ ...base, override, consent: freshConsent("anthropic", "claude-opus-5-5") }), /needs your approval/);
  });

  it("runs on the chosen provider with a fresh acceptance and records what it replaced", () => {
    const turn = resolveChatTurnProvider({ ...base, override, consent: freshConsent("anthropic", "claude-sonnet-5-5") });
    assert.equal(turn.provider.id, "anthropic");
    assert.equal(turn.model, "claude-sonnet-5-5");
    assert.deepEqual(turn.switchedFrom, { providerId: "ollama", model: LOCAL_MODEL, reason: "context-too-small", toOnDevice: false });
  });

  it("refuses a hosted provider that reports no model, since the approval names one", () => {
    const unpinned: ProviderSummary = { ...claude, models: [], defaultModel: undefined };
    assert.throws(
      () => resolveChatTurnProvider({ ...base, providers: [ollama, unpinned], override: { offerId: "fit_1", providerId: "anthropic" }, consent: freshConsent("anthropic") }),
      /does not report a model yet/,
    );
    assert.deepEqual(modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL }, providers: [ollama, unpinned] }).hosted, []);
    // A model the managed policy put in an empty list is allowed, not reported, so it is not offered or accepted.
    const policyOnly: ProviderSummary = { ...claude, models: ["claude-sonnet-5-5"], defaultModel: "claude-sonnet-5-5", modelsFromPolicy: true };
    const policyChoices = modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL }, providers: [ollama, policyOnly] });
    assert.deepEqual(policyChoices.hosted, []);
    // The notice names the policy as the reason, not an unready provider.
    assert.equal(policyChoices.hostedBlockedByPolicy, true);
    assert.throws(
      () => resolveChatTurnProvider({ ...base, providers: [ollama, policyOnly], override, consent: freshConsent("anthropic", "claude-sonnet-5-5") }),
      /does not report a model yet/,
    );
    // A configured default the provider does not list falls back to a model it does list.
    const unlistedDefault: ProviderSummary = { ...claude, models: ["claude-sonnet-5-5"], defaultModel: "claude-from-config" };
    assert.deepEqual(modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL }, providers: [ollama, unlistedDefault] }).hosted.map((choice) => choice.model), ["claude-sonnet-5-5"]);
    // A default from the CLI's config with no listed models (Codex without its model cache) is not offered either.
    const configDefaultOnly: ProviderSummary = { ...claude, models: [], defaultModel: "claude-sonnet-5-5" };
    assert.deepEqual(modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL }, providers: [ollama, configDefaultOnly] }).hosted, []);
    assert.throws(
      () => resolveChatTurnProvider({ ...base, providers: [ollama, configDefaultOnly], override, consent: freshConsent("anthropic", "claude-sonnet-5-5") }),
      /does not report a model yet/,
    );
    // The placeholder is the Gemini adapter's own no `--model` value.
    assert.equal(isPlaceholderModel(GEMINI_DEFAULT_MODEL), true);
    // A CLI default placeholder is not a model: the CLI could answer with another one.
    const gemini: ProviderSummary = { ...claude, id: "gemini", name: "Gemini CLI", models: ["gemini-default"], defaultModel: "gemini-default" };
    assert.deepEqual(modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL }, providers: [ollama, gemini] }).hosted, []);
    assert.throws(
      () => resolveChatTurnProvider({ ...base, providers: [ollama, gemini], override: { offerId: "fit_1", providerId: "gemini", model: "gemini-default" }, consent: freshConsent("gemini", "gemini-default") }),
      /does not report a model yet/,
    );
  });

  it("refuses a provider that is not listed (left out by policy) or not ready, a stale offer, and Nova", () => {
    assert.throws(() => resolveChatTurnProvider({ ...base, providers: [ollama], override, consent: freshConsent("anthropic") }), /not available on this device/);
    assert.throws(() => resolveChatTurnProvider({ ...base, providers: [ollama, codexSignedOut], override: { offerId: "fit_1", providerId: "openai" }, consent: freshConsent("openai") }), /not ready/);
    assert.throws(() => resolveChatTurnProvider({ ...base, activeModel: "gpt-oss:20b", override, consent: freshConsent("anthropic") }), /changed since this request failed/);
    assert.throws(() => resolveChatTurnProvider({ ...base, nova: true, override, consent: freshConsent("anthropic") }), /Nova/);
  });

  it("refuses a model server outside this device as a choice for one request", () => {
    const remoteLmStudio: ProviderSummary = { id: "lm-studio", name: "LM Studio", description: "", isLocal: false, status: "connected", models: ["qwen3-30b"] };
    assert.throws(() => resolveChatTurnProvider({ ...base, providers: [ollama, remoteLmStudio], override: { offerId: "fit_1", providerId: "lm-studio", model: "qwen3-30b" }, consent: freshConsent("lm-studio", "qwen3-30b") }), /server outside this device/);
    assert.deepEqual(modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL }, providers: [ollama, remoteLmStudio, claude] }).hosted.map((choice) => choice.providerId), ["anthropic"]);
  });

  it("runs on a larger local model without a hosted acceptance, but never on an Ollama Cloud model", () => {
    const turn = resolveChatTurnProvider({ ...base, override: { offerId: "fit_1", providerId: "ollama", model: "gpt-oss:20b" }, consent: undefined });
    assert.equal(turn.model, "gpt-oss:20b");
    const withCloud = { ...ollama, models: [...ollama.models, "gpt-oss:120b-cloud"] };
    assert.throws(
      () => resolveChatTurnProvider({ ...base, providers: [withCloud, claude], override: { offerId: "fit_1", providerId: "ollama", model: "gpt-oss:120b-cloud" }, consent: undefined }),
      /runs on another server/,
    );
    // A remote-backed alias with no cloud suffix, as Ollama's /api/tags marks it.
    const withAlias = { ...ollama, models: [...ollama.models, "big-70b"], remoteModels: ["big-70b"] };
    assert.throws(
      () => resolveChatTurnProvider({ ...base, providers: [withAlias, claude], override: { offerId: "fit_1", providerId: "ollama", model: "big-70b" }, consent: undefined }),
      /runs on another server/,
    );
    assert.deepEqual(modelFitChoices({ issue: { reason: "context-too-small", providerId: "ollama", model: LOCAL_MODEL, neededTokens: 40652 }, contextWindows: new Map([[modelFitContextKey("ollama", "gpt-oss:20b"), 65536], [modelFitContextKey("ollama", "big-70b"), 65536]]), providers: [withAlias] }).local.map((choice) => choice.model), ["gpt-oss:20b"]);
  });

  for (const [providerId, error] of [
    ["lemonade", 'HTTP 400 {"error":{"type":"exceed_context_size_error","n_prompt_tokens":20000,"n_ctx":8192}}'],
    ["lm-studio", "LM Studio context length too small: This request needs 20,000 tokens of context, but local-8b is loaded in LM Studio with a context length of 8,192."],
  ] as const) {
    it(`requires room for the answer when ${providerId} reports a prompt-only count`, () => {
      const issue = classifyModelFitFailure(error, { providerId, model: "local-8b", isLocal: true });
      assert.ok(issue);
      const contextWindow = (tokens: number) => new Map([[modelFitContextKey("ollama", "gpt-oss:20b"), tokens]]);
      assert.deepEqual(modelFitChoices({ issue, providers: [ollama], contextWindows: contextWindow(21023) }).local, []);
      assert.deepEqual(modelFitChoices({ issue, providers: [ollama], contextWindows: contextWindow(21024) }).local.map((choice) => choice.model), ["gpt-oss:20b"]);
    });
  }

  it("offers a same-size local model with enough context only for a context failure", () => {
    const provider = { ...ollama, models: [LOCAL_MODEL, "another-8b"] };
    const issue = { providerId: "ollama", model: LOCAL_MODEL, neededTokens: 32000 } as const;
    const contextWindows = new Map([[modelFitContextKey("ollama", "another-8b"), 32768]]);
    assert.deepEqual(modelFitChoices({ issue: { ...issue, reason: "context-too-small" }, providers: [provider], contextWindows }).local.map((choice) => choice.model), ["another-8b"]);
    assert.deepEqual(modelFitChoices({ issue: { ...issue, reason: "repeated-failure" }, providers: [provider], contextWindows }).local, []);
  });

  it("keeps the active model as the anchor after a larger local model also failed", () => {
    const retried: ModelFitOffer = { ...offer, failed: { providerId: "ollama", model: "gpt-oss:20b" } };
    const turn = resolveChatTurnProvider({ ...base, offer: retried, override, consent: freshConsent("anthropic", "claude-sonnet-5-5") });
    assert.deepEqual(turn.switchedFrom, { providerId: "ollama", model: LOCAL_MODEL, reason: "context-too-small", toOnDevice: false });
    assert.throws(() => resolveChatTurnProvider({ ...base, offer: retried, override: { offerId: "fit_1", providerId: "ollama", model: "gpt-oss:20b" }, consent: undefined }), /already could not do this request/);
  });
});

describe("Model fit: offers", () => {
  it("ends every refusal of a gone or used offer with the resend line Chat reads", () => {
    const offers = new ModelFitOffers();
    const request = { conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined };
    assert.throws(() => offers.check("fit_missing", request), (error: Error) => error.message.endsWith(MODEL_FIT_RESEND));
    const { offerId: id } = offers.issue({ ...request, anchor: { providerId: "ollama", model: LOCAL_MODEL }, failed: { providerId: "ollama", model: LOCAL_MODEL }, reason: "context-too-small" });
    assert.throws(() => offers.check(id, { ...request, content: "other" }), (error: Error) => error.message.endsWith(MODEL_FIT_RESEND));
    offers.claim(id);
    assert.throws(() => offers.claim(id), (error: Error) => error.message.endsWith(MODEL_FIT_RESEND));
  });

  it("says an offer that expired between check and claim is no longer available, not used", () => {
    let now = 0;
    const offers = new ModelFitOffers(() => now);
    const request = { conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined };
    const { offerId: id } = offers.issue({ ...request, anchor: { providerId: "ollama", model: LOCAL_MODEL }, failed: { providerId: "ollama", model: LOCAL_MODEL }, reason: "context-too-small" });
    offers.check(id, request);
    now = MODEL_FIT_OFFER_TTL_MS;
    assert.throws(() => offers.claim(id), /no longer available/);
  });

  it("lets only one send claim an offer", () => {
    const offers = new ModelFitOffers();
    const { offerId: id } = offers.issue({ conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined, anchor: { providerId: "ollama", model: LOCAL_MODEL }, failed: { providerId: "ollama", model: LOCAL_MODEL }, reason: "context-too-small" });
    const request = { conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined };
    // Both sends pass the check before either claims it.
    offers.check(id, request);
    offers.check(id, request);
    offers.claim(id);
    assert.throws(() => offers.claim(id), /already used/);
  });

  it("replaces an earlier offer for the same conversation, and keeps other conversations' offers", () => {
    const offers = new ModelFitOffers();
    const base = { tenantId: undefined, content: "q", workspaceKey: undefined, anchor: { providerId: "ollama" as const, model: LOCAL_MODEL }, failed: { providerId: "ollama" as const, model: LOCAL_MODEL }, reason: "context-too-small" as const };
    const { offerId: first } = offers.issue({ ...base, conversationId: "chat_1" });
    const { offerId: other } = offers.issue({ ...base, conversationId: "chat_2" });
    const { offerId: second } = offers.issue({ ...base, conversationId: "chat_1" });
    assert.throws(() => offers.check(first, { conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined }), /no longer available/);
    offers.check(second, { conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined });
    offers.check(other, { conversationId: "chat_2", tenantId: undefined, content: "q", workspaceKey: undefined });
  });

  it("binds an offer to its conversation, organization and question, and lets it expire", () => {
    let now = 1_000;
    const offers = new ModelFitOffers(() => now);
    const { offerId: id } = offers.issue({ conversationId: "chat_1", tenantId: "tenant-1", content: "q", workspaceKey: undefined, anchor: { providerId: "ollama", model: LOCAL_MODEL }, failed: { providerId: "ollama", model: LOCAL_MODEL }, reason: "context-too-small" });
    assert.equal(offers.check(id, { conversationId: "chat_1", tenantId: "tenant-1", content: "q", workspaceKey: undefined }).id, id);
    assert.throws(() => offers.check(id, { conversationId: "chat_2", tenantId: "tenant-1", content: "q", workspaceKey: undefined }), /another question/);
    assert.throws(() => offers.check(id, { conversationId: "chat_1", tenantId: undefined, content: "q", workspaceKey: undefined }), /another question/);
    assert.throws(() => offers.check(id, { conversationId: "chat_1", tenantId: "tenant-1", content: "other", workspaceKey: undefined }), /another question/);
    assert.throws(() => offers.check(id, { conversationId: "chat_1", tenantId: "tenant-1", content: "q", workspaceKey: '{"workspaceId":"w1"}' }), /another question/);
    now += MODEL_FIT_OFFER_TTL_MS + 1;
    assert.throws(() => offers.check(id, { conversationId: "chat_1", tenantId: "tenant-1", content: "q", workspaceKey: undefined }), /no longer available/);
  });
});

/** A local model that rejects every prompt for its size, and a hosted one that answers. */
function chatHost(store: IntelligenceSqliteStore, built: string[], onDevice: (model: string | undefined) => boolean = () => true, bindings: Array<{ endpoint: string | undefined } | undefined> = []): ChatServiceHost {
  const failingLocal: RunLlmApi = {
    available: true,
    defaultModel: LOCAL_MODEL,
    async complete() { throw new Error(ADAPTER_ERROR); },
    // eslint-disable-next-line require-yield
    async *stream() { throw new Error(ADAPTER_ERROR); },
  };
  const hosted: RunLlmApi = {
    available: true,
    defaultModel: "claude-sonnet-5-5",
    async complete() { return { text: '{"final":true,"answer":"Pre-provisioning runs the device phase before the user signs in."}', model: "claude-sonnet-5-5" }; },
    async *stream() { yield { delta: "Pre-provisioning runs the device phase first.", accumulated: "Pre-provisioning runs the device phase first.", done: true, model: "claude-sonnet-5-5" }; },
  };
  return {
    read: async () => ({ activeProviderId: "ollama", activeModelByProviderId: { ollama: LOCAL_MODEL }, installedAgents: [], tenants: [] }),
    resolveTenant: () => { throw new Error("no tenant in this test"); },
    requireIntelligenceStore: () => store,
    listProviders: async () => [ollama, claude],
    verifyOnDeviceModel: async (_providerId: ProviderId, model: string | undefined) => onDevice(model),
    providerTarget: async (providerId: ProviderId) => ({ endpoint: providerId === "anthropic" ? "claude-code" : undefined, destination: `dest-${providerId}` }),
    buildLlm: async (providerId: ProviderId, _model: string | undefined, binding?: { endpoint: string | undefined }) => {
      built.push(providerId);
      bindings.push(binding);
      return providerId === "anthropic" ? hosted : failingLocal;
    },
    intelligenceStore: store,
    graphFactory: undefined,
    appVersion: "test",
    userDataPath: undefined,
  } as unknown as ChatServiceHost;
}

async function withStore(run: (store: IntelligenceSqliteStore) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "openadminos-model-fit-"));
  const store = new IntelligenceSqliteStore(join(dir, "openadminos.db"));
  try { await run(store); } finally { store.close(); await rm(dir, { recursive: true, force: true }); }
}

const QUESTION = "How does Windows Autopilot pre-provisioning work?";

describe("Model fit in Chat", () => {
  for (const mode of ["auto", "always-agentic"] as const) {
    it(`reports failed public verification alongside a local context limit in ${mode} mode`, async () => {
      await withStore(async (store) => {
        store.setChatInvestigationMode(mode, new Date().toISOString());
        const host = chatHost(store, []);
        const local = await host.buildLlm("ollama", LOCAL_MODEL);
        let requested = false;
        local.complete = async () => {
          if (requested) throw new Error(ADAPTER_ERROR);
          requested = true;
          // The local model asks for a web tool that is unavailable in this session.
          return { text: JSON.stringify({ kind: "docs", tool: "web_search", params: { query: "Autopilot guidance" } }), model: LOCAL_MODEL };
        };
        const service = new IntuneChatService(host);
        const { assistantMessage, conversation } = await service.streamIntuneChatMessage({ content: QUESTION }, () => {});
        assert.equal(assistantMessage.modelFit?.reason, "context-too-small");
        assert.equal(assistantMessage.failureParts?.kind, "web-verification");
        assert.ok(assistantMessage.toolTrace?.some(step => step.tool === "web_search" && step.error));
        const saved = store.listMessages(conversation.id).at(-1)!;
        assert.equal(saved.modelFit?.reason, "context-too-small");
        assert.equal(saved.failureParts?.kind, "web-verification");
      });
    });
  }

  it("keeps a streamed partial answer separate from a multiline failure after reload", async () => {
    await withStore(async (store) => {
      store.setChatInvestigationMode("always-deterministic", new Date().toISOString());
      const partial = "First paragraph.\n\nSecond paragraph.";
      const host = chatHost(store, []);
      const local = await host.buildLlm("ollama", LOCAL_MODEL);
      local.stream = async function* () {
        yield { delta: partial, accumulated: partial, done: false, model: LOCAL_MODEL };
        throw new Error(`${ADAPTER_ERROR}\n\nTry a shorter question.`);
      };
      const service = new IntuneChatService(host);
      const result = await service.streamIntuneChatMessage({ content: QUESTION }, () => {});
      const saved = store.listMessages(result.conversation.id).at(-1)!;
      assert.equal(saved.status, "failed");
      assert.equal(saved.failureParts?.partialLength, partial.length);
      assert.equal(saved.content.slice(0, saved.failureParts?.partialLength), partial);
      assert.match(saved.error!, /Try a shorter question/);
    });
  });

  it("records the issue on a failed answer and sends nothing to a hosted provider", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const service = new IntuneChatService(chatHost(store, built));
      const events: IntuneChatStreamEvent[] = [];
      const result = await service.streamIntuneChatMessage({ content: QUESTION }, (event) => events.push(event));
      assert.equal(result.assistantMessage.status, "failed");
      const { offerId, offerExpiresAt, ...issue } = result.assistantMessage.modelFit!;
      assert.ok(offerExpiresAt && offerExpiresAt > Date.now());
      assert.deepEqual(issue, { reason: "context-too-small", neededTokens: 40652, limitTokens: 16384, providerId: "ollama", model: LOCAL_MODEL });
      assert.match(offerId!, /^fit_/);
      assert.ok(events.some((event) => event.type === "failed"));
      assert.ok(built.length > 0 && built.every((id) => id === "ollama"), `built ${built.join(", ")}`);
      // Stored with the answer, so a reload keeps the offer's reason.
      assert.equal(store.listMessages(result.conversation.id).at(-1)?.modelFit?.neededTokens, 40652);
      assert.deepEqual(result.assistantMessage.failureParts, { kind: "provider", partialLength: 0, notices: [] });
      assert.deepEqual(store.listMessages(result.conversation.id).at(-1)?.failureParts, result.assistantMessage.failureParts);
      // The offer is in memory only and single use, so it is not stored.
      assert.equal(store.listMessages(result.conversation.id).at(-1)?.modelFit?.offerId, undefined);
      assert.equal(store.listMessages(result.conversation.id).at(-1)?.modelFit?.offerExpiresAt, undefined);
    });
  });

  it("refuses an override with no offer from a failed answer, and a hosted one without a per-request acceptance, before any model is built", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const service = new IntuneChatService(chatHost(store, built));
      // No failure came first: there is no offer to take up.
      await assert.rejects(
        service.streamIntuneChatMessage({ content: QUESTION, modelOverride: { offerId: "fit_made_up", providerId: "anthropic", model: "claude-sonnet-5-5" }, hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5") }, () => undefined),
        /no longer available/,
      );
      assert.deepEqual(built, []);
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      built.length = 0;
      const modelOverride = { offerId, providerId: "anthropic" as const, model: "claude-sonnet-5-5" };
      const conversationId = failed.conversation.id;
      await assert.rejects(service.streamIntuneChatMessage({ content: QUESTION, conversationId, modelOverride }, () => undefined), /needs your approval for this request/);
      await assert.rejects(
        service.streamIntuneChatMessage({ content: QUESTION, conversationId, modelOverride, hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", true) }, () => undefined),
        /needs your approval for this request/,
      );
      // The offer is for this question in this conversation only.
      await assert.rejects(
        service.streamIntuneChatMessage({ content: "Another question about Autopilot", conversationId, modelOverride, hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5") }, () => undefined),
        /another question/,
      );
      assert.deepEqual(built, []);
    });
  });

  it("answers this one request with the chosen provider after the acceptance, names what it replaced, and uses the offer up", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const service = new IntuneChatService(chatHost(store, built));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      const conversationId = failed.conversation.id;
      built.length = 0;
      const accepted = {
        content: QUESTION,
        conversationId,
        modelOverride: { offerId, providerId: "anthropic" as const, model: "claude-sonnet-5-5", destination: "dest-anthropic" },
        hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
      };
      const result = await service.streamIntuneChatMessage(accepted, () => undefined);
      assert.equal(result.assistantMessage.status, "completed", result.assistantMessage.error);
      assert.equal(result.assistantMessage.providerId, "anthropic");
      assert.deepEqual(result.assistantMessage.switchedFrom, { providerId: "ollama", model: LOCAL_MODEL, reason: "context-too-small", toOnDevice: false });
      assert.ok(built.length > 0 && built.every((id) => id === "anthropic"), `built ${built.join(", ")}`);
      // Single use: the same acceptance cannot send it again.
      await assert.rejects(service.streamIntuneChatMessage({ ...accepted, hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId) }, () => undefined), /no longer available/);
      // The next request goes to the active local model again.
      const next = await service.streamIntuneChatMessage({ content: QUESTION, conversationId }, () => undefined);
      assert.equal(next.assistantMessage.providerId, "ollama");
      assert.equal(next.assistantMessage.switchedFrom, undefined);
    });
  });

  it("binds the chosen request to where its provider is reached when it is sent", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const bindings: Array<{ endpoint: string | undefined } | undefined> = [];
      const service = new IntuneChatService(chatHost(store, built, () => true, bindings));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      assert.ok(bindings.every((binding): boolean => binding === undefined), "an ordinary send is not bound");
      bindings.length = 0;
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      await service.streamIntuneChatMessage({
        content: QUESTION,
        conversationId: failed.conversation.id,
        modelOverride: { offerId, providerId: "anthropic", model: "claude-sonnet-5-5", destination: "dest-anthropic" },
        hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
      }, () => undefined);
      assert.ok(bindings.length > 0 && bindings.every((binding) => binding?.endpoint === "claude-code"), JSON.stringify(bindings));
    });
  });

  it("keeps where a stopped request went", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const host = chatHost(store, built);
      const controller = new AbortController();
      // The hosted model starts answering, then the admin stops the response.
      const stalling: RunLlmApi = {
        available: true,
        defaultModel: "claude-sonnet-5-5",
        complete: (options) => new Promise((_resolve, reject) => {
          controller.abort();
          options.signal?.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
          if (options.signal?.aborted) reject(new Error("stopped"));
        }),
        // eslint-disable-next-line require-yield
        async *stream(options) { controller.abort(); if (options.signal?.aborted) throw new Error("stopped"); },
      };
      const buildLlm = host.buildLlm.bind(host);
      host.buildLlm = async (providerId, model, binding) => (providerId === "anthropic" ? (built.push(providerId), stalling) : buildLlm(providerId, model, binding));
      const service = new IntuneChatService(host);
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      const stopped = await service.streamIntuneChatMessage({
        content: QUESTION,
        conversationId: failed.conversation.id,
        modelOverride: { offerId, providerId: "anthropic", model: "claude-sonnet-5-5", destination: "dest-anthropic" },
        hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
      }, () => undefined, { signal: controller.signal });
      assert.equal(stopped.assistantMessage.status, "cancelled");
      assert.equal(stopped.assistantMessage.providerId, "anthropic");
      assert.deepEqual(stopped.assistantMessage.switchedFrom, { providerId: "ollama", model: LOCAL_MODEL, reason: "context-too-small", toOnDevice: false });
    });
  });

  it("refuses a hosted choice whose destination changed after its accept step opened", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const host = chatHost(store, built);
      let destination = "resource-a";
      host.providerTarget = async () => ({ endpoint: destination, destination });
      const service = new IntuneChatService(host);
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      built.length = 0;
      // The accept step saw resource A; Settings now point the same deployment name at resource B.
      destination = "resource-b";
      const accepted = {
        content: QUESTION,
        conversationId: failed.conversation.id,
        modelOverride: { offerId, providerId: "anthropic" as const, model: "claude-sonnet-5-5", destination: "resource-a" },
        hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
      };
      await assert.rejects(service.streamIntuneChatMessage(accepted, () => undefined), /settings changed after you chose it/);
      assert.deepEqual(built, []);
      destination = "resource-a";
      const answered = await service.streamIntuneChatMessage(accepted, () => undefined);
      assert.equal(answered.assistantMessage.providerId, "anthropic");
    });
  });

  it("checks an on-device retry again before each model call and names no destination when nothing went out", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      let checks = 0;
      // On this device when the first request fails and when the retry is accepted, a remote-backed
      // alias by the time the model is called.
      const service = new IntuneChatService(chatHost(store, built, () => (checks += 1) <= 2));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const result = await service.streamIntuneChatMessage({
        content: QUESTION,
        conversationId: failed.conversation.id,
        modelOverride: { offerId: failed.assistantMessage.modelFit!.offerId!, providerId: "ollama", model: "gpt-oss:20b" },
      }, () => undefined);
      assert.equal(result.assistantMessage.status, "failed");
      assert.match(result.assistantMessage.error ?? "", /still runs on this device/);
      assert.equal(result.assistantMessage.switchedFrom, undefined);
      assert.ok(checks >= 3);
    });
  });

  it("guards every call of a wrapped model and reports each dispatch", async () => {
    const calls: string[] = [];
    let allowed = true;
    const inner: RunLlmApi = {
      available: true,
      async complete() { calls.push("complete"); return { text: "ok", model: "m" }; },
      async *stream() { calls.push("stream"); yield { delta: "ok", accumulated: "ok", done: true, model: "m" }; },
    };
    let dispatched = 0;
    const guarded = guardModelFitLlm(inner, {
      before: async () => { if (!allowed) throw new Error("not on this device"); },
      dispatched: () => { dispatched += 1; },
    });
    await guarded.complete({ prompt: "a" });
    // A call that is already stopped, or is stopped while its check runs, never reaches the adapter.
    const stopped = new AbortController();
    stopped.abort();
    await assert.rejects(guarded.complete({ prompt: "stopped", signal: stopped.signal }));
    const during = new AbortController();
    const stoppingGuard = guardModelFitLlm(inner, { before: async () => { during.abort(); }, dispatched: () => { dispatched += 1; } });
    await assert.rejects(stoppingGuard.complete({ prompt: "stopped during check", signal: during.signal }));
    const duringStream = new AbortController();
    const stoppingStream = guardModelFitLlm(inner, {
      before: async () => { duringStream.abort(); },
      dispatched: () => { dispatched += 1; },
    });
    await assert.rejects((async () => {
      for await (const _chunk of stoppingStream.stream({ prompt: "stopped during stream check", signal: duringStream.signal })) { /* drain */ }
    })(), { name: "AbortError" });
    assert.ok(duringStream.signal.aborted);
    assert.ok(!calls.includes("stream"));
    assert.equal(dispatched, 1);
    allowed = false;
    await assert.rejects(guarded.complete({ prompt: "b" }), /not on this device/);
    await assert.rejects((async () => { for await (const _chunk of guarded.stream({ prompt: "c" })) { /* drain */ } })(), /not on this device/);
    assert.deepEqual(calls, ["complete"]);
    assert.equal(dispatched, 1);
  });

  it("passes the same on-device check to the adapter for an internal resend", async () => {
    const inner: RunLlmApi = {
      available: true,
      async complete(options) {
        await options.beforeOllamaResend?.();
        return { text: "ok", model: "m" };
      },
      async *stream(options) {
        await options.beforeOllamaResend?.();
        yield { delta: "ok", accumulated: "ok", done: true, model: "m" };
      },
    };
    for (const method of ["complete", "stream"] as const) {
      let checked = 0;
      const wrapped = guardModelFitLlm(inner, {
        before: async () => {
          if (++checked === 2) throw new Error("Model no longer on this device.");
        },
        dispatched: () => undefined,
      });
      await assert.rejects(async () => {
        if (method === "complete") await wrapped.complete({ prompt: "test" });
        else for await (const _chunk of wrapped.stream({ prompt: "test" })) { /* drain */ }
      }, /Model no longer on this device/);
      assert.equal(checked, 2);
    }
  });

  it("refuses a call that names another model than the reviewed one", async () => {
    const calls: Array<string | undefined> = [];
    const inner: RunLlmApi = {
      available: true,
      async complete(options) { calls.push(options.model); return { text: "ok", model: "m" }; },
      async *stream(options) { calls.push(options.model); yield { delta: "ok", accumulated: "ok", done: true, model: "m" }; },
    };
    let dispatched = 0;
    const guarded = guardModelFitLlm(inner, { before: async () => undefined, dispatched: () => { dispatched += 1; }, model: "gpt-oss:20b" });
    await guarded.complete({ prompt: "a" });
    await guarded.complete({ prompt: "b", model: "gpt-oss:20b" });
    await assert.rejects(guarded.complete({ prompt: "c", model: "gpt-oss:120b-cloud" }), /approved for gpt-oss:20b only/);
    await assert.rejects((async () => { for await (const _chunk of guarded.stream({ prompt: "d", model: "other" })) { /* drain */ } })(), /approved for gpt-oss:20b only/);
    assert.deepEqual(calls, [undefined, "gpt-oss:20b"]);
    assert.equal(dispatched, 2);
  });

  it("does not count a call to a model that is not available as dispatched", async () => {
    const inner: RunLlmApi = {
      available: false,
      async complete() { throw new Error("no model"); },
      async *stream() { throw new Error("no model"); },
    };
    let dispatched = 0;
    const guarded = guardModelFitLlm(inner, { before: async () => undefined, dispatched: () => { dispatched += 1; } });
    await assert.rejects(guarded.complete({ prompt: "a" }), /no model/);
    await assert.rejects((async () => { for await (const _chunk of guarded.stream({ prompt: "b" })) { /* drain */ } })(), /no model/);
    assert.equal(dispatched, 0);
  });

  it("stops a model fit request whose provider address moves while it runs", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const host = chatHost(store, built);
      let endpoint = "endpoint-a";
      host.providerTarget = async (providerId) => ({ endpoint: providerId === "anthropic" ? endpoint : undefined, destination: `dest-${providerId}` });
      // The address moves once the request is built and before its model call.
      const build = host.buildLlm.bind(host);
      host.buildLlm = async (providerId, model, binding) => { const llm = await build(providerId, model, binding); if (providerId === "anthropic") endpoint = "endpoint-b"; return llm; };
      const service = new IntuneChatService(host);
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      const result = await service.streamIntuneChatMessage({
        content: QUESTION,
        conversationId: failed.conversation.id,
        modelOverride: { offerId, providerId: "anthropic", model: "claude-sonnet-5-5", destination: "dest-anthropic" },
        hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
      }, () => undefined);
      assert.equal(result.assistantMessage.status, "failed");
      assert.match(result.assistantMessage.error ?? "", /settings changed while this request ran/);
      assert.equal(result.assistantMessage.switchedFrom, undefined);
    });
  });

  it("sends only one of two concurrent requests that take up the same offer", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const service = new IntuneChatService(chatHost(store, built));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      built.length = 0;
      const send = () => service.streamIntuneChatMessage({
        content: QUESTION,
        conversationId: failed.conversation.id,
        modelOverride: { offerId, providerId: "anthropic", model: "claude-sonnet-5-5", destination: "dest-anthropic" },
        hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
      }, () => undefined);
      const results = await Promise.allSettled([send(), send()]);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      const refused = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
      assert.match(String(refused.reason), /already used|no longer available/);
    });
  });

  it("sends an on-device retry only after a fresh check that the model runs here", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      // gpt-oss:20b turned into a remote-backed alias since the provider list was read.
      const service = new IntuneChatService(chatHost(store, built, (model) => model !== "gpt-oss:20b"));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      built.length = 0;
      await assert.rejects(
        service.streamIntuneChatMessage({
          content: QUESTION,
          conversationId: failed.conversation.id,
          modelOverride: { offerId: failed.assistantMessage.modelFit!.offerId!, providerId: "ollama", model: "gpt-oss:20b" },
        }, () => undefined),
        /could not confirm that gpt-oss:20b runs on this device/,
      );
      assert.deepEqual(built, []);
    });
  });

  it("makes no offer when the model no longer runs on this device when it fails", async () => {
    await withStore(async (store) => {
      const service = new IntuneChatService(chatHost(store, [], () => false));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      assert.equal(failed.assistantMessage.status, "failed");
      assert.equal(failed.assistantMessage.modelFit, undefined);
    });
  });

  it("ends as stopped, with no offer, when Stop comes while the locality check runs", async () => {
    await withStore(async (store) => {
      const controller = new AbortController();
      const host = chatHost(store, []);
      // The admin presses Stop while the check after the failure is still reading the model list.
      host.verifyOnDeviceModel = async () => { controller.abort(); return true; };
      const service = new IntuneChatService(host);
      const result = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined, { signal: controller.signal });
      assert.equal(result.assistantMessage.status, "cancelled");
      assert.equal(result.assistantMessage.modelFit, undefined);
    });
  });

  it("refuses a model fit acceptance on the non-streaming send", async () => {
    await withStore(async (store) => {
      const service = new IntuneChatService(chatHost(store, []));
      await assert.rejects(service.sendIntuneChatMessage({ content: QUESTION, hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5") }), /works only in Chat/);
    });
  });

  it("refuses the send, with the offer still unused, when the conversation is deleted during the last read before the claim", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const host = chatHost(store, built);
      const service = new IntuneChatService(host);
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      const offerId = failed.assistantMessage.modelFit!.offerId!;
      built.length = 0;
      // The send reads the state at its start and again right before the claim; the deletion lands in that last read.
      const read = host.read.bind(host);
      let reads = 0;
      host.read = async () => {
        const state = await read();
        reads += 1;
        if (reads === 2) store.deleteConversation(failed.conversation.id);
        return state;
      };
      await assert.rejects(
        service.streamIntuneChatMessage({
          content: QUESTION,
          conversationId: failed.conversation.id,
          modelOverride: { offerId, providerId: "anthropic", model: "claude-sonnet-5-5", destination: "dest-anthropic" },
          hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, offerId),
        }, () => undefined),
        /deleted/,
      );
      assert.deepEqual(built, []);
    });
  });

  it("refuses an offer whose conversation was deleted", async () => {
    await withStore(async (store) => {
      const built: string[] = [];
      const service = new IntuneChatService(chatHost(store, built));
      const failed = await service.streamIntuneChatMessage({ content: QUESTION }, () => undefined);
      await service.deleteIntuneChatConversation(failed.conversation.id);
      built.length = 0;
      await assert.rejects(
        service.streamIntuneChatMessage({
          content: QUESTION,
          conversationId: failed.conversation.id,
          modelOverride: { offerId: failed.assistantMessage.modelFit!.offerId!, providerId: "anthropic", model: "claude-sonnet-5-5", destination: "dest-anthropic" },
          hostedProviderConsent: freshConsent("anthropic", "claude-sonnet-5-5", false, failed.assistantMessage.modelFit!.offerId!),
        }, () => undefined),
        (error: Error) => /deleted/.test(error.message) && error.message.endsWith(MODEL_FIT_RESEND),
      );
      assert.deepEqual(built, []);
    });
  });
});

it("refuses a Chat send to an Ollama Cloud alias until the hosted model is confirmed", async () => {
  await withStore(async (store) => {
    const built: string[] = [];
    const host = chatHost(store, built);
    host.listProviders = async () => [{ ...ollama, remoteModels: [LOCAL_MODEL] }];
    const service = new IntuneChatService(host);
    await assert.rejects(
      service.streamIntuneChatMessage({ content: QUESTION }, () => undefined),
      /Hosted provider confirmation is required/,
    );
    const consent = { noTenant: true as const, providerId: "ollama" as const, model: LOCAL_MODEL, acknowledgedAt: new Date().toISOString() };
    await assert.rejects(
      service.streamIntuneChatMessage({ content: QUESTION, hostedProviderConsent: { ...consent, remember: true, ollamaDestination: "ollama-endpoint" } }, () => undefined),
      /Ollama destination changed or was not confirmed/,
    );
    await assert.rejects(
      service.streamIntuneChatMessage({ content: QUESTION, hostedProviderConsent: consent }, () => undefined),
      /Ollama destination changed or was not confirmed/,
    );
    assert.equal(built.length, 0);
    const result = await service.streamIntuneChatMessage({
      content: QUESTION,
      hostedProviderConsent: { ...consent, ollamaDestination: "ollama-cloud" },
    }, () => undefined);
    assert.ok(built.includes("ollama"));
    assert.equal(result.assistantMessage.modelFit, undefined);
  });
});

it("does not dispatch a Chat request if a previously local Ollama alias cannot be verified", async () => {
  await withStore(async (store) => {
    const host = chatHost(store, []);
    let calls = 0;
    host.verifyLocalOllamaModel = async () => false;
    host.buildLlm = async () => ({
      available: true,
      async complete() { calls += 1; throw new Error("Unexpected model call"); },
      async *stream() { calls += 1; throw new Error("Unexpected model call"); },
    });
    const result = await new IntuneChatService(host).streamIntuneChatMessage({ content: QUESTION }, () => undefined);
    assert.match(result.assistantMessage.error ?? "", /still runs on this device/);
    assert.equal(calls, 0);
  });
});

it("offers device writes in no-organization Chat and requires hosted send approval", async () => {
  await withStore(async store => {
    store.setChatInvestigationMode("always-agentic", new Date().toISOString());
    const host = chatHost(store, []);
    host.read = async () => ({ activeProviderId: "anthropic", installedAgents: [], tenants: [] });
    host.desktopChatMode = async () => "write";
    const content = "Delete the selected item in this desktop app.";
    const tool = "mcp__windows__desktop_invoke";
    let executions = 0;
    let completions = 0;
    host.desktopChatContext = async () => ({
      mode: "write", tools: desktopToolDefinitions("write"),
      async call(_tool, _params, _signal, waiting) {
        executions++;
        waiting?.("Waiting for the admin to confirm this action in OpenAdminOS.");
        throw new Error("The admin cancelled this action.");
      },
    });
    host.buildLlm = async () => ({
      available: true,
      async complete({ prompt, system }) {
        assert.match(system ?? "", /This question is about this device/);
        if (completions++ === 0) return { text: JSON.stringify({ tool, params: { windowId: "fixture-window", elementId: 1 } }), model: claude.defaultModel! };
        assert.match(prompt, /Waiting for the admin to confirm this action in OpenAdminOS/);
        assert.match(prompt, /The admin cancelled this action/);
        return { text: JSON.stringify({ final: true, answer: "The action was cancelled." }), model: claude.defaultModel! };
      },
      async *stream() {},
    });
    const service = new IntuneChatService(host);
    assert.deepEqual(await service.previewIntuneChatSend({ content }), { reachesModel: true });
    await assert.rejects(service.streamIntuneChatMessage({ content }, () => {}), /Hosted provider confirmation is required/);
    const approved = {
      content,
      hostedProviderConsent: {
        noTenant: true as const, providerId: "anthropic" as const, model: claude.defaultModel,
        acknowledgedAt: new Date().toISOString(),
      },
    };
    const result = await service.streamIntuneChatMessage(approved, () => {});
    assert.equal(result.assistantMessage.content, "The action was cancelled.");
    assert.equal(executions, 1);
    assert.equal(completions, 2);
    assert.equal(result.assistantMessage.toolTrace?.[0]?.tool, tool);

    const scheduled = await service.streamIntuneChatMessage(approved, () => {}, { scheduledConsent: () => true });
    assert.match(scheduled.assistantMessage.content, /cannot perform tenant changes/i);
    assert.equal(executions, 1);
    assert.equal(completions, 2);
  });
});
