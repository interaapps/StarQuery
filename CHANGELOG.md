# StarQuery changelog

## Unreleased

Changes since [v0.1.0-alpha](https://github.com/interaapps/StarQuery/releases/tag/v0.1.0-alpha).

### Before upgrading

- **Desktop** — Install the first release with update support manually if you run StarQuery 1.0.0 or earlier. Keep the same installation type. For servers, [back up the metastore](docs/deploy/upgrading.md#back-up-the-metastore) before replacing the container.
- **SQL permissions** — Read access lets users browse tables and inspect columns, with up to 1,000 rows per page. The SQL console now requires datasource write access even for `SELECT`. The same applies to raw `WHERE` filters, custom SQL sort expressions and saving SQL. Review [role permissions](docs/reference/permissions.md) before upgrading.
- **Local servers** — Local mode only accepts loopback addresses for `HOST`. If the frontend runs on a separate origin, add its exact origin to `STARQUERY_CORS_ALLOWED_ORIGINS`. The wildcard is available only in hosted mode.
- **OpenID Connect** — Configure the provider to send the boolean claim `email_verified: true` for new accounts and email-based account linking. Existing subject links continue to work. See the [OIDC guide](docs/deploy/oidc.md).
- **Request limits** — JSON requests and object uploads default to a 100 MB limit. Adjust `STARQUERY_REQUEST_BODY_LIMIT` for larger uploads. Authentication JSON has a separate 16 KiB cap.

### SQL editor and tables

- Save scripts and virtual views in the datasource sidebar with **Cmd/Ctrl+S**. Opening a virtual view runs its query against current data without creating a database object. Opening a script lets you edit it before running all or part of it.
- Use named parameters such as `:customerId` with typed inputs and optional defaults. Repeated names share one value.
- Cancel an active statement and stop the rest of the batch on supported drivers. Previously committed statements stay committed. See [driver requirements](docs/guide/datasources.md#parameters-and-cancellation).
- Run the current statement or all statements, use snippets and local query history, jump to definitions and inspect execution plans. [SQL editor](docs/guide/sql-editor.md)
- Use tab-scoped manual transactions and savepoints on supported drivers. Paging and exporting cached results never replays SQL.
- Page through query results and select large ranges more smoothly with virtual scrolling and selection caching.
- [Import CSV, TSV or JSON](docs/reference/exports.md) into a table draft. Hide, reorder or freeze columns, highlight structured values and link cells to records or files in other datasources.
- Paste spreadsheet rows into editable tables, review column mappings and save the changes. Copy a single-column selection as a SQL `WHERE IN` clause.
- Explore schemas, inspect database objects, preview schema changes and generate SQL from tables or rows.
- [Back up and restore selected tables](docs/guide/database-tools.md#backup-and-restore) on PostgreSQL, MySQL, MariaDB and SQLite.

### Workspace and results

- Find actions in the command palette, drag tabs to reorder them and pin tabs to keep them open during bulk close. **Cmd/Ctrl+Shift+T** reopens up to 25 closed tabs per workspace session, including SQL text. Previous results and discarded grid edits are excluded.
- Open two tabs in split view. Label workspaces by environment and get a confirmation prompt for guarded actions in production.
- Mask sensitive SQL columns in the grid, clipboard copies, result exports and new agent row samples. Masking pauses local query history.
- Inspect cells and nested JSON, chart results, or pin a result and compare it with another by row position or matching column.
- Generate code from table metadata or sample result rows.
- Removed the extra Windows title bar.

### Interfaces, workflows and the desktop agent

- Build [multi-page interfaces](docs/guide/interfaces.md) with linked tables, filters, charts, forms and row actions. Save drafts, publish versions and assign viewers, editors or operators.
- Connect on-demand [workflows](docs/guide/workflows.md) across datasources with inputs, variables, conditions, transformations and per-row actions. Linked buttons use the latest saved workflow.
- Use the [desktop agent](docs/guide/mcp.md) with local or hosted projects. [Choose a provider](docs/guide/electron.md#connect-the-desktop-agent) from Codex, Claude Code, OpenCode and Antigravity. Review proposed actions, build charts and save conversations on the device. Each chat uses a private MCP endpoint.
- StarQuery can now find Claude Code through Claude Desktop on macOS and Windows. On macOS, StarQuery resolves Codex symlinks before launch to prevent a sandbox error when starting a chat.
- Install Codex, Claude Code or Antigravity from **Settings → Providers** or a new chat on macOS, Windows and Linux. Sign in through the browser and StarQuery reconnects automatically.

### Datasources and connections

- Added Convex support and SSH tunneling for supported connections.
- **Redis** — Run commands in the query console, browse keys by prefix and inspect remaining TTL and memory usage.
- **MongoDB** — Create and drop collections from the sidebar, preview aggregation pipelines stage by stage and inspect field frequencies. Watch live changes on replica sets and sharded clusters.
- **Elasticsearch** — Build filters in the editor, explore a time histogram and inspect mappings, aliases, index health and shards.
- **S3-compatible storage** — Browse images in a gallery, compare object versions and restore a previous version as a new current version in versioned buckets.

### Deployment and administration

- Manage desktop updates in [Settings → Updates](docs/guide/electron.md#desktop-updates). Hosted administrators can check the server version and follow the [Docker upgrade guide](docs/deploy/upgrading.md).
- Provision users, roles, API keys, projects and datasources from JSON at startup with `STARQUERY_BOOTSTRAP_CONFIG_PATH`. Startup applies changes in one transaction and retains omitted records.
- Build a configuration with the [initial config generator](docs/deploy/initial-config.md) or start from the [example file](examples/bootstrap.json). A [Docker Compose override](docker-compose.bootstrap.yml) is included. Check the loaded configuration under **Administration → Bootstrap**.
- Added SQLite and MySQL metadata migrations for saved SQL, interfaces and workflows. Saved SQL belongs to a datasource and account. Unauthenticated local sessions share one collection.
- Search and filter users, roles and API keys. Configure [login attempt limits and OpenID state lifetime](docs/reference/configuration.md#auth).
- Opt in to [database administration](docs/guide/database-tools.md#database-administration) for PostgreSQL and MySQL with `STARQUERY_SQL_ADMIN=true`.
- Start a [development workspace](docs/guide/development.md#run-the-sample-workspace) with admin and reader accounts and five seeded datasources.
