# Tables and results

Open a SQL table from the sidebar to browse live records. In a query tab, select the result you want to inspect. Both grids have tools for selecting cells, configuring columns, charting and comparing values. Edit records in an [editable table](/guide/datasources#sql).

Editing or deleting an existing SQL row requires a complete primary key. Tables without one still accept new rows and imports. On MySQL, saving multiple rows requires a transactional engine such as InnoDB. If a changed row no longer exists, refresh the table and review the draft before trying again.

## Browse and edit rows

1. Open a table and use the page controls to move through the records. Writers can right-click a cell and choose **Filter by value** or apply a SQL filter. Use **Shift+click** on a sort control to add another sort column where available.
2. Choose **Inspect cell** to read long text or explore nested JSON. Switch between **Preview** and **Raw** where available. To copy a single-column filter, select values and choose **Copy as → WHERE IN**.
3. In an editable table, use **Edit cell**, **Set NULL**, **Insert row**, **Duplicate row(s)** or **Delete row(s)**. You can also [import a file or paste spreadsheet rows](/reference/exports#import-rows).
4. Review the pending inserts, edits and deletions. Use **Discard row changes** for a single row or **Discard** for the table. **Save changes** writes the pending changes to the datasource.

A [manual transaction](/guide/sql-editor#manual-transactions) in a SQL tab does not include grid saves. To try out a change and roll it back, run it inside the same SQL tab as the transaction.

## Smart Clipboard and sample data

Right-click a selection and choose **Copy as** to copy SQL, CSV, JSON, Markdown, HTML, TypeScript, Python or Kotlin. For a single cell, choose **Base64**. In an editable SQL table, paste with **Cmd/Ctrl+V** to open **Smart Clipboard**. Check the detected JSON, CSV or TSV format, review column mappings and add the rows as drafts.

Choose **Generate fake rows** to prepare 1–500 drafts. StarQuery skips masked, read-only, auto-increment and defaulted columns. Check constraints, unique values and foreign keys before saving.

Use **Inspect cell** on binary data or switch to **Binary / Base64** for encoded strings. Inspect bytes as hex, UTF-8 or Base64, preview common images and PDFs, or download the bytes.

## Configure columns and links

Choose **Manage columns** or right-click a column header. Search for a field, hide or freeze columns, move them up or down and choose a syntax highlighter such as JSON, SQL or Markdown. Preview a few rows before choosing **Apply**. **Reset layout** restores the default layout.

**StarQuery relation** links a cell to another record or file in the same workspace. Select a target datasource and configure the lookup. These links change how you navigate. They create no foreign key in the database.

| Example | Configuration |
| --- | --- |
| Open a customer from `orders.customer_id` | Choose a SQL connection, table `customers` and column `id`. The filtered lookup requires write access on the SQL target. |
| Look up a Redis profile by ID | Choose Redis and set **Key template** to <code v-pre>user:{{value}}</code>. |
| Open an object by filename | Choose S3 or MinIO and set **Object path** to <code v-pre>starquery-demo/reports/{{value}}</code> for a cell containing `inventory.csv`. |
| Find a document | Choose the MongoDB collection or Elasticsearch index and its lookup field. Enable **Use ObjectId** for a MongoDB ObjectId. |

Use **Insert value** to include the cell, a JSON field or a different column from the same row. Apply the settings and use **Open linked value** on a cell. Masked columns have no previews or links. For links based on database constraints or virtual foreign keys, see [Schema explorer](/guide/database-tools#schema-explorer).

## Explore a record

Right-click a cell and choose **Explore entity** to see related records. The explorer combines incoming and outgoing SQL relationships with local links. Under **Manage columns**, one ID can point to several targets, such as a customer record, a Redis profile and an object path.

Choose **Follow ID** to keep a snapshot of the row in the tab bar while you navigate. **Refresh previews** loads up to five rows per related resource using the snapshot values. Open HTTP links individually. To use changed IDs, follow the updated row again.

## Join tabs, map points and browse dates

Open **Result views** in the grid toolbar. These views use loaded rows.

- **Join tabs** matches a column in each of two open grids. You can also drag another tab onto the result tools. Choose Inner, Left, Right or Full. Keys must have matching types. Nulls never match. Duplicate keys produce every pair. Results are limited to 10,000 rows or 500,000 cells.
- **Map view** plots latitude and longitude columns or GeoJSON using local country boundaries. It checks the first 5,000 rows. Select a feature to inspect its row.
- **Calendar view** groups ISO dates or Unix timestamps by day. Choose a date field and label, then select a day to inspect its rows.

## Compare two results

1. Run a query with a unique key such as `sku`. Choose **Pin result** in the toolbar.
2. Run a second query or open a table, then choose **Compare results**.
3. Under **Match by**, pick a shared column with unique, non-null scalar values on both sides. Use **Row position** when both results have the same ordering and no suitable key.
4. Review added, removed and changed rows. Use **Clear pin** to release the comparison or pin another result to replace it.

Comparison uses a copy of the loaded page on each side. A row outside one page can appear as added or removed. For a reliable comparison, use matching filters and page ranges. Switching server or workspace clears the pin.

## Charts

Open the chart icon in a table or query toolbar. To visualize a specific range, select cells and choose **Chart selection** from the context menu. The editor starts with the visible page or the selected range. **Load all pages** uses a cached SQL result when available. For SQL tables with up to 50,000 matching rows and no pending edits, it reads the table again with the applied filter and sort. **Current page** returns to the original page. For larger tables, aggregate in SQL first.

- Choose columns, horizontal bars, lines, areas, pie, donut, scatter or a histogram. **Auto** suggests a configuration from the column values.
- Choose **Sum**, **Average**, **Median**, **Minimum**, **Maximum**, **Count rows** or **Count distinct**. Dates can be grouped in UTC by day, Monday-based week, month, quarter or year. Numeric calculations skip null and non-numeric values.
- Add measures or split a measure by a category with up to ten values. For a top ten, select **Highest first** and set **Limit** to 10. Aggregation and sorting happen before the display limit of 2,000 points.
- Use **Values** to inspect the plotted values. Click a data point to see its source rows. PNG downloads the chart and CSV exports its plotted values.
- In the desktop app, **Attach values** adds the plot to an agent draft. **Attach rows to chat** shares the rows behind a data point. Normal attachment limits apply, including 100 rows. Review the attachment before sending.

## Generate code or SQL

**Generate code** uses table metadata or infers types from up to 500 result rows. Choose a model name and a target such as a TypeScript interface, Zod schema, Prisma model, Drizzle schema, Kotlin data class, Java entity, Go struct or Python Pydantic model. Review optional fields, keys, related models and numeric precision. The Drizzle template targets PostgreSQL.

For SQL, right-click a table and choose **Generate SQL** to open a template in a new editor. From the table grid, **Generate SQL** can include selected row values. Review the generated statement, especially key predicates, before running it. `UPDATE`, `DELETE` and `UPSERT` templates require primary keys. Available operations depend on the driver.
