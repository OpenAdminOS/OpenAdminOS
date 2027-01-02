---
title: "Managed configuration"
description: "Roll out OpenAdminOS with a local policy file: which providers and public references are allowed, the default provider and model, a pre-seeded app registration, and locked settings."
---

# Managed Configuration

An IT team rolling OpenAdminOS out to many admins can set those choices once, in a policy file on each device, instead of every admin making them by hand on first launch. The policy can:

- allow only some AI providers, for example only local ones,
- set the provider and model,
- allow only some public references, or none,
- pre-seed your own Entra app registration for Microsoft 365 sign-in,
- skip the first-run model scan when the policy's provider is ready,
- control automatic network requests and registry install counts,
- lock any of these settings so they cannot be changed in the app.

Reading a policy file on one device is part of the free app. OpenAdminOS reads the file at launch and enforces it in the app's main process, not only in what the window shows: a provider or public reference the policy does not allow is refused for Chat, agents, schedules and provider tests even if something asks for it directly.

## Automatic network requests

- `automaticNetworkRequests` accepts `"on"` or `"off"`. It controls background update checks, automatic registry refreshes, automatic docs index and embedding model downloads, llama.cpp downloads for pooled inference, and registry install counts. With `"off"`, you can still check for updates on supported builds, refresh the registry, or install the docs index manually.
- `allowMachineSharing` accepts `true` or `false`. Set it to `false` to block Share this machine. Sharing requires the machine owner to turn it on.
- `registryInstallCounts` accepts `"on"` or `"off"`. It controls aggregate public registry install counts. Counts pause whenever `automaticNetworkRequests` is `"off"`.

See [Network calls](../trust/network-calls.md) for timing, destinations, and the controls in Settings > Privacy.

## Where the File Goes

OpenAdminOS reads two files. The machine file needs administrator rights to write and wins over the user file, key by key.

| OS | Machine file | User file |
| --- | --- | --- |
| macOS | `/Library/Application Support/OpenAdminOS/policy.json` | `~/Library/Application Support/OpenAdminOS/policy.json` |
| Windows | `%ProgramData%\OpenAdminOS\policy.json` | `%APPDATA%\OpenAdminOS\policy.json` |
| Linux | `/etc/openadminos/policy.json` | `~/.config/openadminos/policy.json` |

Deploy to the machine path for anything you need to enforce. The user file is writable by the signed-in user, so it suits defaults, not restrictions.

Changes to either file apply at the next launch of OpenAdminOS.

## Example

```json
{
  "$schema": "https://openadminos.com/schemas/policy/v1.schema.json",
  "version": 1,
  "allowedProviders": ["ollama", "lm-studio"],
  "defaultProvider": "ollama",
  "defaultModel": "llama3.1:8b",
  "allowedPublicReferences": ["microsoft-learn", "kql-search"],
  "appRegistration": {
    "clientId": "00000000-0000-0000-0000-000000000000",
    "tenantId": "contoso.onmicrosoft.com",
    "label": "Contoso OpenAdminOS"
  },
  "skipFirstRunScan": true,
  "lock": ["defaultProvider", "defaultModel", "appRegistration"]
}
```

With this file, the provider lock limits the app to Ollama, and the model lock limits it to `llama3.1:8b`. Chat can use Microsoft Learn and KQL Search, and Microsoft 365 sign-in uses only the Contoso registration.

