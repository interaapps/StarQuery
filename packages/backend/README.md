# StarQuery backend

## Run locally

From the repository root, use Node 24 and the workspace version of pnpm.

```sh
STARQUERY_MODE=local pnpm --dir packages/backend dev
```

Local mode uses SQLite and grants full access without a login. It accepts loopback connections only. If you run Vite separately, add its exact origin, for example `STARQUERY_CORS_ALLOWED_ORIGINS=http://localhost:5173`. Electron supplies its renderer origin automatically.

Use hosted mode for shared deployments. Provision an administrator before exposing a new server to users. The [initial config generator](../../docs/deploy/initial-config.md) creates a bootstrap file and environment template. See the [configuration reference](../../docs/reference/configuration.md) and [OpenID setup](../../docs/deploy/oidc.md).

## Where to make changes

| Change | Start here |
| --- | --- |
| Defaults and environment variables | [app-config.ts](src/config/app-config.ts) parses settings and merges desktop overrides. |
| Public and authenticated routes | [server.ts](src/server.ts) sets the middleware order. Register private API routes after the authentication check. |
| Login and account linking | [auth-routes.ts](src/routes/auth-routes.ts) handles HTTP. [openid-user.ts](src/auth/openid-user.ts) matches identities. |
| Permissions | [permissions.ts](src/auth/permissions.ts) defines targets. Keep the [frontend checks](../frontend/src/services/permissions.ts) aligned. |
| SQL operations | [shared-sql/routes.ts](src/datasources/shared-sql/routes.ts) checks permissions and capabilities before opening an adapter. |
| New datasource | Register a module in [registry.ts](src/datasources/registry.ts). Declare secret fields and test that the API masks them on read and preserves them on edit. |
| Stored metadata | [store.ts](src/meta/store.ts) delegates to [repositories](src/meta/repositories). Keep the SQLite and MySQL schemas in sync. |

## Verify a change

```sh
pnpm --dir packages/backend test
pnpm --dir packages/backend typecheck
pnpm --dir packages/backend lint
```

The HTTP tests use ephemeral loopback ports and isolated SQLite databases. [Access tests](src/routes/access.test.ts) exercise both a reader and a writer. Add both allowed and denied cases when changing a route.
