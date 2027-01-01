# Database tools

Right-click a SQL datasource to open **Schema explorer**. With datasource write access, connections that support table browsing also offer a **Database tools** submenu.

## Schema explorer

Search by table or column name, drag tables to rearrange them, and zoom to inspect a relationship. Use **Arrange** to lay out the visible tables, **Refresh schema** to reload metadata or the open button on a table to browse its rows.

StarQuery combines configured virtual foreign keys with catalog relationships where supported. Reading the catalog through SQL requires write access in StarQuery. If only configured relationships appear, check your permissions and driver support.

**Database tools → Object explorer** searches tables and other database objects by name and kind. Depending on the engine, it can also show views, sequences, functions, procedures, triggers, indexes or events. Choose **Open definition in editor** where the database returns SQL. This opens a draft for review.

## Create or edit a table

1. Right-click a datasource and choose **Create table**, or right-click an existing table and choose **Edit table**.
2. Edit columns and the available keys, indexes or constraints. The driver determines which sections you can change. **Undo** and **Redo** apply to the draft.
3. Expand **SQL preview** and check the statements, especially dropped columns. Use **Copy SQL** to review them separately.
4. Choose **Create table** or **Apply changes** to submit the changes. If a batch fails, inspect the database before retrying. Some engines commit schema changes immediately.

A **virtual foreign key** describes a relationship in the StarQuery datasource configuration. Saving one requires permission to change that configuration. It helps navigation and join suggestions without enforcing referential integrity. For a link to a different datasource, configure a [column relation](/guide/tables-and-results#configure-columns-and-links).

## Backup and restore

**Database tools → Backup & restore** is available for PostgreSQL, MySQL, MariaDB and SQLite. Use it to move a small set of tables between databases using the same driver.

1. Select the tables and choose **Schema and rows**, **Schema only** or **Rows only**. Leave **Gzip** enabled for a compressed `.sql.gz` file.
2. Choose **Download backup**. A backup can include up to 100 tables, 20,000 rows per table and 16 MiB of SQL in total. Compression happens after generation.
3. Open **Backup & restore** on the target connection. Prepare an empty schema for a schema restore, or compatible empty tables for **Rows only**.
4. Choose **Review backup for restore** and select a trusted StarQuery `.sql` or `.sql.gz` backup for this driver. The file opens in a new tab. Inspect the SQL and target, then choose **Review restore** and confirm to run the **entire script**. Finish any manual transaction in that tab first.

::: warning Backups contain unmasked values
Grid masking does not apply to backups. Protect downloaded files. The backup covers selected tables only. For complete recovery, including accounts, routines, triggers, custom dependencies and exact sequence state, use database-native backup tools. Back up the [StarQuery metastore](/deploy/hosted-configuration#metastore) separately.
:::

## Database administration

To enable **Database tools → Administration** for **PostgreSQL and MySQL**, start the backend with `STARQUERY_SQL_ADMIN=true`. The setting is off by default. Hosted users need both datasource write access and `admin.users:write`. The database connection must also have the privileges for each operation.

| Section | What you can do |
| --- | --- |
| **Sessions** | Inspect active sessions and request cancellation of a query. |
| **Lock inspector** | Find waiting and blocking sessions. |
| **Storage** | Inspect table storage on this connection. |
| **Users & roles** | Create a locked account or choose **Manage** to enable or disable login and change table grants. Configure credentials in the database before enabling login. |
| **Permissions** | Inspect direct table grants visible to the connection. Supported grant and revoke operations cover `SELECT`, `INSERT`, `UPDATE` and `DELETE`. |

These controls affect database accounts. Manage StarQuery users and roles in [Administration](/reference/permissions). Disabling the database tools leaves the SQL console's database privileges unchanged.
