---
status: published
title: "How to find inactive, stale and orphaned devices in Intune"
seo_title: "Find inactive, stale, orphaned Intune devices with Graph"
slug: "find-inactive-stale-orphaned-devices-intune"
description: "Graph filters for inactive, stale and unmanaged devices in Intune and Entra, and the ID comparison that finds orphaned records. Read-only requests."
published_at: "2026-12-24"
updated_at: "2027-01-02"
primary_keyword: "find inactive devices in Intune"
secondary_keywords:
  - "stale devices in Intune"
  - "orphaned devices in Intune"
  - "unmanaged devices in Entra"
  - "Intune device cleanup rules"
  - "AI agent for Intune devices"
---

# How to find inactive, stale and orphaned devices in Intune

To find inactive devices in Intune, filter managed devices on `lastSyncDateTime`. For stale devices, filter Entra devices on `approximateLastSignInDateTime`. For unmanaged devices, filter Entra devices on `isManaged`. Orphaned records have no single filter, so you compare the two inventories. The inactive endpoints and dormant devices you find this way are candidates for review, not for automatic cleanup.

The Graph requests, permissions, Entra stale device guidance, cleanup rules and Autopilot deregistration steps in this guide were checked against Microsoft Learn on 2026-12-31. The statements on Azure Virtual Desktop records, the routine sync interval, result paging and Apple Business were last checked on 2026-12-24. Microsoft changes these pages, so re-check the numbers before you build a policy on them.

## Four terms that get mixed up

The words overlap in Microsoft's own documentation. Intune's cleanup rule page, for example, says a device that does not check in is "considered stale or inactive". The useful question is which timestamp or record you are looking at.

| Term | Where to look | What it means |
| --- | --- | --- |
| Inactive | Intune managed device, `lastSyncDateTime` | The last successful Intune sync is older than your review cutoff |
| Stale | Entra device, `approximateLastSignInDateTime` | A registered device that has not accessed any cloud apps for a timeframe you define |
| Orphaned | Intune, Entra or Autopilot | A leftover record whose expected counterpart no longer exists |
| Unmanaged | Entra device, `isManaged` | `false` means the device is not managed by a Mobile Device Management (MDM) app |

## Graph queries for each check

The dated examples use a cutoff of 2026-10-02 at midnight UTC, which is 90 days before 2026-12-31. Change the date to match your own review.

| Goal | Graph request | Read the result as |
| --- | --- | --- |
| Inactive devices | `GET /v1.0/deviceManagement/managedDevices?$filter=lastSyncDateTime lt 2026-10-02T00:00:00Z` | Intune records whose last successful sync is older than the cutoff |
| Stale candidates | `GET /v1.0/devices?$filter=approximateLastSignInDateTime le 2026-10-02T00:00:00Z` | Entra devices with an activity timestamp on or before the cutoff |
| Unmanaged devices | `GET /v1.0/devices?$filter=isManaged eq false` | Entra devices not managed by an MDM app |
| Orphan candidates | `GET /v1.0/deviceManagement/managedDevices` and `GET /v1.0/devices` | Compare `azureADDeviceId` with `deviceId`. There is no single filter. Review records with no match |

We ran the three filtered requests read-only against a test tenant on 2026-12-31 on Graph v1.0. All three returned HTTP 200.

For the managed device list, Microsoft lists `DeviceManagementManagedDevices.Read.All` as the least privileged permission, delegated or application, and the tenant needs an active Intune license. For the device list, the least privileged permission is `Device.Read.All`, delegated or application. With delegated access, the signed-in user also needs a supported Microsoft Entra role or a custom role that grants the operation.

## Step 1: find inactive devices from Intune

