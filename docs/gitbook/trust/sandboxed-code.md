---
title: "Sandboxed code"
description: "Which built-in agents use Microsoft eXecution Containers and how to check isolation."
---

# Sandboxed code

OpenAdminOS uses the manifest interpreter for standard YAML agents. The host checks the active organization, permissions and allowed requests. Every write requires review. These controls apply even when Microsoft eXecution Containers (MXC) are turned off.

The built-in [Device health PowerShell skill](../agents/powershell-skill.md) uses a separate isolation check. It requires Docker Desktop on Windows and macOS, or bubblewrap and PowerShell on Linux. Only the two bundled, verified scripts can run. They receive JSON containing the sync times or compliance states needed for the check. OpenAdminOS keeps credentials, device IDs and names outside the scripts.

MXC is experimental and off by default. The built-in Intune Device Posture Auditor, Intune RBAC Auditor and Intune RBAC Hardener require it for their scripts. Enable **Experimental sandboxed code** in **Settings > General** on a supported host. If MXC is disabled or its checks fail, those scripts cannot start. OpenAdminOS never falls back to running them directly in Electron.

Settings -> About shows the sandbox state and, when the SDK reports them, the available MXC methods, Windows isolation tier, and host-prep warnings:

- `Disabled` means the sandbox setting is off. The environment variable `OPENADMINOS_EXPERIMENTAL_MXC=1` sets the initial default only. The app remembers your choice.
- `MXC available` means the SDK probe reported a usable backend on this host.
- `Unavailable` means the SDK or host backend is missing or unsupported.
- `Probe error` means the MXC probe threw an error and sandboxed code stays disabled.

MXC limits what a script can access on this computer. The host enforces tenant isolation separately. Microsoft's MXC repo currently describes the SDK as early preview and warns that generated policies can still be overly permissive, so OpenAdminOS keeps its own broker and tenant safeguards in front. Sandboxed code never receives MSAL tokens, keychain secrets, provider credentials, connector credentials, clipboard access, unrestricted filesystem access, or direct network access.

Sandboxed scripts request actions from the host through the sandbox broker.

- `graph.request` for declared read-only Graph calls.
- `llm.complete` for host-mediated model calls.
- `connector.invoke` for declared connector capabilities.
- `write.plan` for proposed write plans that still require typed confirmation.
- `log` for run logs.

The host validates every request against the installed manifest and active tenant. Graph writes are not allowed directly from sandboxed code. Write agents can only return a write plan; OpenAdminOS applies approved writes through the existing confirmation flow.

OpenAdminOS writes the MXC working directory into `config.process.cwd`, but the path must also be listed in the read-only or read-write filesystem policy. MXC does not treat `cwd` as a filesystem grant.

Enterprise host preparation is owned by the administrator. On Windows, MXC may require `wxc-host-prep.exe` from the MXC SDK for AppContainer-tier preparation. Current host-prep subcommands are `prepare-system-drive` for the system-drive ACL and `prepare-null-device` for NUL device access; the null-device preparation may need to run once per boot. OpenAdminOS reports this as remediation text, but it does not elevate itself or run host-prep automatically. Linux and macOS preparation is also external: install the SDK/native backend for the fleet, then check Settings -> About again.
