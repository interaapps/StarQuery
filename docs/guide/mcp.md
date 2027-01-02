# MCP and the desktop agent

StarQuery Desktop includes a Model Context Protocol (MCP) server. It gives the provider you select tools to inspect your project, query data, draw charts and work with interfaces and workflows. All providers are optional. StarQuery starts and configures the server when you connect the agent.

## Can I connect an external MCP client?

**Only sessions started by StarQuery Desktop can connect.** Each desktop chat has a private, temporary endpoint. StarQuery provides no persistent MCP URL or API key for a separately launched CLI or editor. The browser app and the hosted backend do not expose an MCP endpoint.

You can still use the desktop agent with a project on a [hosted server](/deploy/hosted). Open that server and project in StarQuery Desktop. The MCP server runs on your computer and uses your signed-in StarQuery account for project requests.

## Try it in StarQuery Desktop

1. Follow [desktop setup](/guide/electron#connect-the-desktop-agent) for **Codex**, **Claude Code**, **OpenCode** or **Antigravity CLI**. You only need the CLI you choose.
2. Select it in **Settings → Providers** and check the connection status.
3. Open a project and click the sparkles icon in the tab bar. Keep **Workspace** and **Suggest** selected. Type `@` to choose a table.
4. Ask “Inspect this table’s columns and draft a query that counts rows by status. Leave it in the chat for review.”

The agent can read the schema with `get_table_schema` and show an editable draft with `propose_query`. If you then ask it to run the query, review the datasource and SQL before choosing **Run once** or **Decline**.

## Work with a chat

Use **Cmd/Ctrl+K → Ask agent** to keep a query and a chat side by side. **Open as tab** and **Dock right** move the current chat. Choose the model and reasoning level in the composer where available. In **Settings → Agent defaults**, StarQuery remembers model and reasoning preferences separately for each provider. Custom instructions apply across providers.

- Type `@` to find a datasource, table, saved query, open SQL editor, result, interface or workflow. Use the arrow keys and **Tab** or **Enter** to insert a reference. In **Attachments** mode the list is limited to attached items.
- Type `/` to insert an editable prompt such as `/sql`, `/schema`, `/chart`, `/compare`, `/dashboard` or `/workflow`. Edit the text before sending. For example, use `/chart` with the sample `products` table and ask for total stock by category.
- Use the paperclip for a schema, **Ask agent about selection** for grid cells or the star in a SQL editor for its selection or full text. Click an attachment to review it. Each message can include up to 10 attachments within 64 KiB, one SQL text and a selection of up to 100 rows by 100 columns.
- Use **Open in editor** to work on a SQL draft. For a chart, choose **Edit** and **Apply changes**, or click a point to inspect its rows. Charts based on samples cover only those rows. For complete totals, ask for a grouped query.
- Preview JSON, CSV, TSV, Mermaid, HTML or SVG beside the source. HTML and SVG previews are static. CSV and TSV use the first row as headers and offer **Chart**.

Use `/chart` for one interactive graph in the chat and `/dashboard` for a native Interface draft. Mermaid previews support zoom in, zoom out, drag to pan and a percentage button to reset the zoom.

You can run up to four chats at once. Open **Usage** for session token counts and any limits or reset times reported by the provider. The compact percentage shows your remaining allowance. Reconnecting can reset the session count.

[![Desktop agent beside a PostgreSQL query with the workspace mention menu open](/screenshots/agent-context.png)](/screenshots/agent-context.png)

## Control access

The composer has two separate controls. **Workspace** and **Attachments** determine what the agent can inspect. **Suggest** and **Full access** determine when StarQuery asks for approval.

| Scope | Data available to the agent |
| --- | --- |
| **Workspace** | Permitted sources in the active project, subject to **Settings → Workspace access**. Picking a datasource gives the agent a focus. Other permitted sources remain in scope. |
| **Attachments** | The SQL dialect and the schemas, cells or SQL you attach to the message. The agent can still draft SQL and chart attached cells. Live workspace tools are disabled. |

**Suggest** is the default. The agent can inspect enabled data without asking on every read. StarQuery asks before sending HTTP requests, running SQL, saving interface drafts, saving or running workflows, and linking workflows to buttons.

In **Suggest**, every request through the StarQuery datasource API and every change to local column relations needs separate approval. Inspect the method, target and payload before accepting. Manage both capabilities in **Settings → Workspace access**. The API tool uses the current project and a catalog of datasource routes. It cannot select another server or call account and administration routes.

**Full access** allows those actions automatically for the current workspace chat session. Your [datasource permissions](/reference/permissions#sql-access) and workspace settings still apply. Arbitrary SQL requires write access even for a `SELECT`. In a **Production** project, StarQuery asks for confirmation when you enable full access.

Switching to **Attachments**, changing projects or environments, switching or disconnecting the provider or restarting the app clears full access. Stopping a run cannot undo changes already made.

::: warning What the model can see
The local agent can send prompts and tool results to the model provider. In **Settings → Workspace access**, review **Read open SQL editors**, **Read table and result samples**, **Interface drafts** and **Workflows**. Editors and drafts can contain unsaved text. **Rows shared per result** defaults to 25. Start a new chat if previously shared data should stay out of the next conversation.
:::

## Chat history and privacy

Open **Chat history** to search, pin, rename or delete conversations. **Settings → Privacy → Save new chats** is on by default. StarQuery stores saved conversations, drafts, shared attachments, charts and displayed results locally in IndexedDB by server, workspace and account. StarQuery adds no separate encryption to this storage.

Turning off **Save new chats** makes new conversations temporary. Existing chats stay on the device. Temporary chats are discarded when you leave the workspace or quit.

When you switch providers, earlier replies remain visible in the chat. StarQuery only replays recent messages and SQL drafts from the same provider and scope. Claude Code and Antigravity receive this context on each turn. StarQuery does not automatically reattach old result rows or repeat pending executions. Your CLI and model service may have their own storage policies.

[Data masking](/guide/workspace#settings-and-privacy) covers matching columns in new row samples. Review attachments, SQL literals and nested fields before sending them. Changing scope limits future tool calls. Earlier messages and tool results can remain in the conversation context.

## Tool reference

### Chat tools

These work in both scopes. Attached data and chart datasets are available to tools for the current message.

| Tools | Purpose |
| --- | --- |
| `list_context` | Check the dialect, attachments and available datasets. |
| `describe_table`, `inspect_selection`, `read_sql` | Read an attached schema, selected cells or a SQL snippet. |
| `propose_query` | Show a SQL draft without executing it. |
| `render_chart` | Chart selected cells or a dataset returned by another tool. |

### Workspace tools

| Tools | Purpose |
| --- | --- |
| `list_workspace` | Discover accessible datasources, capabilities, open tabs, interfaces and workflows. |
| `list_tables`, `get_table_schema` | Find SQL tables and inspect columns, types and primary keys. |
| `sample_rows`, `read_result` | Sample a table or inspect a loaded SQL result page. Charts based on samples cover only the shared rows. |
| `list_resources` | Browse resource names, kinds and paths, for example objects under an S3 prefix. |
| `list_saved_sql`, `read_saved_sql`, `read_editor` | Find saved scripts and virtual views, read their SQL or inspect an open editor. |
| `list_api`, `request_starquery_api` | Discover and call supported datasource operations, including document edits, object uploads, SQL table changes and Convex functions. |
| `request_redis` | Send a Redis data command. For example, `SET demo:1 "hello" EX 60` sets a one-minute expiry. |
| `read_column_relations`, `set_column_relation` | Inspect, add, replace or remove local column links for [Entity Explorer](/guide/tables-and-results#explore-a-record). |
| `request_http` | Send a configured [HTTP request](/guide/datasources#http-rest) by endpoint ID and named inputs. Use `list_resources` with the endpoint ID to inspect inputs. **Allow HTTP requests** applies to direct calls and workflow steps. Writes also require **Allow SQL execution, API and workflow writes**. Row sharing follows your sample settings. |
| `request_sql` | Run SQL on a writable datasource when **Allow SQL execution, API and workflow writes** is enabled. |
| `read_interface`, `create_interface`, `update_interface` | Inspect and edit [interface drafts](/guide/interfaces#build-with-the-desktop-agent). Publishing stays in the editor. |
| `read_workflow`, `create_workflow`, `update_workflow`, `run_workflow` | Inspect, save or run a [workflow](/guide/workflows#workflows-in-agent-chat). Saving a workflow does not run it. |
| `link_workflow` | Add a standalone button or a row or gallery action to an interface draft. Existing buttons use the latest saved workflow. |

## How the connection works

StarQuery communicates with the selected CLI over standard input and output. Codex uses its App Server, OpenCode uses the Agent Client Protocol (ACP), and Claude Code and Antigravity stream JSON events.

All four providers call the same StarQuery tools over Streamable HTTP. Each chat gets a random port on `127.0.0.1` and its own bearer token. The desktop app accepts tool calls only while it is processing a message for that chat. StarQuery supplies the connection for that session and leaves your global MCP configuration unchanged. No separate MCP process or hosted server configuration is required.
