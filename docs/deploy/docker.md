# Docker Deployment

Choose the published image for a hosted instance or build from your checkout to include the latest local changes. Both approaches serve the web UI and API together and default to a SQLite metastore.

Already running StarQuery? Follow the [upgrade guide](/deploy/upgrading) for backups, image tags, source builds and recovery.

## Run the Published Image

```bash
docker run -it --rm \
  -p 127.0.0.1:8080:8080 \
  --add-host=host.docker.internal:host-gateway \
  -v starquery-data:/var/lib/starquery \
  interaapps/starquery
```

Open `http://localhost:8080` and create the first admin account if prompted. This command publishes the port on loopback. For a persistent team deployment, see [Hosted](/deploy/hosted).

Use `host.docker.internal` for services on the Docker host. For services on a shared Compose network, configure the datasource with the service name and container port. For example, the development stack connects to `postgres:5432` from the backend, while desktop clients use `127.0.0.1:5434`.

## Compose Variant

From the repository root, build and start the hosted service.

```bash
docker compose -f docker-compose.hosted.yml up -d --build
docker compose -f docker-compose.hosted.yml logs -f app
```

Compose publishes port 8080 on the host loopback address by default. Complete onboarding there or provision an administrator before changing `STARQUERY_BIND_ADDRESS` to a trusted host interface. For a public service, use a reverse proxy with HTTPS. To enable [database administration](/guide/database-tools#database-administration), set `STARQUERY_SQL_ADMIN=true` in the shell before running Compose. Add other backend settings to the service's `environment` or `env_file`.

Stop the deployment while keeping its named volume.

```bash
docker compose -f docker-compose.hosted.yml down
```

::: warning Preserve your metastore
Adding `-v` to `down` deletes the Compose volume, including accounts, connections, saved SQL, interfaces and workflows. The standalone `docker run` example uses a different volume name. Check [metastore settings](/deploy/hosted-configuration#metastore) when switching deployments.
:::

## Declarative startup

The [initial config generator](/deploy/initial-config) produces a custom JSON file and a private environment file for credentials. To try the included Analytics example from the repository root, set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ANALYST_EMAIL`, `ANALYST_PASSWORD`, `REPORTING_HOST` and `REPORTING_PASSWORD` in your shell.

```bash
docker compose -f docker-compose.hosted.yml -f docker-compose.bootstrap.yml up -d --build
```

The override mounts `examples/bootstrap.json` read-only. Its reporting datasource expects a PostgreSQL database named `analytics` and a database user named `reader`. StarQuery creates the connection record. The external database and its credentials must already exist.

Check **Administration → Bootstrap** after startup. For a self-contained setup with five seeded services and two test accounts, use the [development stack](/guide/development#run-the-sample-workspace).
