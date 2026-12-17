# Intune RBAC Hardener

Creates safer Intune admin roles, scope tags and approval rules. A default run adds only the unassigned Server Operations (No Wipe) role and needs no additional settings. Use **Configure** to choose other steps by name, or open a step from the Intune RBAC audit to add it to your selection.

| Step | Proposed change | Additional settings |
| --- | --- | --- |
| Server Operations (No Wipe) | Custom role for routine server work without wipe or retire | None |
| Workstation Helpdesk | Helpdesk custom role and its scoped assignment | Member groups, a workstation device group, and an existing workstation scope tag |
| Servers scope tag | Servers scope tag and its auto-assignment | Server device group |
| Approval for device actions, scripts, or roles | Multi Admin Approval policy | Approver groups and platform. Windows 10 and later is the default. |

Search for groups, scope tags, and break-glass users by name. You can paste an ID, or a user principal name for a break-glass account. Suggestions only become settings when you select them. Settings are checked against the active organization when you save and when you open the run review.

Device actions and Scripts approval each need at least two distinct enabled human approvers across the selected groups. Requests cannot be approved by the person who made them. Configure Roles approval last. Use a non-mail-enabled security group. For Roles approval, each group needs at least two enabled direct human members. A member qualifies through the tenant-wide Intune Administrator role or an Intune role assigned directly to the group that grants Approval for Multi Admin Approval with Default scope tag access. Verify Intune licensing for participating administrators before submitting the policy. Approval requests expire after three days, and Intune sends no notifications.

Use **Dry run** to review without write consent. A live run requires typed confirmation and separate `DeviceManagementRBAC.ReadWrite.All` consent. The plan is checked against the tenant again before any request runs. Existing objects with matching names are skipped. The result lists outcomes per object. **Undo changes** reviews removal of eligible approval policies, role assignments, and custom roles created in that run. It skips scope tags and their auto-assignments. Review where a tag is used, then remove it in Intune under **Tenant administration > Scope tags**. After a partial failure, check the created objects and their assignments in Intune before retrying.

Review Scoped permissions, Allow unlicensed admins, emergency access and approval requests in Intune.
