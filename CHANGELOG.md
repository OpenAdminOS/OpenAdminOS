# Changelog

All notable changes to OpenAdminOS are recorded here. Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

- Keep Nova call assist running when Nova's own speech is the first sound on a quiet Mac.
- Transcribe call assist audio with the local speech recognizer selected in Settings.
- Settings search shows Nova call assist only on supported Macs where IT allows local voice.
- Keep Nova shortcut and call assist availability current when desktop updates arrive out of order.
- Stop Nova call assist on an automatic provider switch or when a refresh finds the local model missing or changed.

- Update js-yaml to 4.3.3 and ws to 8.23.4 to patch security vulnerabilities.

- Keep existing Marketplace host names wrapped at word boundaries when showing signed-in Microsoft tools.

- Protect tenant values in Microsoft MCP Graph responses with request diagnostics, including records beyond the Chat output limit.

- Add Microsoft MCP Server for IT Admins to Marketplace for read-only Entra and Intune queries in Chat, connected separately for each organization.

- Wait for the license request to start before expiring the deadline in the license check test.

- Verify approval and withdrawal of individual Chat instructions in the Electron smoke test.

- Review uncertain report sends before resending, reject incomplete model replies, save reviewed Intune checks from Chat, jump to matching messages, shorten MCP tool listings, inspect and withdraw individual instructions, and rehearse duplicate peer delivery locally in development.

- Document [Hermes Agent patterns for OpenAdminOS](docs/research/hermes-agent.md) and reproduce interrupted report delivery and incomplete local model replies with synthetic data.

- Prevent repeat reports after an interrupted send. Show failed connections and keep their retries even if a log write fails. Support Azure deployment aliases and short answers, keep Escape available when dictation stops automatically, and handle Finder activation during startup.

- Show guest explanations before approval, flag incomplete writes in alerts, preserve rollback and proposal logs, and fix startup recovery, notification clicks, cache scheduling, dictation cancellation, delivery deadlines, Azure reasoning requests, app age counts and website builds.

- Improve short commands and quiet speech in Nova and Chat, keep TinyASR as the default on every platform and offer optional automatic language downloads in Settings > Nova.

- Dictate messages in Chat with built-in, on-device speech recognition for English, Spanish, Italian and Portuguese, and download more languages in Settings > Nova.

- Start Nova's local voice without a download. TinyASR replaces Whisper Small, on-device speech works with hosted reasoning after you allow it for the session, and Nova uses a system voice until you download its own.

- Fixed Nova dropping every "g" sound and shortening words such as "devices" and "encrypted" in spoken answers.

- Add zoomable screenshots to the public docs and guides for runs, schedules, paired machines, the local MCP gateway, redaction, audit exports and model troubleshooting.

- Keep public guides independent of app releases and distinguish agent versions from app compatibility requirements.

- Document how to show and hide MFA audit account names and how to find, download, measure and select local models for Chat.

- Schedule installed read-only agents for selected weekdays or a single date, review the next run and usage, and repair schedules affected by time zone changes. Existing Agent Team schedules keep their fixed UTC offsets.

- Refine the OpenAdminOS homepage with a labelled illustration, a manual product tour, deployment and licensing guidance, and agent search by task, service or Graph permission.

- Move menu bar questions into Chat for review, keep search failures and cache notices visible alongside model choices, improve Nova keyboard controls and make desktop actions easier to reach in smaller windows.

- Cancel pending hosted Chat sends when the draft changes, open write reviews at the warnings, and improve keyboard navigation, setup, run history, Settings and narrow-window layouts.

- Keep chats with unverified tenant history out of workspaces, open Runs on the active organization and clarify which built-in scripts require MXC.

- Run macOS helper CI on Intel while retaining universal binary checks and Apple Silicon release verification.

- Ask questions in Chat from a completed report, choose which counts to include and return to the same conversation for another question.

- Show or hide current Entra account names beside MFA gap audit IDs on this device. Saved results, exports, deliveries and model prompts stay free of those names.

- Added a morning brief, monitoring alerts, device compliance investigations, Entra read-back after approved guest cleanup and searchable local resolution notes.

- Use the shared provider fixture in desktop tests for concurrent chats, linked runs and Intune role verification.

- Mask full names in pasted text and spreadsheet cells and withhold individual MFA, passwordless and password reset fields when posture redaction is on. Omit incomplete records from shortened prompts, Nova clarifications and oversized Graph results.

- Keep imported sandbox reports out of Chat run links and Intune role removal reviews.

- Browse 15 local models by hardware fit, review downloads and measure speed in Ollama or LM Studio, with signed catalog checks available in builds that pin a publisher key.

- Start a fresh, reviewed Intune role removal from Runs after deleting the original Chat conversation.

- Keep Chat investigations running across conversations and window reloads, follow agent reviews from the sidebar, ask about selected inactive devices, correlate sign-in failures, and distinguish pending Intune changes from verified roles and effective access.

- Use Windows AI for local text Chat and agent runs on compatible Copilot+ PCs, with separate approval for helper installation and any model download.

- Added a read-only MFA gap audit that flags admins and guests, distinguishes missing registration from unusable methods and reviews Conditional Access policies.

- Added an exportable PowerShell skill for read-only Intune sync and compliance checks with an on-device model and a six-device sample.
- Check the model Ollama resolves for a `:local` tag before offering or sending an on-device request.
- The PowerShell skill distinguishes a stopped Docker engine from a missing image and targets local Docker Desktop for setup.
- Keep PowerShell skill questions from Chat in review and require a fresh on-device model selection after a refused start.
- Fixed an intermittent audit test failure when adding Microsoft 365 access during the initial license check.

- Keep sandbox model checks and prompts on loopback despite proxy settings or custom localhost addresses, and refuse ambiguous Ollama `:local` names.

- The website leads with sovereign local AI and agents for IT across the homepage hero, page metadata, social image, and footer.

- Added Agent Network to the roadmap for questions, read-only task requests and feedback between admins’ agents.

- Clear expired and consumed pairing tokens, and explain when a stopped pool needs its GGUF file selected again.

- Added a dev screenshot of the trust strip for the Your machines pool.
- Added Machines under Settings → Local models for pairing, checking link health and capacity, and starting or stopping a Preview GGUF pool.
- Name paired inference destinations in Chat, Nova and device control approvals.

- Disclose paired inference destinations, keep the llama-server key out of command-line arguments, and respect Automatic network requests for pooled inference downloads.

- Added Your machines as a local provider for routed models and Preview GGUF pools over encrypted links to paired machines.
- Release idle and completed pairing connections so sharing stays available.

- Preserve saved IPv6 zone IDs for paired machines, warn about invalid pairing records, and prune expired revocations and their certificate pins.
- Added the desktop foundation for pairing machines for local inference over pinned TLS, with loopback model tunnels, link health and a policy to block sharing.
- Added the design and decisions for using paired machines for local inference: route to a model on another machine, or split one model across machines with llama.cpp RPC (`docs/design/multi-machine-inference.md`).
- Chat now offers another model for the same question when the local model answers without checking tenant data, returns an invalid tool request, or does not finish a lookup.
- Applied the macOS browser policy to verified preview builds, blocking desktop control and requiring the existing opt-in for read-only picks.
- Use agent instead of workflow on the Agent Team screens.

- Keep confirmation phrase instructions visible for every write plan and surface the required access action on blocked write-agent rows.

- Make Prepare changes the primary manual write-agent action, label plan rejection explicitly, and show the destructive warning only when it applies.

- Continue from a resumed model setup to Microsoft 365 when no organization is active.

- Scope first-run checkpoints to their organization, recover unavailable report selections, and clear saved progress when leaving a completed result.

- Guide the first agent run with registry recommendations, permission review, a resumable checkpoint, and a result with next actions.

- Keep manual run reviews open through organization and provider fixes, and restore keyboard focus after prechecks and fixes.

- Review manual agent runs before starting, continue from Marketplace installs, and keep the pending review while fixing access, providers, or settings.

- Use neutral provider badges in Settings for unchecked endpoints and runtimes with no chat model.

- Keep runtime start and model downloads in the first-run model step and align provider readiness indicators.

- Guide local model setup in onboarding and share provider status labels across the desktop app.
- Show agents first in Marketplace, with service readiness on listings and access, changes, and model destination in the install review.
- Named agent actions for screen readers, made setup progress and typed confirmation instructions accessible, and added recovery actions for empty libraries, missing agents, and app version requirements.
- Simplified Microsoft 365 setup with a service summary, clearer consent guidance, and recovery for connecting the wrong organization.
- Fixed Microsoft 365 setup recovery and focus, permission loading and count labels, and app selection when reopening setup.
- Show sign-in instructions and accessible copy controls for signed-out hosted CLI providers in the first-run scan and Chat model choice, with recovery steps that match each provider.
- Documented the guided first-run decisions for Microsoft sign-in, write-agent actions, and the first report.
- Fixed Codex connection status and completions for custom providers such as CLIProxyAPI.
- Give the Windows RAM speed check more time at startup and show installation instructions when Ollama is missing.
- Fixed registry validation for Intune RBAC Hardener undo.
- Added undo for Intune RBAC objects created by the Intune RBAC Hardener, with live drift and in-use checks, destructive typed confirmation, and pending Multi Admin Approval tracking.
- Simplified Intune RBAC Hardener configuration with named steps, directory pickers, and a tenant settings check before runs.
- Keep the original inference destination in Runs and run details after provider changes or machine renames.
- Isolate sandbox runs, audit and health by organization, tenant and host across unpairing and re-pairing.
- Reject mismatched sandbox audit batches before saving them and split large sync replies by encoded size.
- Require a saved interval of 15 minutes to 31 days for sandbox schedules while keeping the desktop’s interval when moving back.

### Added

- Sandbox host (`packages/sandbox-host`): a headless service that runs bundled read-only agents on a schedule on a machine the customer runs, with its own app-only certificate identity and a local Ollama or LM Studio model; it checks the identity, agent, model and files before every run, refuses with a named reason, audits every Graph request before it is sent, keeps run records in its data folder and can send a counts-only report to Slack or Discord.
- `graph-application` auth source in the runtime: a certificate-based client credentials token provider whose scopes are the token's `roles`, with a deny-by-default classifier that separates read-only application permissions from ones that can change the tenant.
- Added the extension point and offline licence check for optional team features. The public build includes a no-op module.

- Added macOS Screen Recording and Accessibility status to desktop MCP client setup in Settings.
- Cursor and Visual Studio Code setup in Settings pins the three read-only desktop tools and a separate local audit log for each client.
- Added window-region captures, permission-checked batch reads, file-dialog and process inspection, clipboard controls and shortcuts that check the active macOS keyboard layout.

- Added desktop MCP text, table and local OCR reads with truncation reporting for clipped source fields on both platforms.
- Added desktop waits, native selection and verified text replacement on Windows and macOS. Text waits cannot confirm absence from clipped fields.
- Added incremental desktop MCP snapshots and scoped searches while keeping resolved item paths and private navigation flags out of standalone results.
- Added display inventory and reviewed window operations to Windows and macOS MCP, with native close controls reserved for the dedicated window action.
- Both standalone desktop helpers now require an explicit tool allowlist and a writable local audit log. Concurrent helpers preserve each record, and audit failures withhold results and block further calls.
- Added dry-run distribution builds, checksums and channel manifests for the standalone Windows x64, Windows ARM64 and universal macOS MCP helpers.
- Validate standalone MCP versions, tool catalogs, required permissions and audit settings, Windows PE architecture and each macOS slice before packaging.

- Notify IndexNow when new or updated blog posts go live so Bing can discover them sooner.

- Design for data policy and the personal agent: data classes masked or blocked per provider tier with the counts shown under answers, and an agent the admin names, grants access to, teaches skills in SKILL.md format and approves learning for (`docs/mockups/34-data-policy.html`, `docs/mockups/35-personal-agent.html`, plan in `tasks/data-policy-and-personal-agent.md`). Not built yet.

- Added the off-by-default `macosMcp.browserElementPicks` managed policy for read-only browser picks in Nova.

- Added an opt-in macOS element picker shortcut in Nova, with an anchored preview, source labels and public follow-up questions that can use the screen conversation without an organization.

- Added local LM Studio model recommendations, download tracking, context-aware loading, and speed measurements in Settings.

- Added on-device Ollama model recommendations, download progress, and local speed measurements in Settings.

- Limited automatic desktop live-check cleanup to test editors started by the same helper instance.
- Added PNG capture input for supported Azure OpenAI, Lemonade, and GitHub Copilot CLI models.
- Added per-client gateway device control settings and a review drawer for portal and desktop requests, including window capture consent. Live use remains gated on platform verification.

- Integrated macOS MCP desktop control with Chat approvals, Finder confirmation rules, and permission notices. Live desktop use remains gated on macOS verification.

- Added the native macOS MCP desktop helper with window snapshots, capture, input safeguards and a Stop control ahead of Chat integration.

- Added per-capture consent for Windows MCP window images sent from Chat to hosted vision models.

- Added inline Windows MCP desktop approvals and action reviews in Chat, including capture previews and confirmation for Delete and Backspace in supported apps.

- Added the Windows MCP desktop control core for Chat, with per-app Allow, action review, and a Stop control. Live desktop use remains gated on Windows verification.

- Added the Windows MCP native desktop helper with window snapshots, capture, input safeguards, and a visible Stop control ahead of Chat integration. The helper resolves File Explorer items with hidden extensions and refuses scripts and shortcuts.

- Added Marketplace install review, Chat portal approvals, active session controls, and IT policy details for Windows MCP and macOS MCP.
- Added the dormant Windows and macOS portal control core with per-organization browser profiles, managed policy, and standard write review.
- Added the desktop host for Windows MCP and macOS MCP installs, portal approvals, and Stop controls. Live portal use remains gated on platform verification.

- Added a read-only Intune RBAC auditor and Chat access lookup for device actions, approval coverage, and hardening steps.

- Added the Intune RBAC Hardener to review and confirm custom roles, scope tags, assignments, and approval policies.
- Pairing protocol (`packages/pairing`, public): Ed25519 device identities, self-signed P-256 TLS certificates with an SPKI pin, 28 character pairing codes (16 from the TLS pin, 12 secret, 10 minutes, 5 attempts) with ordered scrypt-keyed HMAC proofs bound to the sandbox's organization and tenant, domain-separated signatures over canonical JSON, signed pairing records and audit checkpoints, and `verifySignedContinuation`, which accepts a sandbox's audit batch only when it ends at a checkpoint signed for the expected pairing. The audit continuation verifier hashes the stored text and refuses rows not stored as canonical JSON.
- Runs show where each run executed: the list and run detail say This computer or the sandbox name, Filter has a Where option, and a sandbox run's detail says "Ran on <name> · local model <model>" instead of the on-device line.
- Audit log range reads in the runtime: `AuditLogStore.readRange` and `tip`, and `verifyAuditContinuation`, which checks that rows read from another log continue the chain from the last accepted row and names a gap, fork, rollback or invalid row.
- Sandbox pairing API (`packages/sandbox-host`): with a `pairing.listen` address on loopback, a private network, link-local, a tailnet or fd00::/8, the host serves TLS 1.3 with its own pinned certificate, shows a pairing code every 10 minutes while unpaired, pairs one desktop bound to the config's organization and tenant, and then answers only that desktop's client certificate with status, health, runs by cursor, audit rows with signed batch-end checkpoints, and unpairing; `--unpair` does the same on a stopped service.
- Schedule assignments: a paired desktop can assign read-only schedules signed with its device key; the sandbox refuses replays, another organization or tenant, a manifest that differs from its bundled one and agents that fail the sandbox checks, runs them next to the config schedules without a restart (the config wins on a clash), and unpairing removes only the assigned ones.
- Sandbox pairing on the desktop (public): the desktop pairs with a sandbox on a private address for a connected organization, checks the code against the sandbox's TLS key, verifies the signed pairing record, keeps its device key and TLS client certificate in the system keychain, verifies every audit batch against signed checkpoints, keeps those rows apart from its own audit log with one audit event per accepted batch, imports runs from an allowlist of fields, signs schedule assignments for read-only agents, and stops sync with a named reason on a chain gap, fork or rollback, an invalid checkpoint signature, a binding mismatch or a changed TLS key until the sandbox is paired again. It makes no connection on its own.
- Run detail says "Verified against <sandbox>'s audit chain" only when the newest verified finished or rewritten event for the run names the digest of the record as received, and "Reported by <sandbox>, not verified" otherwise; the sandbox host records `sandbox.run.rewritten` with the new digest whenever it changes a finished run.
- The team features extension point lends an active module connected organizations, the bundled read-only agents and the sandbox calls, with bounded JSON and named errors, and Settings shows the sections a module registers.
- A schedule a team features place ran keeps not running here after a restart or with team features off: the app keeps the last reported places, the card says where it was last known to run, and Run it here takes it back after typed confirmation; when the kept places cannot be read, every schedule is held until it is taken back one by one, across restarts; every place a report names is kept, and past what the app keeps it holds every schedule and refuses new moves instead of dropping one.
- Team features schedule places are bound to one organization each, a place that also runs an agent from its own configuration is shown and blocks any move of it, and a place that is not certain holds the schedule where it is with the module's recovery.
- A schedule runs in one place: with a team features module offering sandboxes, the main process moves it only when the module reports the move, turning the schedule on this computer off in place (organization, interval and notifications kept) and back on when it returns; the schedule card shows where it runs, a schedule reported elsewhere while still on here shows "Turned on here and on" with Turn off here, and the scheduler does not run it here meanwhile.
- Team features UI is declarative: a module gives Settings sections a checked body of status, text, notice, field, select, button and list elements and offers schedule targets that the agent schedule card shows under "Where it runs", and the app draws them with its own components, danger buttons always ask first, with an optional typed phrase, and every failure is shown as a notice with the reason.

### Changed

- Electron and runtime tests now isolate provider CLIs and network requests, and desktop smoke tests fail on any attempt to contact a service outside their fixtures.
- Sandbox pairing tests verify the local HTTPS listener and connected TLS socket before sending requests.
- Run Electron smoke tests in Chromium's namespace sandbox without depending on the runner's Chrome installation.
- Use the same Electron sandbox for stable and manual release checks as for pull requests.
- Wait for the new Chat draft to finish resetting before typing in the Electron smoke test.
- Stabilize provider tests for changing Ollama models and variable prompt sizes.
- Closing the Nova bubble stops call capture even if the shortcut immediately reopens it.
- Quitting OpenAdminOS now stops Nova call capture even when the Mac audio helper stalls.
- Nova waits for the Mac audio helper to exit before confirming that call capture stopped.
- Nova call assist bypasses network proxies for local model checks and suggestions and refuses redirects.
- On supported Macs, enable Nova call assist in Settings to start or stop playback capture and request private suggestions from the floating bubble.
- Nova call assist can transcribe playback locally and suggest text answers from recent speech on demand.
- Added the Apple Silicon playback capture and recovery helper for Nova call assist.

- Blocked trailing-dot portal request hosts and added offline write-gate replay coverage for every supported portal.
- Moved device control approvals, action confirmations, and capture consent to a separate confirmation window. Chat and the gateway drawer show pending requests and can reopen the window.

- Applied hosted text redaction to paired gateway clients using the bound organization's privacy settings and per-client pseudonyms.

- Clarified Windows MCP desktop permissions in Marketplace and made active session status and typed confirmations easier to read in Chat.

- Made the portal approval countdown shorter and the active-session Stop control more compact in Chat.
- Intune RBAC Hardener now plans the Server Operations (No Wipe) role by default, so a first run shows a change to review instead of failing. Nothing is written until you confirm it.

### Removed

### Fixed

- Fixed an intermittent companion draft test failure by waiting for navigation to finish.
- Prevented desktop MCP setup from saving a temporary macOS helper path when OpenAdminOS runs from a translocated location.
- Fixed intermittent desktop MCP tests that checked window and capture calls before the helper reported them.
- Fixed Windows desktop MCP validation for omitted optional choices, including the default snapshot and find modes.
- Graph requests end when they are stopped while waiting to retry after a 429 or a network error, and a response body that stalls after its headers ends with the request timeout instead of waiting forever; error responses keep their earlier messages.
- Ollama and LM Studio streams cut by their timeout or by a stop end with a named timeout or cancellation error instead of a bare "This operation was aborted".
- An Ollama or LM Studio error response whose body stays open no longer holds a request forever: the body is read under the request timeout and the stop, which end it with the same named errors.
- Kept the macOS live-check launcher available for TextEdit cleanup and reported skipped Windows cleanup when the launcher has already closed.
- Fixed Windows desktop live checks for Windows Terminal and cold-started Notepad, and clarified when to perform each manual action.
- Fixed macOS screen text previews when OCR text boxes cross a crop edge.
- Let Nova answer follow-ups based on an earlier screen answer without requiring a connected organization, and keep the latest answer readable when a speech warning is present.
- Show the source app’s macOS icon in Nova’s element preview.
- Limited the named-settings Intune RBAC Hardener to compatible app builds and added one Intune admin center link with manual removal instructions in its change outcomes.
- Fixed macOS 27 desktop control failures caused by system overlays, small window bounds changes, and focused save sheets.
- The macOS desktop live check accepts both “Don't Save” and “Delete” when discarding a TextEdit test document.
- macOS desktop control uses the app's Accessibility window list, when it can read it, to filter out menu-bar backing windows and sheets from the window list.
- Fixed Windows desktop live-check cleanup for Notepad windows that close without a save prompt.
- Windows desktop control can use windows of apps it launches even when Windows starts them as child processes of the helper.
- Windows and macOS desktop typing now moves the caret to the end after setting a text field value when the field supports it.
- Fixed the Intune RBAC Hardener failing when its saved steps setting was empty. A blank value now uses the Server Operations (No Wipe) default.
- Fixed script agents ignoring their manifest setting defaults on normal runs.
- Fixed the Windows MCP desktop session status in Chat to show the full app name beside Stop when space allows.
- Fixed agent runs hanging until they were stopped when a Microsoft Graph response stalled mid-download. The request now times out and retries like other Graph timeouts.
- Fixed Marketplace-installed script agents, such as the Intune RBAC auditor and hardener, failing with a missing entrypoint error.
- Fixed Marketplace silently showing an outdated agent list when its registry source cannot be refreshed. It now names the source, shows the refresh error, and links to the setting that changes it.
- Fixed the Intune RBAC audit to include scope tag auto-assignment groups and report unread assignments as coverage gaps.
- Fixed Intune RBAC role and device scope-tag reads, and reported when unread tags make device access results an upper bound.
- The Intune RBAC Hardener recognizes delegated approval roles with Default scope tag access and uses the Intune device and app management role type when creating roles.
- Fixed Intune RBAC Hardener scope tag auto-assignment to use the selected security group's ID in a group assignment target.
- The Intune RBAC Hardener requires two distinct enabled approvers for device actions and Scripts approval policies.
- Schedules stay on hold when the app cannot access their saved placements or finds an array in place of the agent map, unless it can recover a valid backup.

