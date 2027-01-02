# Electron Desktop

The Electron app packages the frontend and starts a local backend automatically.

## Open a workspace

Choose **Local computer** to work without signing in. The built-in backend runs in [local mode](/guide/runtime-modes#electron-desktop) and stores its SQLite metastore under `backend/starquery-meta.sqlite` in the app's user data directory. Your SQLite and DuckDB datasource files stay at the paths you configure.

To work on a team project, choose **Add server**, enter its StarQuery URL and sign in. Switching servers changes the available workspaces, drivers and permissions. You can use the agent with either server.

## Desktop updates

If you are on 1.0.0 or earlier, install the first release with update support manually from [GitHub Releases](https://github.com/interaapps/StarQuery/releases). Keep the same installation type. An update replaces the app and its local backend. A [hosted server](/deploy/upgrading) has its own upgrade schedule.

In **Settings → Updates**, choose a release channel and how to receive releases. Stable includes final releases. Preview also includes alpha, beta and release candidates. Preview builds initially follow Preview. Returning to Stable waits for a newer stable version.

- **Download automatically** checks shortly after launch and every six hours on macOS and Windows Squirrel installations. Choose **Restart now** when ready or **Later** to finish your work. A downloaded update takes effect on the next launch.
- **Notify only** checks the version on GitHub. Start the download yourself or follow the release link. Use your original package source for Linux and MSIX, including Microsoft Store installations.
- **Off** disables future version checks. It leaves any update already downloaded in place.

Save changes, finish running requests and close open transactions before restarting. When a release requires manual steps, review the release notes and download it manually. Before migrating an existing local SQLite metastore, StarQuery saves a consistent copy in a new `backend/pre-upgrade-*/starquery-meta.sqlite` directory under the app's user data. Protect these copies like your connection credentials. If the backup fails, StarQuery stops the migration.

## Connect the desktop agent

The agent is optional. New installations start with **No provider**. You can use the database tools, interfaces and workflows without installing any AI software.

To enable chat, select a provider in **Settings → Providers**. **Detected** means StarQuery found the executable. Only the selected provider starts. For Codex and Claude Code, StarQuery can also use a CLI installed by a desktop app.

For Codex, Claude Code and Antigravity, choose **Install & sign in** if the CLI is missing. Review the installer URL and confirm. StarQuery runs the provider's installer under your user account. It may update your PATH. StarQuery checks for an existing login before opening the browser. If you already have the CLI, choose **Sign in**. Complete the provider's sign-in page and StarQuery reconnects automatically.

Choose **Show terminal** to follow installer output and errors in the settings or a new chat. Scroll up to pause automatic scrolling. **Hide terminal** leaves the installer running. StarQuery keeps recent output in memory until you switch providers or reset the session. The preview excludes the sign-in process.

**Cancel** stops the current step. A completed installation stays on your computer. If the browser does not open, expand **Terminal instructions** in **Settings → Providers** for your system's commands. On Windows use PowerShell. See the installation guides for [Codex](https://learn.chatgpt.com/docs/config-file/environment-variables), [Claude Code](https://code.claude.com/docs/en/setup) and [Antigravity](https://antigravity.google/docs/getting-started/?tab=cli).

| Provider | Executable | Sign in | Optional path override |
| --- | --- | --- | --- |
| [Codex](https://developers.openai.com/codex/cli/) | `codex` | `codex login` | `STARQUERY_CODEX_PATH` |
| [Claude Code](https://code.claude.com/docs/en/cli-reference) | `claude` | `claude auth login` | `STARQUERY_CLAUDE_PATH` |
| [OpenCode](https://opencode.ai/docs/acp/) | `opencode` | `opencode auth login` if required by the model | `STARQUERY_OPENCODE_PATH` |
| [Antigravity CLI](https://antigravity.google/docs/cli/reference/) | `agy` | `agy login` | `STARQUERY_AGY_PATH` |

If detection fails, use **Choose executable** to select a trusted binary. You can also set the corresponding environment variable to its absolute path before launching StarQuery. A saved path takes priority over an environment variable. Either one disables fallback and the installation offer. **Auto-detect** clears the saved path. After signing in manually, click **Reconnect**.

- On macOS, StarQuery also checks ChatGPT and Codex in `/Applications` and `~/Applications`. It resolves symbolic links before launching Codex so the sandbox can start its helper. Codex needs a file-based login in `$CODEX_HOME/auth.json` or `~/.codex/auth.json`. A keychain-only login or an environment variable alone does not provide that file.
- If the standalone Claude Code CLI is missing or fails to start, StarQuery checks the versions installed by Claude Desktop on macOS and Windows, newest first. Claude Code offers model aliases such as Sonnet, Opus and Haiku.
- If the browser confirms sign-in but Claude Code still shows **Sign in**, choose **Reconnect**. If it stays disconnected, open **Terminal instructions** in **Settings → Providers**. Run the displayed `auth status` command to check the exact CLI that StarQuery uses. If it reports that you are signed out, run the displayed `auth login` command and finish in the browser. Choose **Reconnect** again.
- OpenCode needs ACP with HTTP MCP support. Model and reasoning options come from the connected session. A successful connection does not guarantee access to every model.
- Antigravity needs the [headless CLI](https://antigravity.google/docs/cli/headless/). Select the CLI default if the model list is unavailable.

On Windows, choose the corresponding `.exe` file. When Windows blocks symbolic links to the CLI login, StarQuery tries a hard link on the same volume. If the profile and login are on different drives, you may need permission to create symbolic links.

Review [agent permissions and chat storage](/guide/mcp) before sharing data. Select **No provider** at any time between requests to disconnect and disable the agent. Saved chats stay on your device.

## Build Outputs

Available package formats depend on the target platform.

- macOS `.zip`
- Windows Squirrel installer
- Windows `.msix`
- Linux `.deb`
- Linux `.rpm`

## Local Electron Build

From the repository root, run `pnpm --dir packages/electron start` to launch the app during development. Restart Electron after changes to the main process or preload. To build an unpacked app, run the following command.

```bash
pnpm --dir packages/electron package
```

To create distributable artifacts, run the following command.

```bash
pnpm --dir packages/electron make
```

## Signing and Store Work

Electron Forge reads these settings when you build the app. Signing and notarization are off by default.

### Windows MSIX

For Microsoft Store submissions, match the publisher and package identity to the values in Partner Center. Leave `STARQUERY_MSIX_SIGN` off when Microsoft signs the package.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `STARQUERY_MSIX_PUBLISHER` | `CN=StarQuery` | Publisher in the manifest |
| `STARQUERY_MSIX_PUBLISHER_DISPLAY_NAME` | `StarQuery` | Publisher name shown to users |
| `STARQUERY_MSIX_IDENTITY_NAME` | `InteraApps.StarQuery` | Package identity |
| `STARQUERY_MSIX_PACKAGE_DISPLAY_NAME` | `StarQuery` | Package name shown to users |
| `STARQUERY_MSIX_APP_DISPLAY_NAME` | `StarQuery` | Name in the Windows launcher |
| `STARQUERY_MSIX_BACKGROUND_COLOR` | `#101828` | Tile background |
| `STARQUERY_MSIX_MIN_OS_VERSION` | `10.0.19041.0` | Minimum Windows version |
| `STARQUERY_MSIX_MAX_OS_VERSION_TESTED` | Same as the minimum | Highest tested Windows version |
| `STARQUERY_MSIX_WINDOWS_KIT_VERSION` | Auto-detect | Windows SDK version |
| `STARQUERY_MSIX_WINDOWS_KIT_PATH` | Auto-detect | Absolute path to the Windows SDK |
| `STARQUERY_MSIX_SIGN` | `false` | Set to `true` to sign the MSIX locally |

For a signed build, set `WINDOWS_CERTIFICATE_FILE` to the path of the `.pfx` file and `WINDOWS_CERTIFICATE_PASSWORD` to its password. The GitHub Actions release workflow reads the base64-encoded certificate and its password from the secrets `STARQUERY_WINDOWS_CERTIFICATE_BASE64` and `STARQUERY_WINDOWS_CERTIFICATE_PASSWORD`.

### macOS signing and notarization

Set `STARQUERY_MAC_SIGN=true` to sign the app for ZIP distribution. Electron Forge looks for a signing identity in the keychain. Use `APPLE_SIGN_IDENTITY` to select a specific Developer ID Application certificate.

The bundle ID defaults to `com.interaapps.starquery` and the app category to `public.app-category.developer-tools`. Override them with `STARQUERY_MAC_BUNDLE_ID` and `STARQUERY_MAC_APP_CATEGORY`.

To notarize the signed build, set `STARQUERY_MAC_NOTARIZE=true` and supply one set of credentials.

| Method | Environment variables |
| --- | --- |
| App Store Connect API key | `APPLE_API_KEY` (path to the `.p8` file), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` |
| Apple ID | `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` |

In GitHub Actions, store the base64-encoded `.p12` certificate in `APPLE_SIGN_CERTIFICATE_P12_BASE64` and its password in `APPLE_SIGN_CERTIFICATE_PASSWORD`. For API key notarization, use `APPLE_NOTARY_API_KEY_P8_BASE64` for the encoded key. The remaining credentials use the same secret names as the environment variables above.
