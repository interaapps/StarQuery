# Configuration Reference

These defaults apply to a standalone backend. The [Docker image](/deploy/docker) sets its own port, SQLite metastore and frontend paths. For desktop settings, see [Electron Desktop](/guide/electron) and [Workspace](/guide/workspace#settings-and-privacy).

## Frontend Environment Variables

Vite reads these values when starting the development server or building the frontend. Rebuild the frontend to change values in an existing bundle. The locked server takes precedence over the default server.

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_LOCKED_SERVER_URL` | unset | Locks the frontend to one server. Use `/` for the current browser origin, as in the hosted image. |
| `VITE_LOCKED_SERVER_NAME` | `Configured Server` | Label used for the locked server. |
| `VITE_DEFAULT_SERVER_URL` | unset | Initial remote server for the web frontend. Production builds can fall back to the current origin. |
| `VITE_APP_BASE_URL` | `http://127.0.0.1:3000` | Fallback when a local server URL is unavailable from Electron. |

The Vite development server also accepts `STARQUERY_DEV_API_TARGET` as an optional proxy target for `/api`. See the [development stack](/guide/development#run-the-sample-workspace).

## Backend Core

| Variable | Default | Description |
| --- | --- | --- |
| `STARQUERY_MODE` | `hosted` | Runtime mode: `hosted` or `local`. |
| `HOST` | `127.0.0.1` | Hosted servers can set an explicit network address after provisioning the first admin. Local mode accepts only `127.0.0.1`, `localhost` or `::1`. |
| `PORT` | `3000` | HTTP port. |
| `STARQUERY_SERVER_NAME` | `Hosted Server` or `Local Computer` | Display name returned by the backend. |
| `STARQUERY_VERSION` | `dev` | Product version without the leading `v`, set by release builds. Supply it as a build argument for a checkout of an exact release. |
| `STARQUERY_UPDATE_CHECKS` | `true` | Set to `false` to disable both automatic and manual [update checks](/deploy/upgrading#check-for-a-release). Only versioned hosted servers query GitHub, on administrator access. |
| `STARQUERY_FRONTEND_DIST_PATH` | `<cwd>/../frontend/dist` | Directory of built frontend assets served by the backend. |
| `STARQUERY_REQUEST_BODY_LIMIT` | `100mb` | Caps JSON bodies and object uploads. Auth JSON is also capped at 16 KiB. |
| `STARQUERY_HTTP_PRIVATE_ORIGINS` | unset | Comma-separated exact internal HTTP origins allowed in hosted mode, including scheme and port. For example, `https://orders.internal,http://inventory:8080`. Only add trusted services intended for datasource access. |
| `STARQUERY_SQL_ADMIN` | `false` | Set to `true` to show PostgreSQL and MySQL administration under **Database tools** in the datasource context menu. |

The request limit accepts a positive byte count or a size with `b`, `kb`, `mb` or `gb`. A value of `100mb` corresponds to 100 MiB. Check the reverse proxy's limit as well when troubleshooting uploads.

[Database administration](/guide/database-tools#database-administration) uses the configured database account. Hosted users need both datasource write access and `admin.users:write`. The setting controls the dedicated administration interface and endpoints. SQL consoles retain the database account's privileges.

For process-local transaction and result limits, see [SQL result pages](/guide/sql-editor#result-pages). For unmasked table exports and restore limits, see [Backup and restore](/guide/database-tools#backup-and-restore).

## Metastore

| Variable | Default | Description |
| --- | --- | --- |
| `STARQUERY_META_DRIVER` | `mysql` in hosted, `sqlite` in local | Metastore driver. |
| `STARQUERY_META_SQLITE_PATH` | `<cwd>/.starquery/starquery-meta.sqlite` | SQLite path. |
| `STARQUERY_META_MYSQL_HOST` | `127.0.0.1` | MySQL host. |
| `STARQUERY_META_MYSQL_TLS` | `verify-full` for remote hosts, `require` for localhost and loopback IPs | Use `verify-full` to validate the server certificate and hostname. Supply private roots with `NODE_EXTRA_CA_CERTS`. The `require` mode encrypts without verification. Use `disable` only for an isolated legacy server. |
| `STARQUERY_META_MYSQL_PORT` | `3307` | MySQL port. |
| `STARQUERY_META_MYSQL_USER` | `starquery` | MySQL user. |
| `STARQUERY_META_MYSQL_PASSWORD` | `starquery` | MySQL password. |
| `STARQUERY_META_MYSQL_DATABASE` | `starquery` | MySQL database name. |

## Auth

| Variable | Default | Description |
| --- | --- | --- |
| `STARQUERY_AUTH_SESSION_TTL_HOURS` | `720` | Session lifetime. |
| `STARQUERY_AUTH_API_KEY_TTL_DAYS` | `365` | Default lifetime for API keys created through administration. An explicit expiry overrides it. |
| `STARQUERY_AUTH_RATE_LIMIT_WINDOW_MS` | `600000` | Login and onboarding attempt window in milliseconds. |
| `STARQUERY_AUTH_RATE_LIMIT_MAX_ATTEMPTS` | `10` | Attempts per operation, client IP and normalized email within the window. |
| `STARQUERY_AUTH_OIDC_STATE_TTL_MINUTES` | `15` | Time to complete an OpenID sign-in. |

The two rate limit settings and the OpenID state lifetime require positive integers. Attempt counters are local to the backend process. A successful login or onboarding clears the corresponding counter. An HTTP `429` response includes a `Retry-After` value in seconds.

## CORS and Public URL

Local mode grants full access without login. Only allow browser origins you trust with every local datasource. For a separate Vite server, set `STARQUERY_CORS_ALLOWED_ORIGINS=http://localhost:5173` if that matches its address. Electron configures its own origin.

| Variable | Default | Description |
| --- | --- | --- |
| `STARQUERY_PUBLIC_URL` | unset | Public hosted URL used for same-origin redirects and hosted behavior. |
| `STARQUERY_CORS_ALLOWED_ORIGINS` | unset | Comma-separated browser origins. Local mode allows the same origin and explicit entries only. The `*` wildcard works only in hosted mode. |

## Bootstrap and Seed Admin

Use the [initial config generator](/deploy/initial-config) to provision users, roles, API keys, workspaces and datasources on startup.

| Variable | Default | Description |
| --- | --- | --- |
| `STARQUERY_BOOTSTRAP_CONFIG_PATH` | unset | Bootstrap JSON path. |
| `STARQUERY_SEED_ADMIN_EMAIL` | unset | Seed admin email. |
| `STARQUERY_SEED_ADMIN_PASSWORD` | unset | Seed admin password. |
| `STARQUERY_SEED_ADMIN_NAME` | `Admin` | Seed admin display name. |

Set both seed email and password to provision an administrator. On subsequent startups these values can reset the name and password, re-enable the account and restore its admin role. Remove the seed settings after one-time provisioning. To set a password only when creating the user, use `initialPassword` in [bootstrap JSON](/deploy/initial-config#how-startup-works).

## OpenID Connect

| Variable | Default | Description |
| --- | --- | --- |
| `STARQUERY_AUTH_OPENID_ISSUER` | unset | OpenID issuer URL. |
| `STARQUERY_AUTH_OPENID_CLIENT_ID` | unset | Client ID. |
| `STARQUERY_AUTH_OPENID_CLIENT_SECRET` | unset | Client secret. |
| `STARQUERY_AUTH_OPENID_SCOPES` | `openid profile email` | Requested scopes. |

See [OpenID Connect (OIDC)](/deploy/oidc) for the login flow, auto-provisioning behavior, and access-control guidance.

For deeper narrative guidance, also see [Hosted Configuration](/deploy/hosted-configuration).