Start with Intune, because it holds the sync time. The Graph `managedDevice` resource describes `lastSyncDateTime` as the date and time the device last completed a successful sync with Intune, and it supports `$filter` with `lt` and `gt`. For a review at midnight UTC on December 31, 2026, `GET /v1.0/deviceManagement/managedDevices?$filter=lastSyncDateTime lt 2026-10-02T00:00:00Z` returns records whose last successful sync is older than 90 days. If Graph returns an `@odata.nextLink`, follow it to read the next page.

Microsoft estimates that routine maintenance syncs occur about every 8 hours. Check the device details alongside the timestamp before deciding what to do:

- `complianceState`, for example compliant or noncompliant.
- `managedDeviceOwnerType`, which is `company`, `personal` or `unknown`.
- `operatingSystem` and `osVersion`.
- `deviceEnrollmentType`, `enrolledDateTime` and `userPrincipalName`.

A laptop that is compliant, company-owned and 40 days quiet is a different case from a personal phone that has been noncompliant for 200 days.

## Step 2: find stale devices from Entra

Microsoft defines a stale device as a device registered with Microsoft Entra ID that has not accessed any cloud apps for a specific timeframe. The property behind it is `approximateLastSignInDateTime`, also called the activity timestamp.

Three details change how you read it:

- Entra evaluates the timestamp when a Conditional Access policy requiring managed devices or approved client apps is triggered, when Windows 10 or newer devices that are Entra joined or hybrid joined are active on the network, and when Intune managed devices check in.
- It is not updated on every sign-in. If the gap between the stored value and the current value is more than 14 days (plus or minus 5 days), the stored value is replaced.
- Because of that window, Microsoft says not to treat a timestamp younger than 21 days as a stale indicator. It also warns that some active devices have a blank timestamp.

Use the Entra timestamp to flag devices for review. Microsoft recommends the sign-in audit logs when you need more frequent updates.

## Step 3: find orphaned devices

Microsoft documents several ways that device inventories can diverge.

1. Deleted Azure Virtual Desktop VMs. When you delete these VMs from Azure, the Intune admin center retains orphaned device records. Intune tries to permanently delete records for devices inactive for 60 days or more, but Microsoft states that deletion is not guaranteed at 60 days and can take longer.
2. Autopilot deregistration. Microsoft says to delete the Intune record before deregistering the device from Autopilot. Follow its guidance for the device's join type and avoid manually deleting its Entra object during standard deregistration. Removing records out of order can leave orphaned records or make devices unrecoverable.
3. Entra objects left behind. Devices hidden from Intune by a cleanup rule are not removed from Microsoft Entra ID, so the Entra object stays.

The method is a comparison. Intune records carry `azureADDeviceId` and Entra device objects carry `deviceId`, so the two lists can be matched. Review unmatched records against your enrollment and cleanup history. For example, Intune cleanup rules can hide a record while leaving the Entra object in place. Then compare Autopilot registrations by serial number against the devices you plan to clean up; Microsoft's Entra guidance points to the `Get-MgDeviceManagementWindowsAutopilotDeviceIdentity` cmdlet for that list. Listing Autopilot registrations needs a separate Graph permission. The least privileged one is `DeviceManagementServiceConfig.Read.All`, delegated or application.

One trap on Apple devices: if you delete a device from Intune but it is still assigned to the automated device enrollment token in Apple Business, it reappears in Intune on the next full sync.

## Step 4: find unmanaged devices

Start with the Entra device inventory. The Intune managed-device list covers devices that are managed or pre-enrolled through Intune. The `isManaged` property on the Entra device object is `true` if an MDM app manages the device and `false` otherwise. To list devices reporting no MDM management, use `GET /v1.0/devices?$filter=isManaged eq false`.

An unmanaged result is not automatically a problem. The `trustType` value `Workplace` indicates bring-your-own personal devices, and registration may be intentional. The question is which unmanaged devices should have been managed, such as a corporate laptop with an Entra join and no Intune record.

## Why an old date is not a cleanup decision

Microsoft's own guidance lists the reasons to slow down:

