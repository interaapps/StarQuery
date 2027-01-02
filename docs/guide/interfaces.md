# Interfaces

An interface is a set of pages in a StarQuery project. It stores layout and query definitions in the server's metadata database. Rows, current selections and filter inputs stay out of the saved layout.

## Build a customer browser

To follow along, open `customers` in the [sample workspace](/guide/development#run-the-sample-workspace) as the admin. You can also use your own table with a primary key.

1. Right-click the table in the sidebar and choose **Create interface**. Select **Admin** for a table and a linked detail panel. Alternatively, choose **+ → New interface** in the project sidebar and choose a blank page or a template.
2. Select the table, open **Fields & formatting** and choose display names, visible columns and formats. Select a row to see its details.
3. Choose **Find relationships** and select a single-column relationship to add a related table. For a manual connection, add a second table, select its datasource and table, choose the first table under **Connected to**, and match the selected key to a column on the second table. For the sample store, match `customers.id` to `orders.customer_id`.
4. Drag components by their handles and resize from the lower right. Click the canvas background for page settings. Use **+** beside the page names to add another page.
5. Choose **Save draft** or press **Cmd/Ctrl+S**. **Preview** uses live data. Creating, editing or deleting a record in preview changes the connected database. Undo and version history apply to the layout only.

Use **App mode** to hide workspace controls. Press **Escape** to exit.

## Build with the desktop agent

On desktop, choose **+ → New interface → Build with agent** in the project sidebar or **Edit with agent** in the dashboard toolbar. The **Interfaces** group appears once the first dashboard is saved. Try “Build a dashboard for orders with a status filter, a linked revenue chart and a detail table.” For an existing dashboard, select a widget and ask for a specific change.

In **Suggest**, expand **Review changes** to inspect the layout, then choose **Create draft** or **Save changes**. In **Full access**, the agent can execute SQL and save drafts automatically for this chat session, subject to your workspace settings. Both modes include unsaved edits in the open tab. Published versions and access stay unchanged. Choose **Open interface** to see live data. You can undo an accepted change in an already open editor and save again.

**Settings → Workspace access → Interface drafts** controls whether the agent can read layouts, including SQL and unsaved content, and propose changes. The model provider may receive this content. See [MCP and the desktop agent](/guide/mcp) for setup, tool access and approvals.

## Bind data

- **Table** reads a page with the current account's datasource permissions. Search, filters, charts, statistics, Kanban and exports work on loaded rows. The default page size is 100, with up to 1,000 SQL rows per request. For simple selected keys, writers can fetch matching SQL records across pages. Other connections match within the loaded page. Use aggregate SQL for whole-dataset totals.
- **Connected components** can reuse a table's filtered rows without a second request. Leave the datasource unset and select a table under **Connected to**. Details, image and JSON panels follow its selected row. To drive multiple widgets, connect each destination to the same filter.
- **SQL** and **Saved SQL / view** require datasource write access. Review the actual SQL before each execution. A named parameter such as `:customerId` can receive a selected field or filter input. Enter `customerId` without the colon. The last result supplies the widget. Personal saved entries remain scoped to their original account. Sharing an interface does not share those entries.
- **[HTTP](/guide/datasources#http-rest)** widgets load a configured read endpoint automatically. Supply fixed inputs or choose **Connected to** and **Send as variable** to pass a filter or a selected column. Inputs saved in a layout are visible to its readers. Keep credentials in the datasource. For writes, use **On click → Send HTTP request** on a button or add an **HTTP** row action. Map required inputs to columns or enter them during review.
- **Resources** use paths from the datasource browser. For MongoDB enter `database/collection`, for Elasticsearch enter an index, and for Redis leave the path empty to list keys. Image panels support HTTPS URLs and raster image previews from S3 or MinIO.
- **Buttons** can open record forms, apply a fixed field change, refresh data, navigate, export loaded rows, run reviewed SQL, download an object or delete a Redis key. Configure a confirmation, success notification and destination page as needed. Record editing and deletion require a primary key. Kanban moves update the grouping column after confirmation.

## Add actions to rows and cards

Select a table or gallery in the designer and choose **Add action button**. Set a label, style and optional confirmation message. Choose **SQL script** to enter SQL or copy a saved query. Choose **Workflow** to link an existing workflow or create one. **Save as workflow** converts inline SQL into a reusable block. Select **Apply button**, then save or publish the interface.

For example, a **Mark paid** button on the sample `orders` table can run the following statement. It changes a pending order in the connected database.

```sql
UPDATE orders SET status = 'paid' WHERE id = :id AND status = 'pending'
```

By default, `:id` gets its value from the clicked row's `id` column. Under **Row values**, choose a different column or **Ask when running**. Values are bound as parameters. Keep table and column names in the SQL itself. The confirmation screen shows the SQL, datasource and inputs before **Run now**.

For a separate **Button**, choose **On click → Run workflow** and optionally select a table or gallery under **Row context**. Select a record before clicking that button. Owners and operators can run these actions with their own datasource permissions. Any SQL block requires write access. Inline SQL and copied queries are part of the shared layout. Keep secrets out of them.

## Build a workflow across datasources

Use a [workflow](/guide/workflows) when a button needs several steps, a condition or more than one datasource. For example, a button on a customer row can pass its `id` to a query that loads the customer's orders. [Create a workflow and bind its inputs](/guide/workflows#run-a-workflow-from-a-button), then save the interface draft.

A linked button reads the latest saved workflow each time it runs. A change to that workflow takes effect on published buttons immediately. Restoring an older interface layout leaves the workflow definition unchanged.

### Variables and transformations

Use `:name` for SQL values and <code v-pre>{{name}}</code> in text or JSON blocks. The [workflow block reference](/guide/workflows#variables-and-transformations) covers available operations, types, branching and batch limits.

### Workflows in agent chat

On desktop, [build, edit or link a workflow with the agent](/guide/workflows#workflows-in-agent-chat). Review the affected datasource, inputs and interface before approving. Publishing stays in the interface editor.

## Publish and share

Project managers can create interfaces. A new draft is private to its owner. Without authentication, the local server has one shared identity. With authentication, choose **Publish** to assign roles to existing project members. The owner controls publication, sharing and deletion. Publishing and changing access require project management permission. The server keeps the latest eight publications. To restore one into the draft, open page settings and select a version. Publish again to make it visible.

| Role | Access |
| --- | --- |
| Viewer | Open the published version and interact with data using existing permissions |
| Editor | Open, change and save the draft, including restoring previous layouts |
| Operator | Use the published version and its approved actions |

**Set column value** grants operators with datasource read access permission to apply the published constant to **any row** of the chosen table by primary key. The server checks the current version, the publisher's project permissions and the operator's access. Filters and hidden fields are display settings, not access controls. Other mutations require existing datasource write permissions. Interface roles do not revoke access granted elsewhere in StarQuery.

Review SQL, button targets and image URLs before publishing. Avoid secrets in the layout. If another editor saved first, reopen the interface to load their changes or use **Save as private copy** if you have project management access.
