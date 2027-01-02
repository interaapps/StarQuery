---
layout: home
markdownStyles: false
pageClass: sq-landing
title: Self-host StarQuery
description: See how to build a dashboard, share it with teammates and deploy StarQuery on your server with Docker or Compose.
---

<script setup>
import SelfHostedHero from '../.vitepress/theme/components/SelfHostedHero.vue'
</script>

<SelfHostedHero />

<div class="below-fold setup vp-doc">
<section>
<div>

## Quick Start

Run the published image to serve the app and backend on loopback. A Docker volume keeps your SQLite metadata across restarts.

Open `http://localhost:8080` and create the first administrator. To provision a team at startup, use the [initial config generator](/deploy/initial-config).

</div>
<div>

```bash
docker run -d \
  --name starquery \
  -p 127.0.0.1:8080:8080 \
  --add-host=host.docker.internal:host-gateway \
  -v starquery-data:/var/lib/starquery \
  --restart unless-stopped \
  interaapps/starquery
```

Use `host.docker.internal` for datasources on the Docker host. Inside the container, `localhost` points to the container itself.

</div>
</section>
<section>
<div>

## With Docker Compose

Save the example as `compose.yml`. In the same directory, run `docker compose up -d`. This starts the same image with a separate volume for this Compose project.

To build the current checkout, use the [repository Compose file](/deploy/docker#compose-variant).

</div>
<div>

```yaml
services:
  app:
    image: interaapps/starquery:latest
    environment:
      HOST: 0.0.0.0
      PORT: 8080
      STARQUERY_MODE: hosted
      STARQUERY_SERVER_NAME: StarQuery Hosted
      STARQUERY_META_DRIVER: sqlite
      STARQUERY_META_SQLITE_PATH: /var/lib/starquery/starquery-meta.sqlite
    ports:
      - '127.0.0.1:8080:8080'
    volumes:
      - starquery-app-data:/var/lib/starquery
    restart: unless-stopped

volumes:
  starquery-app-data:
```

</div>
</section>
<section>
<div>

## Next Steps

Before opening public access, complete onboarding and set the [external origin](/deploy/hosted-configuration#core-settings) for your reverse proxy.

</div>
<div>

- [Connect your first datasource](/guide/getting-started#connect-your-first-datasource) and [assign workspace access](/reference/permissions#assign-workspace-access).
- [Set up OpenID Connect](/deploy/oidc) for team sign-in.
- [Configure the hosted server](/deploy/hosted-configuration) or look up [environment variables](/reference/configuration).
- [Upgrade an existing installation](/deploy/upgrading) and verify your metastore.

</div>
</section>
</div>
