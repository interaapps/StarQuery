# Permissions

Hosted StarQuery combines direct user grants with the grants from every assigned role. A narrower grant cannot cancel a broader one. The local backend runs with full access by default.

## Assign workspace access

Open the workspace menu and choose **Manage users**. Select an existing account, choose **Read** or **Write**, then **Add user**. Use **Administration → Users** and **Roles** for server-wide account management or more specific grants.

| Workspace level | What it grants |
| --- | --- |
| **Read** | See the workspace and browse all its datasources using supported read operations. |
| **Write** | Read and write across the workspace, configure connections, manage workspace users, create interfaces and manage workflows. |

Removing a direct workspace assignment can leave access through a role, wildcard or separate datasource grant. Check all three before assuming access was removed.

For a narrower [bootstrap](/deploy/initial-config) grant, use a workspace slug and the exact datasource name. This user or role fragment gives read access to one source and makes the workspace visible.

```json
{
  "access": [
    { "project": "analytics", "dataSource": "Reporting", "level": "read" }
  ]
}
```

Omitting `dataSource` grants the level across the workspace. A structured `write` grant for one source also covers its connection settings. For SQL access without connection management, use the raw `datasource.query` permission below.

## Datasource Permissions

Raw patterns use **IDs**, while structured bootstrap entries use slugs and names. Replace `{projectId}` and `{sourceId}` with the corresponding IDs. Include workspace visibility with an individual datasource grant.

| Grant | Effect |
| --- | --- |
| `project.view.{projectId}:read` | See the workspace. |
| `datasource.view.{projectId}.{sourceId}:read` | Browse one source. |
| `datasource.query.{projectId}.{sourceId}:write` | Browse and write data, including running arbitrary SQL and supported schema operations. |
| `project.manage.{projectId}.datasources.{sourceId}:write` | Also manage this connection's configuration. |
| `project.manage.{projectId}.datasources.*:read` | Browse all sources in this workspace. |
| `project.manage.{projectId}.datasources:write` | Manage all datasource definitions in this workspace. |
| `project.users.{projectId}:write` | Manage workspace membership. |
| `project.manage.{projectId}:write` | Manage the workspace and its datasources. |

Patterns support `*` as a wildcard. Without a suffix, a matching pattern allows both access levels. Use explicit `:read` and `:write` suffixes. The datasource read checks also accept the corresponding write grants. Reserve `*` for trusted administrators. Even `*:read` includes administrative reads.

## SQL access

| Operation | Required access |
| --- | --- |
| List tables, inspect columns and page through rows | Datasource read |
| Enter arbitrary SQL, a custom SQL sort expression or a raw `WHERE` filter | Datasource write |
| Open, save or run scripts and virtual views | Datasource write and access to the account's own entries |
| Create or drop tables, save grid edits, import rows, use manual transactions or download a table backup | Datasource write and driver support |
| Change connection settings or save virtual foreign keys | Datasource configuration management |
| Use [database administration](/guide/database-tools#database-administration) on a hosted server | Datasource write, `admin.users:write` and `STARQUERY_SQL_ADMIN=true` on a supported driver |

The structured browser returns up to 1,000 rows per page. The SQL console requires write access even for a `SELECT` because arbitrary SQL can have side effects. A console-only datasource has no read-only table browser.

All users of a datasource share its database credentials. Restrict that account to the database privileges the team needs. The [Production label and masking settings](/guide/workspace#mark-a-production-workspace) are local preferences.

## Interfaces and workflows

- **Interfaces** start as private drafts. Workspace managers can create them. The owner needs management access to publish and share. Editors can save draft changes. Viewers and operators receive the published layout. See [Publish and share](/guide/interfaces#publish-and-share) for the operator exception that allows a published **Set column value** action with read access.
- **Workflows** require workspace management access to create, change or delete. A user can see a workflow only with access to every block. Execution uses the caller's permissions. SQL, CQL, document inserts, Redis writes, Elasticsearch indexing, Convex mutations and actions, and object uploads require write access on their respective targets.
- **Desktop agent** tools use the current account and the selected [workspace access settings](/guide/mcp#control-access). Full access changes when approvals appear. Existing server permissions still apply.

## Administration and API keys

`admin.access:read` opens **Administration**. Changes to users, roles and API keys use `admin.users:write`, `admin.roles:write` and `admin.apiKeys:write` respectively. Hosted administration requires at least one enabled administrator to remain.

1. In **Administration → API keys**, choose **Create API key**, pick an active owner and enter a name.
2. Leave **Expires in days** blank for the [server default](/reference/configuration#auth), enter a positive lifetime or use `0` for no expiry. Copy the token when shown. It is displayed once.
3. Send it as `Authorization: Bearer <token>` to the hosted API. Each request uses the owner's current permissions. For example, `GET /api/projects` returns that account's visible workspaces.
4. Check **Last used** and **Expires** in the list. Revoke unused keys. For a [declaratively provisioned key](/deploy/initial-config#later-changes), remove its bootstrap declaration as well to prevent recreation at startup.
