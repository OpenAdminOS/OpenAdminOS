export const SETTINGS_SECTIONS = [
  { id: "providers", title: "Providers", description: "Choose where answers are generated.", keywords: ["llm", "model", "ollama", "anthropic", "openai", "local", "hosted"] },
  { id: "local-models", title: "Local models", description: "Browse local models, check hardware fit, download and measure speed, or pair machines.", keywords: ["catalog", "ollama", "lm studio", "hardware", "downloads", "speed", "machines", "share", "pairing", "worker", "gguf", "llama", "pool"] },
  { id: "data", title: "Data", description: "Prepare and retain local tenant data.", keywords: ["cache", "preload", "refresh", "resources", "retention"] },
  { id: "chat", title: "Chat", description: "Configure investigation and local learning behavior.", keywords: ["conversation", "investigation", "learning"] },
  { id: "nova", title: "Nova", description: "Set Nova's voice, standing instructions, abilities, shortcuts, notes and follow-ups.", keywords: ["voice", "assistant", "instructions", "preferences", "shortcuts", "abilities", "notes", "memory", "follow-ups", "greeting"] },
  { id: "gateway", title: "Gateway", description: "Pair local MCP clients with one tenant.", keywords: ["mcp", "loopback", "external", "proposal", "pairing", "client"] },
  { id: "general", title: "General", description: "Configure desktop behavior, safety, and local history.", keywords: ["menu bar", "scheduler", "sandbox", "retention", "audit", "answer font", "serif", "sans", "density", "compact", "comfortable"] },
  { id: "appearance", title: "Appearance", description: "Choose the desktop color theme.", keywords: ["theme", "system", "dark", "light", "midnight", "appearance", "color"] },
  { id: "privacy", title: "Privacy", description: "Review data residency, telemetry, registry, and updates.", keywords: ["data", "telemetry", "residency", "registry", "crash", "writes"] },
  { id: "about", title: "About", description: "Review version, diagnostics, and project information.", keywords: ["version", "diagnostics", "support", "github"] },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

/** Former Settings sections that moved to Connections (2026-11-08). */
export const SETTINGS_SECTIONS_MOVED_TO_CONNECTIONS = ["tenants", "connectors"] as const;

export const SETTINGS_ITEMS = {
  "desktop-mcp-client-setup": { section: "gateway", title: "Desktop MCP client setup", description: "Give Cursor or Visual Studio Code read-only access to window titles and accessibility text. Your client controls where those results go. The helper logs tool names and outcomes locally without window titles or text.", keywords: ["standalone", "stdio", "vs code", "install", "audit"] },
  "chat-investigation-mode": { section: "chat", title: "Chat investigation mode", description: "Choose how single-tenant Chat gathers read-only evidence.", keywords: ["agentic", "deterministic", "tools"] },
  "tenant-cache": { section: "data", title: "Tenant cache", description: "Refresh the local Graph data used by Chat.", keywords: ["graph", "refresh", "rows"] },
  "local-reset": { section: "data", title: "Reset OpenAdminOS", description: "Remove all local data and sign-ins, then start again at first run.", keywords: ["reset", "wipe", "uninstall", "remove", "sign out", "keychain", "start over"] },
  "periodic-cache-refresh": { section: "data", title: "Periodic cache refresh", description: "Schedule local cache refreshes while signed in.", keywords: ["schedule", "interval"] },
  "local-self-training": { section: "chat", title: "Local self-training", description: "Review local agent suggestions and learning files.", keywords: ["learning", "suggestions"] },
  "nova-system-shortcut": { section: "nova", title: "System-wide shortcut", description: "Open Nova over your current app. Press the shortcut again to stop or start listening.", keywords: ["hotkey", "keyboard", "bubble", "voice"] },
  "nova-call-assist": { section: "nova", title: "Call assist", description: "Show call assist in the Nova bubble. It uses Mac playback and requires an on-device model.", keywords: ["call", "system audio", "playback", "bubble"] },
  "nova-element-picker-shortcut": { section: "nova", title: "Element picker shortcut", description: "Point at an element to ask Nova about it. Review the captured text before sending.", keywords: ["screen", "accessibility", "hotkey", "keyboard"] },
  "nova-voice": { section: "nova", title: "Voice and greeting", description: "Choose the voice provider and the name Nova greets you with.", keywords: ["openai", "local", "whisper", "kokoro", "name"] },
  "nova-instructions": { section: "nova", title: "Standing instructions", description: "Tell Nova how to answer in every conversation.", keywords: ["preferences", "language", "tone", "prompt"] },
  "nova-organization-addendum": { section: "nova", title: "Organization instructions for Nova", description: "Add instructions that apply in the active organization only.", keywords: ["tenant", "addendum", "organization"] },
  "nova-abilities": { section: "nova", title: "Nova abilities", description: "Turn web search, opening pages, starting agents and sends per connector on or off.", keywords: ["capabilities", "web search", "navigation", "agents", "connectors", "send"] },
  "nova-instruction-versions": { section: "nova", title: "Instruction versions", description: "Restore one of the last ten versions of the instructions.", keywords: ["history", "revert", "restore", "revisions"] },
  "nova-shortcuts": { section: "nova", title: "Nova shortcuts", description: "Save read-only questions to run by name.", keywords: ["shortcut", "saved", "question", "morning check", "palette"] },
  "nova-notes": { section: "nova", title: "Nova notes", description: "Facts Nova keeps for the active organization. Only confirmed notes reach a conversation.", keywords: ["memory", "remember", "facts", "notes", "forget", "pause", "review"] },
  "nova-follow-ups": { section: "nova", title: "Nova follow-ups", description: "One-time read-only questions Nova asks again later in the active organization.", keywords: ["follow-up", "later", "again", "reminder", "check again", "cancel"] },
  "menu-bar-companion": { section: "general", title: "Menu bar companion", description: "Open a compact local Chat companion.", keywords: ["tray", "launch"] },
  "experimental-sandboxed-code": { section: "general", title: "Experimental sandboxed code", description: "Control MXC for code-backed preview agents.", keywords: ["mxc", "sandbox", "experimental"] },
  "os-scheduler": { section: "general", title: "OS scheduler", description: "Run active schedules in the background.", keywords: ["background", "schedule"] },
  "default-tenant-scope": { section: "general", title: "Default tenant scope", description: "Review the tenant used for agent runs.", keywords: ["active tenant", "scope"] },
  "destructive-confirmation": { section: "general", title: "Destructive write confirmation", description: "Require a typed phrase for destructive writes.", keywords: ["typed phrase", "safety", "write"] },
  "answer-font": { section: "general", title: "Answer font", description: "Choose Serif or Sans for Chat answers on this device.", keywords: ["font", "serif", "sans", "chat", "reading"] },
  density: { section: "general", title: "Density", description: "Choose Comfortable or Compact spacing for this device.", keywords: ["spacing", "compact", "comfortable", "rows", "tables", "navigation"] },
  theme: { section: "appearance", title: "Theme", description: "Choose the color theme for this device.", keywords: ["theme", "system", "dark", "light", "midnight", "appearance", "color"] },
  "run-history-retention": { section: "general", title: "Run history retention", description: "Control pruning of local run records.", keywords: ["history", "prune", "local"] },
  "change-history": { section: "general", title: "Change history", description: "Control pruning of local drift snapshots.", keywords: ["drift", "retention", "snapshots"] },
  "audit-log-export": { section: "general", title: "Audit log export", description: "Export retained audit records.", keywords: ["json", "csv", "events"] },
  "tenant-telemetry": { section: "privacy", title: "Tenant telemetry", description: "Review what OpenAdminOS does not collect.", keywords: ["analytics", "privacy"] },
  redaction: { section: "privacy", title: "Redaction", description: "Choose which identifiers to replace in model requests.", keywords: ["masking", "pseudonyms", "sensitive values"] },
  "automatic-network-requests": { section: "privacy", title: "Automatic network requests", description: "Control update checks, registry refreshes, documentation downloads, and install counts.", keywords: ["background", "network", "updates", "downloads"] },
  "registry-install-counts": { section: "privacy", title: "Registry install counts", description: "Control aggregate public agent install counts.", keywords: ["registry", "counts", "telemetry"] },
  "documentation-auto-install": { section: "privacy", title: "Automatically install the documentation index", description: "Download the documentation index and embedding model at launch when Ollama is running.", keywords: ["docs", "download", "ollama", "embedding"] },
  "agent-registry-source": { section: "privacy", title: "Agent registry source", description: "Review the public agent registry source.", keywords: ["github", "source", "agents"] },
  "crash-reporting": { section: "privacy", title: "Crash reporting", description: "Review local error-reporting behavior.", keywords: ["errors", "logs"] },
  "tenant-data-residency": { section: "privacy", title: "Tenant data residency", description: "Review where the active provider sends tenant context.", keywords: ["local", "hosted", "provider"] },
  "graph-writes": { section: "privacy", title: "Graph writes", description: "Review the confirmation boundary for Microsoft Graph changes.", keywords: ["confirmation", "write", "diff"] },
  "update-channel": { section: "privacy", title: "Update channel", description: "Review signed application update behavior.", keywords: ["stable", "nightly", "release", "github"] },
  "nightly-builds": { section: "about", title: "Get nightly builds", description: "Follow signed prereleases built from every merge to main.", keywords: ["nightly", "prerelease", "preview", "channel", "update"] },
  "app-updates": { section: "about", title: "Updates", description: "Check for a signed desktop update on the selected channel.", keywords: ["update", "check", "version", "release"] },
} as const satisfies Record<string, { section: SettingsSectionId; title: string; description: string; keywords: readonly string[] }>;

export type SettingsItemId = keyof typeof SETTINGS_ITEMS;

export interface SettingsSearchResult {
  id: string;
  section: SettingsSectionId;
  title: string;
  description: string;
  kind: "section" | "setting";
}
export function searchSettings(query: string): SettingsSearchResult[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const entries: Array<SettingsSearchResult & { haystack: string }> = [
    ...SETTINGS_SECTIONS.map((entry) => ({
      id: `section-${entry.id}`,
      section: entry.id,
      title: entry.title,
      description: entry.description,
      kind: "section" as const,
      haystack: [entry.title, entry.description, ...entry.keywords].join(" ").toLocaleLowerCase(),
    })),
    ...Object.entries(SETTINGS_ITEMS).map(([id, entry]) => ({
      id,
      section: entry.section,
      title: entry.title,
      description: entry.description,
      kind: "setting" as const,
      haystack: [entry.title, entry.description, ...entry.keywords].join(" ").toLocaleLowerCase(),
    })),
  ];
  return entries
    .filter((entry) => terms.every((term) => entry.haystack.includes(term)))
    .map(({ haystack: _haystack, ...entry }) => entry);
}

/** Settings, About, and the README License section (maintainer wording, 2026-11-09). */
export const TRADEMARK_NOTICE =
  "Product names and logos are trademarks or registered trademarks of their respective owners. OpenAdminOS is not affiliated with, endorsed by, or sponsored by any of them.";
/** A search result that leads out of Settings, for topics that moved. */
export interface SettingsLinkResult {
  id: string;
  title: string;
  description: string;
  kind: "link";
  route: string;
}

/** Topics that moved from Settings to Connections (2026-11-08), so searching Settings still finds them. */
export const SETTINGS_LINKS = [
  {
    id: "link-connections-microsoft365",
    title: "Organizations and Microsoft 365",
    description: "Tenants, services, permissions and app registrations are in Connections.",
    keywords: ["tenant", "tenants", "organization", "microsoft", "entra", "intune", "defender", "permissions", "consent", "app registration", "sign-in", "account"],
    route: "/connections",
  },
  {
    id: "link-connections-results",
    title: "Result connectors",
    description: "Teams, Outlook, Slack, Discord, Signal and WhatsApp delivery are in Connections, under Results go to.",
    keywords: ["connector", "connectors", "teams", "outlook", "slack", "discord", "signal", "whatsapp", "delivery", "routing", "results"],
    route: "/connections",
  },
] as const;

export function searchSettingsLinks(query: string): SettingsLinkResult[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  return SETTINGS_LINKS.filter((entry) => {
    const haystack = [entry.title, entry.description, ...entry.keywords].join(" ").toLocaleLowerCase();
    return terms.every((term) => haystack.includes(term));
  }).map(({ id, title, description, route }) => ({ id, title, description, kind: "link" as const, route }));
}