- A device can look stale while it is not. The owner can be on vacation or on sick leave longer than your timeframe.
- If you use BitLocker, permanently deleting a device also deletes the recovery keys stored on its Entra object, and there is no way to recover them afterward. Back up the keys you need first.
- Windows Autopilot self-deploying deployments fail when the associated Entra device cannot be found, and Microsoft says not to delete system-managed devices such as Autopilot ones.
- If a device is under Intune or another MDM control, retire it in the management system before you disable or delete it.
- Microsoft recommends disabling a device for a grace period before deleting it, because a permanent deletion cannot be undone.
- Device soft delete, in preview, keeps a deleted Entra joined, hybrid joined or registered device recoverable for up to 30 days, including its BitLocker keys. Other device types are deleted immediately, so do not rely on it as the only safeguard.

## What Intune cleanup rules do and do not do

Intune device cleanup rules are a record-keeping tool, not a remediation. Microsoft documents them this way:

- The number of days you enter must be between 30 and 270.
- They hide devices from the Intune portal and reports, and they do not trigger any action on the device, so no wipe and no retire.
- A cleaned-up device can reappear if it checks in before its device certificate expires. After the certificate expires it needs to re-enroll.
- You can create one rule per platform. If a platform rule and an All platforms rule both exist, the one with fewer days applies.
- Preview affected devices shows which devices a rule would hide, and the Intune audit logs record the devices it hid.

Use the preview as a dry look before you commit a number.

## Using an AI agent for the first pass

The OpenAdminOS Find inactive devices agent covers Step 1. It is read-only. It reads Intune `managedDevices` with the delegated Graph permission `DeviceManagementManagedDevices.Read.All` and groups devices that meet the inactivity thresholds by days since `lastSyncDateTime`.

| Bucket | Default inactivity | Suggested action |
| --- | --- | --- |
| Warn | 30 to 89 days | Check in with the owner |
| Stale | 90 to 179 days | Contact the owner before any cleanup |
| Retire | 180 days or more | Review for retirement and reassignment |

To change the default thresholds, open the agent detail page and select Edit in the Settings section. The report also breaks stale and retirement-candidate devices down by compliance state, groups warn-band devices by operating system, shows ownership for the retirement candidates and samples the oldest devices in the Retire bucket. The agent is written to treat a stale sync as an investigation signal that must be checked against ownership, enrollment type, compliance state and business context, not as approval to clean up.

Be clear about the boundary. The agent reads Intune managed devices only. Use the separate checks in Steps 2 to 4 for Entra activity, unmanaged devices and orphan candidates.

To run it:

1. Connect the tenant. Sign-in uses the admin's own account and delegated permissions, so access is the intersection of the consented scopes and that admin's roles.
2. Pick a model provider. The grouping runs on the device, and the selected provider writes the short report from counts, breakdowns and the oldest-device sample.
3. Run the agent and read the buckets, starting with the retire band and the compliance breakdown.

