# Runtime Modes

The backend runs in `local` or `hosted` mode. The same web UI can connect to either backend. The desktop app also starts a private local backend.

| Feature | Local backend | Hosted backend |
| --- | --- | --- |
| Sign-in | Disabled by default, one shared local identity | Required, with local accounts and optional [OIDC](/deploy/oidc) |
| Listen address | Loopback only | Configurable, defaults to `0.0.0.0` |
| Default metastore | SQLite | MySQL for a standalone backend, SQLite in the hosted Docker image |
| SQLite and DuckDB **datasources** | Available on the backend's filesystem | Unavailable |
| Saved SQL | Shared local collection per datasource | Personal collection per datasource |
| Workspace access | Full local access | [Users, roles and permissions](/reference/permissions) |

## Electron Desktop

[StarQuery Desktop](/guide/electron) starts **Local computer** automatically. You can also add a hosted server and switch between local and team workspaces. When you select a hosted server, its drivers, network access and account permissions apply.

The [desktop agent](/guide/mcp) runs on your computer with either type of server. The built-in backend accepts API requests from the desktop app's own window. To connect a separate browser client, run a standalone backend.

## Hosted Backend

Use [Docker](/deploy/docker) to serve the frontend and backend together. Provision the first administrator through onboarding, the [initial config generator](/deploy/initial-config) or the [seed admin settings](/reference/configuration#bootstrap-and-seed-admin).

A hosted server can use SQLite for StarQuery metadata even though it cannot open SQLite files as user datasources.

## Plain Web Frontend

A browser build connects to an existing backend. In production it can use the current origin, start with `VITE_DEFAULT_SERVER_URL` or lock server selection with `VITE_LOCKED_SERVER_URL`. The browser has no built-in local server or agent.

When running a separate frontend against a local backend, allow its exact origin in [CORS settings](/reference/configuration#cors-and-public-url). A local server gives permitted clients full access without a sign-in.
