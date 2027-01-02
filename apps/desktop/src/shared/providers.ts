import type { ProviderId } from "./openAdminOS.js";

const IMPLEMENTED_PROVIDER_IDS: ReadonlySet<ProviderId> = new Set([
  "ollama",
  "apple-foundation",
  "windows-ai",
  "lm-studio",
  "lemonade",
  "machines",
  "anthropic",
  "openai",
  "azure-openai",
  "copilot",
  "gemini",
]);

export function isProviderImplemented(id: ProviderId): boolean {
  return IMPLEMENTED_PROVIDER_IDS.has(id);
}

/**
 * How prompts reach a hosted provider, named per provider type: through
 * a locally installed vendor CLI, or straight to an API endpoint.
 */
const HOSTED_CHANNELS: Partial<Record<ProviderId, string>> = {
  anthropic: "the Claude Code CLI to Anthropic",
  openai: "the Codex CLI to OpenAI",
  copilot: "the GitHub Copilot CLI to GitHub",
  gemini: "the Gemini CLI to Google",
  "azure-openai": "the Azure OpenAI API to your deployment",
};

export function hostedChannel(provider: { id: ProviderId; name: string }): string {
  return HOSTED_CHANNELS[provider.id] ?? `the ${provider.name} API`;
}

export function providerInstallGuideUrl(providerId: ProviderId): string | undefined {
  switch (providerId) {
    case "ollama":
      return "https://ollama.com/download";
    case "apple-foundation":
      return "https://support.apple.com/121115";
    case "lm-studio":
      return "https://lmstudio.ai";
    case "lemonade":
      return "https://lemonade-server.ai";
    case "anthropic":
      return "https://docs.anthropic.com/en/docs/claude-code/overview";
    case "openai":
      return "https://github.com/openai/codex";
    case "copilot":
      return "https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli";
    case "gemini":
      return "https://geminicli.com/docs/get-started/authentication/";
    case "azure-openai":
      return "https://learn.microsoft.com/en-us/azure/ai-services/openai/";
    default:
      return undefined;
  }
}
