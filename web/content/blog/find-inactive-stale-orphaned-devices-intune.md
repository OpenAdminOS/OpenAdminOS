---
status: published
title: "How to find inactive, stale and orphaned devices in Intune"
seo_title: "Find inactive, stale and orphaned devices in Intune"
slug: "find-inactive-stale-orphaned-devices-intune"
description: "How to tell inactive, stale, orphaned and unmanaged devices apart in Intune and Entra, and how a read-only AI agent can do the first pass."
published_at: "2026-12-24"
updated_at: "2026-12-24"
primary_keyword: "find inactive devices in Intune"
secondary_keywords:
  - "stale devices in Intune"
  - "orphaned devices in Intune"
  - "unmanaged devices in Entra"
  - "Intune device cleanup rules"
  - "AI agent for Intune devices"
---

# How to find inactive, stale and orphaned devices in Intune

Start with the Intune managed device record and its last successful sync. For a wider review, compare it with the Microsoft Entra device object and, where applicable, the Windows Autopilot registration. An old Intune sync flags inactivity, an old Entra activity timestamp flags a stale candidate, and a missing record in another inventory can flag a possible orphan. Entra reports MDM status through `isManaged`. The OpenAdminOS agent covers the Intune first pass with read-only access.

The Microsoft behavior in this guide was checked against Microsoft Learn on 2026-12-24. Microsoft changes these pages, so re-check the numbers before you build a policy on them.

## Four terms that get mixed up

The words overlap in Microsoft's own documentation. Intune's cleanup rule page, for example, says a device that does not check in is "considered stale or inactive". The useful question is which timestamp or record you are looking at.

| Term | Where to look | What it means |
| --- | --- | --- |
| Inactive | Intune managed device, `lastSyncDateTime` | The last successful Intune sync is older than your review cutoff |
| Stale | Entra device, `approximateLastSignInDateTime` | A registered device that has not accessed any cloud apps for a timeframe you define |
| Orphaned | Intune, Entra or Autopilot | A leftover record whose expected counterpart no longer exists |
| Unmanaged | Entra device, `isManaged` | `false` means the device is not managed by a Mobile Device Management (MDM) app |

## Step 1: find inactive devices from Intune

Start with Intune, because it holds the sync time. The Graph `managedDevice` resource describes `lastSyncDateTime` as the date and time the device last completed a successful sync with Intune, and it supports `$filter` with `lt` and `gt`. For a review at midnight UTC on December 24, 2026, `GET /beta/deviceManagement/managedDevices?$filter=lastSyncDateTime lt 2026-09-25T00:00:00Z` returns records whose last successful sync is older than 90 days. If Graph returns an `@odata.nextLink`, follow it to read the next page.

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

The method is a comparison. Intune records carry `azureADDeviceId` and Entra device objects carry `deviceId`, so the two lists can be matched. Review unmatched records against your enrollment and cleanup history. For example, Intune cleanup rules can hide a record while leaving the Entra object in place. Then compare Autopilot registrations by serial number against the devices you plan to clean up; Microsoft's Entra guidance points to the `Get-MgDeviceManagementWindowsAutopilotDeviceIdentity` cmdlet for that list.

One trap on Apple devices: if you delete a device from Intune but it is still assigned to the automated device enrollment token in Apple Business, it reappears in Intune on the next full sync.

## Step 4: find unmanaged devices

Start with the Entra device inventory. The Intune managed-device list covers devices that are managed or pre-enrolled through Intune. The `isManaged` property on the Entra device object is `true` if an MDM app manages the device and `false` otherwise. To list devices reporting no MDM management, use `GET /beta/devices?$filter=isManaged eq false`.

An unmanaged result is not automatically a problem. The `trustType` value `Workplace` indicates bring-your-own personal devices, and registration may be intentional. The question is which unmanaged devices should have been managed, such as a corporate laptop with an Entra join and no Intune record.

## Why an old date is not a cleanup decision

Microsoft's own guidance lists the reasons to slow down:

- A device can look stale while it is not. The owner can be on vacation or on sick leave longer than your timeframe.
- If you use BitLocker, the recovery keys stored on the device object are deleted with it, and there is no way to recover them afterward.
- Windows Autopilot self-deploying deployments fail when the associated Entra device cannot be found, and Microsoft says not to delete system-managed devices such as Autopilot ones.
- If a device is under Intune or another MDM control, retire it in the management system before you disable or delete it.
- Microsoft recommends disabling a device for a grace period before deleting it, because a deletion cannot be undone.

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

When you use a model that runs on this device, OpenAdminOS processes the report and its tenant data locally. With a hosted provider, the prompt and relevant tenant context go to that provider. OpenAdminOS shows this in the provider and run review. The agent reference is at `https://docs.openadminos.com/agents/find-inactive-devices`. For the Graph model behind it, see `/blog/microsoft-graph-and-ai-agents`; for the data boundary, see `/trust-model` and `/blog/why-run-microsoft-365-ai-agents-on-your-own-device`.

## After the review: cleanup is a separate step

The separate OpenAdminOS offboarding agent can propose Intune retire actions. Write agents pause for diff review and confirmation before applying changes. Destructive actions also require a typed phrase, such as `OFFBOARD N DEVICES` for offboarding. There is no setting that skips the prompt. With the OpenAdminOS app registration, write scopes are requested when a write agent needs them.

For ordinary Entra stale-device cleanup, follow Microsoft's grace-period guidance and back up any BitLocker keys you might need before deletion. For Autopilot devices, follow Microsoft's separate deregistration procedure.

Stale accounts need the same care as stale devices. For guest users, see `/blog/clean-up-stale-guest-accounts-entra-id-ai-agent`.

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

For the report summary, tenant data and prompts are processed on your computer when you use a model that runs on this device. With a hosted provider, the context for the summary goes to that provider.
