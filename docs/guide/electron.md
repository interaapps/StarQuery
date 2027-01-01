# Electron Desktop

The Electron app packages the frontend and starts a local backend automatically.

## Open a workspace

Choose **Local computer** to work without signing in. The built-in backend runs in [local mode](/guide/runtime-modes#electron-desktop) and stores its SQLite metastore under `backend/starquery-meta.sqlite` in the app's user data directory. Your SQLite and DuckDB datasource files stay at the paths you configure.

To work on a team project, choose **Add server**, enter its StarQuery URL and sign in. Switching servers changes the available workspaces, drivers and permissions. You can use the agent with either server.

## Connect the desktop agent

The agent is optional. New installations start with **No provider**. You can use the database tools, interfaces and workflows without installing any AI software.

To enable chat, install one CLI and sign in from a terminal. In **Settings → Providers**, select the provider and check its status. **Detected** means StarQuery found the executable. Only the selected CLI starts.

| Provider | Executable | Sign in | Optional path override |
| --- | --- | --- | --- |
| [Codex](https://developers.openai.com/codex/cli/) | `codex` | `codex login` | `STARQUERY_CODEX_PATH` |
| [Claude Code](https://code.claude.com/docs/en/cli-reference) | `claude` | `claude auth login` | `STARQUERY_CLAUDE_PATH` |
| [OpenCode](https://opencode.ai/docs/acp/) | `opencode` | `opencode auth login` if required by the model | `STARQUERY_OPENCODE_PATH` |
| [Antigravity CLI](https://antigravity.google/docs/cli/reference/) | `agy` | `agy login` | `STARQUERY_AGY_PATH` |

If detection fails, use **Choose executable** to select a trusted binary or set the corresponding environment variable to its absolute path before launching StarQuery. **Auto-detect** clears the saved path. After signing in, click **Reconnect**.

- Codex needs a file-based login in `$CODEX_HOME/auth.json` or `~/.codex/auth.json`. A keychain-only login or an environment variable alone does not provide that file.
- Claude Code uses your local CLI login and offers model aliases such as Sonnet, Opus and Haiku.
- OpenCode needs ACP with HTTP MCP support. Model and reasoning options come from the connected session. A successful connection does not guarantee access to every model.
- Antigravity needs the [headless CLI](https://antigravity.google/docs/cli/headless/). Select the CLI default if the model list is unavailable.

On Windows, choose the corresponding `.exe` file. Profiles that link to a local login file require permission to create symbolic links.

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
