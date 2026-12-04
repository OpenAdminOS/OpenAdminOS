# Intune RBAC & Blast-Radius Auditor

Review who can wipe, retire, delete, or Fresh Start an Intune device. The audit shows direct Intune access, tenant-wide Entra roles, possible scope merging, indirect paths and application access. The report includes activity evidence, Multi Admin Approval (MAA) coverage, and a hardening checklist.

## Settings

- **Activity window (days)** defaults to 30. Use a value from 1 to 90. The audit only sees events retained by Microsoft.
- **Server group IDs**, **Server scope tag IDs**, and **Server name pattern** extend server detection. An MDE-only server still appears as a target, but does not count as an enrolled wipe target.
- **Tier-0 name pattern** and **Tier-0 group IDs** identify Tier-0 devices. Configure these using your organization's inventory.
- **Break-glass accounts** accepts user principal names or Entra user object IDs, separated by commas.
- **Target device** accepts a managed device ID or an exact device name. Use the ID when multiple devices have the same name.
- Name patterns support `*` and `?`, for example `SRV-*` or `DC-??`.

## Permissions and coverage

Running the agent requires the experimental MXC runner to be enabled and available. Intune Chat uses the same audit rules through its read-only tools.

Connect Intune and Entra with read access to devices, Intune RBAC, apps, scripts, groups, directory roles and audits. To include PIM, add **PIM eligibility reads** under Entra in Connections. PIM consent is optional and Microsoft requires Entra ID P2 or Governance for the PIM reads. If an endpoint is unavailable or a read is capped, review the corresponding coverage gap before acting on the result.

Scope merging is a possible exposure until you verify the tenant's Scoped permissions setting. Confirm any MAA app exclusions the report could not read in the Intune admin center. Activity labels reflect the signals available within the chosen window.

The auditor makes read requests only. Automatable steps contain draft blueprints for review. The language model summarizes aggregate figures, and the same deterministic rules power device access questions in Intune Chat.
