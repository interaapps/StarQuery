# Development

## Run the sample workspace

From the repository root, start the development stack with Docker Compose v2.

```bash
docker compose -f docker-compose.dev.yml up -d --build
docker compose -f docker-compose.dev.yml ps -a
```

Open `http://127.0.0.1:5174`. Sign in as `admin@example.com` to try the [inventory example](/guide/getting-started#chart-the-sample-inventory) or as `reader@example.com` to check browsing with read access. Both accounts start with `starquery-dev`. Use these credentials only with local test data.

`docker/dev/bootstrap.json` creates the **Development** workspace and its five connections. The backend runs in hosted mode and stores metadata in a separate SQLite volume.

| Service | Host port on `127.0.0.1` | What to check |
| --- | --- | --- |
| Vite / backend | 5174 / 3000 | Vite proxies `/api` to the backend |
| MySQL / PostgreSQL | 3308 / 5434 | `starquery` database with `customers`, `orders`, `order_items` and `products` |
| MinIO | 9000, console on 9001 | `starquery-demo/products.json` and `reports/inventory.csv` in the same bucket |
| Redis | 6379 | `demo:welcome` and `demo:stock` |
| Elasticsearch | 9200 | `products` index |

Set `STARQUERY_DEV_PASSWORD` before the first start to override the test password. Changing it later leaves existing volume credentials in place. Override ports with the corresponding Compose variables, for example `STARQUERY_DEV_WEB_PORT=5175`.

SQL initialization runs on empty volumes. The `seed` service adds missing objects, keys and search documents, then exits. With Node.js 24 and the same environment variables, check both accounts and all connections from the host.

```bash
node docker/dev/check.mjs
docker compose -f docker-compose.dev.yml logs -f frontend backend
```

Vite reloads frontend changes. Nodemon restarts the backend for changes to its source, shared types or bootstrap JSON. Rebuild after changing dependencies. Stop with `docker compose -f docker-compose.dev.yml down` to keep the volumes.

## Run packages locally

Use Node.js 24 and the pnpm version pinned in `package.json`. Run `pnpm install --frozen-lockfile` at the repository root. For a local backend and a separate Vite frontend, run these commands in two terminals.

```bash
STARQUERY_MODE=local STARQUERY_CORS_ALLOWED_ORIGINS=http://localhost:5173 \
  pnpm --dir packages/backend dev
```

```bash
VITE_LOCKED_SERVER_URL=http://127.0.0.1:3000 pnpm --dir packages/frontend dev
```

Open `http://localhost:5173`. If Vite picks another port, update the allowed origin and restart the backend. Stop the development stack first if it already occupies port 3000.

## Local Test Databases

For just the two seeded SQL engines, `docker compose up -d` uses the separate `docker-compose.yml`. Connect from the host to MySQL on port 3307 or PostgreSQL on 5433. The database, username and password are all `starquery`. For this local MySQL container, select **Require TLS** under **TLS / SSL**. Its self-signed certificate is generated on first start. This command starts only the databases.

## Release checks

Run `pnpm test` at the repository root for the backend, frontend and desktop suites. SQLite and DuckDB tests use disposable local databases. The release workflows also run the grid tests against MySQL 8.4 and PostgreSQL 17 before publishing. To include them locally, set `STARQUERY_TEST_MYSQL_PORT` and/or `STARQUERY_TEST_POSTGRES_PORT` and `STARQUERY_TEST_PASSWORD` for disposable databases on `127.0.0.1` with username and database name `review`.

Run `pnpm audit` to check the full workspace. CI blocks high and critical findings. Keep the patch in `patches/` with the lockfile. It adapts the MinIO client's imports to the newer query string and JSON stream libraries. After changing packaging dependencies, build the desktop app and verify its bundled database drivers.

### Publish an update

Push a new tag such as `v1.0.1` or `v1.1.0-beta.1` on a verified commit. Use a higher version for corrections. Tag builds accept three numeric components and optional `-alpha`, `-beta` or `-rc` with an optional numeric suffix such as `.2`. Manual workflow runs do not announce updates.

The two GitHub Actions workflows publish independently. They need permission to write repository contents and create and fast-forward the `updates` branch. The first release creates it automatically. Clients read `desktop.json` or `docker.json` on that public branch via `raw.githubusercontent.com`. Keep write access as restricted as for release tags. No Pages deployment is required.

- The desktop workflow stamps the package version, checks the Developer ID signature and stapled ticket in each macOS ZIP, then collects all platforms before publishing. See [signing settings](/guide/electron#signing-and-store-work). macOS uses the architecture-specific JSON response in that release. Squirrel uses its `RELEASES` file and full NuGet package. The current workflow does not require a Windows certificate.
- For a desktop release that needs manual intervention, set the repository variable `STARQUERY_MANUAL_UPDATE_TAG` to the exact tag before pushing. The feed keeps this migration boundary for later releases. Older clients must upgrade manually across it.
- The Docker workflow verifies both architectures of the published images in GHCR and, when credentials are present, Docker Hub. Only stable versions advance `latest`. Confirm that public GHCR packages are readable anonymously.

Verify a preview upgrade between two consecutive packaged builds on each platform before promoting a new update path to stable. Check **Settings → Updates**, defer the restart, verify a saved workspace after reopening, then test a clean install. For Docker, rehearse the [upgrade and restore procedure](/deploy/upgrading) on disposable data.

## Useful Commands

| Package | Commands from the repository root |
| --- | --- |
| Vue frontend | `pnpm --dir packages/frontend type-check` and `pnpm --dir packages/frontend test` |
| Node backend | `pnpm --dir packages/backend typecheck` and `pnpm --dir packages/backend test` |
| [Electron desktop](/guide/electron) | `pnpm --dir packages/electron start` and `pnpm --dir packages/electron test` |
| VitePress docs | `pnpm docs:dev`, `pnpm docs:build` and `pnpm docs:preview` |

Shared SQL parsing, chart definitions, interface layouts and workflow validation live in `packages/types`. For changes there, check both the frontend and backend.