The JSON Schema is in the repository at [`schemas/policy.schema.json`](https://github.com/OpenAdminOS/OpenAdminOS/blob/main/schemas/policy.schema.json). Editors such as VS Code validate and complete the file when it names the schema in `$schema`.

## Keys

| Key | Value | What it does |
| --- | --- | --- |
| `version` | `1` | Optional. The policy format. Version 1 is the only one. |
| `allowedProviders` | List of provider ids | Only these providers are offered or selectable: in the first-run scan, Chat, Settings and the Run with menu. Any other provider is refused in the main process. |
| `defaultProvider` | Provider id | The provider to use. Must be in `allowedProviders` when both are set. |
| `defaultModel` | Model name | The model of `defaultProvider`, as the provider names it (for example `llama3.1:8b` in Ollama). Requires `defaultProvider`. |
| `allowedPublicReferences` | List of remote MCP ids | Only these remote MCP entries are shown in the Marketplace and used by Chat. An empty list `[]` allows none. Any other one is refused before anything is sent. |
| `appRegistration` | Object with `clientId`, optional `tenantId` and `label` | Your own Entra app registration, added to the saved registrations. `tenantId` is the Directory (tenant) ID or a verified domain, required for a single-tenant app. See [Own app registration](own-app-registration.md) for how to create it. |
| `skipFirstRunScan` | `true` or `false` | With `true` and a `defaultProvider`, a fresh install checks only that provider at launch. When it is ready, the first-run model scan is skipped and the first run opens at Connect Microsoft 365, then Chat with the policy's model. When it is not ready, the scan runs as usual. |
| `automaticNetworkRequests` | `"on"` or `"off"` | Controls background app update checks, automatic agent registry refreshes, automatic documentation index and embedding model downloads, llama.cpp downloads for pooled inference, and install-count pings. Manual update checks, registry refreshes and documentation index installation remain available. Schedules, tenant cache refreshes, connector deliveries and model checks you set up still run. |
| `allowMachineSharing` | `true` or `false` | `false` blocks Share this machine, including at startup. `true` allows the machine owner to turn on sharing. |
| `registryInstallCounts` | `"on"` or `"off"` | Controls the aggregate public registry install count. Counts are paused whenever automatic network requests are off. |
| `novaVoiceModes` | List of `"local"` and `"openai"` | The voice modes Nova may use. With `["local"]`, OpenAI voice is refused in the main process and Nova offers only Local voice. An empty list `[]` turns Nova voice off. Without the key, both modes are allowed. |
| `novaInstructions` | Text, at most 4000 characters | Standing instructions for Nova. Locked, they replace the admin's own, including instructions for one organization, which are kept and not used; unlocked, they apply until the admin writes their own. Nova's fixed safety rules always apply after them and cannot be changed by them. |
| `novaCapabilities` | Object with `webSearch`, `connectorSends`, `startAgents`, `navigation` | What Nova may do. `false` turns an ability off whether or not the key is locked. `true` is a default the admin can change, unless the key is locked. `connectorSends` also takes a list of connector ids, the only connectors Nova may prepare messages for. An ability named twice is reported, and the more restrictive value is used. Sends and agent runs always wait for a click. |
| `novaMemory` | `"off"` | Turns Nova's notes off. Nova adds none, and saved notes stay on the device but never reach a prompt. |
| `macosMcp.browserElementPicks` | `true` or `false` | Allows Nova's read-only macOS element picker in browsers, including recognized preview channels. Off by default. `macosMcp.blockedApps` still applies, desktop control in browsers stays blocked, and picked text still goes through preview and consent. Set it in `policy.json` as `{"macosMcp":{"browserElementPicks":true}}`. |
| `lock` | List of setting keys | The settings the admin cannot change in the app. Without `lock`, every setting the file sets is locked. With `"lock": []`, the file only sets defaults. |
| `$schema` | Link | Optional. For editors. |

Provider ids: `ollama`, `apple-foundation` (Apple Intelligence), `windows-ai` (Windows AI, model `windows-language-model`), `lm-studio`, `lemonade`, `anthropic` (Claude Code), `openai` (Codex), `copilot` (GitHub Copilot CLI), `gemini` (Gemini CLI), `azure-openai`.

Public reference ids: `microsoft-learn`, `kql-search`, `intuneautomation`, `release-communications`, `windowsforum`, `splashtop-kb` (Splashtop Docs, the Help Center search), `splashtop-packr-kb` (Splashtop Agentic Packr Docs), `endoflife-ai`.

The same `allowedPublicReferences` list controls `microsoft-it-admins`, the [Microsoft MCP Server for IT Admins](../features/marketplace.md#microsoft-mcp-server-for-it-admins). It reads tenant data. Allowing the listing still requires the admin to connect each organization and grant Microsoft consent.

### Locked and unlocked settings

- **Locked provider.** It is the only provider the app offers. The first-run scan, Chat's model choice and the provider list in Settings show it as **Set by your IT department**, and it cannot be changed.
- **Locked model.** It is the only model of that provider. If the provider does not list the model (for example it is not pulled in Ollama), the provider shows that it is missing and nothing runs until it is installed. CLI providers that do not list models are given the model by name.
- **Locked app registration.** Sign-in uses only this registration. The OpenAdminOS app and other saved registrations are not offered, and it cannot be removed under **Connections, Organizations**.
- **Unlocked provider or model.** Applies until the admin picks another one, then the admin's choice stays. A new unlocked default in a changed policy replaces only the policy's earlier default, never the admin's own choice.
- **Unlocked app registration.** Added to the saved registrations once. If the admin removes it, it stays removed until the policy names a different registration.

`allowedProviders`, `allowedPublicReferences`, `novaVoiceModes`, `novaMemory` and every `false` in `novaCapabilities` are always enforced, locked or not. The first-run scan checks only allowed providers, and with a `defaultProvider` it keeps that provider selected.

Including `ollama` in `allowedProviders` also allows Ollama Cloud models and aliases listed by a signed-in Ollama. Chat applies the usual [hosted consent rules](../trust/hosted-providers.md#review-a-hosted-send) to these models. When no model is pinned, OpenAdminOS prefers an installed local model.

To keep Ollama and exclude its cloud models, set `defaultProvider` to `ollama` and lock `defaultModel` to an installed model that runs on the device. Include `defaultModel` in `lock` if you set that list. The lock pins the model name, so keep that name backed by a local model. To exclude Ollama entirely, leave `ollama` out of `allowedProviders`.

Leave `machines` out of `allowedProviders` to block inference on [paired machines](../features/machines.md). Set `allowMachineSharing` to `false` to block this device from serving as a worker.

### Privacy

Set `"automaticNetworkRequests": "off"` to turn off the requests listed above.
Set `"registryInstallCounts": "off"` to stop install counts on their own.
Both settings default to on. A locked value overrides the user's saved choice
and Settings > Privacy marks it as **Set by your IT department**. An unlocked
value applies until the user saves a choice.

```json
{
  "automaticNetworkRequests": "off",
  "registryInstallCounts": "off",
  "lock": ["automaticNetworkRequests", "registryInstallCounts"]
}
```

### Nova

A Nova setting the policy sets is shown in Settings, **Nova** as **Set by your IT department**. Changes to Nova's settings are recorded in the audit log, with the full text of the standing instructions. Starting an OpenAI voice session records the consent to send audio and shared context to OpenAI in the audit log, before anything is sent.

Example: local voice only, no web search, sends only through Outlook.

```json
{
  "novaVoiceModes": ["local"],
  "novaCapabilities": { "webSearch": false, "connectorSends": ["outlook"] },
  "lock": ["novaVoiceModes", "novaCapabilities"]
}
```

## When the File Has a Problem

OpenAdminOS never ignores a problem silently. Settings, **Providers** shows an **IT policy** panel with the files read, the settings in force and every problem with the file, the line and the reason. The first time a set of problems appears, a notice across the app says so until it is dismissed.

- A file that is not valid JSON applies nothing from that file. The other file still applies.
- An invalid key is not applied. The rest of the file is. For example `"skipFirstRunScan": "yes"` is reported and the other keys stay in force.
- An unknown id in `allowedProviders` or `allowedPublicReferences` is reported and left out. The rest of the list stays in force, so a typo allows less, never more.
- An unknown key is reported, including keys with the wrong letter case.
- Comments, single quotes, trailing commas and unescaped backslashes are reported with their line. Write Windows paths with `\\`.

The file may be UTF-8 with or without a byte order mark, or UTF-16 as Windows PowerShell 5 writes it. Files over 64 KB are not read.

## Configuration Audit

Policy events go to the configuration audit log, exported from Settings, **General**, **Audit log export**, together with connection, provider and public reference changes:

| Event | When |
| --- | --- |
| `policy.loaded` | A launch finds a policy with valid settings where there was none. Records the keys, which are locked, which file each came from, and the values (ids and names only). |
| `policy.changed` | A launch finds different settings. Records the same details plus `changedKeys`. |
| `policy.removed` | A launch finds no policy where there was one. |
| `policy.invalid` | A launch finds problems that differ from the last ones. Records the count and up to 20 problems with file and line. |

A provider or model the policy sets is recorded as `provider.changed` or `model.changed` with `setByPolicy: true`. A launch with an unchanged policy records nothing.

## Deploy With Intune

Intune has no setting that places an arbitrary file, so deploy the policy with a script.

### Windows

Add a platform script under **Devices, Scripts and remediations, Platform scripts, Add, Windows 10 and later**. Set **Run this script using the logged on credentials** to **No**, so it runs as System, and **Run script in 64-bit PowerShell host** to **Yes**.

```powershell
$folder = Join-Path $env:ProgramData "OpenAdminOS"
New-Item -ItemType Directory -Path $folder -Force | Out-Null
# Only administrators and System may change the policy; users may read it.
icacls $folder /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-545:(OI)(CI)RX" | Out-Null
$policy = @'
{
  "version": 1,
  "allowedProviders": ["ollama", "lm-studio"],
  "defaultProvider": "ollama",
  "defaultModel": "llama3.1:8b",
  "allowedPublicReferences": ["microsoft-learn"]
}
'@
[System.IO.File]::WriteAllText((Join-Path $folder "policy.json"), $policy, (New-Object System.Text.UTF8Encoding $false))
```

The `icacls` line matters: by default users can create folders under `%ProgramData%`, and a folder a user created first would stay writable for that user. The script replaces its permissions with Administrators and System (full control) and Users (read).

To deploy as an app with install reporting instead, package the same script as a Win32 app and detect the file `%ProgramData%\OpenAdminOS\policy.json`.

### macOS

Add a shell script under **Devices, macOS, Scripts, Add**. Set **Run script as signed-in user** to **No**, so it runs as root.

```sh
#!/bin/sh
set -e
dir="/Library/Application Support/OpenAdminOS"
mkdir -p "$dir"
cat > "$dir/policy.json" <<'EOF'
{
  "version": 1,
  "allowedProviders": ["ollama", "lm-studio", "apple-foundation"],
  "defaultProvider": "ollama",
  "defaultModel": "llama3.1:8b",
  "allowedPublicReferences": ["microsoft-learn"]
}
EOF
chown root:wheel "$dir" "$dir/policy.json"
chmod 755 "$dir"
chmod 644 "$dir/policy.json"
```

Set **Script frequency** if you want the file restored when someone changes it.

## Deploy With Jamf Pro

Use the same shell script as for Intune macOS: add it under **Settings, Computer management, Scripts**, then run it from a policy with the **Scripts** payload, scoped to the Macs that get OpenAdminOS. Jamf runs policy scripts as root. You can also build a package with Jamf Composer that installs `policy.json` to `/Library/Application Support/OpenAdminOS/` with owner `root:wheel` and mode `644`, and deploy it with the **Packages** payload.

## Linux

Write the file to `/etc/openadminos/policy.json` with your configuration management tool, owned by root with mode `644`.

## Check a Deployment

Open OpenAdminOS on a target device, then Settings, **Providers**. The **IT policy** panel lists the files it read (**Read** or **Not present**), each setting with **Locked** or **Default, can be changed** and the file it came from, and any problem with its line.

### Redaction for model requests

See [Model request redaction](../trust/redaction.md) for the controls in Privacy and how to inspect a Chat request.

Use the `redaction` object to control which values leave the device in hosted
text requests. A managed switch replaces the matching choice under Settings >
Privacy > Redaction. Omitted switches remain editable.

```json
{
  "version": 1,
  "redaction": {
    "forceOn": true,
    "localModels": false,
    "categories": {
      "users": true,
      "scripts": true,
      "posture": false
    }
  }
}
```

`forceOn: true` locks the organization switch on. `localModels` and each
category accept `true` or `false`. Each provided redaction switch is enforced
even if the top-level `lock` list omits `redaction`. The machine file takes
precedence over the user file for the whole redaction object.

The categories are `users`, `devices`, `groups`, `apps`, `policies`,
`scripts`, `certificates`, `organization`, `network`, `hardwareIds`,
`objectIds`, and `posture`. All default to on except `posture`. The app
always removes recognized secrets from hosted text requests.

With `users` on, the app also looks for uncached full names in text on the
device. For example, “Check Nora O'Connell’s access” can become “Check
USER_1’s access” before a request leaves the device. The app restores the
name in the answer locally. This check uses capitalization and surrounding
words. It can mistake a label for a person or miss a name, especially a
single name, a lowercase name or one written in a script without case.

Turn on `posture` to withhold individual registration fields such as
`isMfaRegistered` and `isMfaCapable`, passwordless capability, self-service
password reset flags and registered, enabled, targeted, ready, active or
preferred authentication methods.
The model cannot use withheld values. Counts and descriptions in ordinary
text can still reveal someone’s status.
