---
aside: false
title: Initial config generator
---

<script setup>
import InitialConfigGenerator from '../.vitepress/theme/components/InitialConfigGenerator.vue'
</script>

# Initial config generator

Choose **+ Add datasource** to enter a host, database name, username and password. **Datasource name** is the label people see in StarQuery. Under **Users**, change the administrator email and set an initial sign-in password.

The generator runs in this tab. By default, it writes passwords, keys and MongoDB URIs to `bootstrap.env` and references them from `bootstrap.json`. Leave a required field blank to supply its value on the server.

<InitialConfigGenerator />

## Start the server

1. Select each output tab and download its file. Copies and downloads include the values hidden in the preview. Keep the files private, outside public directories and out of version control.
2. Fill in any remaining empty entries in `bootstrap.env` before startup. Use the existing database credentials. Choose a unique password of at least eight characters for each StarQuery account. For a declared API key, generate a random token with `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`.
3. Run a StarQuery image with bootstrap support from the download directory. If you included all credentials in the JSON file and only one output tab appears, omit the `--env-file` line.

```bash
docker run --name starquery -d \
  -p 127.0.0.1:8080:8080 \
  --env-file ./bootstrap.env \
  -e STARQUERY_BOOTSTRAP_CONFIG_PATH=/etc/starquery/bootstrap.json \
  -v "$PWD/bootstrap.json:/etc/starquery/bootstrap.json:ro" \
  -v starquery-data:/var/lib/starquery \
  interaapps/starquery
```

Open StarQuery at `http://localhost:8080` and sign in with the administrator account. Check **Administration → Bootstrap** for the entry counts from the last successful startup.

For a native server, provide the variables in its environment and set `STARQUERY_BOOTSTRAP_CONFIG_PATH` to the absolute path of the JSON file. For a Compose example see [Docker deployment](/deploy/docker#declarative-startup).

## How startup works

StarQuery validates the JSON before listening. It resolves objects such as `{ "$env": "DB_PASSWORD" }` from non-empty environment variables. A missing variable, unknown role, unknown workspace or invalid datasource stops startup. Metadata changes from that run roll back together. The server checks the datasource configuration without connecting to the external database.

- Workspaces use `projects[].slug`. A fresh instance with declared projects skips the automatic Default workspace.
- Datasources use their exact name within a workspace. StarQuery replaces the declared connection configuration and uses the driver's default port when omitted. Set hosts reachable from the container. Choose a TLS mode in the form. For certificates or SSH tunnels, add the [transport options](/guide/datasources#tls-and-ssh-tunnels) to the downloaded JSON.
- The database and login must already exist. To configure StarQuery's own metadata database, see [Metastore settings](/deploy/hosted-configuration#metastore).
- Roles use a slug. Reference the built-in `admin` role for full access. A role can have raw `permissions` and structured `access` entries. A workspace-wide write grant includes user management. A grant with a `dataSource` name is limited to that source and includes workspace visibility. See [Permissions](/reference/permissions).
- Users match by email. `initialPassword` sets a password only on creation. `password` reapplies it at each startup. Omit both for accounts intended for [OpenID Connect](/deploy/oidc). You can set `disabled` to block sign-in. Explicit `roles` and direct grants (`permissions` or `access`) replace their respective sets. Omitted sets are preserved.
- API keys match by owner and name. The token must contain at least 43 base64url characters without padding. A changed token replaces the old key. Set `expiresAt` to a UTC timestamp such as `2030-01-01T00:00:00Z` or explicitly use `null` for no expiration. Use a unique random token for each key. The server stores its hash and visible prefix.

If the bootstrap declares users or roles on a hosted server with users, at least one enabled administrator must have a password or access to configured OpenID sign-in. Check the first administrator's sign-in method before restarting.

## Later changes

Every startup reapplies declared settings. For a one-time setup, remove the bootstrap path and the bootstrap-only environment variables after the first successful run. Keep the metastore volume.

Entries omitted from the file are retained. Changing an identifying slug, email or datasource name creates a separate entry. To permanently revoke a declared API key, remove it from the file **and** revoke it in **Administration → API keys**. Otherwise it can be created again on restart. The same applies to deleted users and roles.

Protect the metadata database and backups. Datasource credentials are resolved into the stored connection configuration.
