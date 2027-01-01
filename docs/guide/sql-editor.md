# SQL editor

Right-click a SQL datasource and choose **Run SQL**. You need [datasource write access](/reference/permissions#sql-access) to use the console, including for a `SELECT`. Readers can use the [table browser](/guide/tables-and-results) where the driver supports it.

## Run one statement or a script

| Action | Shortcut | Scope |
| --- | --- | --- |
| Run selection or current statement | **Cmd/Ctrl+Enter** | The highlighted SQL or the statement at the cursor |
| Run all | **Cmd/Ctrl+Shift+Enter** | All statements in the editor, in order |
| Save | **Cmd/Ctrl+S** | The entire editor, including text outside the selection |
| Format | **Shift+Alt+F** | The selection or the whole editor |
| Open definition | **F12** or **Cmd/Ctrl+click** | A recognized table or column |

With **Inline query actions** enabled in [settings](/guide/workspace#settings-and-privacy), use **Run** above a statement to execute just that statement. Check the elapsed time and select the corresponding result when a script returns multiple tables. If a statement fails, inspect the error and the highlighted position where the driver supplies one.

The editor suggests columns from aliases and local queries, functions, snippets and joins from known relationships. Hover over a recognized name to see column types and primary keys. Open its definition to inspect the columns or choose **Open table**.

## Parameters and cancellation

Use `:name` for a value that varies between runs. This example works with the [sample workspace](/guide/development#run-the-sample-workspace).

```sql
-- @param customerId number = 1
SELECT order_number, status
FROM orders
WHERE customer_id = :customerId
ORDER BY order_number;
```

Run the whole statement, including the comment, to start **Query parameters** with a numeric default of `1`. The sample returns `SQ-1001` and `SQ-1003`. Repeated occurrences of `:customerId` share one input. Choose **Text**, **Number**, **Boolean**, **Date** or **Null**. A declared default takes precedence over a previous input in the tab.

Parameters bind values through the driver. Keep table and column names in the SQL. Avoid secrets in `@param` comments because the comments are part of the saved text and query history.

**Cancel** asks the driver to interrupt the active statement and stops the rest of the batch. MySQL, MariaDB, PostgreSQL and CockroachDB need a second connection and permission to interrupt the query. SQLite runs ordinary batches in an isolated process. Cassandra has no server cancellation action. Previously committed changes remain in the database.

## Virtual views and scripts

Choose **Save** in a console or right-click the datasource and choose **New virtual view** or **New script**. The corresponding sidebar group appears after you save its first entry. Use **+** beside the group to add another.

| Entry | What you save | When it runs |
| --- | --- | --- |
| Virtual view | One `SELECT`, optionally starting with `WITH` | Select its name to fetch current results. The sidebar pencil opens the editor without running. |
| Script | One or more statements | Select its name to open the editor. Choose **Run current**, **Run selection** or **Run all**. |

A virtual view stores SQL only. It creates no database object and keeps no result rows. Selecting a view with unsaved edits opens the draft. Reopening a closed tab also leaves execution to you.

Use the editor pencil to rename or **Save a copy**. Deleting a saved entry leaves the text in the editor as an unsaved draft. The server stores entries per account and datasource. An unauthenticated local server has one shared collection. Deleting a datasource removes its saved entries.

## Snippets and history

Choose **SQL snippets** to insert a template or create your own. For example, save `SELECT * FROM #{table} WHERE #{column} = :value` with the shortcut `byvalue`. Insert the snippet, replace the two editor placeholders using **Tab** and **Shift+Tab**, then run it to supply the bound `:value`.

**Query history** searches SQL text and status for this connection. Select an entry to reopen its SQL in a new tab. **Clear history** removes entries for the current scope. History keeps up to 250 recent queries on this device, including timing and status. Form values and database error messages are excluded. Existing history entries lose their error messages when the updated app opens. SQL literals and comments remain part of the stored text. [Privacy settings](/guide/workspace#settings-and-privacy) control recording.

## Explain a query

Select a single statement and choose **Explain**. Click nodes in the plan to expand or collapse branches and inspect details. Estimated rows and costs depend on what the database returns. The command uses the driver's `EXPLAIN` variant, without adding `ANALYZE`.

Explain is available for PostgreSQL, MySQL, MariaDB, SQLite, DuckDB, CockroachDB and ClickHouse. The database decides which statements it can explain.

## Manual transactions

PostgreSQL, MySQL, MariaDB, SQLite, DuckDB and CockroachDB offer a transaction menu. To try it on the sample store, keep all steps in the **same SQL tab**.

1. Choose **Auto-commit → Begin transaction**.
2. Run `UPDATE products SET stock = stock + 1 WHERE sku = 'LAP-14-PRO'`.
3. Run `SELECT stock FROM products WHERE sku = 'LAP-14-PRO'` in that tab to inspect the pending value.
4. Choose **Transaction → Rollback** to discard the example change. Use **Commit** only when you intend to persist changes.

Use **Add savepoint** before a change to return to that point without losing earlier work. DuckDB omits savepoints. After a statement error, roll back or return to an existing savepoint before continuing. Cancellation or connection loss can close the transaction.

Manual mode accepts queries and data changes. Use the menu for transaction control and finish the transaction before running schema changes or a restore. Other tabs, grid saves and workflows use separate requests. Closing the tab requests a rollback. The server rolls back idle transactions after ten minutes.

## Result pages

Paging reads a cached snapshot of the result. Moving between pages or choosing [Export all](/reference/exports#which-rows-are-included) never replays the SQL. Run the query again when you need fresh data.

Each backend process shares a 64 MiB snapshot cache across queries. Snapshots expire after ten idle minutes and can be evicted sooner. If the result exceeds the limit, select fewer columns, filter or aggregate in SQL. **Check for committed changes before retrying a batch** because execution may have finished before the size error.

With multiple backend replicas, route queries, page requests, transaction operations and cancellation to the same process. See [Hosted configuration](/deploy/hosted-configuration).
