import type { RegistryAgent } from "./agents";

const serviceNames: Record<string, string> = {
  intune: "Microsoft Intune",
  entra: "Microsoft Entra ID",
  defender: "Microsoft Defender",
};

// Treat the three common spellings as one task, so "sign in" can't match
// unrelated words like "signals" and "Intune".
function searchTerms(text: string) {
  return text
    .toLowerCase()
    .replace(/\bsign[\s-]*ins?\b/g, "signin")
    .split(/[\s,-]+/)
    .filter(Boolean);
}

/** Match all the words, including permissions hidden in a collapsed row. */
export function searchRegistry(
  agents: readonly RegistryAgent[],
  access: "all" | RegistryAgent["mode"],
  query: string,
) {
  const words = searchTerms(query);
  return agents.filter((agent) => {
    if (access !== "all" && agent.mode !== access) return false;
    if (!words.length) return true;
    const services = agent.services.map((service) => serviceNames[service] ?? service);
    const terms = searchTerms([agent.name, agent.description, ...services].join(" "));
    const scopes = agent.scopes.map((scope) => scope.toLowerCase());
    if (scopes.length) terms.push("microsoft", "graph");
    return words.every(
      (word) =>
        terms.some((term) => term.startsWith(word) || word === `${term}s`) ||
        scopes.some((scope) => scope.includes(word)),
    );
  });
}
