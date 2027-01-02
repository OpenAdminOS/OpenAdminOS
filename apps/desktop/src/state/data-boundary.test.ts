import { describe, expect, it } from "vitest";
import { createMockAppState, createMockMcpServers } from "../test/test-utils";
import { deriveDataBoundary } from "./data-boundary";
import type { ProviderSummary } from "../shared/openAdminOS";

describe("the status strip boundary for Copilot Fusion", () => {
  it("names the tier and says who sees the prompt", () => {
    const copilot: ProviderSummary = {
      id: "copilot", name: "GitHub Copilot CLI", description: "", isLocal: false, status: "connected",
      models: ["fusion-high"], modelLabels: { "fusion-high": "Copilot Fusion High" },
    };
    const boundary = deriveDataBoundary(createMockAppState({ providers: [copilot], activeProviderId: "copilot", activeModelByProviderId: { copilot: "fusion-high" } }));
    expect(boundary.kind).toBe("hosted");
    expect(boundary.model).toBe("Copilot Fusion High");
    expect(boundary.kind === "hosted" ? boundary.modelNote : undefined).toBe("Several models may see each prompt");
    expect(boundary.tooltip).toContain("Several models may see each prompt.");
  });
});

it("shows Ollama Cloud in the strip for remote aliases and cloud tags, and local for the local model", () => {
  const ollama: ProviderSummary = {
    id: "ollama", name: "Ollama", description: "", isLocal: true, status: "connected",
    models: ["llama3.1", "cloud-alias", "glm-4.6:cloud"], remoteModels: ["cloud-alias"],
  };
  const boundary = (model: string) => deriveDataBoundary(createMockAppState({
    providers: [ollama], activeProviderId: "ollama", activeModelByProviderId: { ollama: model },
  }));
  for (const model of ["cloud-alias", "glm-4.6:cloud"]) {
    expect(boundary(model)).toMatchObject({
      kind: "hosted", model, label: expect.stringContaining("Ollama Cloud · prompts processed on ollama.com"),
    });
  }
  expect(boundary("llama3.1")).toMatchObject({ kind: "local", model: "llama3.1" });
});

it("separates signed-in Graph queries from filtered public queries", () => {
  const host = "mcp.svc.cloud.microsoft";
  const server = {
    ...createMockMcpServers()[0]!, id: "microsoft-it-admins", auth: "microsoft-sign-in" as const, host,
    organization: { name: "North", connected: true }, installed: true, enabled: true,
    tools: [{ name: "microsoft_graph_get", description: "Read" }],
  };
  const state = createMockAppState({ mcpServers: [server] });
  const boundary = deriveDataBoundary(state);
  expect(boundary.tooltip).toContain(host);
  expect(boundary.tooltip).toContain("tenant names and IDs");
  expect(boundary.tooltip).not.toMatch(/filter blocks|current question only/);
  const mixed = deriveDataBoundary({ ...state, mcpServers: [server, { ...createMockMcpServers()[0]!, installed: true, enabled: true }] });
  expect(mixed.tooltip).toContain("Public reference queries");
  expect(mixed.tooltip).toContain("sent to learn.microsoft.com.");
  for (const patch of [{ enabled: false }, { organization: { name: "South", connected: false } }, { missingTools: ["microsoft_graph_get"] }]) {
    expect(deriveDataBoundary({ ...state, mcpServers: [{ ...server, ...patch }] }).tooltip).not.toContain(host);
  }
  expect(deriveDataBoundary({ ...state, chatToolUse: { available: false, notice: "Model too small" } }).tooltip).not.toContain(host);
});
