# OpenID Connect (OIDC)

Hosted StarQuery can use an OpenID provider for sign-in. StarQuery users, roles and [permission patterns](/reference/permissions) determine which workspaces and datasources each account can use.

## Configure the provider

1. Set up a [known administrator](/deploy/hosted-configuration#choose-how-to-provision-accounts) before enabling sign-in through the provider.
2. Register the callback URL on the provider. For `https://starquery.example.com` the exact URL is `https://starquery.example.com/api/auth/openid/callback`.
3. Restrict the application to the people or groups who should be able to sign in. Configure the ID token to include `sub`, `email` and the boolean claim `email_verified: true` for new accounts and links.
4. Set the following backend environment variables and restart StarQuery. Replace the example domains and client ID. Supply `STARQUERY_AUTH_OPENID_CLIENT_SECRET` through your deployment's secret configuration if the provider requires it.

```dotenv
STARQUERY_PUBLIC_URL=https://starquery.example.com
STARQUERY_AUTH_OPENID_ISSUER=https://identity.example.com
STARQUERY_AUTH_OPENID_CLIENT_ID=starquery
STARQUERY_AUTH_OPENID_SCOPES="openid profile email"
```

The issuer and client ID enable the integration. The scopes shown are the defaults. When using a reverse proxy, set `STARQUERY_PUBLIC_URL` to the external StarQuery URL so the generated callback matches the registered URL.

## Login Flow

Choose **Continue with OpenID** on the hosted sign-in page. StarQuery discovers the issuer configuration, creates state, nonce and PKCE values, and redirects the browser to the provider. On return it checks the state and exchanges the authorization code for tokens. It uses the ID token claims to resolve the StarQuery user, creates a session and redirects to the app.

The return URL must stay on the same origin as the StarQuery server. The state expires after 15 minutes by default. Change `STARQUERY_AUTH_OIDC_STATE_TTL_MINUTES` to adjust the window.

## How User Matching Works

Each login requires a non-empty subject (`sub`) and email. StarQuery checks the subject first.

| Incoming identity | Outcome |
| --- | --- |
| Exact, case-sensitive subject already linked to an enabled account | Continue with that account. The email does not need to be verified again. |
| New subject without boolean `email_verified: true` | Reject the login. A string such as `"true"` does not qualify. |
| New subject with verified email matching an enabled, unlinked account | Link the subject to the existing account using the normalized email. Existing roles and permissions remain in effect. |
| New subject with verified email and no matching account | Create an OpenID user without direct permissions or administrator access. |
| Disabled account or conflicting subject link | Reject the login. |

StarQuery stores subjects for one configured provider. Review existing links before changing the issuer.

## Authorization After Login

A verified user can be provisioned automatically. StarQuery does not map provider groups or role claims to local permissions or restrict sign-in by email domain. Enforce eligibility at the provider if only approved users should be able to create an account.

To grant access before first login, [provision the user](/deploy/initial-config) with the matching email and appropriate roles. Omit both password fields for an OpenID-only account. Alternatively, grant permissions in **Administration → Users** or **Manage users** after the account has been created.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| **Continue with OpenID** is missing | Hosted mode, issuer and client ID on the running backend. |
| Callback or return URL rejected | Match scheme, host and port to `STARQUERY_PUBLIC_URL` and the registered callback. CORS settings alone cannot authorize another return origin. |
| **Invalid or expired OpenID state** | Start a new sign-in and complete it within the configured [state lifetime](/reference/configuration#auth). |
| **OpenID sign-in denied** | Verify the ID token claims, account status and existing subject link. |
| Login succeeds but no workspace appears | Check direct permissions and assigned [workspace roles](/reference/permissions#assign-workspace-access). |
