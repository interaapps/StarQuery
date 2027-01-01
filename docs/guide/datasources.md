# Datasources

Choose **+ → Add datasource** in the workspace sidebar. The selected StarQuery backend opens the connection. For a hosted workspace, use addresses reachable from that server. See [Getting Started](/guide/getting-started#connect-your-first-datasource) for Docker networking.

## SQL

All drivers below offer a query console for accounts with [write access](/reference/permissions#sql-access). The table shows which additional tools are available. The driver IDs in parentheses also work in [bootstrap JSON](/deploy/initial-config).

| Driver | Browse tables | Edit rows in grid | Manual transactions | Explain | Table backup |
| --- | :---: | :---: | :---: | :---: | :---: |
| PostgreSQL (`postgres`) | Yes | Yes | Yes | Yes | Yes |
| MySQL (`mysql`) | Yes | Yes | Yes | Yes | Yes |
| MariaDB (`mariadb`) | Yes | Yes | Yes | Yes | Yes |
| CockroachDB (`cockroachdb`) | Yes | Yes | Yes | Yes | — |
| SQLite (`sqlite`, local only) | Yes | Yes | Yes | Yes | Yes |
| DuckDB (`duckdb`, local only) | Yes | Yes | Yes | Yes | — |
| Microsoft SQL Server (`mssql`) | Yes | Yes | — | — | — |
| ClickHouse (`clickhouse`) | Yes | — | — | Yes | — |
| Oracle (`oracle`) | Yes | — | — | — | — |
| Cassandra (`cassandra`) | — | — | — | — | — |

For SQLite and DuckDB, supply the database file path on the [local backend](/guide/runtime-modes). Cassandra uses CQL. For supported drivers, right-click the datasource to explore the schema, create a table or open [Database tools](/guide/database-tools).

### Virtual views and scripts

Save a query with **Cmd/Ctrl+S**. Selecting a **Virtual view** fetches fresh data from a single query. Selecting a **Script** opens the editor for review. See [saving, editing and copying SQL](/guide/sql-editor#virtual-views-and-scripts).

### Parameters and cancellation

Bind values such as `:customerId` in the [SQL editor](/guide/sql-editor#parameters-and-cancellation). **Cancel** requires a second connection for MySQL, MariaDB, PostgreSQL and CockroachDB. Cassandra has no server cancellation action. Previously committed changes remain in the database.

### Tabs and result grids

Use **Cmd/Ctrl+K** to find a table, SQL console or open tab. Learn how to [pin or reopen tabs](/guide/workspace#work-with-tabs), [compare results and link columns](/guide/tables-and-results) or [import and export data](/reference/exports).

### Charts

Choose **Visualize result** or right-click a range and choose **Chart selection**. The [chart guide](/guide/tables-and-results#charts) explains when you can load all pages, how to aggregate measures and how to inspect the rows behind a data point.

## TLS and SSH tunnels

Open **Add datasource** or **Edit datasource** and expand the transport sections offered by the driver. Network SQL drivers support SSH. Oracle offers SSH only in the shared transport settings. MongoDB, Elasticsearch, Redis, S3 and MinIO also expose TLS and SSH. For a MongoDB tunnel, enter the host and port separately. URI mode cannot use SSH.

1. Enter the service host, port and credentials in the main connection form.
2. Under **SSH Tunnel**, select **Enable SSH tunneling**. Enter the SSH host, port (default 22), username and a password or private key. Supply a passphrase for an encrypted key. The optional **Host key fingerprint** checks the SSH server key.
3. Set **Remote host** and **Remote port** if the destination seen from the SSH server differs from the main connection details. Leaving them blank uses the service host and port.
4. Under **TLS / SSL**, choose **Disabled**, **Require TLS**, **Verify CA** or **Verify Full**. For full verification, set **Server name** to the name on the service certificate if the connection uses a different address. Supply CA and client certificate material when required.

For example, this `config` fragment describes PostgreSQL reached via a jump host. The server resolves the environment references at [bootstrap](/deploy/initial-config#how-startup-works).

```json
{
  "host": "db.internal.example",
  "port": 5432,
  "database": "analytics",
  "user": "reader",
  "password": { "$env": "REPORTING_PASSWORD" },
  "ssh": {
    "enabled": true,
    "host": "jump.example.com",
    "username": "reporting",
    "authMethod": "privateKey",
    "privateKey": { "$env": "REPORTING_SSH_KEY" }
  },
  "tls": { "mode": "verify-full", "serverName": "db.internal.example" }
}
```

## Document and Search

### MongoDB

Connect by URI or by host and port. Browse a database and open a collection to inspect documents. With write access, use the sidebar to create or drop collections.

**Collection tools** previews up to 50 documents through the selected aggregation stage. **Schema** reports field frequencies on the current page. **Changes** listens for events until you stop or close the dialog and requires a replica set or sharded cluster.

### Elasticsearch

Enter the node URL and your API key or username and password. Open an index and choose **Explore** to add filters to the JSON editor, load a time histogram and inspect mappings, aliases, health and shards. Cluster permissions determine which details are available.

### Convex

Enter the deployment URL. The table and document browser requires a Convex admin key. The console uses the optional auth token for function calls. Choose a query, mutation or action, enter a function path such as `messages:list` and supply JSON arguments. Queries require read access. Mutations and actions require write access.

## Cache and Resource Browsers

**Redis** shows live TTL estimates and memory usage. **Keyspace** groups loaded keys by colon-separated prefixes. Use **Load more** to extend the scan. Refresh after changing expiry times. In the [sample workspace](/guide/development#run-the-sample-workspace), try `GET demo:welcome` or `HGETALL demo:stock` in the Redis console.

## Object Storage

Use **S3** or **MinIO** to browse buckets, folders and objects. Check the endpoint, port, TLS and path-style settings against your service. In the sample workspace, open **S3 (MinIO) → starquery-demo → reports → inventory.csv**.

Open **Gallery** for images in the loaded folder or select an object and open **Versions** to compare earlier content. The first 100 versions are listed. Restore copies the selected left-hand version to a new current version and requires write access and enabled bucket versioning. The [request body limit](/reference/configuration#backend-core) applies to uploads.

## Export Formats

Choose CSV, JSON, SQL inserts, XML or HTML table. See [Imports and exports](/reference/exports) for the differences between a table page, a cached SQL result and a selection.
