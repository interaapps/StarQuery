# Workflows

A workflow connects blocks that read data, transform rows and perform actions. Run one on demand from the workspace or link it to an [interface button](/guide/interfaces#add-actions-to-rows-and-cards). Each run uses the current user's permissions for every datasource.

## Start with a customer lookup

In the [sample workspace](/guide/development#run-the-sample-workspace), sign in as the admin and choose **+ → New workflow**. Name it `Customer orders`.

1. Choose **Blocks**, select **Run SQL / CQL** and choose the PostgreSQL or MySQL datasource. The first block connects to **On demand**.
2. Enter this query. Leave `customerId` as an input so you can supply it at runtime.

```sql
SELECT order_number, status
FROM orders
WHERE customer_id = :customerId
ORDER BY order_number
```

3. Choose **Review & run**, supply `1` and run the workflow. On fresh sample data you should see `SQ-1001` and `SQ-1003`.
4. Choose **Save workflow**. The workflow is now available from **Workflows** in the sidebar.

## Run a workflow from a button

Open a [customer interface](/guide/interfaces#build-a-customer-browser) in the designer. Select the `customers` table and choose **Add action button → Workflow**. Pick `Customer orders`. Under **Row values**, choose **Row column** for `customerId` and select `id`. Choose **Apply button** and save the draft. In **Preview**, use the action on a customer row and check the input before running it.

Use **Ask when running** if the person clicking the button should enter a value. For a standalone button, choose **On click → Run workflow** and set **Row context** to the table or gallery supplying the selection.

::: warning A saved change can affect published interfaces
Each button loads the latest saved workflow. Editing a workflow can change a published button before the interface is republished. Preview and **Review & run** use live datasources. Review writes on a test connection first.
:::

## Build a workflow across datasources

Project managers can choose **+ → New workflow** in the sidebar. Name the workflow in the header. Drag a block onto the canvas and draw a wire from the right output of one block to the left input of the next. The first block connects to **On demand** automatically. Alternatively, select a block and click a tool to append it. Use **Incoming connection** in the inspector to change or remove a wire.

The following example assumes a store with paid orders and a separate warehouse with a `paid_orders` table.

1. Add **Run SQL / CQL** on the store with `SELECT id, status FROM orders WHERE id = :id`. The trigger accepts `id` from a button or prompts for it.
2. Connect **If / else** and compare the first row's `status` with `paid` using **Equals**. To handle a missing record, insert a **Has rows** check first.
3. Connect **Yes** to **Run SQL / CQL** on the warehouse. Enter `INSERT INTO paid_orders (order_id) VALUES (:order_id)`. Under **Parameter bindings**, choose the first SQL block for `:order_id` and enter `id` as the output column. Leave **No** unconnected to end that path.
4. Choose **Review & run** for a live run or **Save workflow** to reuse it from **Workflows** in the sidebar. A linked button loads the latest saved version on each click. Changes to a workflow can affect published interfaces immediately.

**Read table** and **Read resource** use the corresponding datasource browsers. For resources, enter a browser path, a MongoDB `database/collection` or an Elasticsearch index. Use **Run SQL / CQL** to filter or sort records. A SQL block passes along the result of its final statement. By default, bindings read the first row. Choose **Repeat → For each row** and bind a parameter to the chosen upstream block to run once per row. Empty batches skip that path. Repeating a truncated result or more than 100 rows is rejected before that block writes anything.

A workflow has up to 20 blocks. Each block has one incoming wire. Multiple outgoing wires run one path at a time in saved order. Conditions forward the incoming rows on the matching path. Cycles are rejected. **Stop** and errors prevent subsequent steps. Previously committed changes remain in the database, including changes made by earlier repetitions. There is no transaction spanning datasources.

## Variables and transformations

Click **Blocks** and search by action, datasource name or database type. Drag **Set variable** onto the canvas. For example, name it `country` and enter <code v-pre>{{region}}</code> as its value. Leave `region` as a workflow input or bind it to a column from a previous block. Connect the variable block to **Run SQL / CQL** and use `WHERE country = :country`. A Redis key such as <code v-pre>sales:{{country}}</code> and a MongoDB filter such as <code v-pre>{"country":"{{country}}"}</code> can reuse the same value.

A variable exists for the current run along its connected path. The whole placeholder preserves a scalar's type. A placeholder inside longer text creates a string. JSON field names stay fixed. SQL uses bound parameters. Use the binding selector to override a matching variable or choose another output field.

| Block group | Available actions |
| --- | --- |
| Database | Execute SQL or Cassandra CQL, read a table, browse a resource |
| Logic | Set a variable, choose a path with If / else |
| Transform | Filter, sort, limit, select columns, remove duplicates, aggregate into a single `value` |
| HTTP | **Read endpoint** for GET, HEAD and OPTIONS or **Send request** for POST, PUT, PATCH and DELETE |
| MongoDB | Find documents by filter or insert a document in `database/collection` |
| Redis | Get or set a string key. For **Set**, specify a positive **TTL in seconds** to set expiry in the same command. Leave it blank for a persistent key. |
| Elasticsearch | Search an index or index a document |
| Convex | Call a query, mutation or action with JSON arguments |
| S3 / MinIO | List objects, list versions or upload text at an object path |

For an [HTTP datasource](/guide/datasources#http-rest), select an endpoint. **Variables JSON** starts with the required inputs. For example, use <code v-pre>{"customer_id":"{{id}}"}</code> and bind `id` to a previous row. Omit keys to use saved defaults. The endpoint's response path determines the rows available to subsequent blocks. A failed request stops the run. **Read resource** lists endpoint metadata without sending a request.

Transformations operate on the preceding block's rows. Narrow results larger than 100 rows at the source. Blocks that can change data require write access. Review targets and parameters before running.

## Workflows in agent chat

On desktop, choose **Build with agent** in a new workflow, **Edit with agent** for a saved one, or type `/workflow` in the chat. Use `@` to select a workflow or interface. Try “Create a workflow to find sales by region. Link it to a Show sales button on each row of the Sales table in my dashboard. Map the region input to the country column.”

See [MCP and the desktop agent](/guide/mcp#control-access) for access settings. In **Suggest**, review the blocks, datasources and parameters before saving or running. Linking a button saves an interface draft. Publishing stays in the editor. In **Full access**, the agent can save and execute without individual approval. **Settings → Workspace access** controls workflow tools, interface drafts, writes and result samples. Changes to a saved workflow take effect on existing buttons immediately.

## Access and troubleshooting

- **A workflow is missing.** The server lists a workflow only if you can access every block. SQL and CQL always need write access, including for a lookup. See [Permissions](/reference/permissions#interfaces-and-workflows).
- **The editor reports a conflict.** Another save changed the revision. Reopen the current workflow before saving or deleting. Definitions can be up to 512 KiB.
- **A transform or repetition rejects the input.** Filter or aggregate in the source query so the complete result fits in 100 rows. Adding a downstream **Limit rows** block cannot recover a truncated input.
- **A run stopped after a write.** Inspect the affected records before starting again. A retry can repeat changes that already succeeded.