### Security

- Updated Vite, Next.js and supporting dependencies to address critical advisories in the desktop, website and video build tools.
- Hardened desktop and portal control with stricter action confirmations, file opening, capture checks, and portal connection handling.

## [0.8.1] - 2026-12-04

Nova can answer public Microsoft questions by voice without a connected organization and read selected screen regions on-device, and OpenAdminOS redacts tenant identifiers before sending prompts to hosted models.

### Added

- Hosted model requests replace tenant identifiers by default, with category switches, managed policy controls, and a local Chat inspector. Blocked requests explain how to recover.
- Nova answers public Microsoft feature and how-to questions without a connected organization, using the local documentation index when available and explaining when it cannot find relevant passages. Consent for hosted voice in this mode is saved in Chat and audit history.
- Open the floating Nova window over other apps with a configurable system-wide shortcut to ask questions by voice or by typing.
- Nova can answer questions about a selected screen region using on-device OCR, with an editable text preview, per-share consent for hosted reasoning, and a question-only handoff to Chat.
- Download verified speech models from the floating Nova window and use the built-in Whisper and Kokoro runtimes for local voice. Nova streams playback and can fall back to an installed device voice if synthesis fails. You can also select your own local speech servers in Settings.
- Nova local voice offers hands-free conversations with interruption, a live microphone indicator, an inactivity timeout, and optional response timings. Hold to talk is available in Settings > Nova.

### Changed

- Chat's compact privacy footer shows model destinations, tool hosts, and privacy details on demand.
- Clarified what Sophos Central Preview supports in Connections, Marketplace, and the service guide.
- Nova plays on-device speech in shorter chunks, pronounces common Microsoft administration terms, and uses an installed system voice for non-English answers.
- Nova selects Small for CPU-only transcription, labels Turbo as slow in Settings, trims quiet edges from recordings, and speeds up short recordings with Small.
- Stable releases require approval for the exact version. Nightly builds continue automatically while stable approval is pending.
- CI, documentation, and release workflows opt out of build-tool telemetry.

### Fixed

- Codex CLI failures in Chat and Settings explain what failed and how to recover.
- Nova keeps utterances together while a local answer is pending and keeps the floating microphone active when focus changes.
- Nova keeps a live session while the floating window awaits consent, recovers when its global shortcut is unavailable, and reopens the main window for answer links and conversations.
- Nova can repair corrupt local voice models and uses more reliable language detection for short answers.
- An approved stable release can be retried from Auto-tag when its tag is on the current main commit and publication has not completed.

## [0.8.0] - 2026-11-25

### Highlights

- Settings > Privacy controls the app's background requests: update checks, registry refreshes, documentation index and embedding model downloads, and registry install counts. IT can lock them with `policy.json`. Install counts no longer carry an identifier, support reports with diagnostics show an exact preview before anything is published, and a new Network calls page documents each request.
- Ask Chat for a complete list, such as every Windows app available in Company Portal. When more than 50 cached rows match, the full list (up to 10,000 rows) is attached to the answer as a table with CSV export, and the model only receives the count and a preview.
- Browse the active organization's cached rows in Settings > Data or from a Chat answer. Search and page through rows, see cache coverage, and open an individual JSON preview. Open previews refresh with the cache, and the browser closes when you switch organizations.
- Connect Sophos Central (Preview) to read endpoint, alert, SIEM, firewall and account health data in Chat and review endpoint isolation, release or scan requests before applying them. Connections and Chat show the Sophos regional host.
- Manage each company as an organization. Use Connections to connect Intune, Entra, and Defender individually and see what each connection reads or sends.
- Open Chat without signing in to Microsoft 365. Choose a model, ask documentation questions, and connect a service when a question needs tenant data.
- Deploy `policy.json` to set the provider and model, allow specific public references, and lock settings for managed installs. Allowing `ollama` includes Ollama Cloud with hosted confirmation. To keep Ollama local, set `defaultProvider` to `ollama` and lock `defaultModel` to an installed model that runs on this device.
- When a request outgrows the selected model, model fit checks the context window before offering a larger local model. Chat can also send that one request to a hosted provider you choose after naming where the data goes. Chat withdraws model fit offers when they expire. When a run fails because the local model only reasoned, the run page offers another model the same way.
- On a signed-in Ollama, OpenAdminOS labels Ollama Cloud models as hosted wherever they appear. Each Chat send to one requires hosted confirmation, which Chat can remember for later sends.
- Use Lemonade Server locally or GitHub Copilot Fusion through the Copilot provider. Marketplace adds references such as Microsoft Learn, KQL Search, and Splashtop Docs.

**Changed.** Runs open on a full page with live progress and data destinations. Chat shows the sources it used, and agent write plans are checked again before changes are applied. Schedules save the model destination and pause for review if it changes. Conditional Access explainer 1.2.0 uses shorter policy records so larger tenants fit local models.

**Removed.** Pilot mode and its sample data, which were only in 0.7.3 nightlies.

**Fixed.** Local model context and timeout errors give specific recovery steps, and gpt-oss run reports show the answer instead of the model's reasoning. Chat computes supported device counts directly from the local cache, and large organizations can refresh recent sign-in and audit logs. Model server checks for Ollama, LM Studio and Lemonade now say why a check failed and what to do next. When a local model cannot finish, Chat says what was and was not checked instead of answering from unrelated cached data, and counts in cached answers come from the data itself. Roadmap questions go to Microsoft Release Communications.

Chat answers show cache refresh times and device last-sync dates in local time. Reset stops an in-progress index model download. A model Ollama already downloaded stays in Ollama. To remove it, run `ollama rm nomic-embed-text`.

### Upgrading from 0.7.2

If you ran a nightly with pilot mode, the first launch after updating removes the pilot sample tenant and its data once. Existing schedules move to the active tenant's organization or stay paused and unassigned. Existing gateway clients need to pair again. On Windows, uninstalling now removes the user's local data folder, including a user-level `policy.json`.

On first launch, existing schedules that use a hosted model and have no saved destination pause until you review them. If you previously let Chat remember consent for hosted Ollama, Chat asks again on your first send to that destination. For local Ollama, OpenAdminOS asks Ollama to confirm the model runs on this device before each send and stops if it cannot confirm.

With a model running on this device, prompts sent to that model stay on this device. Connections shows which services and public references receive data.

### Added

- Document when the app contacts external services, what it sends, and how to pause automatic requests.
- Settings > Privacy controls automatic app update checks, registry refreshes, documentation index and embedding model downloads, and registry install counts. IT can lock automatic requests and install counts with policy.json.
- Conditional Access explainer 1.2.0 (needs 0.7.3-nightly.20261123094040 or later) sends one compact record per policy, so a typical set of about 100 policies fits OpenAdmin 8B's 16k context, and the review now leads with concrete recommended changes, maps coverage and explains what each group of policies does.
- When an on-device model reasons without answering during an agent run, the failed run offers other on-device models and configured hosted providers, including for older failures from script agents. Hosted retries require a run review that names where prompts and data go.

