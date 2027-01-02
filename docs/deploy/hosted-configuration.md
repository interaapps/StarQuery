# Hosted Configuration

The hosted backend requires sign-in. The [single-image Docker setup](/deploy/docker) serves the frontend and API on the same origin. A standalone backend reads settings from its environment. See the [configuration reference](/reference/configuration) for all defaults.

## Core settings

For example, a backend behind a reverse proxy on the same host can use the following settings. Replace the example public URL with the address people use to open StarQuery.

```dotenv
STARQUERY_MODE=hosted
HOST=127.0.0.1
PORT=3000
STARQUERY_SERVER_NAME="Team Analytics"
STARQUERY_PUBLIC_URL=https://starquery.example.com
STARQUERY_META_DRIVER=sqlite
STARQUERY_META_SQLITE_PATH=/var/lib/starquery/starquery-meta.sqlite
```

The process needs write access to the metastore directory. Inside Docker, keep the container listener on `0.0.0.0` and configure the published host port separately.

## Choose how to provision accounts

| Approach | When to use it |
| --- | --- |
| First-run onboarding | Start with an empty metastore and create the first administrator in the browser. Restrict access to the instance until setup is complete. |
| [Seed administrator](/reference/configuration#bootstrap-and-seed-admin) | Provision one known account using `STARQUERY_SEED_ADMIN_EMAIL` and `STARQUERY_SEED_ADMIN_PASSWORD`. Remove the variables after setup if you want later changes to persist. |
| [Initial config generator](/deploy/initial-config) | Declare workspaces, datasources, roles, users and API keys in JSON. The backend reapplies the file at each startup. |
| [OpenID Connect](/deploy/oidc) | Let people sign in through an identity provider. Set up an administrator first and assign workspace access separately. |

In **Administration**, search and filter **Users**, **Roles** or **API keys**. **Bootstrap** reports counts from the last successful startup. Use **Manage users** on a workspace for [workspace-level access](/reference/permissions#assign-workspace-access).

## Metastore

The metastore holds account records, connection credentials, saved SQL, interfaces, publication history and workflows. Persist and back it up separately from the connected databases. The backend applies pending SQLite or MySQL migrations at startup before applying bootstrap settings.

- **SQLite** is the hosted image default. Mount persistent storage at `/var/lib/starquery` when using the default container path.
- **MySQL** is the standalone hosted backend default. Set `STARQUERY_META_DRIVER=mysql` and the [MySQL settings](/reference/configuration#metastore). Use a database the backend can reach and an account that can apply migrations. The standalone default port is 3307.

Changing the driver or file path points the server at a different metastore. It does not copy existing records. If onboarding appears unexpectedly after an upgrade, verify the volume and connection settings before creating new accounts.

## Frontend locking

The hosted Docker build sets `VITE_LOCKED_SERVER_URL=/`. This keeps the frontend on the origin from which it was loaded. To target another server or allow switching, change the [frontend build settings](/reference/configuration#frontend-environment-variables) and rebuild.

Set `STARQUERY_CORS_ALLOWED_ORIGINS` to the browser frontend's exact origin when serving it separately. The backend also permits the hosted public URL as a browser origin. OpenID return URLs must stay on the StarQuery server's origin.

## Operating limits

- Route a user's SQL requests to the same backend process when using multiple replicas. Query cancellation, manual transactions and cached result pages depend on process-local state. The server allows up to 32 simultaneous manual transactions per process. [SQL editor limits](/guide/sql-editor#result-pages) also apply to exports.
- Adjust `STARQUERY_REQUEST_BODY_LIMIT` and the proxy limit together for object uploads. Authentication JSON has a separate 16 KiB cap.
- Enable `STARQUERY_SQL_ADMIN=true` only when you need the [PostgreSQL and MySQL administration tools](/guide/database-tools#database-administration). The [permissions reference](/reference/permissions#sql-access) explains how access to these tools differs from running SQL.

## Before upgrading

Follow the [Docker upgrade guide](/deploy/upgrading) for the commands that match your installation. Set `STARQUERY_UPDATE_CHECKS=false` to prevent the hosted backend from checking GitHub.

Back up the active metastore. Check which roles need SQL console access, including for `SELECT`, raw filters and saved SQL. Verify `email_verified` for new OIDC links and review upload limits. After startup, test the reader and writer accounts separately and verify a saved query, interface or workflow against the expected datasource.
