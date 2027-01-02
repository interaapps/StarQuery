# Upgrade StarQuery on Docker

Choose the instructions that match how you started StarQuery. The standard hosted image serves both the web app and the API. Expect a short interruption when the container is replaced.

| How you installed StarQuery | What to update |
| --- | --- |
| [Compose with a published image](#compose-with-a-published-image) | Pull the new image and recreate the `app` service. |
| [Compose from the repository](#compose-from-the-repository) | Check out the release and rebuild `app`. |
| [Standalone Docker container](#standalone-docker-container) | Pull the image and recreate the container with its original settings and volume. |

## Check for a release

Open **Administration** to see the running server version and any available upgrade. Choose **Check for updates** to refresh the result or dismiss a notice for this version. The server checks GitHub when an administrator opens this page. Successful checks are cached for a day, failed attempts for 15 minutes and manual retries for one minute. Set `STARQUERY_UPDATE_CHECKS=false` on the server to disable all external update checks.

The notice is informational. Only the operator can replace containers. If your version predates update notices, use the same steps below for the first upgrade. If the Docker Hub tag is unavailable, the published GHCR image is `ghcr.io/interaapps/starquery-backend`. Verify that the exact tag is available in your chosen registry before stopping the service.

## Before you start

1. Read the [release notes](https://github.com/interaapps/StarQuery/releases), including any required intermediate versions. For production, choose an exact published image tag. The `latest` tag follows stable releases. For a preview, use its explicit tag.
2. Record your current image digest or source commit, configuration, volume name and [metastore settings](./hosted-configuration.md#metastore). Keep your previous image available for rollback. Protect any credentials in the configuration and backup.
3. Ask users to save drafts, finish jobs and close transactions. Keep the instance out of use until you verify the upgrade.
4. Back up the metastore before starting the new version. For a standalone container, use the backup steps in [that section](#standalone-docker-container). StarQuery applies migrations at startup and reapplies any [bootstrap configuration](./initial-config.md).

> **Keep your data.** Use the original Compose directory, project name, environment and override files throughout. The standalone example uses `starquery-data`, while Compose usually adds a project prefix to `starquery-app-data`. Never run [`docker compose down -v`](https://docs.docker.com/reference/cli/docker/compose/down/) during an upgrade. It can delete the volume containing your accounts, connections and saved work.

### Back up the metastore

For the default **SQLite** setup, stop all writers and copy the whole data directory. This example uses a POSIX shell and the [published Compose setup](./hosted.md#with-docker-compose) with one `app` container. For the repository setup, add `-f docker-compose.hosted.yml` after `docker compose` in both commands, plus any overrides you normally use.

```bash
container=$(docker compose ps -q app) &&
  test -n "$container" &&
  docker compose stop app &&
  backup=$(mktemp -d "$HOME/starquery-backup.XXXXXXXX") &&
  docker cp "$container:/var/lib/starquery/." "$backup/" &&
  test -s "$backup/starquery-meta.sqlite" &&
  printf 'Backup directory: %s\n' "$backup"
```

[Docker can copy files from a stopped container](https://docs.docker.com/reference/cli/docker/container/cp/). Adjust the paths if you changed the SQLite location. Confirm that the backup is readable and that you can restore it before continuing. A nonempty file alone does not establish that the database is intact.

For **MySQL**, stop all StarQuery instances using the metastore. Take and verify a database backup using your MySQL backup procedure. Copying the app volume alone leaves out the external metastore.

## Compose with a published image

In the [hosted example](./hosted.md#with-docker-compose), the service is called `app`. If you pin a version, change the tag or digest in `image:` or the corresponding environment variable first. If you already track `latest`, leave the tag in place to follow stable releases.

```bash
docker compose pull app &&
  docker compose up -d app
docker compose logs --tail=100 app
```

[`pull`](https://docs.docker.com/reference/cli/docker/compose/pull/) downloads the image. [`up`](https://docs.docker.com/reference/cli/docker/compose/up/) recreates the service when the image changes and keeps the mounted volume. Restarting the old container alone keeps its old image. If you deploy the frontend separately, upgrade both images to the same release.

## Compose from the repository

The repository's `docker-compose.hosted.yml` builds from your checkout. The root `docker-compose.yml` starts sample databases. Save any local changes before switching versions. In a clean checkout, enter the full Git tag from the release notes, including the leading `v`.

```bash
printf 'Release tag: '
read -r release_tag &&
  git fetch --tags origin &&
  git switch --detach "refs/tags/$release_tag" &&
  STARQUERY_VERSION="${release_tag#v}" docker compose -f docker-compose.hosted.yml up -d --build app
docker compose -f docker-compose.hosted.yml logs --tail=100 app
```

The build argument records the checked-out version for the next update check. Unversioned builds display `dev` and skip checks. If you rebuild later, supply the matching version again.

If you use the bootstrap override, include `-f docker-compose.bootstrap.yml` after `-f docker-compose.hosted.yml` throughout. Verify your mounted bootstrap file and environment before starting the new build.

## Standalone Docker container

These commands match the [persistent quick start](./hosted.md#quick-start). Enter the exact **image tag** available in the registry. Preserve any custom ports, environment files, networks and mounts. Check the existing volume name before you proceed.

```bash
printf 'Image tag: '
read -r image_tag &&
  docker pull "interaapps/starquery:$image_tag"
```

Once the pull succeeds, stop the container and back up the metastore. For the default SQLite setup, use the following commands.

```bash
docker stop starquery &&
  backup=$(mktemp -d "$HOME/starquery-backup.XXXXXXXX") &&
  docker cp starquery:/var/lib/starquery/. "$backup/" &&
  test -s "$backup/starquery-meta.sqlite" &&
  printf 'Backup directory: %s\n' "$backup"
```

After verifying the backup, keep the old container stopped under a spare name. Run the new container in the same shell.

```bash
docker rename starquery "starquery-previous-$(date +%Y%m%d%H%M%S)" &&
  docker run -d \
    --name starquery \
    -p 127.0.0.1:8080:8080 \
    --add-host=host.docker.internal:host-gateway \
    -v starquery-data:/var/lib/starquery \
    --restart unless-stopped \
    "interaapps/starquery:${image_tag:?Set the target image tag}"
docker logs --tail=100 starquery
```

If you started the temporary [`docker run --rm` example](./docker.md#run-the-published-image), the container disappears when it stops. Its [named volume persists](https://docs.docker.com/engine/storage/volumes/). Stop it, back up the named volume, then repeat your original run command with the new image tag and the same volume. Skip the rename step.

## Verify the upgrade

Check the logs for migration and bootstrap errors. Confirm that the running image matches your target. Sign in with an existing account, open a known workspace and test a saved query using the expected permissions. If StarQuery unexpectedly prompts you to create an administrator, stop and check the volume, database and Compose project name before creating any accounts.

## Roll back

Stop the new instance and keep a copy of the failed state. If migrations or bootstrap changes may have altered the metastore, restore your verified backup into a separate volume or database. Point the previous image and configuration at the restored copy. Run only one version against it and repeat the verification steps. Restoring a backup discards any changes made after that backup.