When you use a model that runs on this device, OpenAdminOS processes the report and its tenant data locally. With a hosted provider, the prompt and relevant tenant context go to that provider. OpenAdminOS shows this in the provider and run review. See the [Find inactive devices agent reference](https://docs.openadminos.com/agents/find-inactive-devices). For the Graph model behind it, see [Microsoft Graph and AI agents](/blog/microsoft-graph-and-ai-agents). For the data boundary, see the [trust model](/trust-model) and [why run Microsoft 365 AI agents on your own device](/blog/why-run-microsoft-365-ai-agents-on-your-own-device).

## After the review: cleanup is a separate step

Microsoft's own Device Offboarding Agent is no longer an option. Microsoft removed it from the Intune admin center on June 1, 2026. See [which Security Copilot agents you can still use in Intune](/compare/security-copilot-agents-intune).

The separate OpenAdminOS offboarding agent can propose Intune retire actions. Write agents pause for diff review and confirmation before applying changes. Destructive actions also require a typed phrase, such as `OFFBOARD N DEVICES` for offboarding. There is no setting that skips the prompt. With the OpenAdminOS app registration, write scopes are requested when a write agent needs them.

For ordinary Entra stale-device cleanup, follow Microsoft's grace-period guidance and back up any BitLocker keys you might need before deletion. For Autopilot devices, follow Microsoft's separate deregistration procedure.

Stale accounts need the same care as stale devices. For guest users, see [how to clean up stale guest accounts in Entra ID](/blog/clean-up-stale-guest-accounts-entra-id-ai-agent).

## Related guides and sources

- [How to run an Intune AI agent on a schedule](/blog/run-intune-ai-agent-on-a-schedule)
- [Clean up stale guest accounts in Entra ID](/blog/clean-up-stale-guest-accounts-entra-id-ai-agent)
- [Microsoft Graph and AI agents](/blog/microsoft-graph-and-ai-agents)
- [OpenAdminOS trust model](/trust-model)
- [Download OpenAdminOS](/download)
- [Graph: list managedDevices](https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-list?view=graph-rest-1.0)
- [Graph: managedDevice resource](https://learn.microsoft.com/en-us/graph/api/resources/intune-devices-manageddevice?view=graph-rest-1.0)
- [Graph: list devices](https://learn.microsoft.com/en-us/graph/api/device-list?view=graph-rest-1.0)
- [Graph: device resource](https://learn.microsoft.com/en-us/graph/api/resources/device?view=graph-rest-1.0)
- [Manage stale devices in Microsoft Entra ID](https://learn.microsoft.com/en-us/entra/identity/devices/manage-stale-devices)
- [Device soft delete in Microsoft Entra ID (preview)](https://learn.microsoft.com/en-us/entra/identity/devices/concept-soft-delete-devices)
- [Intune device cleanup rules](https://learn.microsoft.com/en-us/intune/governance/configure-cleanup-rules)
- [Windows Autopilot registration overview](https://learn.microsoft.com/en-us/autopilot/registration-overview)

OpenAdminOS is an independent project and is not made or endorsed by Microsoft.

## FAQ

### How do I identify orphaned devices in Intune?

Match records across systems. Compare `azureADDeviceId` from Intune managed devices with `deviceId` on Entra device objects, and compare Autopilot registrations against the devices you intend to clean up. A record with no counterpart is a candidate. Microsoft documents leftover Intune records after Azure Virtual Desktop VMs are deleted, and warns that out-of-order Autopilot removal can leave orphaned records. An Entra record can also remain after an Intune cleanup rule hides the Intune record.

### How do I identify unmanaged devices?

Start with the Entra device inventory. Filter Entra devices on `isManaged` equal to false. Then separate the registered personal devices (`trustType` `Workplace`) from corporate devices that should have enrolled.

### What is the difference between an inactive and a stale device?

Inactive is based on the Intune sync time, `lastSyncDateTime`. For Entra, use `approximateLastSignInDateTime` to identify stale candidates and account for its 14-day refresh window, which can vary by 5 days. Intune's cleanup rule documentation uses "stale or inactive" together, so check which field a report uses.

### How can I use an AI agent to find stale or inactive devices in Intune?

Run a read-only agent that reads `managedDevices`, groups them by days since the last sync and reports compliance, operating system and ownership. The OpenAdminOS Find inactive devices agent does this with one delegated read permission. It covers the Intune side only, so compare its output with Entra and Autopilot before acting.

### Will an Intune device cleanup rule wipe or retire the devices?

No. Microsoft states that cleanup rules hide device records from the Intune portal and reports and do not trigger any action on the device. A hidden device can reappear if it checks in before its certificate expires, and its Entra object is not removed.

### Does my tenant data leave my computer when I run the agent?

Sign-in and Graph requests go to Microsoft. With a model that runs on this device, the prompts and tenant data for the report summary are processed on your computer. With a hosted provider, the context for the summary goes to that provider. Delivery rules you configure can also send the finished report to another destination.
