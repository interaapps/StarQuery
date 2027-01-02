# Workspace

A **server** holds the StarQuery accounts and workspaces you can access. Each **workspace** groups datasources, [interfaces](/guide/interfaces) and [workflows](/guide/workflows). The API, bootstrap JSON and permission patterns call a workspace a `project`.

## Find a table or action

Press **Cmd/Ctrl+K** or choose **Command palette** in the sidebar. Type a datasource name and a table name together to narrow the results. Use the arrow keys and **Enter** to open a match.

The palette searches open tabs, available actions, SQL table names and resources from MongoDB and Elasticsearch. For example, type `schema postgres` to open **Schema explorer** for a PostgreSQL connection. Use a datasource's own browser to search inside records.

On desktop, **Ask agent** opens the [agent](/guide/mcp) beside your work. **Open agent tab** gives the conversation a full tab.

## Work with tabs

- Use the collapse icon next to **Search** in the sidebar or **Cmd/Ctrl+Shift+J** for **Zen mode**. Tabs, split panes and the agent stay open. Use the expand icon at the top left or **Esc** to restore navigation.
- Drag a tab to reorder it. Right-click and choose **Pin tab** to keep it on the left when closing other tabs.
- With at least two tabs open on a wide screen, choose **Split view**. Drag the divider to resize the panes or double-click it to give them equal space. Choose **Close split view** to return to one pane.
- Use **Reopen closed tab** in the palette or **Cmd/Ctrl+Shift+T** to recover up to 25 recently closed tabs in the current workspace session. SQL text can be restored. Previous results, discarded grid edits and open transactions cannot.
- On small screens, use **Explorer** to open a datasource and **More table tools** to reach actions that do not fit in the table toolbar.

Pinning a tab keeps the editor open. To keep a copy of the loaded rows for comparison, use [Pin result](/guide/tables-and-results#compare-two-results).

[![PostgreSQL query and results next to the Inventory dashboard in Split view](/screenshots/split-view.png)](/screenshots/split-view.png)

## Share a StarQuery link

Right-click a table, resource or interface tab and select **Copy StarQuery link**. A workflow has a link action in the sidebar. For a specific saved SQL table row, right-click a cell and choose **Copy StarQuery row link**. Row links contain primary key values. Review the name, path and keys before sharing.

Choose **Cmd/Ctrl+K → StarQuery links** to open a link, inspect its destination or copy a web link in the browser. The recipient needs the same server, workspace and permissions. Opening a row uses a filtered lookup, which requires SQL write access. Links omit editor SQL and filters. A workflow link opens the editor or run dialog for review.

## Check the connection

Open the status dot in the tab bar for **Connection health**. StarQuery Desktop skips this indicator and its periodic checks for the built-in **Local computer** server. StarQuery tracks server response times while the app is visible. Choose **Check now** to test the current datasource or enable monitoring every 30 seconds. A probe connects and runs a small query, sends a Redis ping or lists resources. HTTP endpoints require an explicit request.

## Mark a production workspace

Open the workspace menu and choose **Edit workspace** or **Workspace settings**. Set **Environment** to **Default**, **Development**, **Staging** or **Production**. The choice applies to every datasource in that workspace on this device. Other clients can have a different label.

**Production** prompts you to review actions such as running SQL, committing a transaction, saving grid edits, applying schema changes and deleting objects. Check the datasource and statement before choosing **Continue on production**. The [desktop agent's full access mode](/guide/mcp#control-access) has its own confirmation when enabled.

Environment labels are client preferences. Use [server permissions](/reference/permissions) and database privileges to control who can make changes.

## Settings and privacy

Open **App settings → General** to choose the default rows per page (25 to 1,000), SQL font size and inline query actions.

Under **Privacy**, you can pause **Query history** or enable **Data masking**. Enter comma-separated fragments in **Column name contains**. Matching ignores case, spaces, underscores and hyphens. For example, `api_key` matches `customerApiKey`.

Masking hides matching values in SQL grids, clipboard copies, result exports and new agent row samples. It also pauses history recording and clears the pinned comparison when masking settings change. Existing history and chats remain on the device.

::: warning Before sharing data
SQL text, error messages, nested fields and [table backups](/guide/database-tools#backup-and-restore) can contain the original values. Hiding or masking a column changes its display. The connected account can still retrieve the underlying data.
:::

## Where your work is saved

| Item | Location and scope |
| --- | --- |
| Connections and virtual foreign keys | Server metastore, shared through the workspace |
| Scripts and virtual views | Server metastore, per account and datasource |
| Interface drafts, publications and workflows | Server metastore, subject to [access rules](/reference/permissions#interfaces-and-workflows) |
| Query history and custom snippets | Local client storage, filtered by account, server, workspace and datasource |
| Environment labels and grid preferences | Local client storage |
| [Saved agent chats](/guide/mcp#chat-history-and-privacy) | Desktop IndexedDB, per server, workspace and account |
| Closed tabs and pinned results | Current workspace session |
| [Manual transactions and result pages](/guide/sql-editor#result-pages) | Temporary state in the backend process |
