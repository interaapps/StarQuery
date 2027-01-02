# StarQuery

StarQuery is an open-source database client for desktop and web. Write SQL, edit rows and compare query results side by side. You can also [link a column](docs/guide/tables-and-results.md#configure-columns-and-links) in PostgreSQL to a Redis key or an S3 object.

If you run the same query every morning, save it as a [virtual view](docs/guide/sql-editor.md#virtual-views-and-scripts). It fetches fresh results each time you open it. For a shared report, publish a [dashboard](docs/guide/interfaces.md) your team can filter and explore.

[Desktop](#desktop) · [Self-host with Docker](#self-host-with-docker) · [Try the sample data](#try-the-sample-data) · [Documentation](docs/guide/getting-started.md)

![StarQuery in split view with a PostgreSQL query on the left and an inventory dashboard on the right](docs/public/screenshots/split-view.png)

## Desktop

[Download StarQuery](https://github.com/interaapps/StarQuery/releases) for macOS, Windows or Linux. StarQuery is in alpha, and some features shown here are [still in development](CHANGELOG.md#unreleased).

- **Local computer** opens a workspace without a login. Choose **Add datasource** to connect to a database or open a SQLite or DuckDB file.
- **Add server** connects to your team's StarQuery instance. Enter its URL and sign in.

The optional [desktop agent](docs/guide/mcp.md) works with both local and hosted workspaces.

Choose **Settings → Updates** to manage [desktop updates](docs/guide/electron.md#desktop-updates). Install the first update-capable version manually if upgrading from 1.0.0 or earlier.

## Self-host with Docker

Use the [prebuilt image](docs/deploy/docker.md#run-the-published-image) or build the web app and API from the repository root.

```sh
docker compose -f docker-compose.hosted.yml up -d --build
```

Open [localhost:8080](http://localhost:8080) and create the first admin account. In the **Default** workspace, choose **Add datasource**. For a database on the same Compose network, enter its service name as the host.

Compose binds port 8080 to `127.0.0.1` by default. StarQuery stores accounts, connections and saved queries in a Docker volume. Review the [server settings](docs/deploy/hosted-configuration.md) and [permissions](docs/reference/permissions.md) before giving your team access.

For existing installations, check **Administration** and follow the [Docker upgrade guide](docs/deploy/upgrading.md).

<a id="full-development-stack"></a>

## Try the sample data

The development stack includes the products shown in the screenshot. Start it from the repository root with Docker Compose.

```sh
docker compose -f docker-compose.dev.yml up -d --build
```

Open [127.0.0.1:5174](http://127.0.0.1:5174) and sign in with `admin@example.com` and `starquery-dev`. These credentials are for local testing only.

In **Development**, right-click **PostgreSQL**, choose **Run SQL** and run this query with **Cmd/Ctrl+Enter**.

```sql
SELECT sku AS product, stock AS units
FROM products
ORDER BY units DESC;
```

You should see four products, with `MOU-WL-ERG` first at 80 units. Choose **Visualize result** to chart stock by product.

The sample store also includes customers and orders. You can [build a customer browser](docs/guide/interfaces.md#build-a-customer-browser) and [add a button that loads the selected customer's orders](docs/guide/workflows.md#run-a-workflow-from-a-button).

Stop the stack with `docker compose -f docker-compose.dev.yml down`. The sample data stays in the Docker volumes.

## Supported data sources

| Type | Connections |
| --- | --- |
| SQL databases | PostgreSQL, MySQL, MariaDB, CockroachDB, SQL Server, ClickHouse, Oracle |
| Local files | SQLite and DuckDB (local backend only) |
| Other databases and search | Cassandra (CQL), MongoDB, Redis, Elasticsearch, Convex |
| Object storage | Amazon S3, MinIO and other S3-compatible services |

The [driver guide](docs/guide/datasources.md) lists which connections support row editing, transactions, query plans and backups.

## Development

To run the desktop app from source, use Node.js 24 and pnpm 10.2.1.

```sh
pnpm install --frozen-lockfile
pnpm --dir packages/electron start
```

Run `pnpm test` for the backend, frontend and desktop tests, or `pnpm docs:dev` to preview the docs.

[Web development](docs/guide/development.md) · [Desktop builds and signing](docs/guide/electron.md#local-electron-build) · [Configuration](docs/reference/configuration.md) · [MIT license](LICENSE)
