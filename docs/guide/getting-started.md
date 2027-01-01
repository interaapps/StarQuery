# Getting Started

StarQuery connects a workspace to one or more [datasources](/guide/datasources). You can browse tables and files, run queries, and turn results into charts or shared interfaces.

| I want to… | Start here |
| --- | --- |
| Open a local SQLite or DuckDB file | Start [StarQuery Desktop](/guide/electron) and choose **Local computer**. |
| Join an existing team | Open the team's StarQuery URL or use **Add server** in the desktop app. Sign in and select a workspace. |
| Run a server with my own data | [Start the Docker image](#start-a-server-with-docker). |
| Try the current code with sample data | Start the [development stack](/guide/development#run-the-sample-workspace), then [chart the sample inventory](#chart-the-sample-inventory). |

## Start a server with Docker

```bash
docker run -it --rm \
  -p 127.0.0.1:8080:8080 \
  --add-host=host.docker.internal:host-gateway \
  -v starquery-data:/var/lib/starquery \
  interaapps/starquery
```

Open `http://localhost:8080`. On an empty server, choose **Create admin account** after entering your details. If the server already has users, sign in with an existing account.

The image serves the web app and API together. The named volume keeps users, connection settings, saved SQL, interfaces and workflows when the container stops. This SQLite **metastore** holds StarQuery's own records. Add your databases separately.

For the features in the current checkout, [build the hosted image from source](/deploy/docker#compose-variant). For a team deployment, see [Hosted configuration](/deploy/hosted-configuration).

## Connect your first datasource

1. Select the **Default** workspace or choose **Create workspace**. A provisioned server may already have named workspaces.
2. In the sidebar, choose **+ → Add datasource**, enter a name and select the driver. On an empty workspace, use **Add datasource** directly.
3. Enter connection details reachable from the backend. In Docker, use `host.docker.internal` for a service on the Docker host. For a service on the same Compose network, use its service name and internal port.
4. Choose **Create datasource**. Expand the new connection and open a table or resource to check access.

If you can open a table but **Run SQL** is disabled, your account may have read access only. The [SQL console requires write access](/reference/permissions#sql-access), even for a `SELECT`.

## Chart the sample inventory

Use the [development stack](/guide/development#run-the-sample-workspace) and sign in as `admin@example.com`. The standard hosted image starts without sample tables.

1. Open **Development**, right-click **PostgreSQL** or **MySQL** and choose **Run SQL**.
2. Paste the following query and press **Cmd/Ctrl+Enter**.

```sql
SELECT category, SUM(stock) AS units
FROM products
GROUP BY category
ORDER BY category;
```

3. In a fresh sample database the result contains 130 accessories and 36 hardware units. Choose **Visualize result** in the result toolbar. Use `category` for the labels and `units` for the measure.
4. Press **Cmd/Ctrl+S**, choose a virtual view and name it `Stock by category`. Open it from the sidebar to recalculate the totals.

## What's new in the workspace

- **SQL and tables** — [Run one statement, explain a query or start a transaction](/guide/sql-editor). [Import rows](/reference/exports#import-rows), [compare results](/guide/tables-and-results#compare-two-results) or [back up selected tables](/guide/database-tools#backup-and-restore).
- **Navigation** — Find a table with **Cmd/Ctrl+K**, open tabs side by side and [mark a production workspace](/guide/workspace#mark-a-production-workspace).
- **Interfaces and workflows** — [Build a customer browser](/guide/interfaces#build-a-customer-browser) and [add a button that loads the selected customer's orders](/guide/workflows#run-a-workflow-from-a-button).
- **Desktop agent** — [Choose a provider](/guide/electron#connect-the-desktop-agent), ask about selected cells or review a proposed dashboard in [chat](/guide/mcp).
- **Self-hosting** — [Generate a startup configuration](/deploy/initial-config) and check the [upgrade notes](/deploy/hosted-configuration#before-upgrading) for SQL permissions, login and request limits.