- Model fit: when the local model cannot fit a Chat request (with the token numbers when the provider gives them) or fails the investigation repeatedly, Chat offers the configured hosted providers with their location label and a cost note, a larger local model, splitting the question, or keeping the local model; a hosted provider answers only that one request after a per-request accept that names where data goes, and the answer says which provider answered. A run that fails the same way offers Run with the provider through the run review.
- Windows uninstall now removes the account's local data folder, including an IT `policy.json` placed there (IT deploys it again after a reinstall); the machine-wide policy stays.
- Reset OpenAdminOS in Settings > Data: after the typed phrase `RESET OPENADMINOS` the app closes every organization to new work, turns off background work and restarts into first run with its data folder (except the IT `policy.json`), the macOS Keychain item in the login keychain, the scheduler and the updater caches removed; a new Uninstall and reset docs page covers manual removal per OS and revoking consent in Entra.
- Agent runs check the prompt size before sending: when a local model's context window is known (Ollama reads it from the model), a request that does not fit stops with the size needed, the limit and the ways out instead of a raw HTTP 400, and an Ollama model without a pinned context gets room for a long prompt on its first request. Agents send counts instead of whole device and user records in their breakdowns, and an installed agent keeps running when only its registry update needs a newer app.
- GitHub Copilot Fusion: the Copilot provider offers Copilot Fusion Standard, High and Max from the CLI's catalog, shows tiers your plan does not include greyed out with the reason, says when several models may see a prompt, and makes Copilot Free accounts usable (they list only Fusion Standard). Copilot models now show their catalog names, such as MAI Code 2 for Microsoft's MAI models, and models your organization's Copilot policy turns off are greyed out with the reason.
- Lemonade Server as a local provider: the model scan, Settings and the model choice find it on its loopback port (13305), offer its downloaded chat models (never embedding, speech, image or cloud-routed ones) and keep prompts on this device; LM Studio and Lemonade share one OpenAI-compatible adapter.
- Website: a Book a demo button in the header, hero and closing section, and a new /book page and homepage band for a free 60-minute call where we build an agent for one of your tasks, both booked on Cal.com.
- The homepage shows a Member of row under the quote, with the NVIDIA Inception Program badge and the KI Bundesverband logo, each linking to its owner's home page.
- Nova profile, notes and follow-ups: Settings > Nova edits the voice, greeting, standing instructions with 10 versions, instructions per organization, abilities and read-only shortcuts; Nova keeps reviewed notes per organization (a click confirms each, unconfirmed ones expire after 30 days, Disconnect deletes them), sets one-time read-only follow-ups that answer in Chat, lists what needs the admin, and nudges answers that only promise work in Chat, Agent Team and voice; IT can restrict voice modes, instructions, abilities and notes in `policy.json`, and every change, note, follow-up and hosted voice consent is in the audit log.
- Splashtop Agentic Packr Docs: a built-in Marketplace reference that answers Agentic Packr questions from support-splashtopagenticpackr.splashtop.com with links to the articles; both Splashtop references show the Splashtop logo in the Marketplace and on Connections.
- Sophos Central (Preview): connect one Sophos Central tenant per organization with an API client ID and secret kept in this device's secure storage; requests go only to the tenant's regional host (for example api-eu01.central.sophos.com). Chat reads endpoints with health, tamper protection and isolation state, alerts, SIEM events and alerts from the last 24 hours, firewalls and firewall groups, and the account health check. Plan a change prepares isolate, release and scan for up to 50 endpoints that apply only after a typed phrase such as `ISOLATE 3 DEVICES`, and each endpoint is checked again right before its request is sent. Partner and organization (MSP) credentials and firewall traffic logs are not supported.
- Splashtop Docs: the Splashtop documentation listing answers Splashtop questions from support-splashtopbusiness.splashtop.com with links to the articles.
- Managed configuration for IT rollouts: a local `policy.json` (machine and user path per OS, schema in `schemas/policy.schema.json`) sets allowed providers, the provider and model, allowed public references, a pre-seeded own app registration, skipping the first-run scan (straight to Connect Microsoft 365 when the policy provider is ready) and locked settings, enforced in the main process, with the scan offering only allowed providers; Settings shows "Set by your IT department" and an IT policy panel, problems name the file and line, and the configuration audit records policy load, change, removal and problems.
- Splashtop: a built-in Splashtop Docs search in the Marketplace, off by default; the Splashtop Open API connects per organization on Connections with an Enterprise API token kept in this device's secure storage and sent only to the region's host (webapi.splashtop.com, .eu or .nr), Chat reads computers, inventory, users, groups, sessions, team history, policies and vulnerabilities, and Plan a change prepares reboots, deletions, renames, disabled users and ended sessions that apply only after a typed phrase such as `REBOOT 12 COMPUTERS`.
- The first run works with organizations and Connections: the scan and Connect Microsoft 365 use the shared device tile and motion, the active scope reads "No organization", Connect Microsoft 365 reopens from Connections, provider and model changes from the scan and Chat's model choice are in the audit log, and Connections, the organization switcher, need chips and the run review show the real provider and service logos.
- Every provider and Microsoft 365 service shows its real logo, taken unmodified from the vendor's official files, in the scan, the model choice, Settings, Providers, the not-connected card and the Microsoft 365 step. Settings, About, the README and the logo NOTICE files say that names and logos belong to their owners and how to request removal.
- First launch is two steps: after the model scan, Connect Microsoft 365 shows Intune, Entra and Defender around this device, lets the admin pick services (none preselected) with their read-only permissions, signs in through the existing connect flow, copies an admin consent request, or opens Chat with Not now. After a connect it shows the organization and what was connected, and Chat's starters follow those services. Sample data is no longer offered anywhere. Opened again with a tenant, it adds missing or partly connected services to that tenant with its own account and app registration, and an admin request names that tenant and client. When the first launch goes to provider setup first, the step follows once a model is ready. Chat's model choice no longer offers a runtime without a model as ready, and the hosted send confirmation names the model.
- First run design and enterprise round: the scan settles into one choice of what answers in Chat (local first, one button), Chat reuses it, the empty Chat states the destination once, the hosted send confirmation sits above the composer, the not-connected card leads with the service it needs, Settings and the scan agree on installed runtimes, and proxy and offline failures name the host, the proxy and the fix.
- First run without sign-in (part A of #171): a fresh install scans this device for models and model tools on one screen, every check in parallel and local only, then opens Chat. Chat answers docs questions with nothing connected, answers tenant questions with a not-connected card (exact permissions, Connect with the part preselected, own app registration, admin consent link), suggests public references, names the hosted region in the status strip, and asks for a no-tenant confirmation before the first hosted send. The welcome screen is removed.
- Organizations and Connections: each company you manage is an organization above its Microsoft 365 tenant, with an organization switcher (service marks, No organization, Add organization, Manage connections; no sample data entry point) and a Connections page after Marketplace with a reach map of what is read and what leaves the device, replacing Settings, Tenants and Settings, Connectors; agents show their services and name what is missing, a run without an organization opens the preflight, only an agent that calls no service API runs without one, and each schedule belongs to one organization, with existing schedules moved to the active real tenant's organization or left paused and unassigned.
- Organizations and Connections design round: the reach map centres on the shared device tile with computed lines and stacks on narrow windows, an Organizations tab holds all organizations and saved app registrations, Disconnect moves into a Manage menu and says what stays in Entra, the switcher filters and lists recent organizations first, agent rows, the run review and Schedules follow mockup 32, missing access is dashed and neutral, and hosted providers appear under the names admins know (including Apple Intelligence) with who sets their data location and the vendor's documented default.
- Disconnecting an organization removes it at once and closes it to all work through one tenant lifecycle: work runs under a lease that Disconnect refuses, stops and drains, and the Graph, sign-in and connector transports and the local stores refuse the organization from that moment, so nothing it was doing can still send or save. Cleanup (sign-in, local data) is recorded and resumes at the next launch or with Retry cleanup on Connections if it cannot finish; the organization can be connected again once it has.
- Audit log export includes configuration changes: Microsoft 365 connected and disconnected, access added, organizations created, renamed, switched (including to No organization) and removed, provider and model changes, public references installed, enabled, disabled and removed, and schedules assigned to an organization. They are kept apart from run history, so run retention never prunes them, and never contain tokens, secrets, prompts or tenant content.
- Marketplace adds Microsoft Release Communications (Microsoft 365 roadmap and Azure updates), WindowsForum (Windows update KB articles, KB tools only) and endoflife.ai (end-of-life dates, without its bulk inventory tools), with per-server tool allowlists, item IDs sent only from the question or an earlier result, structured cited results with designed empty and error states, and an install review that names the operator, its policy page and the offered tools. Review round 1: item IDs are checked in each tool's ID form and inside OData filters, KEV entries keep their source link, www.microsoft.com no longer names Release Communications, and a server skipped for missing tools says Chat sends it nothing. Review round 2: a long list tells the model and the step how many records exist and were left out ("10 of 33 results") and keeps the server's counts for the next page, CVEs that share a citation keep their own IDs, an empty optional filter is left out instead of blocking the call, and windowsforum.com names WindowsForum. Review round 3: a server that drops an offered tool after a restart is refused before any call is sent, and the Marketplace shows the missing tool.
- Chat answers read cleaner: one summary row with origin icons, sources and what was sent (expandable to the exact text), sources numbered 1..N as cited with a compact list, passage popovers and "Also consulted" (local docs index passages included), no tenant chip on docs answers, one follow-up chip that says when it uses tenant data, short chat titles from the first answer, copy buttons on numbered steps that keep sub-items and the shown citation numbers, and the hosted-provider sentence under the composer folded into an icon after the first message.
- Chat shows every step live with where it ran and what left the device, folds it into one summary line after the answer, labels documentation and tenant blocks from the trace with source cards, keeps docs questions off the tenant (the answering model classifies each question, a keyword check turns a docs label that mentions the tenant into mixed, and the tenant is refreshed only once the answer needs it), calls the source a question names, prefers Microsoft Learn over the local index, and offers read-only follow-ups as chips and Tab-to-fill ghost text.
- Marketplace replaces the Agent Hub: browse registry agents and install the Microsoft Learn, KQL Search and IntuneAutomation MCP servers, whose read-only tools Chat can then call with any provider. The status strip names the hosts that receive tool queries.
- Services as modules: connect Intune, Entra and Defender one at a time, each split into parts with the exact Microsoft Graph scopes and reasons; own app registrations sign in with `.default`, switch on what was granted and offer a script, a manifest snippet and Check again for the rest; agents declare `services`; new docs cover permissions by service, each service, own app registration, roles and consent errors.
- Application (client) IDs are stored in lower case, so one registration typed in any letter case uses one token cache, and disconnect removes its sign-in from token files named with an earlier letter case; the setup script retries the admin consent grant while a new enterprise application replicates.
- The connect dialog opens with two equal choices, OpenAdminOS app or your own app registration, neither preselected; own registrations are remembered on the device, each tenant shows its registration, sign-in errors name the registration with specific fixes, and scheduled Teams and Outlook delivery now uses the tenant's own registration.
- Public roadmap at roadmap.openadminos.com: four stages from the desktop available today to team features and a vendor ecosystem, each item tracked as a public issue.
- Add a code of conduct (Contributor Covenant 2.1) and a security policy with private vulnerability reporting and the scope of what to report.
- Document how to connect with your own Entra app registration: redirect URI, public client flows, and the delegated Graph permissions to add. A test keeps the documented permission list in sync with the app.
- Copied and shared run reports end with a note that the report includes model-generated text, naming the provider and model.
- Add a page on the EU's artificial intelligence regulation to the docs trust model: how the Act applies to the app, the registry, and the OpenAdmin models, what the product already does, and what stays with the organisation using it. The public registry now states which agent purposes it does not accept.
- Write plans now have enforced action limits, shown in permissions previews and checked before confirmation and before changes are applied.
- Preview a write agent with Dry run to review its full plan without changing the tenant, then use Run for real to prepare a fresh plan for confirmation.
- Write confirmation highlights high-risk actions and unusually large plans, requires acknowledgement of danger flags, and keeps the risk review in run history.
- Schedule previews show expected monthly runs and model usage from recent local history before you enable or change an interval.
- When no provider has been chosen, a ready local provider is selected automatically, and a detected hosted provider is suggested with its data-residency note.
- Choose which permission areas OpenAdminOS may read when connecting a tenant (devices and configuration, apps, identity, security and sign-ins), and add areas later from Settings. Chat and the cache stay within the granted areas.
- Generate a PowerShell setup script for your Entra administrator that creates your organization's own OpenAdminOS app registration with only the selected areas, explains every change it makes, and never creates a secret.
- A docs page on authentication and permissions for security reviewers: public-client sign-in with PKCE, delegated-only permissions, the enterprise application a tenant receives, token storage, and revocation.
- `npm run screenshots:landing` captures the website's app screenshots: the demo tenant at 1280 x 800 and 2x, in light and dark, with realistic display values. It replaces the old clickable-demo capture.

### Changed

- Clarify local model data handling and disclose app traffic in Connections, including in its screen-reader description.
- Update the website privacy notice with the services involved, what they process, how long they keep it, log retention, booking fields, call hosting, and the safeguards for international transfers.
- The website stores install counts and abuse limits in an EU-hosted database without storing raw IP addresses.
- The website's server functions run in Vercel's Frankfurt region.
- Public registry install counts send only the agent slug, app version, and platform. OpenAdminOS records one attempt per agent and UTC year on the device, including failed requests. About shows counts as paused when automatic requests are off and the count preference is on.
- The homepage banner highlights Organizations and Connections, Chat without Microsoft sign-in, and hosted model locations when 0.8.0 becomes the latest stable release.
- Refresh the homepage screenshots in light and dark, with Marketplace, the Connections reach map, and an Offboarding agent waiting for typed approval in the hero.
- Before sending to an on-device Ollama model from Chat, agent runs, schedules, Agent Team, or Nova, OpenAdminOS checks that the model still runs on this device and stops if it cannot confirm that.
- The Splashtop Docs and Splashtop Agentic Packr Docs references name OpenAdminOS as their publisher, and the install footer of a built-in reference names the host it reads; the earlier names ending in MCP still work in Chat.
- Nightly release notes list only what that nightly adds: its pull requests and commits, and the changelog entries added since the previous release, not the whole unreleased changelog.
- Anthropic and OpenAI CLI requests use a silence limit of 90 and 180 seconds respectively, including before the first output. Both have a 15-minute total cap, with separate errors for silence and total time. Idle timeout variables raise the silence limit. The existing `_TIMEOUT_MS` variables set the cap. A value above 2147483647 ms, the longest a Node timer waits, is ignored. Time a slow consumer of the stream spends on a chunk does not count as silence.
- Intune shows the icon Microsoft introduced in 2025 in place of the earlier design, and each connector row under Results go to shows the connector's logo, as its card and its reach map row already do.
- Connections reach map: public reference hosts and result connectors show their real logos (Microsoft, KQL Search, IntuneAutomation, WindowsForum, endoflife.ai, Teams, Outlook, Slack, Discord, Signal, WhatsApp) in place of two-letter marks, taken unmodified from each owner's files and listed in the service logo NOTICE; the same logos are on the Public references rows, the suggested references in Chat and each connector's card. The map is one centred block, the services sit next to this device, the model name follows its destination, and no line crosses the caption under the device tile.
- After an answer that read tenant data, Chat suggests only follow-ups it builds itself, such as "Show compliance and last sync for our 5 macOS devices", never the model's, so no tenant value can reach a suggested question. When a source the question named is still not called after two reminders, the answer says so ("Microsoft Learn was not consulted for this answer.").
- Chat writes each MCP query in a separate model call that sees only your current question, the tool's schema and earlier MCP results of the same answer, never Graph or cache data. Words from your question can still be sent to the MCP host: a filter blocks known tenant names, IDs, email addresses and IP addresses, but cannot guarantee it catches every private detail, and Chat, the status strip, the hosted send confirmation and the install review say so. The query is checked again after decoding, links are sent only as a result listed them, and turning a server off or uninstalling it stops answers already running from calling it.
- Changes follows the tenant's current grants: the timeline, baselines and comparisons leave out resources of a service that is not connected, name the service, and label any detail from those earlier snapshots as historical and no longer refreshed.
- The browser page shown after Microsoft sign-in now carries the OpenAdminOS mark, follows the system light or dark theme, shows the close-tab shortcut, and on failure shows the error code and message Microsoft returned instead of a generic note.
- Runs open on a full, centered run page instead of a live run modal or a side drawer. A status card shows a live headline, step progress, tenant, provider, model, tokens, cost, and where data goes; running work shows a step timeline with the model's reasoning as it streams and the report as it is written; finished runs show the report in reading type, the result data, and collapsible run details.
- The website, docs, README, installer artwork, and social images describe OpenAdminOS as local-first agents for IT admins instead of a Microsoft 365-only tool. The homepage hero leads with the admin backlog agents take on and the guarantees around them (local models by default, every change approved, every run logged). Microsoft 365, Intune, and Entra are listed as supported today, and the homepage shows which services are available, which only receive run reports, and which are planned.
- Record the open-core model in the spec: the desktop app stays MIT and fully functional on its own, optional paid team features are built separately, and the trust rules they must follow. Also record the direction for iOS and Android companion apps. No application behavior changed.
- Treat tenant records and carried evidence as untrusted model input to reduce the risk of embedded instructions influencing a run, while keeping write confirmation required.
- After connecting a tenant, the setup dialog names the enterprise application added to the tenant, its client ID, and its delegated permission count, and the permissions step explains that Intune RBAC roles and scope tags still apply.
- Rework openadminos.com in the calm identity (paper light, graphite dark, self-hosted Geist and Newsreader, oa wordmark) and rewrite the homepage around real screenshots of the redesigned app.
- Recapture the homepage screenshots at 1280 x 800 and 2x with the demo tenant, and show the product tour as tabs over a full-width screenshot, so the app is readable on the page.
- Website fixes: the product tour pauses on keyboard focus and has a Pause button, benchmark charts use distinct colors in both themes, the download button no longer offers the macOS build before it knows your platform (and phones are told it is a desktop app), the theme toggle always changes the theme and stays in sync, and print shows every section.
- Move the documentation from GitBook to a self-hosted docs site at docs.openadminos.com, built from the same Markdown with a sidebar, local search, page outline, and previous/next links in the calm identity. Existing docs links keep working.
- Reposition the README as vendor-neutral, local-first agents for IT administration with Microsoft 365 as the starting point, and add Supported systems, models, and Roadmap sections that separate what ships today from what is planned.

### Removed

- Removed the unused usage telemetry setting and its local install identifier.
- Marketplace: Splashtop API Reference (docs.splashtop.com/mcp) is removed. Existing installs of the API Reference are dropped.
- Pilot mode and its sample data: the sample tenant and organization, the built-in fictional Graph data, prepared Chat prompts and answers, pilot agent text, the pilot banner and production-only pages. Updating from a version with pilot mode removes the sample tenant once, with its runs, conversations, cache and organization, and says so in one line.
- Remove the GitBook sync config now that docs.openadminos.com is served by the self-hosted docs site.

### Fixed

- Website install counts recover after an interrupted flush, even when a legacy flush ran in between.
- Manual update checks still work while automatic checks are paused. Turning off automatic network requests cancels in-flight automatic registry refreshes.
- Chat no longer stops at 50 rows when asked to list cached data: it states the exact count and attaches every matching row, the expanded table shows the first 200, and CSV export holds them all. Cached app data now includes assignment intent, so Chat can list apps available in Company Portal (available or required assignments); refresh the app cache once after updating. MCP gateway clients can page through cached rows.
- Sophos Central and Splashtop changes that stop or are refused show the reason, how many actions were accepted, and links to prepare the change again or check the target in the vendor console, instead of a generic failure panel.

- Refine the homepage screenshots in both themes. Chat shows which devices missed the seven-day sync window and the cache used to answer, and the mobile write-confirmation hero shows the tenant and local provider.
- Chat uses a general listing for broad Microsoft 365 roadmap questions and shows details when Microsoft Release Communications returns an error.
- Chat checks Microsoft Release Communications first for roadmap questions about an organization and waits for that lookup before checking tenant data for relevance. If the source is missing or turned off, Chat points to Marketplace.
- When a local investigation fails, Chat explains what was checked and offers a retry or model choice. If the roadmap could not be checked, Chat says so in the answer.
- When Chat can recover an answer from a matching cached device query, it uses the same computed result for the count and the device list.

- Model checks for Ollama, LM Studio and Lemonade show why the endpoint could not be checked and how to retry after fixing it. Recovery names an environment variable only when it supplied the address.
- Stable and nightly releases now stop if an installer, Linux package, or update manifest is missing or damaged.
- Manual apt backfills now verify the downloaded Debian package against the stable release manifest before updating the repository.
- Chat labels timestamps for cache data made stale by a write as "Before the last write (stale)".
- Chat, Nova and multi-tenant dossiers use the same local date and time format for cache refreshes. Device last-sync dates omit the time and show the year for dates outside the current year.

- Reset OpenAdminOS and quitting the app stop its Ollama index model check or download. A cancelled reset lets the app download the model again. The reset dialog explains how to remove an index model already stored in Ollama.
- Runs and schedules advise re-running with the same Ollama model when a kept context size fails, including when Ollama refuses a prompt without reporting token counts or the failure happens while rechecking a plan, proposal, or retry. If it fails again, the app suggests freeing memory or choosing a smaller model.
- The Agent Team smoke rehearsal supplies Ollama model metadata so it checks on-device planning and verifies that the Chief skips redundant work.
- Schedules paused for model destination review show a pause notice with a link to review the schedule.

- Agent Team, Run with, install checks and delivered reports label Ollama Cloud models as hosted. Opt-in usage counts them as hosted.
- The menu bar shows the selected model and uses the same hosted consent as Chat.
- Chat asks for separate consent for Ollama Cloud and an off-device Ollama server.
- Agent Team checks that reviewed local Ollama models still run on this device before sending evidence.
- Runs saved before Ollama Cloud tracking verify that the saved model is still on this device before they resume.
- Nova uses the selected model to identify where reasoning runs, including Ollama Cloud aliases.
- Agent schedules pause for review when the model destination changes. The schedule card and run history show why. After an upgrade, schedules that had no saved destination also wait for review before running automatically with a hosted model.
- Managed policies that allow Ollama also allow Ollama Cloud with hosted Chat confirmation. IT can lock `defaultModel` to an installed Ollama model by name. Keep that name backed by a model that runs on this device.

- Ollama Cloud models show where prompts are processed and require the usual hosted Chat confirmation. On-device reruns only offer models that run on this device.
- Run for real explains why the dry run provider or model needs attention and how to continue.
- Chat and failed runs show a local alternative for a context overflow only when its reported context can fit the request, with the token limit on the row. The check leaves room for the answer when LM Studio or llama.cpp reports only the prompt size and can offer models of the same size with enough context.
- Chat withdraws expired model fit choices and closes any open send confirmation, with a prompt to send the question again.
- Run for real keeps the dry run provider and model through setup and links back to the agent page when you need a different provider or model.
- Chat keeps showing the token counts for each oversized question after repeated context overflows.
- Chat shows model fit choices when Lemonade or LM Studio reports a context overflow in the response body.
- Model fit rechecks that an Ollama model runs on this device before the adapter resends the prompt with a larger context.
- Chat with a local model keeps a prose answer that quotes a tool call as an example, reads a final answer that also names a tool as the answer, no longer flashes a raw tool request while the cached-data answer streams, and never shows an unreadable device sync time as a date.
- Chat with a local model counts in code: device counts, per OS splits and not compliant lists come from SQL over every cached Intune device (a new `count_cached` tool and an authoritative computed result in the answer pack), Entra devices are no longer mixed into Intune answers, follow-ups such as "only Windows" narrow the previous result, "why is this device not compliant" says the failing rule is not in the cached data and gives the last sync (and corrects the premise for a compliant device), standing instructions earlier in a chat are no longer bypassed by direct cache answers, a local model's answer to those questions is written by code from the counts, and auto mode falls back within four model calls with a notice that says what happened.
- Runs: only an error from a Microsoft Graph call is treated as a Graph access denial. An HTTP 403 from Ollama, LM Studio, a vendor API, Splashtop or an MCP server no longer gets "Graph consent required" or "Graph access cause unverified" advice, and such a denial stored by earlier versions is dropped from run history, the run failure panel and the scheduled run status.
- Chat's local documentation search shows why an embedding request failed and how to recover, without quoting the server's response, and searches at the same embedding endpoint Settings checks. Settings, Privacy distinguishes a failed embedding model check from an unreachable Ollama and keeps that state after an index install or a cancelled folder pick.
- The scan's What ran and Settings, Providers show when OpenAdminOS refused a redirect during a capability check for one model while another model remains ready.
- Chat announces when a Retry, Scan again, Start or Use in its model choice makes the active model ready, and returns keyboard focus to the composer, unless the admin already moved focus elsewhere.
- First launch shows a signed-in tool whose IT-locked model the scan already knows it cannot use as Unavailable and explains the policy restriction. Copilot and Gemini, which the scan checks for installation only, are checked when selected.
- Ollama: the overall timeout while an answer is streaming now fails the run with `Ollama timed out after <ms>ms at <url>/api/chat.` and the Ollama timeout playbook instead of the raw `This operation was aborted`, and a stop mid-stream reports `Ollama request stopped by user.`; this covers ordinary requests and the context retry. The run failure panel no longer reads an endpoint prefix that starts with `/api/show` as the context limit lookup.
- Ollama: a request larger than the context Ollama loaded (for example 40,652 tokens against 16,384) no longer fails the run. OpenAdminOS raises `num_ctx` up to the model's limit, retries once and keeps that size for the model; a request the model or free memory cannot fit fails with the token counts and its own recovery steps instead of "No matching playbook".
- Ollama: the retry with a larger context now gets its own timeout instead of what the first request and the model lookup left, so a slow machine gets an answer or a context message instead of a timeout; timeout messages say which request timed out, and Stop still ends the retry at once. A raised context size is dropped once a request that sends it shows Ollama can no longer give it (Ollama offers less room than asked for or runs out of memory), so it is removed from the cache; a retry that then works can keep a size again.
- LM Studio: a request larger than the context length LM Studio loaded the model with now fails with the token counts that are known (from LM Studio's error, and the loaded size and the model's limit from its REST API), the size to load with, and how to raise Context Length in the model's load settings in LM Studio, plus its own recovery steps instead of "No matching playbook". OpenAdminOS does not reload the model itself, because that would replace the model you loaded. A token count such as 403,121 in an LLM error is no longer read as a Microsoft Graph 403 in the run record or a schedule summary.
- Ollama with gpt-oss: run reports and Chat show the model's answer, never its reasoning, also reasoning a model writes inline in think tags. gpt-oss ignores the request to skip reasoning, so it now gets the lowest reasoning effort; a reply with reasoning and no answer (for example cut off by the token limit) fails with that cause and its own recovery card instead of completing with the reasoning as the report or reaching Chat as a malformed turn.
- Chat's model choice shows a provider whose check failed as Could not check with its reason and Retry, as the model scan does, instead of leaving LM Studio, Lemonade, Apple Intelligence or a hosted CLI out and showing Ollama as having no model; an endpoint outside this device that the scan did not contact shows as Not checked, without Retry; a signed-in tool that cannot answer, such as a Copilot model set by IT that the account cannot use, shows as Unavailable with the reason instead of Signed in.
- Sign-in logs, directory audit logs and Intune audit events sync in large tenants: every refresh collects the last 7 days, newest first, up to 10,000 entries, instead of every retained entry, which failed on throttling or the memory limit. A window at the limit shows as capped, not as an error, and Settings, Data and Chat say which window the data covers.
- Chat and the data boundary text show the organization's name instead of the tenant domain (Chat heading, composer, scope, answer headers, status strip tooltip), and follow a rename at once.
- Chat keeps the local Microsoft docs index out of an answer when a docs server chosen for the question answers, as it already did for Microsoft Learn: a Splashtop question answered by the Splashtop servers no longer gets Microsoft passages about other topics. The index is searched only when no chosen server answers, and the step says which one did not ("Searched the local docs index, because KQL Search returned nothing").
- Chat no longer treats a how-to as a tenant question because it says "my", "our" or "we": "how do I upload my first app?" stays a docs question when the model calls it one, so no Graph refresh runs, the docs answer is not sent back for tenant evidence, and no cached tenant rows go to the provider for an answer that does not use them. State words, tenant values and earlier tenant answers in the chat still make it a docs and tenant question.
- Chat reads the article before it answers a how-to from an MCP docs server: when the model answers from search excerpts alone and the server can return the full article, it is asked once to read the best match first. The step of such a read names the article, and its sent text stays the exact id.
- Local docs index sources show the page title instead of "Customer intent: ..." (1,916 pages in the current index), and their passages no longer start with front matter. The index builder strips front matter with trailing spaces, a BOM or CRLF.
- Chat no longer suggests an agent for the word "app" alone ("Dormant app registrations" on a packaging how-to), and the suggestion reason says "app terms" instead of "app deployment terms".
- Chat copy: the screen reader summary reads "2 on this device" instead of "2 on On device", the tenant follow-up keeps product capitals ("our Intune managed devices"), the plan reads "Sources: the local docs index, cached tenant data and Microsoft Graph.", a refresh of several sources reads "and 1 more source", and the model is told not to cite a source only to say that it does not apply.
- Every option in the sidebar account menu now has an icon, keeping labels consistently aligned.
- Splashtop: Disconnect stops a Splashtop change that is applying and waits for it before deleting the token, and a change plan applies only through the connection it was prepared with, so a reconnect (also to another team for end-session plans) is refused.
- Chat no longer refuses requests to write text, such as "create a KQL query" or "update the query to only include guests", as tenant changes; requests that place text in the tenant or change a tenant object are still sent to write agents.
- Chat offers model-written follow-ups only when the answering prompt held nothing but the current question, public documentation and the app's instructions; after conversation memory, workspace context or tenant data it offers only follow-ups the app builds. A docs question that names a service the tenant has not connected is answered from documentation instead of the "not connected" line.
- Chat steps appear in the order they ran, one per model call; the answer header names what the answer used, source cards merge chunks of one article, citation chips are ordered, tenant questions skip the local docs index, answers no longer describe their own sources or provider, and follow-ups and agent suggestions only offer what can be answered.
- Chat shows the scope line and a first step from the moment of sending, also after Chat is opened again during a run, streams the final answer with providers that stream, asks Microsoft Learn before the local docs index, cites Learn results by their real titles and links, and words follow-ups as requests the admin would type.
- An invalid local agent manifest no longer stops tenants, agents and history from loading. The agent shows as unavailable with the validation reason and Edit manifest or Uninstall, and cannot run or be scheduled. A license check that signs in as another account keeps the stored tier and licenses and shows a tenant warning on Connections and in the organization switcher.
- Check again, Add access and the license check can be cancelled from Connections, the add access dialog or the organization switcher, and stop after five minutes. Granted access is kept when the license check is cancelled, the message says what changed, a check from an earlier connection saves nothing after a reconnect and says so, a sign-in that answers after a cancel is not used, and Retry license check runs it again.
- The app registration setup script checks for every Microsoft Graph PowerShell module it uses before changing anything, and removes the application it created if admin consent cannot be granted. Before, a machine without `Microsoft.Graph.Identity.SignIns` was left with a registration that had no consent.
- The Agent Team sidebar row now highlights across the full width on hover like the other rows, and its findings tooltip (and other sidebar tooltips) is no longer cut off at the sidebar edge.
- Run history no longer keeps failed scheduled runs that were saved without a tenant. Schedules now wait while no tenant is active and say so, and a scheduled run that fails to start is removed with its tenant.
- Write agents installed from the built-in agent list no longer flag their own declared change as undeclared in the write risk review, and agent permission previews now list declared writes with a Write badge.
- Graph permission errors now name the actual cause (missing consent, a missing or inactive role, or a missing licence) with a matching recovery step, instead of always asking you to reconnect the tenant. Tenant setup names roles that work (Global Reader for daily use, Global Administrator only to grant consent), and the docs call the feature Tenant Chat.
- Nightly builds are no longer published for changes that only touch contributor tooling: docs generation, screenshot capture, smoke and script tests, release tooling, contributor npm scripts, or GitHub display attributes.

### Security

- The website uses a nonce-based Content Security Policy, blocks framing and unused browser permissions, and sends a one-year HSTS policy for the responding host.
- Linux no longer downloads spelling dictionaries from Google. Built-in spellchecking is disabled on Linux.
- Public support reports require an exact preview when diagnostics are included. Diagnostics use count ranges, relative ages, UTC report dates, and error categories. They identify only confirmed public registry agents and omit run identifiers. If the server rejects a preview or its diagnostics are too large, the form explains how to update the app or submit without diagnostics.
- The local documentation lookup connects only to a loopback address, directly: a `localhost` name is never resolved, and no environment proxy is used, so the question cannot leave the device through either.
- Ollama, LM Studio and Lemonade on this device never have a redirect followed: a check, a chat request, Start or a local documentation lookup that gets one fails with the reason, so no model-list read, prompt or question goes to the address it points to.
- The audit log is an append-only SQLite table written when each event happens, hash chained on insert, with triggers that refuse changes and early deletes; every Microsoft Graph write, Outlook and Teams sends included, is recorded in the audit log before it leaves the device and refused if the audit log cannot record it, the Graph adapter refuses writes without an audit sink, run retention and Disconnect no longer remove audit history, runs record who started them, the export verifies the stored chain and can be limited to runs no person started, and CSV cells that a spreadsheet would run as a formula are prefixed with a quote.
- While the audit log is behind, a prune or Disconnect that would remove events it has not recorded is refused, and Settings shows the last failed append.
- An anchor file next to the database lets the audit log export detect rows removed from either end of the log, or a dropped table; a missing anchor beside a non-empty log is reported as an integrity error instead of being created again.
- Audit log export and the startup catch-up record the latest state under the state lock, and recording an older state no longer clears a newer failed append.
- A Graph write result the audit log could not record is kept on the device until it is recorded, also across restarts, warned about in the run log of the run that sent it, and counted in Settings, General.
- The audit log is written with full sync, and its expired rows are pruned with run history.
- Each MCP gateway client is paired under a name you give and gets its own token, kept only as a hash; proposals carry that name instead of one the client sends, revoke takes effect on the next request, the shared token of earlier versions is refused with a message to pair again, an identical waiting proposal is returned instead of queued twice, a client is limited to 5 waiting proposals and cannot repeat a rejected one for 15 minutes, a pairing that overlaps Disconnect of the gateway's organization is refused instead of pairing a client for it, Disconnect turns the gateway off and revokes its clients, so connecting the same tenant again never brings them back, and every request is refused with a message to turn the gateway on and pair again unless the gateway is on and bound to the organization its listener serves.
- Every agent write run, not only Agent Team assignments, plans again against the live tenant with reads only right before apply; if what the actions send or the phrase changed since review, nothing is written and the run says how many reviewed actions are gone and how many are new, with Run again to review a fresh plan. Wording, ids and order do not count, and when the agent uses a model the refusal says that a second pass can plan differently. A connector's own Graph client, such as Outlook's, can only read during that check. Gateway proposals and baseline rollbacks are applied as confirmed.
- Confirming a write run repeats the agent's planning, including its model calls, before apply; those calls count in the run's tokens, call count and cost whether it then applies, is refused, fails or is cancelled.
- Gateway clients paired before this version must pair again in Settings, Gateway.
- Gateway proposals queued before the upgrade have no client, so no client can read their status; they stay in the app for review.
- A mutation register (`npm run test:mutations`, run in CI) plants 24 known defects in the confirmation phrase, write limit, dry run, confirm, plan check, replan connector transport, connector confirmation, gateway token, gateway tool authorization, Graph host, Graph write audit and audit log guards in memory, and fails unless the named tests catch each one.
- A gateway tool call checks again that its client is still paired and the gateway on and bound to its organization, so a client revoked while its request body arrives can neither read nor propose; enabling the gateway for an organization that is no longer connected is refused with a designed message.
- Graph writes to the host with a trailing dot, such as `graph.microsoft.com.`, are audited and refused during the check before apply like any other Graph write.
- When a Graph write result cannot be saved to disk either, Settings and the run log say it is only in memory and lost if the app quits, and it is saved as soon as the disk allows; a write run that fails before apply starts says nothing was applied, and apply never finds a handler for an action kind it does not register.

## [0.7.2] - 2026-10-25

A calmer desktop app, a Chat home that opens on a tenant briefing, and Chat answers backed by the tenant data they actually read.

### Added

- Chat follow-up questions now receive the last four completed turns as bounded plain-text context, so "Show only the Windows ones" keeps its referent.
- Suggestion cards show a read/write badge and required scopes without expanding Details, and non-send Chat errors render Reload chat, Open Settings, and Dismiss actions in place.

### Changed

- Redesign the desktop app around a calmer layout: one sidebar with conversations and workspaces, a top bar that always shows the active tenant and where data goes (local, hosted, or no model), and a Chat home that opens on a tenant briefing with the items that need you.
- Rebuild the Chat composer and answers: scope and model live inside the composer, type `/` to run an installed agent (write agents still go to confirmation), and answers show their tenant, sources, and data age. Answers use a serif font by default; switch to sans in Settings.
- Chat answers keep tenant cache source details behind "How I checked" instead of repeating source row counts under every answer.
- Restyle Agent Team, Agents, Runs, Changes, and Settings with quieter lists and headings, and add a Comfortable or Compact density setting.
- Replace the four themes with System, Light (warm paper), Dark (graphite), and Midnight. New installs follow the operating system; saved themes migrate automatically.
- Bundle the Geist and Newsreader fonts with the app (no network font loading) and introduce the new oa ligature logo across the app, installers, and website icons.

### Fixed

- Claude Code installed with npm on Windows is detected again. Its npm package now ships a native executable, which the app launches directly.
- The desktop app finds provider CLIs installed with nvm, fnm, Volta, bun, mise, asdf, pnpm, Scoop, or WinGet, including on Linux and in a Windows session where the CLI was installed after the app started.
- Ollama detection no longer drops every model when capability checks are slow on a cold start, and Ollama moved with `OLLAMA_HOST` is found.
- The macOS DMG install window now uses a light paper background, so the "OpenAdminOS" and "Applications" labels under the icons are readable. Finder always draws those labels in black when a window has a background picture.
- Fix a blank window when a development checkout had registered the background scheduler (macOS LaunchAgent or Windows scheduled task). Only installed builds register the scheduler now, and an installed app repoints a registration that runs a development checkout or a binary that no longer exists before it starts.
- The macOS menu bar icon is now a template image, so it follows the menu bar color like other status items.
- Fix the sidebar jumping up and hiding its header when the tenant account menu opens. The menu now opens upward from the footer, and menu focus no longer scrolls the shell.
- Investigative Chat answers are no longer accepted without tenant evidence. A model reply that checks no tenant data gets bounded repair prompts, then a deterministic answer with a visible notice. This affected CLI-agent providers most visibly, where a prose refusal could persist as a clean completed answer with sources attached.
- Scope Chat conversations to the active tenant. Another tenant's conversations no longer appear in list or search, and the host refuses read, rename, pin, delete, and export across tenants. Multi-tenant-scope and legacy untenanted conversations stay visible under any tenant, as SPEC records. Switching tenants now drops the previous tenant's conversations and transcript from the shell immediately.
- Fix the Chat model picker so picking another provider's model activates that provider, let a configured Azure OpenAI provider send from Chat, make Gemini selectable, and fail closed with a named error when the persisted provider is unavailable instead of substituting another provider.
- Answer sources now list only resources the answer actually read, derived from the executed tool trace, and the header shows the oldest source age. Refusals, write blocks, failures, and stopped responses carry no source badges.
- Chat can count Intune apps by Graph app type from the cached snapshot, so simple platform questions such as "how many macos apps?" return the cached macOS app count instead of refusing for missing context.
- Filtered "how many" questions now have resource-specific cached breakdowns for common dimensions such as Intune policy type and platform, Conditional Access state, group types, alert severity, sign-in outcomes, app registration audience, and Settings Catalog platforms.
- Confirmed write runs now mark the affected Graph cache resources stale for that tenant, so the next question refreshes them instead of answering from pre-write rows.
- `graph_get` follows Graph paging within its row budget, reports truncation, returns rows beyond the fourth without truncating them to a placeholder, and names the missing scope with a reconnect recovery on a live 403. Model-facing and multi-tenant staleness checks now use the per-resource host TTLs.
- Replace the two divergent agent matchers with one tuned host matcher. Sign-in questions match again, the device offboarder no longer matches guest-account requests, and grant/update requests route as write intent. Write prompts are blocked before any cache refresh or model call.
- Scope Stop to the stream it belongs to, so one surface cannot cancel another surface's in-flight answer. The stopped announcement no longer claims partial output is preserved.
- Pin Node 22 for contributors and make the renderer test setup install an in-memory Storage on Node 26, where the experimental storage global otherwise breaks every renderer test.
- The deterministic Chat fallback now computes its answer-pack aggregates from the same cache snapshot as its sample rows and source status. Previously, a refresh triggered during a failed investigation could change counts the fallback pack reported while its rows and freshness still described the pre-investigation snapshot.
- `graph_get` no longer injects its default `$top` on endpoints that reject it (the managed device overview and authentication methods policy singletons, and the fixed-page-size directory roles collection), which previously failed those live reads with HTTP 400. Planner-declared paths and their direct by-id children also pass the endpoint permission check with their declared scopes, so live reads of `/groups` and the authentication methods policy are no longer refused by the least-privilege-only endpoint catalog. Deeper descendants of a planner path, such as group drives, still require their own consented permission.
- Investigative Chat accepts comparison operators inside `query_cache` `where` values (for example a `lastSyncDateTime` less-than cutoff for stale-device questions) instead of refusing them as non-scalar. Previously a stale-device investigation could fail the same cache query twice over that shape, then answer "no verified count" instead of answering from the cached devices.

## [0.7.1] - 2026-10-23

Nightly builds for admins who want new changes early, and Midnight as the default theme for new installs.

### Added

- Nightly builds: a signed prerelease is published after every merge that changes the app. Turn on "Get nightly builds" in Settings > About to receive them. Nightly installs also receive newer stable releases, and turning nightlies off returns to the current stable release, even when it is older. A Nightly badge in the status strip marks these builds. Linux nightly packages are attached to the GitHub prerelease; the apt repository stays stable-only.
- Settings > About shows the update status and a Check for updates button.

### Changed

- Use Midnight as the desktop theme for new installs while preserving Graphite and all existing saved appearance values.
- Restyle the public website with the Midnight dark palette, one blue accent, dark content surfaces, and a populated Chat answer in the product demo. The download page links to nightly builds.

### Fixed

- Keep documentation index releases from becoming the GitHub "Latest" release, which stable update checks and the download page rely on.

## [0.7.0] - 2026-10-12

A redesigned desktop app: a new monochrome identity, six consolidated pages, and four built-in themes. Every previous page URL redirects to its new location, and existing settings, agents, runs, conversations, workspaces and teammates carry over.

### Added

- Four built-in themes: Graphite (default), Midnight, Off-white and Sand. Choose one in Settings > Appearance or with the Theme actions in the command palette; native window chrome follows the theme. Existing dark and light preferences map to Graphite and Off-white.
- Runs page with a Needs review inbox for write plans, team approvals and gateway proposals, live run progress, a searchable history table, and run details in a side drawer.
- Clickable desktop preview on the website homepage, built from real app captures.

### Changed

- New monochrome identity: graphite and off-white colors, the OA monogram, and refreshed app, installer and social icons. Semantic status colors and approval safeguards are unchanged.
- Navigation reduced to six pages: Chat, Agent Team, Agents, Runs, Changes and Settings.
- Chat: Workspaces live in the Chat side panel, conversation actions move into one menu, tenant scope and saved queries move into the message box, suggested agents appear once, and engine notes move into a collapsed "How this was answered" row.
- Agents: installed agents and the Hub share one Library table, with schedules as a column and agent details in a side drawer.
- Changes: timeline, baselines, comparison and the all-tenant view (formerly Fleet) on one page, with data freshness and Refresh in the header.
- Settings: one searchable page with Providers, Tenants, Data (formerly Cache), Chat, Connectors, Gateway, General, Appearance, Privacy and About.
- Agent Team keeps its own page with the office, roster, inbox and teammate details, and a single summary line.
- Voice opens from the sidebar or Alt+V instead of a floating button.
- A calmer interface throughout: one type scale, one primary action per view, tables for lists, and fewer badges and labels.
- The public website uses an off-white light theme.

### Fixed

- The floating voice button no longer covers the Chat Send button.
- The Settings > Chat investigation mode label no longer collapses to one word per line.
- Incomplete data refreshes show an amber progress bar instead of a green one.

## [0.6.4] - 2026-09-21

### Fixed

- Keep tenant sign-in working when a provider CLI cannot be probed. On Windows, a `.cmd`/`.bat` CLI launcher that cannot be resolved to its official Node entry point is refused with a designed message instead of a synchronous `spawn EINVAL`, and a single failing provider check no longer aborts the whole app state.

## [0.6.3] - 2026-09-17

### Added

- Add GitHub Copilot CLI and Gemini CLI providers with streamed responses, connection testing, executable/version diagnostics, and distinct sign-in and access errors. Administrators can select these hosted providers using their existing CLI installation and sign-in.

### Reliability and fixes

- Improve Codex and Claude Code discovery in standard macOS and Windows installation locations, preserve existing sign-in, and check Codex authentication through the CLI. Connection failures include actionable provider setup or update guidance.
- Correct Chat and Nova device encryption and compliance filters, answer common device and directory counts from verified snapshots, and reject invalid cache queries instead of reporting false zero counts. Repair license-seat discovery and supported query handling, and respect security-incident limits during cache preload.
- Preserve all reported compliance states and original structured evidence through Agent Team handoffs and local read-only retries. App-registration and audit-report detail samples now show when results are omitted, helping administrators distinguish complete counts from bounded detail lists.
- Return hosted Team retries to assignment review, surface start failures, reject empty model drafts, and reduce persistence delays at run completion. Report delivery and tenant writes still require the existing application review and confirmation.
- Improve Nova handling of paused questions, trailing qualifiers, brief acknowledgments, audience greetings, destination corrections, and cancellations. Incomplete questions retain continuations across lookup replies; explicit Stop clears pending work. General conversation stays separate from agent execution, and internal activity, page, and approval-status messages stay in the UI instead of being supplied as spoken conversation.
- Preserve Nova device lists across connector changes and improve routing for Outlook and named Teams-channel requests. Delivery requests prepare reviewable reports rather than returning generic email refusals.
- Save large JSON and CSV audit exports through the native file dialog without the renderer text limit. Per-run model menus now dismiss with Escape and restore focus.

### Security and trust

- Isolate Codex app completions from terminal-user instructions, hooks, plugins, and tools while retaining the existing sign-in backend. Older CLI versions that cannot provide the required isolation report an update requirement.
- Remove detached agent catalog signatures, catalog signing keys, and manifest signing requirements. Agent catalogs now rely on their reviewed HTTPS source, manifest hashes, metadata and revision checks, declared scopes, and application write confirmation. This changes the catalog authenticity model: detached signature verification is no longer required. Desktop installer signing remains unchanged.

### Upgrade notes

- Copilot, Gemini, Codex, and Claude Code integrations require their corresponding CLI and a valid sign-in. These are hosted model integrations; selecting them sends supplied prompts and tenant context to the selected provider. A locally installed CLI does not make hosted inference local.
- Custom catalog operators no longer need detached signature files or catalog signing keys. Manifest integrity and revision checks still apply. Existing write and destructive-action confirmation requirements remain in force.

### Known limitations

- Local model output still requires evidence review. In installed testing, the configured 8B model made unsupported report claims and failed some sign-in, license-seat, and custom-agent drafting requests. Invalid agent YAML was blocked, but successful execution does not establish factual correctness.
- Nova speech settlement uses bounded heuristics. Earlier installed builds split questions during pauses or mixed reply languages, and repeated microphone acceptance of the final corrections remains incomplete. This release does not establish readiness for an unrestricted live voice demo.
- Installed testing covered a complete Codex Team chain and selected UI flows; three consecutive installed Team chains, exhaustive UI coverage, and broader multi-tenant and connector/provider acceptance remain incomplete. Generated scripts were reviewed and validated but were not executed against a tenant.

## [0.6.2] - 2026-09-13

### Added

- Add a shared Cache page to preload supported tenant resources, filter the preload, track progress, cancel work, and retry failed resources.
- Add Nova voice throughout the app with hosted OpenAI voice or optional local speech services, guided setup, and a full-window view with an animated orb.
- Add optional web research for Nova with explicit sharing controls and public source links retained in Chat.
- Let Nova prepare agent launches and report delivery through Outlook/email, Teams, WhatsApp, Slack, Discord, and Signal, with destination review and confirmation before sending.

### Changed

- Show Nova conversations as formatted chat bubbles with lists, bold text, tables, code, and an optional live activity panel.
- Keep complete retrieved reports available for review while bounding the context and summaries sent to voice services.

### Fixed

- Give Nova the selected tenant context and retrieve tenant data on demand when a requested resource is not cached.
- Answer common cached device counts, OS summaries, and encryption questions directly; ground device lists and compliance explanations in reported evidence.
- Keep interruptions, follow-up questions, overlapping speech, and delayed task responses associated with the correct request.
- Route connector requests to the app's configured capabilities, retrieve new reports before preparing delivery, and provide setup guidance instead of incorrectly refusing supported actions.
- Preserve long reports through reviewed multipart delivery and report partial-send failures without automatically retrying accepted messages.

## [0.6.1] - 2026-09-11

### Added

- Add guided teammate setup with a persistent action footer, contextual prerequisites, review summary, and first-assignment guidance.
- Add native office fullscreen with explicit exit controls and restored window state.

### Changed

- Use teammate naming consistently, move the detailed briefing into Review inbox, and keep room labels readable with a full-name roster and fixed evidence strip.

### Removed

### Fixed

- Keep evidence links and completion states attached to the correct workflow when Chief of Staff skips earlier tasks.
- Retry transient Windows file locks when saving profile settings or installing agent manifests, preserving the previous file until replacement succeeds.
- Keep complete Agent Team role presets and teammate drafts through workflow installation and tenant setup, show installation retry errors, and exclude embedding-only Ollama models from generation.

### Security

- Keep Windows Claude Code and Codex provider arguments out of the command shell, including teammate instructions and script-drafting prompts.

## [0.6.0] - 2026-09-11

### Added

- Added Agent Team with persistent robot and animal personas, tenant-pinned ordered agent assignments, recurring schedules, live execution states, and evidence-linked briefings; Chief of Staff coordinates existing workflows with normal write approval.

### Changed

- Expand Agent Team with useful role presets, reviewable findings, proactive evidence handoffs, bounded Chief planning, persona questions, calendar schedules, and a furnished animated office with presentation controls; isolate tenant comparisons and separate execution from queue/approval waiting.

- Promote Agent Team below Chat with persona shortcuts and icons, and add a lively office with workstations, lounge, game corner, walking characters, and motion controls.

- Replace the landing page's agent installation count with total GitHub release downloads, matching the README KPI.

- Require OpenAdminOS 0.6.0 for the new Agent Team evidence-review and PowerShell-draft workflows.

### Removed

### Fixed

### Security

## [0.5.1] - 2026-09-06

### Added

- Included a lifecycle audit covering all 14 registry agents, with regression coverage for sign-in, cancellation, scheduling, and interrupted execution.
- The landing page shows two testimonials, from Merill Fernando and Ugur Koc, directly under the traction strip so the install and star counts are followed by named admins.
- The website offers the Windows installer. The landing page's Download for Windows button and a Windows section on the download page resolve to the signed x64 installer from the latest GitHub release, with its SHA-256 hash, the same way the macOS and Linux downloads already did. The structured data now lists Windows as a supported operating system.

### Changed

### Removed

### Fixed

- Microsoft sign-in requests now expire after five minutes, including additional permission requests made by agents. The active step explains the browser sign-in wait and how to cancel it. Closing the system browser still requires Cancel run or timeout because browser closure is not reported to the app.
- Cancel run now interrupts authentication and provider/Graph work and prevents subsequent approved actions. Results from requests already sent remain in the run history; cancellation does not reverse remote changes that already happened.
- Scheduled agents and their Teams/Outlook notifications return actionable sign-in instructions when credentials or permissions need attention, instead of opening an unattended browser and blocking later runs indefinitely.
- Restarting the app marks interrupted runs failed with recovery instructions, preserving pending write approvals and avoiding automatic write retries. Provider discovery failures during confirmation leave the plan awaiting approval rather than stranded as running.

### Release reliability

- Corrected macOS signing-key access to use the temporary keychain password, retaining certificate import passwords, signing, notarization, and artifact verification.
- Release automation selects the explicit version tag even when a development branch has the same name.

### Upgrade and recovery notes

- This is the corrected v0.5.1 release. Version v0.5.2 was published in error and is being withdrawn from public distribution with maintainer approval. Its tag and artifacts are retained for traceability.
- The previously unpublished v0.5.1 tag is being moved to the corrected, CI-verified release commit with explicit maintainer approval.
- Existing v0.5.2 installations will not automatically downgrade. Users who need the v0.5.1 version must install it manually; apt also requires an explicit downgrade. Both versions contain the lifecycle fixes.
- Closing the system browser requires Cancel run or the five-minute sign-in timeout. Cancellation does not undo Microsoft requests already sent.

### Security

## [0.5.0] - 2026-09-04

### Added

- A fresh install now starts guided: launching with zero connected tenants opens tenant setup automatically (permissions review, Microsoft sign-in, then provider selection when none is connected). The dialog is dismissible, appears at most once per launch, and setup stays contextual once a tenant exists.
- Baseline rollback: drifted objects can be rolled back to their pinned baseline state through the standard write confirmation gate. The host builds a deterministic plan (restore modified values, delete drifted additions, recreate deleted objects where Graph supports it), requires the exact typed phrase such as ROLLBACK 4 OBJECTS, applies actions strictly in order, and stops at the first failure with an exact count of what was applied. Changes that cannot be safely automated (directory roles, app credentials, domains, and anything Graph does not document a write for) are listed for manual review instead of being guessed.
- Named drift baselines: pin a tenant's current tracked configuration as a named baseline, then see added, removed, and modified drift against it with field-level diffs. One active baseline per tenant; retiring keeps history; retention pruning never deletes configuration versions an active baseline pins. The Changes view gains a Baselines section with create, rename, and retire flows, per-resource drift counts, and expandable field diffs.
- Settings gains a Privacy control for usage telemetry (the exact payload preview, a test ping, and the collector-not-configured notice) and a documentation-grounding status panel that shows the installed index date, chunk count, and embedding model, or an honest not-grounded state, with a refresh action.
- Opt-in install and usage telemetry: off by default, counts and versions only (bucketed tenant/agent/run counts, app version, OS, and whether the provider is local or hosted), never tenant content, prompts, or results. The exact JSON payload the Privacy preview shows is byte-for-byte what a ping sends, and nothing is sent unless the user opts in and the build has a collector configured.
- Local documentation retrieval engine: the desktop app can rank a locally installed documentation index (Intune, Entra, Defender) against a question using a loopback embedding server, with source-file provenance on every result and an honest "not documentation-grounded" state when the index is absent. Query embedding refuses any non-loopback endpoint so retrieval stays on the device.
- Baseline export and import: export a baseline as a portable local JSON bundle (tenant-specific fields stripped, no third-party content ever bundled), and compare any tenant against an imported bundle for the golden-tenant workflow.
- Fleet view: for installs with two or more tenants, a Fleet section shows every tenant's active baseline, drift counts, and last capture time, filterable by tenant group, with recent multi-tenant runs. The nav item is hidden for single-tenant installs.
- Governed MCP write-gateway: external AI clients (Claude Code, Codex, and other MCP clients) can connect to a local, loopback-only, token-authenticated gateway bound to one tenant. Reads use the same allowlist as Chat; the only write capability is proposing a plan, which queues inside OpenAdminOS for the standard typed confirmation and can never self-apply. Off by default.
- Gateway settings now manage tenant binding, pairing tokens, connected clients, and listener state, while pending external proposals are visible from the status strip and labeled by client and required scopes in run review.
- Configuration compare in the Changes view: diff a tenant against itself between two dates (with an explicit warning when retention limits the window), or diff two tenants side by side. Cross-tenant matching uses unique display names, never guesses on duplicates, and excludes tenant-specific fields and, by default, assignments.
- The drift timeline now tracks Entra configuration surfaces: named locations, authentication methods, authorization, and cross-tenant access policies, directory roles, administrative units, app registrations, service principals, and domains.
- Chat now reads Entra and Defender data as first-class cached resources: named locations, authentication methods policy, authorization policy, cross-tenant access policy, directory roles, administrative units, app registrations and service principals (including credential expiry), domains, Defender alerts and incidents, and Secure Score history and controls. Tenant consent gains "Identity and access" and extended "Security and sign-ins" groups, and a tenant consented before this release gets a clear reconnect path instead of a raw Graph 403 when refreshing the new resources.
- Four animated concept mockups for the training.openadminos.com status page (`docs/mockups/16-training-conveyor-concepts.html`): a side-view factory conveyor of the model training pipeline, to be driven later by run-state posts from the GPU pod.
- Second concept round for the same page (`docs/mockups/17-training-railway-concepts.html`): the conveyor metaphor replaced by a railway line where the training run is a train that dwells at stations, with dwell timers, stage telemetry, a held-run siding, and a departure board. Four styles: metro diagram, comic steam railway, split-flap board, clay model railway. The split-flap style now uses real public-domain train art (recolored CC0 SVGs from FreeSVG, catalogued in `docs/mockups/assets/trains/`).
- Tagged releases now build, sign, and publish a Windows x64 NSIS installer, plus `latest.yml` so electron-updater can auto-update Windows installs. The installer is per-user, so installing and updating never require local administrator rights.
- Release publishing verifies the Windows Authenticode signature and signer common name before uploading, and fails with the actual certificate subject when it does not match the configured publisher.
- Chat can now reach almost any Microsoft Graph read endpoint rather than a small allowlist. Previously an endpoint was refused unless the bundled catalog documented a permission for it, which rejected around 14,000 read endpoints for missing metadata rather than for being out of bounds, leaving roughly 5% of Graph reachable. The consented access token is the real boundary: it cannot exceed what an admin approved, Graph enforces that, and Chat is read-only. Endpoints whose permissions fall outside what the app requests are still refused, by name, without a call being made.
- A new endpoint lookup lets Chat search Graph in plain words before reading anything, so an answer no longer depends on the model recalling an exact path from memory. This is what allows a small local model to answer a question nobody anticipated.
- How-many questions are answered from exact counts. Counts and breakdowns are computed in SQL across every cached row, and Graph is asked for the tenant-wide total where the endpoint supports it, so a figure is no longer inferred from the handful of sample rows a prompt can carry. Answers say plainly when detail rows cover only part of the tenant.
- Documentation grounding now reaches answers on every path: streaming and non-streaming, deterministic and investigative. Chat retrieves passages from a locally installed Microsoft documentation index and puts them in front of the tenant data, labelled as general product behaviour rather than tenant state, and asks the model to cite the source file so a claim can be checked. Grounding is independent of which model answers, so hosted providers benefit as much as local ones. When no index is installed, answers fall back to tenant data only.
- The documentation index installs itself. On launch the app fetches the current index in the background, and picks up later index releases the same way, so grounding is on for every admin without anyone finding a setting. It never blocks startup, never raises a dialog, retries at most once a day if the network refuses, and can be turned off for restricted or metered networks. The index is versioned, and Settings shows the installed version, its build date, and whether a newer one is on the way.
- Grounding downloads are gated on the local runtime actually being there. A machine without Ollama used to fetch the 264 MB index it could never use; now nothing downloads until Ollama is reachable, at which point the index and embedding model arrive together on the next launch. Settings explains the missing prerequisite instead of showing a healthy index with dead grounding. Hosted-provider setups keep working exactly as before, just without documentation grounding.
- The embedding model retrieval depends on installs itself too. The index is only half of grounding; matching a question against it needs the `nomic-embed-text` model in the local Ollama, which nothing previously installed, so the index could sit there healthy while every grounded answer failed. The app now pulls the model silently in the background under the same Settings switch as the index, retries a failed pull at most once a day, and skips quietly when Ollama is not running rather than counting that as an attempt. Settings says plainly when the model is missing and whether Ollama is reachable, so grounding status is never misleadingly green. Everything runs against loopback only.
- Settings credits the documentation the index is built from: Microsoft's published Intune, Entra, and Defender documentation, used under CC BY 4.0.
- The index can still be installed by hand from a folder, for machines with no outbound network access. Every download is verified against a published SHA-256 manifest and staged, so a truncated, corrupted, or substituted file is discarded rather than replacing a working index.
- Query embedding runs through the local Ollama the app already manages, using `nomic-embed-text`, instead of requiring a second embedding server. Non-loopback endpoints are refused, so a question never leaves the device.

### Changed

- Renamed remaining user-facing "Intune Chat" copy to "Chat" and broadened chat prompts across devices, users, apps, policies, sign-ins, and identity.
- Windows code signing runs through Azure Artifact Signing (formerly Trusted Signing): the certificate is short-lived and rotated by Microsoft, the key never leaves Microsoft's HSM, CI holds only a revocable service principal credential, and SmartScreen reputation is established faster than with the previous OV certificate.
- `appx` is no longer the default Windows build target. Microsoft Store packaging validation remains available as an opt-in manual workflow job and is still never published.
- Documented Windows installation, including how to verify the publisher and what to expect from SmartScreen while the organization-validated certificate accrues download reputation.
- Workspaces and Connectors are reachable from the sidebar again, in a subordinate "More" group below Settings. They were previously only findable through Settings, which hid two of the more distinctive surfaces. The primary navigation group is unchanged.
- Settings now states the update behaviour in full: updates download in the background before the restart prompt, and choosing Later applies them on the next quit. The previous wording mentioned only the prompt.
- The four copy-pasted per-run pod scripts are replaced by a single `model/train/pod-run.sh <run-id> [--tier 8b|20b]`, covering both model tiers, restartable at stage granularity, and with the pip ordering and tokenizer patch that earlier runs each rediscovered encoded once.
- Benchmark figures are generated from scored runs by `model/site-benchmarks/export-benchmark-data.mjs` and committed as a contract the page parses at build time, so a marketing claim cannot drift from a measurement.

### Removed

- The training status page, its run-state API, the pod-side stage reporting in the training pipeline, and the two Supabase tables that backed it. The published run log went with it; the 8B model card no longer claims that log is public.

### Fixed

- A single dropped connection or timed-out request no longer discards a whole tenant refresh. Transient network faults are retried with backoff, on the same budget as server errors, which matters most on a laptop that sleeps or roams between networks. Writes are deliberately excluded: a write that timed out may already have been applied, so repeating it could double-apply a change.
- Question keywords are matched on word boundaries instead of as substrings. "respond" no longer matched "esp" and planned a dozen unrelated Autopilot lookups, "happened" no longer matched "app" and answered a question about tenant changes with app inventory, and "cost" no longer matched "os". Common inflections still match, so "enrolled" finds enrollment and "noncompliance" finds compliance.
- Tenant data sources refresh several at a time instead of strictly one after another, removing most of the wait before an answer starts on questions that need more than one source.
- Stop now stops. Cancelling was previously noticed only after every planned refresh had already run to completion, so the interface reported a halt while minutes of work continued.
- Cached data expires at a rate that matches how fast each source actually changes, rather than one six-hour rule for everything. Sign-in and audit data goes stale in minutes; Autopilot profiles and enrollment configuration are no longer re-fetched needlessly.
- A greeting no longer triggers a tenant data refresh.
- A query that matches nothing no longer reads as an empty tenant. Answers were stating that a tenant had no managed devices while nine were cached and only the filter had missed. Every empty result now carries the unfiltered row count for that resource, the field names the rows actually have, and an instruction to retry rather than conclude absence. The one-line summary was the worst offender, reporting "0 of 0 cached rows" when only the filter had failed.
- Cached rows advertise which fields can be filtered on, on every read rather than only after a query has already failed, so a question can be answered without the model having to guess field names.
- Investigative mode survives the small formatting slips local models make. A tool call missing a closing brace is repaired rather than discarded, filters can be written as a plain field-to-value map, and a filter that matches nothing reports which fields the rows actually have so the next attempt can be corrected. Previously two slips ended the investigation and fell back to keyword-planned context.
- A final page that overflowed the cache row limit without advertising more results was reported as complete while rows were dropped.
- Testing the OpenAI Codex provider no longer opens a text editor window over the app. The CLI runs with a scrubbed environment that carried no editor setting, so anything it wanted to open fell through to the operating system default, which on Windows is Notepad.
- Sending the first message in a new conversation no longer flashes "Conversation not found" while the answer is being fetched. The route moved to the new conversation before the sidebar list had reloaded, so the app briefly judged its own conversation to be missing while the send was working normally.

### Security

- The Windows release gate fails closed when any Azure signing setting is missing on a tagged run, and the signing hook refuses to emit an unsigned build unless a manual packaging run opts in explicitly.
- Windows signing is pinned to SHA-256 only. electron-builder's default also performs a SHA-1 pass, which spends an extra signature per file and fails against a modern certificate.

## [0.4.3] - 2026-08-07

### Added

- Added a shared contextual tenant-activation dialog with grouped Graph permission review, cancellable browser sign-in, provider readiness, safe pending-action restoration, and explicit resume controls.

### Changed

- Fresh installs now open the real Chat-first app shell. Suggested questions fill an editable local draft, and tenant setup starts only when a tenant-backed action is attempted.
- Updated the README product screenshot to the current Chat-first desktop interface with sourced findings and a matching-agent recommendation.

### Removed

- Removed the blocking multi-step onboarding page; the legacy `/onboarding` route now redirects to Chat.

### Fixed

- Made Chat cancellation reliable when Stop is pressed before the host has finished registering the new stream.

### Security

## [0.4.2] - 2026-08-07

### Added

### Changed

### Removed

### Fixed

- Kept the apt repository passphrase optional for the existing unencrypted signing key while still requiring the private signing key for tagged Linux releases.

### Security

## [0.4.1] - 2026-08-07

### Added

### Changed

### Removed

### Fixed

- Delayed automatic version tagging until the exact main-branch commit passes CI, allowing post-merge generated documentation to reconcile before release packaging starts.
- Pinned Electron smoke launches to their first test route so renderer startup navigation cannot race the onboarding or support-flow assertion.

### Security

## [0.4.0] - 2026-08-07

### Added
- Added release compatibility gates for stable macOS updater and Linux package identities, aligned workspace versions, release notes, and preservation of legacy JSON and SQLite data during additive migration.
- Added a standalone interactive HTML review of the implemented v0.4 desktop navigation, Chat history drawer, primary routes, and persistent trust status.
- Added the implemented v0.4 quality pass: typed UX/trust/error copy, shared native and renderer shortcuts, accessible overlay and command-palette behavior, Chat send-state/retry/draft handling, searchable Settings deep links, contrast and motion invariants, and a 42-artifact responsive screenshot matrix including write confirmation.
- Added restorable conversation and Settings routes, including explicit recovery for deleted or unknown local conversation links.
- Added a Claude Code Fable-informed v0.4 quality gap-closure companion plan with measurable UX-writing, interaction-polish, and accessibility targets.
- Added and refined with Claude Code Fable an interactive v0.4 UX concept mockup centered on the composer, with a Chat-first front door, single contextual rail, progressive context controls, searchable Settings, and outcome-first agent cards.
- Added an implementation-ready v0.4 UX simplification round-two plan focused on a Chat-first surface, stable navigation, progressive disclosure, and a moderated usability gate.
- Added deterministic local related-agent hints in Chat, with conservative keyword/synonym matching against installed agents and a dismissible transcript card.

### Changed
- Tagged releases now build and publish only macOS Apple Silicon and Linux x64 packages; Windows AppX packaging validation is manual-only until its signing path is ready.
- Centered the Chat empty-state guidance and suggested questions directly above the composer in both the desktop UI and interactive v0.4 review.
- Refined the desktop color system: warm near-black sidebar token, an explicit on-accent foreground token replacing hardcoded ink literals, split placeholder and decorative faint text tokens, semantic foreground/background pairs with a more distinguishable danger red, and reduced copper allocation (neutral Chat user bubble with a copper edge, info-toned activity meters and pulses, neutral pins), with `_design.css` and the v0.4 review mockup aligned to the same warm palette.
- Hosted multi-tenant consent audit records now describe the one-response acknowledgement truthfully instead of recording an unavailable remembered-consent choice.
- Aligned the design-system specification with the warm stone and amber tokens already used by the desktop app and v0.4 concept.
- Stabilized the v0.4 rail with Chat, Agents, Changes, and Settings grouped directly below the active tenant, while route-specific context stays inside the active workspace.
- Collapsed the desktop sidebar into Chat, Agents, Changes, and Settings, with Agent Hub and Schedules moved under Agents tabs.
- Chat history now closes completely at constrained widths and opens as a readable full-text drawer instead of leaving a numbered mini-rail.
- Refreshed GitBook docs for the 0.3.0 surface: corrected the LLM provider lineup (Anthropic, LM Studio, Azure OpenAI, Apple Foundation now shipped), fixed stale v0.2.1 version pins, published a Features section for Intune Chat/Workspaces/Changes with new Intune Chat and drift pages, and aligned nav references with the collapsed sidebar.

### Removed
- Removed platform-specific screen-reader release gates and evidence requirements; general keyboard, focus, semantic, contrast, and reduced-motion accessibility remains in scope.
- Removed the redundant Home destination and its duplicate checklist/dashboard; `/` now redirects to Chat. Removed the permanent sidebar issue-report card because issue reporting remains available in Settings → About and contextual recovery.
- Removed inert `openadminos://` copy-link actions until the desktop app registers and handles that protocol.

### Fixed
- Removed a provider-fixture cleanup race that could make Linux CI fail after all assertions passed.
- Fixed the local Graph QA setup helper so its documented `eval` invocation exports the resolved reference-data path to child processes.
- Made the Electron Intune Chat smoke fixture inject deterministic provider readiness instead of depending on Ollama being installed on the CI host.
- Made CI and release-source documentation gates fetch full Git history so path-specific generated metadata stays deterministic on GitHub runners.
- Fixed Linux release packaging with an explicit executable and desktop identity, aligned the packaged Electron runtime with the audited lockfile, refreshed desktop and website dependencies to zero known audit findings, preflighted Electron before parallel host tests, and made smoke/capture runners resolve hoisted tooling reliably.
- Made tagged macOS and Linux releases fail closed before publication when signing or notarization secrets are missing, while preserving unsigned manual packaging validation.
- Completed the v0.4 functional hardening pass: full beta Graph pagination, non-idempotent retry safety, Autopilot projection compatibility, server-side Changes search, capped-cache drift correctness, schedule activation anchoring, tenant-data purge on disconnect, connector permission/confirmation fixes, updater error recovery, and a missing-route recovery state.
- Closed the independent Opus 5 review findings: Graph `$top` remains a page-size hint while all continuation pages are read, Changes search is debounced, disconnect/MSAL failures are visible and stop deletion, retry delays are bounded, schedule re-enables get a fresh anchor, Chat recovers from failed cancellation, and Electron test modules are excluded from release packages.
- Made remote agent installs and updates verify the signed official registry plus per-manifest SHA-256 digests, persist with rollback-safe atomic writes, and remove downloaded manifests on uninstall.
- Enforced OS secure storage for provider and connector credentials on Linux, owner-only local data file modes, and collision-safe atomic state writes.
- Added release-source gates for typechecking, tests, Graph/registry QA, generated documentation, builds, and Electron smoke flows, and aligned OpenAdminOS-owned package metadata to 0.4.0.
- Fixed a Chat cancellation race where a late stream-start event after Stop could violate the send-state transition model, and made Electron smoke/screenshot runners ignore an inherited `ELECTRON_RUN_AS_NODE` shell setting.
- Sanitized user-visible Chat, Settings, and write-confirmation error details, completed command-palette focus trapping and zoom controls, and made the remaining scheduled-section scroll respect reduced motion.
- Kept conversation-rail search and tenant refreshes from switching the URL-owned open transcript as a side effect.

### Security
- Added detached Ed25519 verification and monotonic replay protection for the official agent index, manifest digest pinning, stronger typed destructive-confirmation phrases, and fail-closed connector capability dispatch.

## [0.3.0] - 2026-07-05

### Added

- Added the tenant drift timeline with versioned configuration snapshots, field-level diffs, audit attribution, a Changes page, the read-only `query_drift` chat tool, and local retention controls.
- Marketing landing page rework: new hero ("AI agents for your Microsoft 365 tenant. Run locally, approved by you."), pre-rendered Remotion hero demo video with reduced-motion poster fallback, traction strip with live GitHub stars and real agent/install stats, three-step "How it works" section replacing four overlapping sections, top-5 real registry agents with install counts, and a trimmed FAQ; plus a new top-level `remotion/` video project.
- Added single-tenant Intune Chat investigative mode with bounded read-only tool calls, streamed tool progress, persisted "What ran" traces, deterministic fallback, and a Settings mode control.
- Added a Vitest and Testing Library renderer test baseline for write confirmation, hosted-provider consent, and provider settings.
- Added Anthropic via the local Claude Code CLI and LM Studio via its local OpenAI-compatible server as runnable LLM providers.
- Added Azure OpenAI provider configuration in Settings with endpoint, deployment, API version, write-only encrypted key storage, and renderer coverage for key replacement.
- Added `docs/agent-sdk.md`, a practical author guide for manifest fields, step kinds, write confirmation, local QA, and community submission.
- Added a marketing examples gallery with copyable Build your own Agent prompts for read, write, and connector-backed agents.
- Added configurable run-history retention in Settings with 500-run/180-day defaults, never-prune support, startup/scheduler/manual pruning, workspace/live/confirmation exclusions, last-prune reporting, IPC coverage, and focused host/renderer tests.
- Added explicit local JSON/CSV audit log export with retained run history, write-confirmation events, connector delivery audit entries, recorded hosted-provider consent events, retention metadata, and a SHA-256 hash chain.
- Added `docs/mockups/09-registry.html` and `docs/mockups/10-empty-states.html` design references and swept implemented screens against the empty-state patterns.
- Added reusable output pane components shared by chat answer artifacts, run results, and the investigation tool trace.
- Added write-plan and run-confirmation invariant tests covering typed-phrase enforcement, plan/apply mismatch rejection, and tenant pinning.
- Added a dev-only `npm run screenshots` harness that captures Agent Hub detail PNGs for every registry entry plus app-shell hero shots under `docs/screenshots/`.

### Changed

- Extracted Electron state module-level helpers into focused desktop helper modules without changing runtime behavior.
- Extracted the Electron Intune Chat domain from `state.ts` into a dedicated service without changing the public store API.
- Extracted the Electron post-run connector delivery domain from `state.ts` into a dedicated service without changing the public store API.
- Extracted the Electron run lifecycle domain from `state.ts` into a dedicated service without changing the public store API.
- Updated README and operating docs to reflect the v0.2.5 shipped surface and the `web/` marketing site path.

### Removed

- Removed the stale desktop renderer `types.ts` in favor of a narrow display-agent type.

### Fixed

- Tightened renderer accessibility basics across v0.3 Intune Chat, Settings, Run Result, output panes, and clear existing control-label/card interaction offenders.
- Fixed write-intent detection to match imperative verbs as whole words so read questions about assignment or enablement state ("apps assigned but not installed") are answered instead of refused.

### Security

## [0.2.5] - 2026-07-04

### Added

- Added v0.2.5 multi-tenant Intune Chat for explicit read-only tenant scope review, local tenant groups, saved queries, readiness preflight, hosted-provider batch confirmation, deterministic Windows compliance aggregation, result filters, local exports, and split-to-workspaces evidence import.
- Added single-tenant Workspaces as a top-level `/workspaces` surface with local SQLite-backed workspace CRUD, pinned evidence, notes, linked chats, linked runs, local instructions storage, Markdown dossier export, and deletion boundaries that leave chats, runs, tenants, and Graph cache intact.
- Added multi-tenant chat and Workspaces contracts, validated Electron IPC/preload APIs, mockups `11-multi-tenant-chat.html` and `12-workspaces.html`, GitBook documentation, and focused host tests for partial tenant failures and workspace deletion/split-result boundaries.
- Added streamed multi-tenant chat progress IPC, tenant-pinned cross-tenant agent batch records, chat-answer pinning to Workspaces, explicit workspace context attachment in Intune Chat, and hosted-provider confirmation for attached workspace context.

### Changed

- Bumped app, workspace package, and UI-displayed version metadata to 0.2.5 for the v0.2.5 roadmap.

### Removed

### Fixed

- Added visible keyboard focus states to the v0.2.5 Workspaces and Intune Chat custom controls and tightened the new mockups' narrow-width layout during the UI/UX verification pass.

### Security

## [0.2.4] - 2026-06-13

### Added

- Added outbound-only Outlook, Slack, Discord, and Signal connectors with connector setup UI, encrypted write-only Slack/Discord secrets, per-agent delivery toggles, queued post-run notification delivery, and focused connector/runtime tests.
- Added GitBook connector documentation covering setup flow, delivery rules, and setup requirements for Teams, Outlook, WhatsApp Web, Slack, Discord, and Signal.

### Changed

### Removed

### Fixed

- Fixed packaged Linux startup on VM/no-3D systems by disabling Chromium GPU/VAAPI acceleration and adding a main-window reveal fallback when `ready-to-show` never fires.
- Fixed release prep so v0.2.4 release PRs bump the new Outlook, Slack, Discord, and Signal connector package versions.

### Security

- Added desktop-side and server-side secret redaction for support issue text before upload and public GitHub issue creation.

## [0.2.3] - 2026-06-10

### Added

- Added Plausible Analytics to the marketing website, with privacy and spec copy clarifying that analytics is limited to public website pages.
- Added the first macOS menu bar companion implementation: Electron Tray lifecycle, `#/companion` popover route, shared companion snapshot IPC, read-only Intune Chat prompting through the existing stream path, upcoming schedules, recent activity, and due read-schedule quick actions.
- Added macOS menu bar companion launch controls in Settings and the tray context menu, backed by shared companion launch IPC, release diagnostics, and Electron's Login Item API.
- Added a generated macOS `OpenAdminOS Menu Bar Helper.app` login item bundle to the desktop build, copied into `Contents/Library/LoginItems` and verified in the release workflow.
- Added a root `vision.md` product vision for a macOS-only OpenAdminOS menu bar companion with shared Intune Chat, schedule, cache, and runtime architecture.
- Added the Intune Device Posture Auditor as the first built-in MXC-backed script agent, with a strict `execution.kind: script` manifest contract, brokered Graph/LLM access, and generated Agent Hub docs.
- Added a host-mediated MXC sandbox broker that validates Graph, LLM, connector, write-plan, and log requests over brokered stdio/file IPC without passing tenant tokens or secrets into sandboxed code.
- Added an experimental MXC sandbox runner/probe behind `OPENADMINOS_EXPERIMENTAL_MXC=1`, with sandbox diagnostics in Settings -> About and shared broker protocol types for future host-mediated agent execution.
- Added a Settings -> General toggle for experimental sandboxed code, persisted off by default and limited to built-in MXC-backed preview agents.

### Changed

- Strengthened marketing homepage Google site-name signals with explicit OpenAdminOS hero copy, canonical homepage schema URLs, and no evergreen homepage `dateModified`.
- Auto-tag release automation now detects the `release: vX.Y.Z` marker from the full merge commit message, so normal release PR merges can cut tags as well as squash merges.
- Simplified the macOS menu bar companion into an Ask-first popover with compact cache/schedule actions, activity shown only when useful, a smaller idle window, the OpenAdminOS app icon as the status item, and route-level renderer code splitting to remove the large initial chunk warning.
- Stopped reporting passive run, cache, provider, and scheduler issues inside the macOS menu bar companion popover; detailed remediation stays in the full desktop app.
- MXC sandbox diagnostics now include SDK-reported backend methods, Windows isolation tier, and probe warnings when available, with remediation copy aligned to the current `wxc-host-prep` subcommands.

### Removed

### Fixed

- Fixed the v0.2.3 GitHub Release notes to use the full sectioned changelog instead of GitHub's generated PR summary.
- Fixed macOS menu bar companion startup when a hidden background scheduler instance already owns the single-instance lock before the user opens the app.
- Packaged macOS builds now include the MXC SDK executor and point the sandbox runner at it so the Intune Device Posture Auditor can start without requiring a separately installed `mxc-exec-mac`.
- Release publishing now explicitly overwrites existing release assets so v0.2.3 backfills can replace the signed installers and updater metadata.
- Aligned v0.2.3 version metadata across the WhatsApp Web connector, desktop/runtime dependencies, marketing package metadata, renderer fallback state, and release-prep automation.
- Linux tenant sign-in now refuses unprotected secure-storage fallbacks and shows Debian/KWallet keyring recovery copy instead of the raw Electron safeStorage failure.
- Apt repository generation now indexes Electron Builder `.deb` filenames after validating package architecture from control metadata.
- MXC sandbox runs now set `config.process.cwd`, require that cwd to be covered by the filesystem policy, and only pass the SDK `experimental` spawn flag for MXC backends that require it.
- MXC script agents now broker over per-run file IPC, with the Intune Device Posture Auditor verified on macOS Seatbelt using both Node and Electron-as-Node.

### Security

- Documented that future sandboxed code must use the OpenAdminOS host broker for Graph, LLM, connector, and write-plan operations; MXC is optional public-preview isolation and not the sole trust boundary.
- Documented Microsoft's current MXC preview warning that SDK-generated policies may still be overly permissive, so OpenAdminOS keeps broker validation and tenant safeguards as independent boundaries.

## [0.2.2] - 2026-06-05

### Added

- Added a local retry queue for post-run Teams and WhatsApp Web delivery, with connector audit metadata and focused tests for delivery success, skipped rules, retries, and disconnect cleanup.
- Added a WhatsApp Web connector with QR linking, automatic QR refresh, phone-side setup guidance, default/test target selection for My WhatsApp, groups, and manual recipients, Baileys reconnect handling, redacted recipient logging, and per-agent outbound run notifications.
- v0.2.2 planning now scopes Intune Chat as a first-class tenant interaction surface, with Graph cache, agent-as-skill routing, and optional approved local self-training.
- Intune Chat now has a SQLite-backed read-only tenant chat surface with Graph cache refresh, compact answer packs, agent-as-skill suggestions, and optional approved local self-training overlays.
- Intune Chat Graph cache refresh now supports per-tenant scheduled refresh intervals, local next-run/failure state, OS scheduler integration, and compact Microsoft Graph audit-log selects validated through the Microsoft Graph MCP.
- Intune Chat host tests now cover Graph cache refresh, answer-pack generation, local persistence, agent suggestions, and pending self-training suggestions.
- Added `npm run smoke:intune-chat`, an Electron smoke test that exercises the tenant-connected chat UI through the real preload/IPC path with a local tenant fixture and a 10-prompt chat pass.
- Added a researched 150-question Intune Chat bank covering common admin investigations, with tests that require every question to map to known local Graph cache resources.
- Intune Chat planner tests now validate cache endpoints, delegated permissions, and selected fields against the bundled Graph PM indexes.
- Added a v0.2.2 app review covering Intune Chat UX, Graph cache reliability, Electron security hardening, LLM provider trust, and live Graph spot-check results.
- Added Apple Foundation as a macOS-only local LLM provider backed by Apple's on-device Foundation Models framework, with helper packaging, context-window budgeting, token usage, and compact Intune Chat answer packs.
- Added a sidebar Report issue flow that creates a public GitHub issue only after explicit confirmation, sends sanitized diagnostics through the server-side support endpoint without exposing a GitHub token to the desktop app, still supports local diagnostics export, and ships with a focused Electron smoke test.

### Changed

- Marketing navbar now keeps only Blog, Documentation, GitHub, and the Download button as primary links.
- Published five Markdown-backed Microsoft 365 admin blog posts and refreshed the blog index/article reading experience.
- Blog content path resolution now works from both the website root and repository root, and the Vercel build mirror exposes traced Markdown files and missing website packages for deployment finalization.
- Blog articles now have post-specific social preview images wired into Open Graph, Twitter metadata, schema, article headers, and blog cards.
- Blog posts now use shorter SEO titles where needed, visible editorial bylines, and added mini-case sections for stronger SEO/GEO depth.
- Marketing navbar now links to a new server-rendered blog with Microsoft 365 admin SEO/GEO articles while keeping the Intune use-case page indexable.
- Marketing landing page macOS helper text now links to the macOS package options on the downloads page.
- Marketing and GitBook macOS PKG copy now names Intune alongside Jamf and Munki for managed rollout.
- GitBook docs now cover v0.2.1 builder, community sharing, registry trust, and the exact macOS/Linux download posture.
- GitBook installation docs now include the `repo.openadminos.com` apt repository commands for Ubuntu and other Debian-family installs.
- Release CI now publishes the apt repository under the `repo.openadminos.com` custom GitHub Pages domain.
- Release tags now publish the Linux `.deb` into a signed GitHub Pages-backed apt repository, generated automatically from the release artifact.
- Redesigned the Connectors page around an operational summary, clearer live connector panels, and a quieter connector backlog.
- Simplified the Connectors page connected-state flow by moving permissions, capability, routing-rule, trust-boundary, and backlog details into compact disclosures while keeping setup and notification targets visible.
- Connector delivery now appears as post-run activity steps for Teams and WhatsApp Web, including sent, failed, and rule-skipped outcomes.
- Updated the spec, roadmap, and operating instructions to mark OpenAdminOS as public preview.
- Marketing downloads page now uses compact platform rows with separate macOS DMG and PKG links while the landing CTA remains the DMG.
- Release tags now publish a macOS `.pkg` alongside the DMG/ZIP outputs, with marketing and docs exposing it as the managed deployment package.
- A one-off `v0.2.1` macOS PKG backfill workflow now builds the missing signed/notarized installer package and refreshes release checksums.
- The temporary `v0.2.1` macOS PKG backfill workflow was removed after the successful release update.
- Release docs now include the CLI CSR path for generating the Developer ID Installer certificate used by macOS PKG signing.
- Release tags now publish Linux x64 AppImage, `.deb`, and `.rpm` artifacts with SHA-256 checksums while keeping Windows build-only.
- The v0.2.1 release was backfilled with Linux x64 AppImage, `.deb`, and `.rpm` artifacts built from the v0.2.1 tag.
- Marketing download surfaces now expose Linux AppImage, `.deb`, and `.rpm` package links with SHA-256 verification while leaving Windows pending signing.
- Marketing download page now renders Linux package SHA-256 hashes inline while retaining the full `SHA256SUMS.txt` link.
- Marketing hero download buttons now use equal-width platform controls with aligned notes for macOS, Linux, and Windows.
- Marketing landing page now aligns software schema, Windows availability copy, mobile comparison tables, and skip-link accessibility with the current release state.
- Marketing headers now use a compact mobile stack menu aligned with the logo row instead of a separate row of top buttons.
- Marketing privacy, terms, footer, schema, sitemap, and `llms.txt` now use `support@openadminos.com` and link a new `/legal-notice` provider-identification page for OpenAdminOS and managing director Ugur Koc, with `/impressum` kept as an alias.
- Marketing FAQ items are now accessible native accordions, with the primary product definition expanded by default for SEO/GEO visibility.
- Marketing landing page now folds the OpenAdminOS definition into the visible FAQ instead of a separate definition card.
- Marketing search appearance now uses a crawlable 48px PNG favicon, 180px Apple touch icon, clearer secondary page titles, `WebSite.alternateName` schema, and explicit AI-search crawler access in robots.txt.
- Marketing Vercel builds now mirror the Next build output and link root dependencies during Vercel builds so Git Integration finalization can deploy root-directory `web/` projects.
- Marketing landing page now includes answer-first product copy, operating-mode comparison, Microsoft Graph permission context, and visible common questions for SEO/GEO coverage.
- Marketing site SEO now uses canonical `www` URLs, route-level metadata, structured data, stable sitemap dates, `llms.txt`, and compressed social preview images.
- SEO audit artifacts now use an ignored `.seo-cache/` workspace cache.
- macOS release packaging now builds the Apple Foundation helper on macOS 26, signs it inside the Electron app bundle, and verifies it is present before uploading DMG artifacts.
- Marketing hero and README copy now frame OpenAdminOS around local-first AI agents for Microsoft 365 admins, including local model cost and approval-gate benefits.
- Marketing landing page sections now lead with admin outcomes, local model cost control, open agent runtime, and review-gated tenant changes.
- Marketing navbar now links to the public documentation site.
- Marketing header now shows Docs and GitHub actions on mobile.
- Intune Chat now uses a minimal two-pane layout with chat history on the left and the conversation/composer in the center; cache and self-training controls moved to Settings.
- Intune Chat now streams assistant output over Electron IPC and persists only the final completed or failed assistant message.
- Intune Chat streaming now keeps preload listeners alive until terminal stream events so fast local-model responses do not strand assistant drafts.
- Intune Chat answer packs now include bounded row-compaction metadata (`selectedRows`, `includedSampleRows`, and `omittedCachedRows`) so large tenants stay within local-model context limits.
- Intune Chat Graph planning now covers apps, detected apps, MAM/app configuration, Autopilot/enrollment, remediations/scripts, Windows updates, endpoint security, assignment filters, scope tags, encryption, troubleshooting, audit, and Conditional Access resources.
- Intune Chat now sends on Enter, keeps Shift+Enter for newlines, removes the duplicate composer focus border, offers collapsible chat history and copy prompt/response actions, and shows cache/model work as a progress checklist inside the active assistant response slot.
- Intune Chat agent suggestions now use inline Details disclosures instead of generic "Ask first" follow-up prompts, and write-agent actions are labeled Review.
- Intune Chat agent suggestions now suppress write agents for read-only investigation prompts, keeping actions like guest cleanup out of stale device sync questions unless the admin asks for a write.
- Intune Chat agent suggestions now show matched prompt terms, routing evidence, and planned Graph sources, and write-agent routing rejects category-mismatched write suggestions.
- Intune Chat answer packs now include a generation timestamp so time-bounded admin questions do not require the model to infer the current date.
- Intune Chat Graph cache refresh now follows Graph pagination with page/cap metadata, and stale managed-device sync questions are filtered deterministically from SQLite before model generation.
- Intune Chat now caches Autopilot events as a fallback source for enrollment/ESP questions when Windows Autopilot device identity reads fail service-side.
- Intune Chat completed answers now expose source details with Graph path, selected fields, query parameters, row/page counts, cap state, freshness, cache/live status, and stored source errors.
- Intune Chat now requires explicit first-send confirmation before a hosted provider receives tenant context, with a per-tenant/provider remember option stored on the device.
- Intune Chat hosted-provider confirmation is now enforced by Electron main before chat persistence, Graph refresh, or hosted LLM prompt construction, and chat/cache IPC payloads now receive runtime validation.
- Intune Chat new-conversation sends now show the prompt and progress checklist immediately, keep streaming reloads from wiping the progress bubble, and show the active draft in the chat history rail.
- Intune Chat conversations can now be searched, pinned, renamed, and deleted locally through validated Electron IPC and product modals, with pinned conversations grouped in a collapsible sidebar section and right-click delete available on conversation rows.
- Settings -> Intune Chat now shows local SQLite size, chat/cache/self-training counts, and explicit local-deletion modals for clearing all chat history or the active tenant's Graph cache.
- Intune Chat now keeps a transient in-flight draft visible during new-conversation sends, exposes prompt edit/resend from user messages, and can export local Markdown transcripts with source metadata.
- Intune Chat now exposes Stop during streaming responses, aborts cancellable provider work through the host stream controller, and persists a cancelled assistant entry without saving generated tail output.
- Intune Chat assistant messages now expose Regenerate, which resubmits the preceding prompt through the normal chat pipeline with consent, cache refresh, progress, and Stop behavior intact.
- Intune Chat no longer shows a global Refresh button in the chat header; prompt-scoped refresh runs during send, while manual and scheduled cache controls stay in Settings.
- Desktop copy actions now use a shared clipboard helper backed by the bounded Electron main clipboard bridge, and local destructive actions such as tenant disconnect and agent uninstall use product modals instead of native browser confirmation dialogs.
- The Intune Chat smoke now verifies first-run onboarding's connected-tenant path, workspace choice screen, Chat entry action, Stop, Regenerate, and the 10-prompt chat pass.
- First-run onboarding now ends with a workspace choice: open Intune Chat as the recommended first action, browse Agent Hub for repeatable workflows, or optionally install a starter agent.
- Desktop renderer security now runs with Electron sandboxing, a sandbox-compatible preload bridge, no remote font loads, system font stacks, and a restrictive Content Security Policy.
- Renderer-only browser tabs now show a designed desktop-bridge-unavailable state instead of logging noisy no-tenant onboarding redirects.
- LLM provider trust now sanitizes Codex CLI subprocess environments and treats non-loopback Ollama endpoints as external instead of local-only.
- Registry source changes now validate and normalize source URLs, require confirmation for custom registries, bind cached indexes to their source URL, and expose a Settings Privacy modal for reviewing or changing the active source.
- Privileged Electron IPC handlers now validate trusted sender frames and narrow connector, agent, run, tenant, draft, community submission, external URL, and save-file payloads before reaching host state.
- Installed write-agent cards now route to the existing Agent Detail run preflight instead of an undefined confirmation route.
- Tenant connection now requests the Graph PM-audited read scopes needed by the full Intune Chat cache surface, and the chat planner now uses the documented scopes for scripts, troubleshooting events, group reads, and encryption-state resources.

### Fixed

- Fixed connector notification settings so Teams and WhatsApp Web delivery rules/default targets autosave and runs use newly enabled delivery without a separate save button.
- Fixed WhatsApp Web disconnect cleanup so stale default targets, per-agent custom targets, and queued WhatsApp deliveries are cleared when the linked session is removed.
- Fixed WhatsApp Web session restore so saved linked-device auth reconnects automatically after reopening the app instead of waiting for a manual send/test action.
- Fixed WhatsApp target mode switching so internal group JIDs are not carried into manual Number/JID fields.
- Fixed provider selection/trust messaging so selecting a model under an inactive provider activates it, overview surfaces show the active provider's selected default model, and run surfaces show the run-pinned provider/model context.

### Security

- WhatsApp Web QR setup now keeps the raw pairing token out of renderer-facing connector status.

## [0.2.1] - 2026-05-29

### Added

- GitBook documentation source under `docs/gitbook`, deterministic generated agent/reference docs, and a GitHub Action that opens docs update PRs after relevant commits to `main`.
- v0.2.1 candidate backlog covering Build your own Agent reliability, community sharing through GitHub PRs, and registry trust hardening.
- Build your own Agent now has guided prompt context fields, an LLM repair pass for invalid YAML, editable manifest validation, and a capability review before Save & install.
- Build your own Agent drafting now knows about schema v2 patterns, avoids reserved slugs, defaults new user-authored agents to `0.1.0`, validates connector declarations, and suggests alternate slugs on collision.
- Build your own Agent now supports local preflight before save, in-place editing for user-authored agents, upstream-ready local folder export, version editing, and builder-focused tests.
- User-authored agents can now start a guided Share with community flow with metadata collection, local QA gate, generated submission package, builder success entry point, submitted-review state, and public GitHub issue creation through the rate-limited web API.
- Registry updates now record installed-agent provenance and require an explicit trust review before applying updates that add Graph scopes, change write actions, add connector egress, or raise `minAppVersion`.
- Registry QA now checks duplicate slugs, semver, README presence, index coverage, and content safety for secrets, tenant identifiers, personal data, and unsupported guarantee language.
- Public agents now declare `minAppVersion`, and Agent Hub/Agent Detail show "Update OpenAdminOS" instead of allowing install, run, or update flows for agents that require a newer app.
- CODEOWNERS now requests maintainer review for public agents, registry QA/schema/generation, SDK/runtime trust boundaries, desktop registry/update code, workflows, and community submission intake.

### Changed

- Public GitBook docs now hide generator implementation details, show admin-readable confirmation phrases, and correctly document nested LLM steps in agent pages.
- v0.2.1 community sharing scope is public-only: private registry forks and internal/private share flows are deferred.

### Removed

### Fixed

- Graph QA no longer emits warnings for bundled valid Graph endpoints, select-property checks, curated sample backing, or AJV `date-time` / `uri` schema formats.
- Build your own Agent flow now has clearer guided options, a working version editor, an edit-cancel path that closes cleanly, a less duplicated review surface, honest preflight warning copy, Settings recovery for unavailable providers, and Open agent as the primary post-save action.
- Build your own Agent now rejects path-like or otherwise invalid local agent slugs before writing to the user-agents directory, and write-agent community submission copy now describes typed-confirmation write actions.
- Corrupt or undecryptable MSAL token cache files are now cleared so scheduled runs ask the admin to reconnect the tenant instead of showing Electron's raw safeStorage ciphertext error.
- macOS background scheduler launches now use accessory activation before startup so OpenAdminOS does not briefly flash in the Dock for scheduled runs.

### Security

- Registry updates now perform trust-boundary review before writing the manifest override, so an unconfirmed update cannot shadow the installed agent on disk.
- Community submission intake now parses and validates submitted manifests server-side, rebuilds the GitHub issue body on the server, updates duplicate open submissions with the latest manifest digest, and no longer trusts the desktop-provided QA body as authority.

## [0.2.0] - 2026-05-28

### Added

- Desktop sidebar now has an Agents → Schedules submenu with a schedules overview page for active per-agent schedules, run-now actions, disable controls, and command-palette navigation.
- OS scheduler registration for macOS/Windows: after tenant sign-in, OpenAdminOS can install a per-user LaunchAgent or Task Scheduler task so due agent schedules run through the signed app while the UI is closed.
- OpenAI Codex LLM provider backed by the locally installed `codex` CLI. The adapter probes CLI install/auth state, populates the model picker from Codex's local model cache, and runs agent LLM steps through `codex exec --ephemeral --skip-git-repo-check -s read-only` without storing OpenAI API keys.
- LLM provider smoke tests in Settings. Connected Ollama/OpenAI Codex rows now have a Test action that runs a tiny completion and reports model + response time.
- Run detail now shows a compact execution context strip with tenant, provider, model, and queued/finished time so livestream viewers can see exactly what was used.
- Schedules page now has Run due and Run all actions for demoing scheduled agents without waiting for the next interval.
- Agent reports now stream into the run page while LLM steps generate. Ollama uses native chat streaming; OpenAI Codex uses `codex exec --json` message events with a final-message fallback.
- Ollama LLM runs now wait up to 3 minutes by default, with a specific timeout remediation for slower local models.

### Changed

- Privacy, terms, README, and marketing copy now disclose production registry install counts where needed, remove stale email-capture references, and keep the no-tenant-telemetry guarantee precise.
- Settings → Privacy now has a Registry install counts toggle; when enabled, public agent installs report only slug, app version, platform, and a yearly per-agent hash.
- Marketing landing page now uses a fuller product narrative with trust/provider proof, registry preview, write-confirmation showcase, open-source proof, and a final download CTA.
- Marketing release badge and macOS download CTA now resolve from the latest GitHub release instead of requiring a manual version bump.
- Marketing footer now keeps the OpenAdminOS wordmark as plain text and links to the company LinkedIn page with an icon.
- Marketing and legal pages now pass mobile-width overflow checks, and reduced-motion users see the diff confirmation content without animation.
- Marketing and legal page headers now show the OpenAdminOS app icon next to the wordmark.
- Marketing footer and terms now include Microsoft trademark and non-affiliation language.
- README now matches the current desktop app behavior: tenant connection is mandatory before running agents, Agent Hub uses the GitHub-hosted registry with local cache/fallback, and the shipped-version table reflects v0.2.0.
- Conditional Access explainer now reviews report-only/disabled policies, broad exclusions, grant/session controls, client app types, risk conditions, stale policies, and Zero Trust coverage as manifest v1.1.0.
- Dormant app registrations agent now reads credential, permission, redirect URI, app role, publisher-domain, and age signals, reports a stricter review-first cleanup posture, and ships as manifest v1.1.0.
- Onboarding and provider settings now describe Ollama and OpenAI Codex as available providers, with hosted-provider trust messaging for Codex.
- Onboarding provider copy now uses the OpenAdminOS name, removes stale "Coming in 0.2" badges, and shows detected model counts/defaults for connected providers.
- Settings model counts now say "available" for hosted providers and "installed" for local providers.
- Run result layout now leads with the agent report, moves tenant/provider/model into a compact run-context side rail, and keeps telemetry below the report instead of letting metadata dominate the first viewport.
- Run result report markdown now renders numbered report sections as compact headings with calmer body typography, so generated agent output reads like a report instead of oversized raw markdown.
- Run result pages no longer show the raw structured result panel by default, keeping the page focused on the agent report, pipeline, logs, and telemetry.
- Agent detail pages now keep the Schedule card in the visible right sidebar instead of burying it below the manifest preview.
- Schedule cards now support custom numeric intervals in minutes or hours in addition to the preset chips.
- Scheduled runs are now stamped as scheduler-triggered, always produce a completion/failure OS notification, and automatically unregister the per-user OS scheduler when the last enabled schedule is removed.
- Schedules page countdowns now update live by second under one minute, switch to a spinner while a scheduled run is queued/running, and briefly show a green completion check after the run finishes.
- macOS run notifications now keep native notification references alive and log native `show`/`failed` events so unsigned dev-build notification failures are visible.
- Schedules now include a health panel, recent schedule activity timeline, per-agent notification preferences, changed/no-change finding badges, and failed scheduled-run records when background preflight fails.
- Activity now has manual, scheduled, failed, and needs-confirmation filters so scheduled automation is easy to audit.
- Agent detail pages now expose Schedule as a header action, and run result pages add a compact Main finding / Risk / Next action brief above the run telemetry.
- OpenAI Codex provider settings now show Codex auth, default model, available model count, and smoke-test feedback in one place.
- Desktop runtime now uses Electron 42.3.0 for the v0.2 signed build.
- Scheduler health now shows short actionable Graph failure text, clears stale errors after a later successful scheduled run, and no longer displays the macOS signed-build notification caveat.
- Agent Hub now uses a simplified store-style browse layout with one catalog, no Agents/Dashboards split, dynamic category filters, scope-aware search, install/open actions, and no oversized featured or registry-metric cards.
- Agent Hub details now hide raw manifests behind an explicit review action, onboarding uses catalog-style first-agent cards, agent runs open a tenant/provider/model preflight review before queueing, and Schedules hides internal health diagnostics unless attention is needed.
- Agent runs now block preflight without an active tenant, warn on hosted providers and likely incremental consent, Agent Hub installs require explicit permission confirmation, Schedules exposes latest outcome plus notification preferences, Settings includes a 0.2 readiness panel, and workspace/app versions now read 0.2.0.
- Run provider menus and Settings now label unfinished provider/options as "Coming soon" instead of tying them to the v0.2 release.
- Agent detail pages now include per-agent Microsoft Teams delivery rules for terminal run reports, with default/custom channel targets and manual/scheduled success/failure filters.
- Find inactive devices now reviews sync age alongside compliance, OS, ownership, enrollment, and oldest-device evidence, and ships as manifest v1.1.0 with review-first cleanup guidance.
- Offboarding agent now enriches retire plans with compliance, OS, ownership, enrollment, trust, account, and inactivity-day evidence, excludes personal devices by default, and ships as manifest v1.1.0.
- OS update posture now reviews OS version distribution alongside compliance, ownership, enrollment, and stale inventory evidence, and ships as manifest v1.1.0 with conservative lifecycle wording.
- Risky sign-in triage is now honest about reading Entra risky users, requires Entra ID P2, adds risk-level/state/detail/processing breakdowns, and ships as manifest v1.1.0.
- Secure Score prioritizer, sign-in failure explainer, stale guest cleanup, tenant change audit, tenant health report, user license overview, and compliance overview now ship as manifest v1.1.0 with richer deterministic evidence and more conservative report prompts.
- Tenant health report no longer hard-requires Teams posting; scheduled/report delivery is handled by installed-agent delivery settings.

### Removed

- Windows AppX packages are no longer uploaded as workflow artifacts or attached to GitHub Releases while the Windows signing path is pending; CI still builds the AppX for packaging validation.

### Fixed

- Write agents now complete as no-op runs when their filters produce zero actions instead of failing before confirmation.

### Security

## [0.1.9] - 2026-05-22

### Added

- **Per-agent over-the-air updates.** Each installed agent now compares its persisted version against the registry version on every `getAppState()` and surfaces an `updateAvailable` chip on the agent card plus a full "Update available" callout on the agent detail page. Clicking **Update** fetches the new `manifest.yaml` from the registry's raw GitHub URL, validates it against the agent-template schema, persists it to `<userData>/agent-updates/<slug>/manifest.yaml`, and refreshes the installed entry's registry-derived fields. User settings, schedule, and `installedAt` are preserved across the update; settings keys that no longer exist in the new manifest are dropped silently. Failures (network, schema, slug mismatch) throw with an actionable message and leave the installed manifest untouched. New IPC `openadminos:update-agent`, new bridge method `api.updateAgent(slug)`, new SDK type `AgentUpdateInfo`, new runtime exports `compareSemver` / `setAgentUpdatesDir` / `getAgentUpdatesDir`. Detection rides the existing registry refresh: no background polling, no auto-update.
- **Offboarding agent** (`agents/offboarding-agent`): open-source replacement for Microsoft's retired Intune Device Offboarding Agent. Reads `/deviceManagement/managedDevices` (Intune) and `/devices` (Entra), correlates by `azureADDeviceId` ↔ `deviceId`, and flags candidates that are stale by both signals (configurable: `both` | `intune-only` | `entra-only`). Excludes devices already in flight (`retirePending`, `retireIssued`, `wipePending`, `deletePending`). New free-text `instructions` setting feeds admin-supplied guidance into the LLM rationale step. Confirmation phrase: `OFFBOARD N DEVICES`. Unlike the Microsoft agent, this one actually executes the Intune retire: it is not a suggestion list. Requires the new scope `Device.Read.All` alongside the existing managed-device read + privileged-operations scopes.
- `correlate-stale-devices` transform kind in the agent-template runtime: joins two device arrays by `azureADDeviceId`/`deviceId`, applies a per-strategy staleness filter, and skips in-flight management states. Documented and validated alongside the existing `filter-by-age` / `group-by-age` family.

### Changed

- `TODO(uli)` markers and CLAUDE.md guidance now use `TODO(ugur)` to match the maintainer's actual name.

### Removed

- **Breaking: `retire-inactive-devices` agent removed.** Replaced wholesale by `offboarding-agent`. On first launch of 0.1.9 the persisted entry for the old slug is filtered out of `installedAgents[]`: no migration of settings, no card-rename. Users reinstall `offboarding-agent` fresh from the registry, which now ships in the app bundle. Historical CHANGELOG entries that mention the old slug are left intact for traceability.

### Fixed

### Security

## [0.1.8] - 2026-05-21

Patch release cleaning up two cosmetic regressions from the v0.1.7 rebrand. **First release built and published as a public repo**: the auto-update target now works for v0.1.7 installs on macOS.

### Fixed

- **DMG install background no longer shows "Open Agents".** The top-strip section label (`OPEN AGENTS` -> `OPENADMINOS`) and the install headline (`Drag Open Agents to Applications` -> `Drag OpenAdminOS to Applications`) were still rasterized with the old wording inside `background.tiff`. The bulk text rename in v0.1.7 only touched source code; pre-rendered images had to be regenerated separately. Source SVG in `apps/desktop/build/dmg-background.svg`, regen steps in `apps/desktop/build/README.md`.
- **Version pill in the desktop UI is now correct.** Sidebar, status strip, Settings -> About, and the onboarding step indicator all showed `v0.1.5` because the strings were hardcoded in four places. They now read from `apps/desktop/package.json` at build time via a `__APP_VERSION__` constant injected by `vite.config.ts`. `prepare-release.mjs` is the only place the version is ever touched, end to end.

### Removed

- `web/.env.example`: orphan from the earlier email capture flow (deleted in v0.1.7). The marketing site has no build-time required env vars anymore; every remaining env var is optional and only consumed at request time by the stats routes.

### Auto-update

If you have v0.1.7 installed on macOS, your app will detect this release on next launch and prompt to install. This is the first cross-version test of the auto-update channel under the new `OpenAdminOS/OpenAdminOS` repo and `com.openadminos.desktop` bundle ID.

### Downloads

- **macOS** -- `OpenAdminOS-0.1.8-arm64.dmg` (signed with Developer ID, notarized by Apple)
- Hashes published alongside the DMG in `latest-mac.yml`.

### Security

## [0.1.7] - 2026-05-21

### Changed

- **Project renamed: Open Agents -> OpenAdminOS.** Repo moved to `OpenAdminOS/OpenAdminOS`. Affects the display name across the desktop app and marketing site, the Electron `productName` and `appId` (`com.openadminos.desktop`), all workspace npm packages (`@openagents/*` -> `@openadminos/*`), every internal IPC channel (`openagents:*` -> `openadminos:*`), the `window.openAgents` preload bridge (-> `window.openAdminOS`), the `OpenAgentsApi` SDK type, the custom URL scheme (`openagents://` -> `openadminos://`), and every README/SPEC reference. The parent-brand attribution was dropped and the marketing domain switched from `openagents.sh` to `openadminos.com`. **Existing macOS installs will land on a fresh user-data-dir** (`~/Library/Application Support/OpenAdminOS` instead of `Open Agents`): tenant connections, run history, and settings do not migrate. Code signing identity and auto-update channel need to be reconfigured under the new bundle ID.

### Added

- onboarding: in-app pre-consent scope review on the Connect tenant step itself. Single screen: "Connect a Microsoft 365 tenant" with the sign-in framing at top, the scope list inline, and a sticky footer that pins **Back** and **Approve and continue to Microsoft** so the CTA is always visible regardless of scroll position. (Earlier iteration of this work had a redundant intro card with a "Review permissions" button: that was friction; collapsed into one view.) The scope list comes from a new `getRequestedScopes()` IPC backed by `DEFAULT_SCOPE_METADATA` in `@openadminos/runtime`, so the renderer never drifts from what the main process actually requests at sign-in. Additional read scopes (Directory, Policy, AuditLog) are explicitly called out as incremental: requested only when an agent needs them. MSAL's reserved scopes (`openid`, `profile`, `offline_access`) are noted as a footnote so admins aren't surprised to see them on Microsoft's consent screen.
- onboarding: data-residency `TrustBanner` on the Pick LLM step. Green "Local-only mode active" variant when a local provider is selected; amber "Hosted provider selected" variant when a hosted provider is selected. Reusable component lives at `apps/desktop/src/components/TrustBanner.tsx`.
- ui: Settings → Tenants card now shows the detected Entra ID tier as a small uppercase chip next to the active state, matching the StatusStrip footer. Same probe data, surfaced where admins manage tenants.
- runtime: `probeSubscribedSkus` extracts both the Entra ID tier *and* a filtered list of admin-relevant SKUs from one `/subscribedSkus` call. The "relevant" set covers Microsoft 365 Business Basic / Standard / Premium, Microsoft 365 Apps, Office 365 E1/E3/E5, Microsoft 365 E3/E5/F1/F3, EMS E3/E5, and standalone Azure AD Premium P1/P2. Unknown SKUs are filtered out to keep the panel readable.
- runtime: `TenantRecord.relevantLicenses` persists `{ skuPartNumber, displayName, enabledUnits, consumedUnits }` for surfaced SKUs. Probe re-runs when this field is missing, so tenants connected before the licenses panel auto-populate on next launch.
- ui: Settings → Tenants gains a compact "Licenses" section below the tenant id when the tenant has relevant SKUs. Each row shows the friendly name and `consumed/enabled` seat counts (e.g. `Microsoft 365 E5  234/250`). Hidden when no relevant licenses are detected.
- runtime: `probeAllTenants()` fires a probe for every persisted tenant on app launch (called from main.ts after registry init). Silent on per-tenant failure; existing tenants from before this commit get their tier + license panel populated without a disconnect/reconnect dance.
- agents: declarative `requiresEntraTier` (`free` / `p1` / `p2`) on every manifest. Tags the six P1-requiring agents (`tenant-change-audit`, `sign-in-failure-explainer`, `risky-sign-in-triage`, `conditional-access-explainer`, `stale-guest-cleanup`) honestly so admins know upfront which agents need Azure AD Premium. Schema, runtime parser, registry index, and SDK contract are all aware of the field.
- runtime: `/subscribedSkus` probe runs in the background on tenant connection (and on a 24h re-probe cadence), classifies the tenant as `free` / `p1` / `p2` based on `AAD_PREMIUM` and `AAD_PREMIUM_P2` service plans, and persists the result on `TenantRecord.entraTier`. Probe failures are silent: `unknown` is treated as informational, not blocking.
- runtime: `tenantSatisfiesRequirement` compares a tenant's detected tier against an agent's required tier. Pre-flight in `startRun` blocks the run with a clear remediation message ("X requires Entra ID P1. Active tenant is on Entra ID Free. Microsoft 365 Business Premium includes Entra ID P1…") when the tenant tier is known and falls short. Unknown tiers proceed; the actual Graph call still surfaces the real failure if it doesn't work.
- ui: Agent Hub renders a `Requires Entra ID P1/P2` pill next to the read/write and category pills. Tone is `warning` when the active tenant doesn't satisfy the requirement (with a tooltip explaining the gap), muted otherwise. Status strip's tenant chip now shows the detected tier ("tenant: openadminos.com  Entra P2").
- registry: background refresh on a 6h interval and on window-focus (gated to >1h since the last attempt). Successful fetches push `openadminos:registry-refreshed` to the renderer which silently swaps in the new state: no toast, no popup, the "refreshed N ago" indicator in Agent Hub updates naturally. Background failures are silent; only manual refresh surfaces fetch errors.
- registry: dual-source resolution: the runtime prefers a live HTTP fetch from the configured registry source, falls back to the on-disk cache, and finally falls back to the bundled `agents/` directory shipped with the binary. This is the "works today, transparently switches to remote tomorrow" approach: during the private-repo phase the bundled fallback carries the app; the moment the repo flips public the remote source takes over without any code change. Agent Hub subtitle says `remote · refreshed <time>` when HTTP succeeded and `bundled · remote registry unreachable` when the fallback is in use.
- agents: seven new bundled agents covering investigator, advisor, and cleanup tiers: `tenant-change-audit`, `conditional-access-explainer`, `secure-score-prioritizer`, `sign-in-failure-explainer`, `risky-sign-in-triage`, `stale-guest-cleanup` (write, supersedes the deleted `disable-inactive-guests`), `dormant-app-registrations`.
- runtime: new `format: map` step kind that iterates a source array and runs an inner sub-pipeline per item. Enables per-item LLM reasoning (used by `risky-sign-in-triage`). Schema, parser, executor, scope/operation walkers, and QA `uses-llm` check are all map-aware.
- schemas: `graphSkill.settings` now formally allows `query` and `headers` objects, matching the TypeScript contract that has supported them since v0.1.
- qa-graph: well-known scope and endpoint allow-lists for entries the merill/msgraph FTS index doesn't surface (e.g. `Directory.Read.All`, `User.ReadWrite.All`, `GET /users`). Documented as tool-gap workarounds, not as license to use scopes loosely.
- docs: SPEC.md §5b: the bundled-agent philosophy (investigator / advisor / cleanup-with-judgment tiers; dashboards as a separate tier; the DSL pieces that make investigators expressible).
- live-run: Graph adapter now emits structured logs at every request boundary. Each call produces a `debug`-level `→ GET /users?$select=…` start line and an `info`-level `GET /users: 200 · 47 items · 1.2s` completion line; failures land at `warn` with the HTTP status and a truncated error body. The completion entry carries `metadata.graphCall` with method, path, parsed query, status, durationMs, attempts (only shown when >1), response bytes, item count, a top-level shape preview (e.g. `{ id, displayName, userPrincipalName, … }`), and a raw response sample capped at the first 3 items / 4 KB to bound SQLite growth on large tenants. The Logs tab grows an expandable details panel per row that renders the structured metadata: coloured HTTP-method chip, status chip, query table, shape block, syntax-highlighted JSON sample with a `showing N of M` indicator when truncated. Wiring: `ExecuteRunInput.graph: RunGraphApi` becomes `createGraph: (log) => RunGraphApi` so the runtime can pass its per-step logger into the adapter; the host's `state.ts#buildGraph` returns the factory and `createGraphAdapter` accepts a new optional `log` callback (silent by default: preserves existing test behaviour). Retries collapse into the single completion log via the `attempts` counter, so a 429-with-backoff cycle still produces one row, not three.

### Changed

- runtime: `DEFAULT_SCOPES` now bundles every read scope used by any currently-bundled read-only agent (9 scopes total: `DeviceManagementManagedDevices.Read.All`, `Organization.Read.All`, `Directory.Read.All`, `User.Read.All`, `Policy.Read.All`, `Application.Read.All`, `AuditLog.Read.All`, `IdentityRiskyUser.Read.All`, `SecurityEvents.Read.All`). Before this audit the only scope requested at sign-in was `DeviceManagementManagedDevices.Read.All`, which meant the Entra-tier probe immediately triggered a second MSAL consent prompt for `Organization.Read.All`, and every other read-only agent (Conditional access explainer, Dormant app registrations, Risky sign-in triage, Secure score prioritizer, Sign-in failure explainer, Tenant change audit, User license overview) opened its own consent tab the first time it ran. Now the admin sees one Microsoft consent screen at sign-in and every bundled read-only agent runs without further prompts. Write scopes are deliberately excluded: write-mode agents (Retire inactive devices, Stale guest cleanup) still trigger their own consent at install/run time per project policy. Scope set cross-checked against each agent's declared scopes and the actual `/endpoint` permission docs via the Microsoft Graph endpoint index.
- onboarding: step order reordered to `Welcome → Connect tenant → Pick LLM → First agent` (was `Welcome → Pick LLM → Connect tenant → First agent`) so admins see the tenant connection: the asset they came to manage: before being asked to install a multi-GB local LLM. Provider polling now pre-warms during the tenant step so Pick LLM lands with fresh Ollama status.
- onboarding: Pick LLM provider-not-ready card no longer renders in warning yellow on first contact. When the provider is `not-installed` and the user has not yet rechecked, the card renders in neutral instructional treatment ("Let's install Ollama"). Warning treatment kicks in only after a failed recheck or when the provider reports `error`.
- onboarding: copy tweaks aimed at the non-engineer manager persona: "CLI piggyback" pill replaced with per-provider login text ("Uses your Claude Code login" / "Uses your Codex login" / "Uses your Azure CLI login"); Welcome card "No API keys" body explains what the trade-off actually means; "Takes about a minute" caveat now acknowledges the Ollama download; Pick LLM subhead leads with the trust statement before the v0.2 roadmap caveat; Microsoft Graph Command Line Tools callout adds "uses Microsoft's public Graph CLI app registration, so nothing needs to be registered in your tenant."
- runtime: default Graph endpoint switched from `v1.0` to `beta`. v1.0 routinely returns timeouts on `/auditLogs/signIns` and `/auditLogs/directoryAudits` with `$filter+$orderby`; beta handles the same queries in seconds and exposes the richer payloads several investigator agents lean on (sign-in risk detail, conditional-access policy interactions, secure-score control profiles). Trade-off: beta endpoints can change without notice: acceptable for v0.2 preview; revisit when Microsoft promotes the relevant resources to v1.0 with full query parity.
- runtime: Graph request timeout raised from 30s to 60s. Real-tenant audit-log queries on large tenants legitimately take 30-45s; the 30s default was producing false "timed out" failures that masked normal Graph latency. Agents needing tighter bounds can pass `timeoutMs` explicitly to `createGraphAdapter`.
- docs: SPEC.md §2 Registry model rewritten: the OpenAdminOS repo is now the registry. App binary ships with zero agents and fetches `/agents/index.json` from the repo at runtime; cache-on-first-fetch lifecycle; per-agent `minAppVersion` gate; forkable registry source for enterprises.
- docs: tasks/todo.md gains a v0.2 block: repo-as-registry plumbing, DSL extensions (parallel/named graph steps, multi-input LLM, `map`), new synthetic fixtures, and the bundled agent overhaul (investigator / advisor / cleanup tiers; existing read-only agents demoted to a new "Dashboards" tier).

### Removed

### Fixed

- live-run: cancelling a run now stops the active step's spinner and the "streaming" reasoning indicator. Previously `cancelRun` only flipped `run.status` to `cancelled`, leaving the in-flight step at `status: "running"` and any `thinking.streaming: true` flag untouched: so the half-circle spinner kept rotating and the reasoning block still showed the "streaming" pulse next to a "Cancelled by user." header. Adds a `"cancelled"` value to `RunStepStatus`, transitions the active step + clears streaming flags in `cancelRun`, and renders the cancelled step with a muted dash icon and muted label.
- live-run: LLM-authored run summaries and reasoning blocks now render their markdown instead of displaying raw asterisk-bold markers, backticks, and bullet syntax. `RunResult.OutcomeCard` and `ActivityFeed.ThinkingBlock` route through the existing `MarkdownPreview` component (shared with the Teams-connector preview), which converts the constrained markdown subset (headings, lists, bold/italic, inline code, fenced code, links) into React nodes: pure JSX output, so no injection surface for LLM-emitted content. ThinkingBlock keeps the raw-text-plus-blinking-caret view while `thinking.streaming` is true (mid-stream partial markdown like `**Clus` would render half-formatted), then swaps to the markdown view the moment streaming ends. Activity feed list rows and the AgentDetail recent-runs list use a new `stripMarkdownToPlainText` helper that flattens the same syntax to a single line so truncated cells don't display literal markers.

### Security

## [0.1.6] - 2026-05-20

### Added

- **AppX tile assets: fix for Microsoft Store policy 10.1.1.11.** Custom `StoreLogo.png`, `Square44x44Logo.png`, `Square71x71Logo.png`, `Square150x150Logo.png`, `Square310x310Logo.png`, `Wide310x150Logo.png`, and `SplashScreen.png` rendered from the brand `icon-source.svg` and placed in `apps/desktop/build/`. `electron-builder` auto-discovers them by filename when building the AppX. Replaces the default Electron placeholder tiles that Microsoft rejected ("Tile icons must uniquely represent product"). Sources for the wide tile and splash live alongside as `*.source.svg` so they're regeneratable. `apps/desktop/build/README.md` documents the rasterize commands. `build.appx.showNameOnTiles` enabled in `apps/desktop/package.json` so the app name renders under the tile.
- runtime: agent-template graph steps can now call any Microsoft Graph GET endpoint via the new `RunGraphApi.request()` adapter: paths beyond `/deviceManagement/managedDevices` are dispatched generically with `$select`, `$filter`, etc.
- runtime: generic write action kind `graph-write`: agents can declare any POST/PATCH/PUT/DELETE Graph endpoint with a templated body. The runtime renders one Graph request per source item, lists them all in the `WritePlan`, and only fires after the user types the confirmation phrase. The legacy `retire-managed-device` kind keeps working unchanged.
- runtime: two new transforms: `group-by-field` and `sort-by`: so agents working over arbitrary Graph collections have somewhere to go besides device-age math. Transforms (filter-by-age, group-by-age, group-by-field, count-by-field, sort-by) now read nested dot-paths like `signInActivity.lastSignInDateTime`.
- electron: vendored merill/msgraph endpoint catalogue (~28k endpoints, ~6.4k with permission scopes). The drafter pre-searches it for candidate endpoints, and the install path validates that every declared graph or graph-write step targets a real endpoint.
- run UI: write actions now show the HTTP method as a coloured badge and expose an expandable "Request preview" with the rendered method/path/body so admins audit the exact Graph call before approving.
- agents: sample `user-license-overview` (read) and `disable-inactive-guests` (graph-write) agents demonstrating the new shapes end-to-end.

### Changed

- new-agent: review step now shows the drafted agent's name, description, mode, category, and version; modal subtitle switches to a review-mode caption; pipeline card opens by default so the proposed steps are visible without an extra click.
- new-agent: drafter prompt no longer hardcodes a single endpoint; candidate read endpoints relevant to the user's prompt are injected at draft time, and when the prompt looks write-y (disable / delete / revoke / …) candidate POST/PATCH/DELETE endpoints are injected alongside them. Drafter examples cover both read and `graph-write` shapes.
- runtime: `tokenProvider` for agent runs now goes through `tenantSession.acquireTokenForScopes(agent.scopes)`, so MSAL prompts for incremental consent the first time an installed agent needs new scopes.
- runtime: retry policy for `RunGraphApi.request()` splits on idempotency: POST/PATCH retry only on 429, while GET/PUT/DELETE keep the existing 429+5xx retry behaviour.

### Removed

### Fixed

### Security

## [0.1.5] - 2026-05-19

### Added

- **Privacy policy page at `/privacy`.** Honest, plain-language policy covering MSAL token storage in OS keychain, Microsoft Graph data handling on-device, local-vs-hosted LLM provider behavior, and the no-tenant-telemetry stance. Maintainer contact is `support@openadminos.com`. Linked from the homepage footer. Required for Microsoft Store submission and for the desktop app's eventual in-app About link.
- **Terms of use page at `/terms`.** One-page terms covering MIT-license as-is/no-warranty disclaimer, user responsibility for tenant authorization and write-agent diff approval, third-party services (Microsoft Graph + the user's LLM provider) being governed by their own terms, acceptable use, and a pointer back to the privacy policy. Linked from the homepage footer.
- **Sitemap and robots.txt for the marketing site.** New `web/src/app/sitemap.ts` and `web/src/app/robots.ts` using Next.js App Router metadata routes. Sitemap lists `/`, `/privacy`, and `/terms`; robots allows everything except `/api/` and points crawlers at the sitemap. Makes the legal pages discoverable to search engines and to Microsoft's Store-submission crawlers.
- **Microsoft Teams connector (first connector).** End-to-end implementation across the monorepo:
  - **`packages/connector-teams`**: new package implementing `TeamsConnectorCapabilities` (`listTeams`, `listChannels`, `postChannelMessage`, `postChatMessage`) against Microsoft Graph. Includes a small Markdown→Teams HTML renderer (bold, italic, code, links, headings, lists) so agent output renders correctly in Teams chat. Registers itself onto `ConnectorRegistry` via TypeScript declaration merging.
  - **Runtime wiring (`packages/runtime/src/connectors.ts`)**: static connector registry, preflight (build + healthcheck + dispose lifecycle), capability invocation wrapper that injects runtime-supplied idempotency keys, emits `ConnectorAuditEntry`, gates `notify`/`mutating`/`destructive` calls through a `confirmInvocation` callback, and maps typed `ConnectorError` failures to retry/reauth/reconfigure/fatal recovery actions. `ctx.connectors` is now injected into every `RunContext` when an agent declares connector requirements.
  - **MSAL `createTenantSession()`** with per-capability incremental consent: silent token acquisition first, interactive MSAL re-consent for any scope set the cache cannot satisfy. Wired into desktop runs via `buildGraph()` in `state.ts`.
  - **Connectors page** at `/connectors` (new sidebar entry between Agent Hub and Activity). Lists every registered connector with status pill (`connected` / `needs setup` / `needs consent` / `error` / `untested`), capability list with kind tags, declared Graph scopes, and a `Test connection` button that runs `healthCheck` against the active tenant.
  - **Preview-and-send confirmation modal** at AppShell level: fires whenever a `notify`+ capability is about to execute, shows the connector + capability + egress target + rendered body preview, with Cancel and Send buttons. Cross-process IPC bridge (`connector-confirm-bridge.ts`) correlates main-process capability calls with renderer-side modal responses.
  - **YAML pipeline support for `format: connector`** in `packages/runtime/src/agent-template.ts`: agents declare `descriptor.connectors[]` and use `format: connector` skills with `connector`, `capability`, `version`, and templated `args`. The runtime resolves the connector via `ctx.connectors`, maps kebab-case capability ids to camelCase methods, and invokes them through the capability wrapper so confirmation and audit fire automatically.
  - **Sample agent `tenant-health-report`**: reads Intune managed devices, tallies by compliance state, LLM-summarizes, and posts the summary to a Teams channel. First end-to-end exercise of the connector abstraction. User configures `teamId` + `channelId` per install; the post fires only after the preview-and-send modal is approved.
- **Connector abstraction (contract).** New `### Connector abstraction` section in `docs/SPEC.md` §2 plus the type contract in `packages/agent-sdk/src/index.ts`. Production-grade design: SemVer-major-versioned capabilities addressed as `id@major`, four capability kinds (`read` / `notify` / `mutating` / `destructive`) mapped to four confirmation tiers (none / preview-and-send / diff / typed-phrase), three auth-source classes (`graph-delegated` / `graph-application` / `external`), typed error contract with `recovery` semantics (`retry` / `reauth` / `reconfigure` / `fatal`), runtime-supplied idempotency keys, per-package plugin distribution, and type-safe `ctx.connectors` via TypeScript declaration merging on the empty `ConnectorRegistry` interface. `AgentContract.connectors?` and `RunContext.connectors?` extended (optional, runtime-injection lands in v0.2). The Teams connector ships first as the abstraction validator (graph-delegated, delegated permissions, scopes folded into MSAL consent, `post-*-message` as `kind: notify` with preview-and-send confirmation). ServiceNow positioned as the canonical second connector under "Designed before launch" (`external` auth, instance URL, keychain credentials). Added to §5 as a v1.0 blocker; v0.1 defers connector runtime to v0.2 alongside real MSAL.
- **Branded macOS DMG install window.** The `.dmg` now opens to a dark, on-brand OpenAdminOS install screen (660×440) with the app icon on the left, an arrow, and an `Applications` shortcut on the right. Background source is `apps/desktop/build/dmg-background.svg`, rendered to a Retina TIFF at `apps/desktop/build/background.tiff`. See `apps/desktop/build/README.md` for regeneration steps.
- **Onboarding routing gate.** With zero tenants connected, every URL redirects to `/onboarding`. Disconnecting the last tenant routes the user back to onboarding. Adding tenant #2+ uses the existing `Connect tenant` buttons in TenantSwitcher / Settings → Tenants and triggers MSAL sign-in directly: no onboarding rerun.

### Changed

- **Graph writes are real by default once a tenant is connected.** Removed the `Enable real Graph writes` toggle from Settings → Privacy and dropped the corresponding global flag from state, IPC, and the status strip. The typed-phrase diff confirmation on every write run is the only authorization gate: there is no separate global switch to forget.
- **Onboarding step 3 is mandatory.** Removed the global Skip button and the "Continue without a tenant" card. Users connect a Microsoft 365 tenant before reaching the app shell.
- **Settings → Tenants copy** rewritten to reflect the new gate: no more mentions of a fallback synthetic fixture.

### Removed

- `setRealWritesEnabled` IPC + preload binding + AppState field. State files written by older 0.1.x releases are read transparently (the field is ignored).
- Real-writes cell from the bottom status strip: it duplicated information already conveyed by the tenant cell.
- **Synthetic mode entirely.** `packages/runtime/src/graph-fixtures.ts` deleted; `createSyntheticGraph` no longer exported. `RunDataSource` type and `RunRecord.dataSource` field dropped from `@openadminos/agent-sdk`. The Activity "Synthetic" filter chip, AgentsHome "No tenant: synthetic mode" banner, ResultPanel synthetic callout, and RunResult dataSource pill are all gone. Runs without a connected tenant now fail preflight with a clear error instead of falling back to a fixture.
- Sidebar bottom-left user/provider card. Settings is now a regular nav row alongside Agents / Agent Hub / Activity. Provider info already lives in the bottom status strip.

### Fixed

### Security

## [0.1.4] - 2026-05-17

A cleanup pass on the v0.1 surface plus a structural redesign of the run-detail page. Stays on 0.1.x; no schema or storage migrations.

### Added

**Agent contract: LLM is load-bearing.** Every agent template must include at least one `format: llm` step. The runtime hard-fails any LLM step reached without a connected provider (replacing the previous silent skip on `when: ctx.llm.available`). `npm run qa` enforces it via a new `uses-llm` check. NL2Agent's prompt and validators reject drafts that omit the step. Bundled agents (`find-inactive-devices`, `compliance-overview`, `os-update-posture`) now use the LLM step's output as the `result.summary` headline rather than burying it in `data.llmSummary`. The write agent `retire-inactive-devices` gained an `explain_plan` LLM step whose output becomes the diff-confirmation headline.

**Run detail page redesign.**
- **Live telemetry strip** under the header: Elapsed (live-ticking) · Steps N/M · Tokens (prompt · out) · Model · Cost.
- **Token telemetry**: Ollama provider parses `prompt_eval_count` + `eval_count`; runtime accumulates into `RunRecord.tokens`.
- **Pipeline timeline** replaces the flat step list: connected status indicators (done ✓ / running spinner / pending hollow / failed ✕) with per-step durations.
- **Tabbed activity feed**: Pipeline · Logs · Reasoning. Logs tab has per-level filter chips (debug/info/warn/error) and per-line hover-to-copy. Reasoning tab isolates LLM thinking blocks.
- **Structured Result panel**: arrays-of-records render as tables; bucketed maps render as grouped sections; JSON-stringified values inside the data block are re-hydrated; `Show raw` toggle exposes the original JSON.
- **Failure remediation card** on failed runs with pattern-matched suggestions for common errors.
- **Outcome card** replaces the duplicated summary card; data-residency moved into a side panel.

**Per-run controls.**
- **Run cancellation** via `cancelRun(runId)` IPC + danger-styled Cancel button + `Esc` shortcut. Marks the run terminal and drops subsequent progress; background work finishes silently.
- **Per-run provider + model override** via a new `RunWithMenu` split button on Agent Detail. `StartRunOptions` gained `providerId` and `model` fields. Run-again preserves the original run's tenant, provider, and model.
- **"Run in background"** button during live runs navigates back to Agents; runs continue in flight.
- **Run-start preflight** throws synchronously ("Ollama isn't reachable. Start it with `ollama serve`, then try again.") instead of queueing a run that fails seconds later.

**Per-install agent management.**
- **Uninstall** via `uninstallAgent(slug)` IPC + UI on Agent Detail. User-authored agents are deleted from disk; bundled agents stay on disk and remain installable from the Hub.
- **Schedules**: `AgentSchedule { enabled, intervalSeconds }` per installed agent. A 60-second main-process tick fires any due schedule (skipping in-flight runs). New `AgentScheduleCard` with preset intervals (15m / 1h / 4h / 12h / 24h) and a live countdown. Schedules only fire while the app is open: surfaced honestly in the card copy.
- **Per-provider active model**: Settings → LLM Providers now renders each installed model as a clickable chip. Persists as `activeModelByProviderId` in state.
- **Resolution priority** for the model stamped on each run: explicit `options.model` → agent manifest `preferredModel` (if pulled) → user's `activeModelByProviderId` → provider's first reported model. Each layer validates the model is actually installed.

**App shell + system integration.**
- **Bottom status strip** across every page: active tenant · provider · model · real-writes · in-flight count.
- **Sidebar in-flight badge** on the Activity nav item with pulsing warning tone.
- **Auto-update in-app banner**: main-process updater broadcasts state to the renderer; `UpdateBanner` shows "downloading" / "ready" with a `Restart now` button alongside the existing native dialog.
- **OS-level run-completion notifications** when the app isn't focused; clicking focuses the app and navigates to the run.
- **Native application menu** with View accelerators (`Cmd+1`/`2`/`3`/`,`) and Help shortcuts (Open app data folder, Open logs folder, OpenAdminOS on GitHub).
- **Inline tenant disconnect** on each row of the sidebar TenantSwitcher (hover-revealed ×).
- **Synthetic-mode banner** on Agents home when no tenant is connected.

**Run reporting.**
- **Copy report** (plaintext clipboard), **Export** (save-dialog JSON), **Share** menu (deep link + Export as Markdown). New IPC bridge for `openExternal` and `saveTextFile`.
- **Copy run ID** affordance in the run detail subtitle.
- **Activity text search** alongside the filter chips.
- **Manifest preview Pipeline card** is collapsible by default to shorten the Agent Detail body.
- **Hub filter empty state** with a `Clear filters` action when search/category returns no agents.

### Changed
- ShareMenu accepts per-action callbacks; renders only items with handlers supplied. Slack item removed.
- TenantDriftNote elevated from info to warning tone with a `Re-run against current tenant` CTA.
- Settings → General + Privacy rewritten with honest copy: real toggleable rows where wired, "Not collected" / "Coming in 0.2" labels everywhere else (no more fake "Off" badges).
- Settings → LLM Providers `Install guide` button opens vendor docs via `openExternal`.
- NL2Agent provider-unavailable warning includes provider-specific guidance (`ollama serve` for Ollama, "open Settings → LLM Providers" for hosted).
- Status pills render the new `cancelled` RunStatus with neutral tone.
- Cancelled runs stamp `summary: "Cancelled by user."` (was: stale "is running" text).
- Activity provider column shows the display name (e.g. `Ollama`), not the canonical id.
- All UI references to the GitHub repo corrected from `OpenAdminOS/OpenAdminOS` to `OpenAdminOS/OpenAdminOS`.
- Agent Hub eyebrow "Community" → "Built-in"; fake `INSTALLS` / `Top installed in May` / hardcoded "From the author" quote removed in favour of real Category + Graph scopes panels.
- Onboarding "Use synthetic data" card retitled "Continue without a tenant" with honest empty-inventory copy.
- README + CONTRIBUTING updated to reflect the LLM-required contract and the actual shipped surface.

### Removed
- The 22-record `contoso.com` synthetic device fixture. Synthetic mode now returns zero devices; agents run end-to-end but produce empty results.
- Placeholder `$0.00 / External` cost cells from the agents-home stats strip, Activity table, Run Result summary, and Agent Detail right rail.
- "Time saved" tile from the agents-home stats strip.
- Stubbed Slack share entry, stubbed `Configure` button on provider rows, stubbed `INSTALLS` stat, the hardcoded "Top installed in May" pill, and the fake author quote on the featured Hub card.
- Agent rating field across the SDK, runtime, and UI (`rating?` removed from `RegistryAgentSummary`).
- Dead export `getSyntheticInventorySize()` from `@openadminos/runtime/graph-fixtures.ts`.

### Fixed
- Ollama reasoning models (qwen3, deepseek-r1, gpt-oss) were producing empty `message.content` because they burned the full token budget inside `<think>` blocks. The Ollama provider now sends `think: false` to disable reasoning mode, captures `message.thinking` separately, and falls back to reasoning content if `message.content` is empty. `cleanLlmText` strips `<think>…</think>` from the visible answer.
- Default tenant scope in Settings → General now reflects the actual connected tenant instead of always showing "Not connected".
- Agent Detail Model card now resolves the *actual* model that will be used at run time (mirroring the runtime's resolution chain) instead of statically showing the manifest's `preferredModel` regardless of whether it's installed.
- Steps telemetry caption no longer reads `4/4 · of 4`; reports state ("all complete" / "in progress" / "N failed" / "incomplete" / "no steps yet").
- Agents home subtitle no longer duplicates the tenant name across the trust pill and a trailing span.

### Security

## [0.1.3] - 2026-05-16

### Added

### Changed

### Removed

### Fixed
- macOS DMG launched to a blank window because Vite's default `base: "/"` emitted absolute asset URLs (`<script src="/assets/…">`) that Electron's `file://` loader resolved to the filesystem root instead of the html file's directory. Neither JS nor CSS loaded, React never mounted, and the user saw only the BrowserWindow's configured background color. Fixed by setting `base: "./"` in `apps/desktop/vite.config.ts`, which emits `./assets/…` paths that resolve correctly under `file://`. Dev mode (`npm run dev`) was unaffected because Vite serves over `http` where absolute paths resolve to the dev server root. Bug was latent in v0.1.0 / v0.1.1 / v0.1.2; only surfaced now that someone actually launched the signed DMG.

### Security

## [0.1.2] - 2026-05-16

### Added
- Release-prep automation: a `workflow_dispatch` workflow that bumps every workspace `package.json`, rolls `CHANGELOG.md` so `[Unreleased]` becomes a dated `[X.Y.Z]` section, regenerates `package-lock.json`, and opens a release PR via `gh`. Pairs with a new `auto-tag` workflow that pushes the matching `vX.Y.Z` tag when a `release: v*` commit lands on `main`, which then triggers `release.yml` for the signed build. Net result: cutting a release is two clicks (Run workflow → review PR → merge). Defaults to `patch` bump so the v0.1.x line discipline is preserved by default.
- All four GitHub Actions workflows now opt into Node 24 via `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24=true`, ahead of GitHub's June 2026 forced cutover. Silences the runner's Node-20-EOL warnings.

### Changed

### Removed

### Fixed
- macOS Keychain prompt on first run no longer references the raw npm package id (`@openadminos/desktop`). `app.setName("OpenAdminOS")` is now pinned at the top of `main.ts`, before any `safeStorage` access, so dev and signed builds both produce a single user-facing `OpenAdminOS Safe Storage` Keychain entry. Existing dev-install users may need to delete a stale `@openadminos/desktop Safe Storage` entry once (`security delete-generic-password -l "@openadminos/desktop Safe Storage"`); fresh installs see no prompt at all.

### Security

## [0.1.1] - 2026-05-16

Signed-binaries follow-up to v0.1.0. The platform is unchanged; this release adds the distribution pipeline so we can ship trustable installers from CI on every tag push. End-to-end verified by a `workflow_dispatch` dry run on `main`: Windows MSIX built clean in 1m45s, macOS DMG signed + notarized in 3m23s (Apple's notarytool round-trip under 2 min on the day).

### Added
- Release pipeline. Tag-push of `v*.*.*` (or workflow_dispatch) cuts a two-channel build via `.github/workflows/release.yml`: an unsigned Windows MSIX for Microsoft Store submission (Store re-signs after upload, giving the binary Microsoft's SmartScreen reputation from day one) and a notarized + signed macOS DMG/ZIP for direct download via GitHub Releases (auto-updated by electron-updater). Build artifacts land on a draft release for review before publishing. macOS notarization uses the modern App Store Connect API key flow (`APPLE_API_KEY` / `_KEY_ID` / `_ISSUER`) rather than the legacy Apple-ID + app-specific-password path. Per-platform secrets list and the full runbook live in `docs/RELEASING.md`.
- `electron-updater` wired in `apps/desktop/electron/updates.ts`: 15-second startup delay, 4-hour poll, native dialog when an update is downloaded ("Restart now" / "Later"). Auto-skipped in dev and on Windows when the running build is a Microsoft Store-installed AppX (so the Store and electron-updater never race over the same install).

### Changed
- `apps/desktop/package.json` `build` block: Windows target switched from NSIS to AppX/MSIX with the Partner Center identity (`OpenAdminOS.OpenAdminOS.OpenAdminOS`, `CN=E5B1EEE1-…`, publisher `OpenAdminOS`); macOS target tightened to Apple Silicon DMG + ZIP with `hardenedRuntime: true`; GitHub publish provider added so electron-updater knows which release feed to read.

### Removed

### Fixed

### Security

## [0.1.0] - 2026-05-16

First public release. Public preview foundation. Tenant-data-local-by-default desktop platform for Microsoft 365 admins. Four bundled reference agents, two authoring paths (YAML by hand or NL2Agent draft), full transparency UI over both, gated real Graph writes, static schema + Graph QA gate.

Versioned packages: root `0.1.0`, `@openadminos/agent-sdk@0.1.0`, `@openadminos/runtime@0.1.0`, `@openadminos/qa-graph@0.1.0`, `@openadminos/desktop@0.1.0`.

### Added
- `agents/os-update-posture/`: third canonical Agent Template in the `updates` category. Reads `managedDevices` once and tallies the fleet twice with `count-by-field` (once on `operatingSystem`, once on `osVersion`) so end-of-life builds (Windows 10.21H2, 10.22H2) surface distinctly from current builds (11.23H2). Optional LLM step calls out the biggest update risk. YAML-only, no companion TypeScript. Smoke-verified against the synthetic fixture: 13 Windows / 5 macOS / 3 iOS / 1 Android, 12 distinct OS builds; 6 of 13 Windows devices on Windows 10 lines. Doubles as the reference shape NL2Agent should be able to draft from a plain-English prompt.
- NL2Agent renderer: the New agent button on the hub used to be dead chrome: it now opens a two-pane flow. Pane one is a prompt textarea with a quick capability cheat-sheet and a clear callout when the LLM provider isn't reachable. Pane two is a full Manifest Preview of the generated YAML (the same component used on AgentDetail) plus inline validation errors when the LLM produced a schema-incompliant draft. Save & install wires through to `saveAgentDraft` + `installAgent` and routes the user straight to the new agent's detail page so they can run it.
- NL2Agent backend: `draftAgentManifest(prompt)` + `saveAgentDraft(yaml)` IPC + runtime support for a second, user-writable agents root under `userData/agents/`. `draftAgentManifest` sends a structured prompt (system message + JSON Schema reference + worked example) to the active LLM provider, strips any markdown fences, parses + schema-validates the YAML, and returns either the parsed manifest or a list of validation errors. `saveAgentDraft` writes `manifest.yaml` + a projected `manifest.json` under `userData/agents/<slug>/` and refuses to shadow a bundled slug. The runtime's `listAllRegistryAgents(userRoot?)` merges both roots into a single de-duplicated registry; user-authored agents stamp their absolute path on `registryPath` so the dir resolver picks them up without colliding with the bundled tree.
- `agents/compliance-overview/`: the second canonical Agent Template. Read-mode agent in the `compliance` category that counts managed devices by `complianceState` (compliant / noncompliant / unknown) and optionally polishes the result with a local LLM summary. Ships as YAML only (no companion TypeScript), proving the YAML-only authoring path works end-to-end. Adds a new `count-by-field` transform kind to the runtime (one function, accepts an optional pinned bucket list so the result shape stays stable across tenants). Schema enum updated to allow it; new agent validates against `schemas/agent-template.schema.json` on first try. Smoke-verified against the synthetic graph fixture: 7 of 22 noncompliant, 3 unknown: summary string renders correctly.
- JSON Schema for Agent Template manifests at `schemas/agent-template.schema.json`. Mirrors the SDK types and is the authoritative shape for every `agents/<slug>/manifest.yaml`. The YAML Language Server directive at the top of each manifest gives editors live autocomplete and validation as authors type. `npm run qa` now adds a schema-validation pass over every YAML manifest (alongside the existing Graph QA + fixture checks); malformed manifests fail CI with a structured diff against the schema. Schema authoring guidance lives in `schemas/README.md`.
- Install-time settings for Agent Templates. AgentDetail's "Configure" button now opens a modal that renders one input per declared `definition.settings[]` entry (integer / string / boolean). Values are validated client-side and re-validated on the host (type-coercion plus unknown-key dropping) before persisting onto `AgentSummary.settings`. At run time the interpreter merges the persisted overrides on top of YAML defaults via `ctx.settings`. Manifest Preview's "Configurable settings" card surfaces both `default:` and `current:` chips for transparency. Smoke-verified end-to-end: overriding retire-inactive-devices' `retireDays` from 180 → 90 grows the plan from 4 to 8 devices and re-renders the confirmation phrase as `RETIRE 8 DEVICES`.
- `write` step format in Agent Templates. Write-mode agents now declare a `write` skill with `kind`, `source`, `confirmationPhrase`, and `actionTemplate` (rendered once per source item). The interpreter pauses on plan, builds a `WritePlan`, and dispatches each approved action to a registered handler (`retire-managed-device` for v0.1). `retire-inactive-devices` migrated from TypeScript to `manifest.yaml`; behaviour against synthetic Graph fixtures is identical (4 candidates, phrase `RETIRE 4 DEVICES`, per-device retire calls on apply). Manifest preview UI renders the write step with its kind, source, confirmation phrase, action template, and required scopes: every promise of transparency now applies uniformly across read and write agents.
- Initial project handoff: SPEC.md, CLAUDE.md, design mockups, contributor docs.
- v0.1 public-preview foundation scope locked in SPEC.md §5a with phased plan in `tasks/todo.md`.
- Onboarding now installs a built-in registry agent through Electron IPC and routes into a live `/runs/:id`.
- `/runs/:id` shows a streaming/live state (pulsing indicator, running-step pulse, live elapsed) while a run is queued or running.
- Agent execution contract in `@openadminos/agent-sdk`: `RunContext`, `AgentModule`, `ManagedDeviceRecord`, `RunGraphApi`. Each built-in agent now lives as a TS workspace package under `agents/<slug>/`.
- Synthetic Graph fixture and `executeRun` driver in `@openadminos/runtime`. Agents emit their own steps, logs, and result; runtime streams every snapshot via `onProgress` and captures throws as `failed`.
- `agents/find-inactive-devices/` is the first real agent: computes inactivity buckets from the synthetic fixture instead of returning a hardcoded result.
- Two-phase write agent contract (`plan` + `apply`) and a real diff confirmation flow: `RunStatus` adds `awaiting-confirmation` / `rejected`, `RunRecord` carries the persisted `WritePlan`, IPC adds `confirmRun(runId, phrase)` / `rejectRun(runId)`. `/runs/:id` renders the diff confirmation inline; the standalone DiffConfirm route is gone.
- `agents/retire-inactive-devices/` is the first write agent: reads the synthetic Graph, plans one destructive `retire-device` action per device inactive ≥180 days, and applies after typed phrase confirmation.
- Static Graph QA gate (`npm run qa`). Each agent manifest now declares a `graphOperations` contract; `@openadminos/qa-graph` validates declared scopes, endpoint existence, scope coverage, select fields, and curated sample backing against the local Microsoft Graph index: offline, no auth. Synthetic `ManagedDeviceRecord` fixture is cross-checked against the real `managedDevice` schema.
- Real local LLM streaming via `ctx.llm`. New SDK types (`LlmOptions`, `LlmCompletion`, `LlmStreamChunk`, `RunLlmApi`, `RunStepThinking`) plus an Ollama provider in `@openadminos/runtime` that streams chunks from `http://127.0.0.1:11434`. `find-inactive-devices` gets an optional summary-polish step gated on `ctx.llm.available`; the deterministic path still works when Ollama is offline. `/runs/:id` shows a streaming "Reasoning" panel under each step (model name, pulsing dot, blinking cursor).
- CI workflow (`.github/workflows/ci.yml`) enforcing `typecheck` + `qa` + `build` on push to `main` and all pull requests. `scripts/setup-qa.sh` clones the public `merill/msgraph` skill with sparse checkout so CI runners get the QA index without a local Claude install.
- MSAL interactive authorization-code + PKCE flow (read path) via `@azure/msal-node` `acquireTokenInteractive` against the public Microsoft Graph CLI client id. Opens the system browser to login.microsoftonline.com and uses a loopback redirect (registered against the CLI client) so the user only ever signs in on the real Microsoft login page in their own browser. Token cache encrypted via Electron `safeStorage` and persisted to `tokens.bin`. New Settings → Tenants surface (connect / set-active / disconnect) and a `RunGraphApi` adapter against `https://graph.microsoft.com/v1.0` with `@odata.nextLink` paging and 429 / 5xx retry. Runs are stamped with `dataSource: "graph" | "synthetic"`; the synthetic fixture remains the default when no tenant is connected. Write-path remains synthetic: `POST /retire` calls deferred to a future slice.

### Changed
- Desktop framework: Tauri → Electron. Reasoning recorded in SPEC.md §2 ("Why Electron, not Tauri"). Trade: larger binaries (~80–150MB) and higher idle memory accepted in exchange for developer velocity, contributor accessibility, UI fidelity, and direct support for the chosen runtime model.
- Renderer: Next.js 14 App Router → Vite + React + React Router for the Electron renderer. Next.js retained only for `apps/marketing/`.
- Distribution surface narrowed: dropped the `npx openadminos` CLI. Desktop app is the only end-user surface.

### Removed
- `apps/cli/` from the planned monorepo layout.
- Mock `LiveRunModal` surface and the `hubAgents` / `data/runs.ts` / `data/providers.ts` / `data/stats.ts` renderer fixtures, replaced by real registry-backed install-and-run.
- Hardcoded simulated run lifecycle (`createSimulatedRun` / `getSimulatedRunRunning` / `getSimulatedRunCompletion`) in `@openadminos/runtime`. Runs now come from the agent's own code.
- Standalone `DiffConfirm` page, `data/results.ts` mock, and the `/agents/:slug/confirm` route. Diff confirmation now happens in-place on `/runs/:id` from the persisted plan.

### Fixed

### Security
