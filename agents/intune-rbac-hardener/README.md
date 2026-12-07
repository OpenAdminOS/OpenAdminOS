# Intune RBAC Hardener

Plan create-only changes to Intune roles, assignments, scope tags and Multi Admin Approval. A blank `steps` value uses the Server Operations (No Wipe) default. To choose another step, open it from the Intune RBAC audit or enter its ID in the hardener settings.

| Step ID | Proposed change | Additional settings |
| --- | --- | --- |
| `server-operations-role` | Server Operations (No Wipe) custom role | None |
| `workstation-helpdesk-role` | Helpdesk custom role and its scoped assignment | Member group IDs, workstation device group ID and existing workstation scope tag ID |
| `servers-scope-tag` | Servers scope tag and its auto-assignment | Server device group ID |
| `maa-deviceAction`, `maa-script`, `maa-role` | Approval policy | Approver group IDs and platform |

Supply Entra object IDs for all groups. Add known emergency accounts by object ID or user principal name. Device actions and Scripts approval each need at least two distinct enabled human approvers across the selected groups. Requests cannot be approved by the person who made them. Configure Roles approval last. Use a non-mail-enabled security group. For Roles approval, each group needs at least two enabled direct human members. A member qualifies through the tenant-wide Intune Administrator role or an Intune role assigned directly to the group that grants Approval for Multi Admin Approval with Default scope tag access. Verify Intune licensing for participating administrators before submitting the policy. Approval requests expire after three days, and Intune sends no notifications.

Use **Dry run** to review without write consent. A live run requires typed confirmation and separate `DeviceManagementRBAC.ReadWrite.All` consent. The plan is checked against the tenant again before any request runs. Existing objects with matching names are skipped. The result lists outcomes per object. After a partial failure, check the created objects and their assignments in Intune before retrying.

Review Scoped permissions, Allow unlicensed admins, emergency access and approval requests in Intune.
