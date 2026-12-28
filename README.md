<div align="center">

<h1>OpenAdminOS</h1>

<p><strong>Sovereign AI agents for IT administration.</strong></p>

<p>Runs on the admin's own computer. With a local model, tenant data and prompts are processed on that device.</p>

<p>OpenAdminOS is a free, MIT-licensed desktop app for running auditable AI agents for IT administration. Microsoft 365 is the starting point, beginning with Intune, Entra and Defender, and not the only target. Agents are plain YAML you can read before you run (three Intune agents ship script files), risky changes need typed confirmation, and you sign in with your own admin identity through the published OpenAdminOS app or an app registration you own.</p>

[![CI](https://github.com/OpenAdminOS/OpenAdminOS/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenAdminOS/OpenAdminOS/actions/workflows/ci.yml)
[![Release](https://github.com/OpenAdminOS/OpenAdminOS/actions/workflows/release.yml/badge.svg)](https://github.com/OpenAdminOS/OpenAdminOS/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/OpenAdminOS/OpenAdminOS?label=release)](https://github.com/OpenAdminOS/OpenAdminOS/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/OpenAdminOS/OpenAdminOS/total?label=downloads)](https://github.com/OpenAdminOS/OpenAdminOS/releases)
[![License: MIT](https://img.shields.io/github/license/OpenAdminOS/OpenAdminOS)](LICENSE)
[![Stars](https://img.shields.io/github/stars/OpenAdminOS/OpenAdminOS?style=flat)](https://github.com/OpenAdminOS/OpenAdminOS/stargazers)
[![Issues](https://img.shields.io/github/issues/OpenAdminOS/OpenAdminOS)](https://github.com/OpenAdminOS/OpenAdminOS/issues)
[![Last commit](https://img.shields.io/github/last-commit/OpenAdminOS/OpenAdminOS)](https://github.com/OpenAdminOS/OpenAdminOS/commits/main)

[**Download**](https://github.com/OpenAdminOS/OpenAdminOS/releases/latest) · [**Website**](https://openadminos.com) · [**Docs**](https://docs.openadminos.com) · [**Spec**](docs/SPEC.md) · [**Contributing**](CONTRIBUTING.md) · [**Changelog**](CHANGELOG.md)

![OpenAdminOS chat with sourced device findings and a matching agent](docs/screenshots/app/chat-transcript.png)

</div>

---

## Why OpenAdminOS

- **Local-first by default.** Pick a local model (Ollama, LM Studio, Lemonade, Apple Foundation Models, or Windows AI) to process tenant data and prompts on your computer. The trust banner names where a hosted model processes prompts. Public agent install counts are on by default and can be turned off in Settings > Privacy.
- **Every agent is auditable.** Agents are YAML manifests, with no hidden Graph calls; three Intune agents also ship script files that run in the experimental MXC sandbox. Read the full pipeline (every Graph endpoint, every transform, every prompt) before you install.
- **Write agents always pause for typed diff confirmation.** No "trust this agent" toggle. Destructive changes require typing the phrase shown against the live diff (`type RETIRE 47 DEVICES to proceed`), every time.
- **Sign in as yourself, read-only by default.** Sign in with your own admin identity via MSAL (Authorization Code + PKCE, delegated permissions only). Connect with the published OpenAdminOS app after tenant admin consent, or use your own app registration. No client secrets, and every Graph call runs with your own roles.
- **Author agents in plain English.** Describe what you want; the local LLM drafts a manifest grounded in the JSON Schema; one click installs it.

## What agents connect to

OpenAdminOS started with Microsoft 365 because that is where most IT administration happens today. The runtime is not tied to one vendor: connectors are separate packages behind a common interface, so other services can be added the same way the existing ones were.

**Available today**

| System | What works |
|---|---|
| Microsoft 365: Intune, Entra, Defender (core) | Sign-in with your own admin identity, connect only the services you need, Chat over Intune, Entra and Defender data, drift and baselines, and 18 ready-made agents and dashboards in the registry. |
| Sophos Central (Preview) | Connect a tenant credential. Chat reads endpoints, alerts, SIEM events and firewall inventory. You can plan endpoint isolation, release and scan requests, applied only after typed confirmation. |
| Splashtop | Connect a Splashtop Open API token. Chat reads computers, inventory, users, groups, sessions and logs. Changes such as reboots are planned and applied only after typed confirmation. |
| Microsoft Teams | Outbound delivery of run reports. |
| Slack | Outbound delivery of run reports. |
| Discord | Outbound delivery of run reports through a channel webhook. |
| Outlook, WhatsApp Web, Signal | Outbound delivery of run reports. |

Delivery connectors (Teams, Slack, Discord, Outlook, WhatsApp Web, Signal) send terminal run reports only. They do not read messages or inboxes.

**Planned (not available yet)**

| System | Status |
|---|---|
| ServiceNow | Designed: create and update incidents from agent findings. |
| Jira | Planned: file issues from an agent's structured output. |
| Salesforce | Planned. |
| Generic webhook | Planned: post run results to any HTTPS endpoint. |
| Google Workspace | Proposed: user lifecycle, license and compliance reports via the Google Admin SDK. |
| Exchange, SharePoint, Teams (as services), Jamf Pro | Planned, no dates. See [Planned services](docs/gitbook/services/planned.md). |

### AI models

| Option | Where it runs |
|---|---|
| OpenAdmin 8B, our fine-tuned model for Microsoft 365 administration (`ollama run openadminos/openadmin-8b`, see [benchmarks](https://openadminos.com/benchmarks)) | On the device, through Ollama |
| Open models such as Mistral, through Ollama, LM Studio or Lemonade | On the device |
| Apple Foundation Models on compatible macOS | On the device |
| Windows AI on compatible Copilot+ PCs | On the device |
| Azure OpenAI with your own deployment (OpenAdminOS stores one encrypted key locally) | Your Azure resource |
| OpenAI (Codex CLI), Anthropic (Claude Code CLI), GitHub Copilot CLI and Google Gemini CLI, using your existing vendor account and no stored API key | The vendor's service |

When a hosted option is selected, the app states where data goes before anything is sent.

## Download

| Platform | Asset |
|---|---|
| macOS (Apple Silicon) | [`OpenAdminOS-<version>-arm64.dmg`](https://github.com/OpenAdminOS/OpenAdminOS/releases/latest): signed with Developer ID, notarized. A signed `.pkg` from the same release is for MDM rollout (Intune, Jamf, Munki). |
| Windows (x64) | [`OpenAdminOS-<version>-win-x64.exe`](https://github.com/OpenAdminOS/OpenAdminOS/releases/latest): code-signed NSIS installer, per-user install |
| Linux (x64) | `OpenAdminOS-<version>-linux-x86_64.AppImage`, `OpenAdminOS-<version>-linux-amd64.deb` and `OpenAdminOS-<version>-linux-x86_64.rpm` on the [latest release](https://github.com/OpenAdminOS/OpenAdminOS/releases/latest), or the signed apt repository below. The direct packages are unsigned: check them against `SHA256SUMS.txt`. |
| From source | See [Quickstart](#quickstart) below |

Debian and Ubuntu can install and update from the signed apt repository:

```bash
sudo install -d -m 0755 /usr/share/keyrings
curl -fsSL https://repo.openadminos.com/debian/openadminos-archive-keyring.pgp \
  | sudo tee /usr/share/keyrings/openadminos-archive-keyring.pgp >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/openadminos-archive-keyring.pgp] https://repo.openadminos.com/debian stable main" \
  | sudo tee /etc/apt/sources.list.d/openadminos.list
sudo apt update
sudo apt install openadminos
```

The archive key fingerprint is `19CE B561 9FD8 BD30 4FFA  F281 8ED8 4B68 EAE8 5363`. See [Installation](docs/gitbook/getting-started/installation.md) for Windows signature checks and Linux keyring notes.

---

## What's in the box

### Agent Templates: agents as YAML pipelines

Most agents use a declarative `manifest.yaml`, interpreted top-to-bottom by the runtime. See also the three script agents described under [What's shipped](#whats-shipped-vs-whats-coming) and the bundled [PowerShell skill](#device-health-powershell-skill).

```yaml
descriptor:
  id: find-inactive-devices
  mode: read
  category: devices

skills:
  - id: load_devices
    format: graph
    settings: { method: GET, path: /deviceManagement/managedDevices, scopes: [...] }

  - id: by_age
    format: transform
    settings: { kind: group-by-age, source: "{{ load_devices.output }}", ... }

  - id: summarize
    format: llm
    settings: { prompt: "...", maxTokens: 220 }

definition:
  settings:
    - { id: retireDays, type: integer, default: 180 }
  result:
    summary: '{{ summarize.output.text | default("Summary unavailable.") }}'
```

**Step formats**: `graph` (read Microsoft Graph), `transform` (pure data shaping), `llm` (required: every agent invokes the model at least once), `map` (per-item sub-pipelines), `write` (emits one action per source item and pauses for typed phrase confirmation), and `connector` (declared outbound egress).

### Device health PowerShell skill

Open **Agents → PowerShell skill → Sample devices** to try an on-device model with six fictional devices. Ask which devices have not synced in 30 days or request a compliance breakdown. Switch to **Intune devices** to review read-only access for the active organization.

The [setup and export guide](docs/gitbook/agents/powershell-skill.md) covers Ollama, isolation on Windows, macOS and Linux, and using the [skill folder](skills/intune-device-health) with another host. OpenAdminOS runs only the reviewed, bundled scripts.

### Static QA gate

`npm run qa` validates every shipped manifest:
- **JSON Schema validation** of the YAML against [`schemas/agent-template.schema.json`](schemas/agent-template.schema.json).
- **Graph QA**: declared scopes are real, endpoints exist in the OpenAPI surface, `$select` fields exist on the resource, fixtures match the live schema. Uses the [`merill/msgraph`](https://github.com/merill/msgraph) skill: offline, no auth, no tenant calls.

A malformed manifest fails CI with a structured per-field diff.

### NL2Agent: describe an agent in English

The "Build your own Agent" button on the Agents page and in the Marketplace opens a guided flow. Type a description, the active LLM provider drafts a YAML manifest grounded in the schema and a worked example, the draft renders through the same Manifest Preview component as public agents, and Save & install routes you straight to the new agent's detail page. User-authored agents persist under `userData/agents/<slug>/` and appear in the merged registry without a restart.

### Trust model (non-negotiable)

- **Local models process tenant data and prompts on your device.** The app sends no tenant-content, prompt, run-result, or crash-report telemetry. Public references you enable can receive words from your question. Delivery rules and agent steps you configure can send run reports.
- **Write agents always pause for diff confirmation.** No "skip this prompt" toggle. Destructive operations require typed-phrase confirmation against the live diff, every time.
- **Service access requires a connection.** Tenant-backed Chat, refreshes, changes, and agent runs need the relevant service connected in the active organization. Agents that call no service API can run without an organization. Agents never run against fallback demo data.
- **Graph writes follow the tenant binding.** Connect a real tenant and write agents call Microsoft Graph for real after you approve their plan. There is no separate global "enable writes" toggle. The typed-phrase confirmation per run is the only gate.

### Network calls the app makes on its own

Remote hosts see your IP address and standard request headers. Turn off **Automatic network requests** in **Settings > Privacy** to stop the automatic requests below.

| Activity | Host | When | What is sent | Individual control |
|---|---|---|---|---|
| Update checks | GitHub Releases | 15 seconds after launch, then every 4 hours on packaged Windows and macOS builds. An available update downloads in the background from GitHub. It installs when you restart or quit the app. | Release metadata request and a random UUID saved on the device (`x-user-staging-id`). | Automatic network requests |
| Agent registry refresh | `raw.githubusercontent.com` or your configured registry | At startup, every 6 hours, and on focus at least 1 hour after the last refresh. | Catalog request for `agents/index.json`. | Automatic network requests |
| Docs index auto-install | GitHub Releases and `registry.ollama.ai` (through local Ollama) | Checks the index pointer at launch when local Ollama is reachable. Downloads about 264 MB when the index is missing or outdated, at most one automatic download attempt per 24 hours. Local Ollama pulls the embedding model if needed. | Index pointer and asset requests, plus an Ollama model request. | Automatically install the documentation index in Settings > Privacy |
| Registry install counts | `openadminos.com/api/install`, redirected to `www.openadminos.com` | On public agent install in packaged builds (stable and nightly). On by default. The app records one attempt per agent and UTC calendar year on your device, including failed requests. | Agent slug, app version, and platform. The server derives a short-lived rate-limit key from the IP address and stores daily aggregate counts with Supabase (Supabase Pte. Ltd.) in Frankfurt, Germany. | Registry install counts in Settings > Privacy |

Manual update checks on supported builds, registry refreshes, and docs index installations remain available while automatic requests are paused. The published aggregate install counts contain no personal data and are kept indefinitely.

See [Network calls](docs/gitbook/trust/network-calls.md) for requests that depend on your setup, and [Managed configuration](docs/gitbook/getting-started/managed-configuration.md) for rollout controls.

### What's shipped vs what's coming

| Area | Shipped | Coming next |
|---|---|---|
| Tenant connect | First launch scans this device for models, then offers to connect Microsoft 365; both steps can be skipped. Sign in through the published OpenAdminOS app or your own app registration, with grouped read-only permission review by service. Organizations, multi-tenant switching, tenant groups, and explicit multi-tenant chat scope review are implemented. | Exchange, SharePoint and Teams as services. See [What agents connect to](#what-agents-connect-to). |
| Chat (Intune, Entra, Defender) | Single-tenant chat, explicit multi-tenant read aggregation, saved queries, readiness preflight, local exports, and hosted-provider confirmations are implemented. Chat reads Intune, Entra (roles, policies, admin units, app credentials, domains), and Defender (alerts, incidents, Secure Score) as first-class cached surfaces, and answers public Microsoft questions from the local documentation index without a connected organization. | Broader answer panes and Defender hunting queries. |
| Nova | Voice and typed questions in a floating window with a system-wide shortcut, local speech models (Whisper and Kokoro) or your own local speech servers, and on-device OCR for a selected screen region, with per-share consent before a hosted model reasons over it. | None listed. |
| Agent Team | Assign AI teammates to recurring checks on a tenant. They record findings, hand evidence to specialists, and bring decisions back to you. Their office, assignments, findings and conversations are stored on your computer, and a hosted model receives context only after your consent. | None listed. |
| Marketplace | Registry agents plus public, read-only MCP reference servers that Chat can call, with filtered queries and the receiving host shown. | [Marketplace for vendor agents, plugins, and MCP tools](https://github.com/OpenAdminOS/OpenAdminOS/issues/103). |
| Hosted-model redaction | Prompts sent to hosted models have tenant identifiers replaced by default, with category switches, managed policy controls, and a local inspector in Chat. | None listed. |
| Managed configuration | A `policy.json` file sets allowed providers, default model, allowed public references, and app registration for a device. | Central distribution is not built. |
| Drift, baselines, and rollback | The Changes view captures a versioned drift timeline across Intune and Entra configuration, pins named baselines, compares two points in time or two tenants, exports a baseline as a portable bundle, and rolls drift back to baseline through the typed write-confirmation gate. | Scheduled baseline evaluation routed through connector delivery, and per-object rollback selection. |
| Fleet | For two or more tenants, a Fleet view aggregates per-tenant baseline drift, filterable by tenant group. | Fleet-wide actions with per-tenant confirmation. |
| Governed MCP gateway | A local, loopback-only, token-authenticated MCP server (off by default) lets external AI clients read one tenant and propose writes that still require your typed confirmation in the app. | [Agent and MCP governance](https://github.com/OpenAdminOS/OpenAdminOS/issues/120): activity dashboard and audit log. |
| Documentation grounding | The app can download the documentation index at launch when local Ollama is reachable. It embeds questions and ranks the index on the device, showing sources or explaining when the index is missing. | More documentation sources. |
| Workspaces | Single-tenant investigation workspaces with pinned evidence, notes, linked chats, linked runs, local instructions, and local dossier export are implemented. | More workspace import/export polish. |
| Agent registry | The Marketplace's agent listings fetch `agents/index.json`, caches locally, version-pins installs, reviews scope-diff updates, and supports custom registry sources. | More maintainer workflow automation. |
| Build your own Agent | Guided manifest drafting, validation, repair, editable YAML review, local preflight, install, edit, export, and public "Share with community" issue intake are implemented. | More examples and better Graph QA messages. |
| Reference agents | The repo includes 18 investigator, advisor, dashboard, cleanup, and Intune RBAC agents, three of them script agents. See [Reference agents](#reference-agents). | More agents after maintainer review. |
| Connectors | Outbound-only Teams, WhatsApp Web, Outlook, Slack, Discord, and Signal delivery are implemented. They send terminal run reports and do not read messages or inboxes. | ServiceNow, Jira, Salesforce, and a generic webhook. See [What agents connect to](#what-agents-connect-to). |
| Schedules | Per-agent schedules use the OS scheduler on macOS (launchd) and Windows (Task Scheduler) after tenant sign-in. Scheduled runs still use the signed app and local state. On Linux, schedules run while the app is open. | More schedule health and audit polish. |
| macOS menu bar | The signed app includes a menu-bar companion for active tenant/provider state, schedules, recent activity, and a compact read-only chat prompt. | Not available on Windows or Linux. |
| LLM providers | Ollama, LM Studio, Lemonade, Apple Foundation Models on compatible macOS, and Windows AI on compatible Copilot+ PCs run on the device. Azure OpenAI uses your own deployment. OpenAI (Codex CLI), Anthropic (Claude Code CLI), GitHub Copilot CLI, and Google Gemini CLI use your existing vendor sign-in. | An integrated local model explorer ([#102](https://github.com/OpenAdminOS/OpenAdminOS/issues/102)). |
| MXC sandbox | The Intune Device Posture Auditor, Intune RBAC Auditor and Intune RBAC Hardener use `execution.kind: script` behind the experimental MXC setting. Normal community agents remain YAML templates. | Hardened sandbox policy before arbitrary community script agents. |
| Installers | macOS DMG/PKG builds are signed and notarized. Windows x64 ships a code-signed NSIS installer. Linux x64 AppImage, `.deb`, and `.rpm` are published with a signed apt repository for stable releases. | Microsoft Store (AppX) distribution. |
| Local storage | SQLite stores chat, cache, schedules, Workspaces, runs, and local learning state. Secrets stay local through Electron secure storage and platform secret-store requirements. | Keychain hardening continues where platform support needs it. |

## Reference agents

| Agent | Category | Mode | What it does |
|---|---|---|---|
| `find-inactive-devices` | devices | read | Reviews Intune-managed device inactivity by sync age, compliance, OS, ownership and enrollment signals. |
| `offboarding-agent` | devices | write | Builds a conservative stale-device plan from Intune sync, Entra sign-in, ownership, compliance and trust signals, retires devices after typed confirmation. Open replacement for Microsoft's retired Intune Device Offboarding Agent. |
| `intune-device-posture-auditor` | devices | read | Read-only MXC-sandboxed audit of managed-device posture, stale sync, compliance, ownership, enrollment and duplicate names. |
| `intune-rbac-auditor` | devices | read | Reviews effective Intune device access, approval coverage and scoped hardening options. |
| `intune-rbac-hardener` | devices | write | Plans custom Intune roles, scoped assignments, scope tags and Multi Admin Approval policies for typed review. |
| `compliance-overview` | compliance | read | Reviews Intune compliance by state, OS, ownership, enrollment and stale inventory signals. |
| `os-update-posture` | updates | read | Reviews OS version distribution, compliance and stale inventory so you can prioritize update work. |
| `tenant-health-report` | compliance | read | Summarizes Intune tenant health for scheduled or manual review. |
| `sign-in-failure-explainer` | policies | read | Clusters recent failed sign-ins by error, app, user, client app, Conditional Access status and location. |
| `conditional-access-explainer` | policies | read | Reviews Conditional Access policies for coverage, exclusions, report-only controls, overlaps and Zero Trust gaps. |
| `mfa-gap-audit` | policies | read | Lists accounts without a usable MFA method, prioritizes admins and reviews Conditional Access requirements. |
| `risky-sign-in-triage` | policies | read | Classifies recent Entra risky users by risk level, state, detail and processing status. |
| `secure-score-prioritizer` | policies | read | Prioritizes Microsoft Secure Score control profiles by category, effort, user impact and score upside. |
| `tenant-change-audit` | policies | read | Reviews recent directory audit entries by activity, result, actor and target to flag changes worth checking. |
| `stale-guest-cleanup` | policies | write | Builds a capped disable plan for stale guests with per-guest rationale, disables them only after typed confirmation. |
| `dormant-app-registrations` | apps | read | Reviews app registrations for stale experiments, risky exposure and credentials, with cleanup candidates. |
| `user-license-overview` | apps | read | Reviews user licensing hygiene by usage location, account state and assigned licenses. |
| `team-evidence-review` | compliance | read | Investigates evidence handed to an Agent Team teammate without collecting tenant data again. |
| `team-script-draft` | devices | read | Prepares a PowerShell script for review from an Agent Team task and its evidence. |

The repo indexes 19 agent and dashboard manifests under `agents/<slug>/manifest.yaml`. The generated [agent catalog](docs/gitbook/generated/agent-catalog.md) lists scopes and write behavior for each.

## Quickstart

```bash
# 1. Clone and install
git clone https://github.com/OpenAdminOS/OpenAdminOS.git
cd OpenAdminOS
npm install

# 2. Install Ollama and pull a model (every agent uses the LLM at least once; any provider listed above works)
brew install ollama && ollama serve &
ollama pull llama3.2:3b   # example model; or run OpenAdmin 8B: ollama run openadminos/openadmin-8b

# 3. Run the desktop app
npm run dev

# 4. Verify everything
npm run typecheck   # types across the workspace
npm run qa          # JSON Schema + Graph QA
npm run build       # production bundle
```

On first launch, the app scans your device for models (Ollama, LM Studio, Lemonade, Apple Intelligence, Windows AI and the vendor CLIs), then offers to connect Microsoft 365. Both steps can be skipped, and Chat works with just a model. Questions about your own devices or users, and agents that read a service, need that service connected in the active organization. The app never sends a question or starts an agent on its own after sign-in: you resume explicitly. The Marketplace refreshes the registry in the background. Node 26 or newer is required to build from source.

## Architecture

```
apps/
  desktop/        Electron host (main + preload + Vite/React renderer)
web/              Next.js marketing site (openadminos.com)
agents/
  <slug>/         manifest.yaml (script agents add their entrypoint files)
  index.json      Generated registry index
packages/
  agent-sdk/      Shared contracts and types
  runtime/        Agent Template interpreter, LLM providers, MSAL, Graph adapter
  qa-graph/       Offline manifest QA (schema + msgraph)
  connector-*/    Outbound delivery connectors (Teams, WhatsApp Web, Outlook, Slack, Discord, Signal)
schemas/
  agent-template.schema.json    The canonical contract for manifest.yaml
docs/
  SPEC.md         Source of truth for product decisions
  gitbook/        User and admin documentation (served at docs.openadminos.com)
  mockups/        Reference HTML mockups + design system tokens
```

Stack: TypeScript, npm workspaces, Electron 42, Vite + React + React Router, Tailwind, MSAL (`@azure/msal-node`), `js-yaml`, `ajv`. SQLite for local state and Electron secure storage for secrets.

## Writing an agent by hand

```yaml
# yaml-language-server: $schema=../../schemas/agent-template.schema.json
descriptor:
  id: my-agent
  name: My Agent
  description: One sentence.
  version: 1.0.0
  author: { name: Your Name, handle: yourhandle }
  category: devices  # devices | apps | policies | compliance | updates
  mode: read

skills:
  - id: load_devices
    format: graph
    label: Load devices
    settings:
      method: GET
      path: /deviceManagement/managedDevices
      scopes: [DeviceManagementManagedDevices.Read.All]

  - id: summarize
    format: llm
    label: Summarize what we found
    settings:
      system: Be concise. Two sentences max.
      prompt: |-
        Total devices: {{ load_devices.output | size }}.
        Write an executive summary an admin can paste into a ticket.
      maxTokens: 180

definition:
  result:
    summary: '{{ summarize.output.text | default("Summary unavailable.") }}'
```

Every agent must include at least one `format: llm` step. The runtime enforces this and `npm run qa` flags violations. Use the LLM step's output as the run's headline summary.

Drop that at `agents/my-agent/manifest.yaml`, run `npm run qa` to validate it, and `npm run registry:index` to add it to `agents/index.json`.

For the full schema, see [`schemas/agent-template.schema.json`](schemas/agent-template.schema.json) and [`schemas/README.md`](schemas/README.md). For deeper architecture, see [`docs/SPEC.md`](docs/SPEC.md).

## Roadmap

These items are planned and not available yet. Each issue holds the current design discussion; feedback there is welcome.

- [Admin console: roles for agents, MCP tools and skills](https://github.com/OpenAdminOS/OpenAdminOS/issues/124) (#124), planned
- [Shared memory across sessions and your own devices](https://github.com/OpenAdminOS/OpenAdminOS/issues/125) (#125), planned
- [Scheduled run status report](https://github.com/OpenAdminOS/OpenAdminOS/issues/127) (#127), planned
- [Agent and MCP governance: activity dashboard and audit log](https://github.com/OpenAdminOS/OpenAdminOS/issues/120) (#120), planned
- [Marketplace for vendor agents, plugins, and MCP tools](https://github.com/OpenAdminOS/OpenAdminOS/issues/103) (#103), planned
- [Integrated local model explorer](https://github.com/OpenAdminOS/OpenAdminOS/issues/102) (#102), planned
- [Compute pool, shared local inference across devices](https://github.com/OpenAdminOS/OpenAdminOS/issues/104) (#104), concept

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Bug reports, feature requests, and agent contributions all welcome.

## License

MIT. See [`LICENSE`](LICENSE).

Product names and logos are trademarks or registered trademarks of their respective owners. OpenAdminOS is not affiliated with, endorsed by, or sponsored by any of them. The logos are not covered by the MIT license; their owners and sources are listed in [`provider-logos/NOTICE.md`](apps/desktop/src/assets/provider-logos/NOTICE.md) and [`service-logos/NOTICE.md`](apps/desktop/src/assets/service-logos/NOTICE.md).

## Who's behind it

Free community project. Sponsorships welcome.
