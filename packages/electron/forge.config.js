const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { AutoUnpackNativesPlugin } = require('@electron-forge/plugin-auto-unpack-natives');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const vendorRuntimeDependencies = require('./scripts/vendor-runtime-dependencies.cjs');

const iconBasePath = path.resolve(__dirname, 'images', 'icon');
const pngIconPath = path.resolve(__dirname, 'images', 'icon.png');
const icoIconPath = path.resolve(__dirname, 'images', 'icon.ico');
const msixAssetsPath = path.resolve(__dirname, 'images', 'msix-assets');
const isDarwin = process.platform === 'darwin';

function getPackagerIcon() {
  // Packager auto-detects a same-named .icon even with an explicit .icns path.
  // Only include StarQuery.icon on macOS 26 (Darwin 25) and Xcode 26 or newer.
  if (!isDarwin || Number.parseInt(os.release(), 10) < 25) {
    return iconBasePath;
  }

  const { stdout } = spawnSync('xcodebuild', ['-version'], { encoding: 'utf8' });
  const xcodeMajor = Number(stdout?.match(/^Xcode (\d+)/m)?.[1]);
  return xcodeMajor >= 26
    ? [iconBasePath, path.resolve(__dirname, 'images', 'StarQuery.icon')]
    : iconBasePath;
}

function readBooleanEnv(name, fallback = false) {
  const value = process.env[name];
  if (!value) {
    return fallback;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function buildMsixMakerConfig() {
  const minOsVersion =
    process.env.STARQUERY_MSIX_MIN_OS_VERSION || '10.0.19041.0';
  const maxOsVersionTested =
    process.env.STARQUERY_MSIX_MAX_OS_VERSION_TESTED || minOsVersion;

  const config = {
    sign: readBooleanEnv('STARQUERY_MSIX_SIGN', false),
    logLevel: process.env.STARQUERY_MSIX_LOG_LEVEL || 'warn',
    packageAssets: msixAssetsPath,
    manifestVariables: {
      publisher: process.env.STARQUERY_MSIX_PUBLISHER || 'CN=StarQuery',
      publisherDisplayName:
        process.env.STARQUERY_MSIX_PUBLISHER_DISPLAY_NAME || 'StarQuery',
      packageIdentity:
        process.env.STARQUERY_MSIX_IDENTITY_NAME || 'InteraApps.StarQuery',
      packageDisplayName:
        process.env.STARQUERY_MSIX_PACKAGE_DISPLAY_NAME || 'StarQuery',
      appDisplayName:
        process.env.STARQUERY_MSIX_APP_DISPLAY_NAME || 'StarQuery',
      packageBackgroundColor:
        process.env.STARQUERY_MSIX_BACKGROUND_COLOR || '#101828',
      packageMinOSVersion: minOsVersion,
      packageMaxOSVersionTested: maxOsVersionTested,
    },
  };

  if (process.env.STARQUERY_MSIX_WINDOWS_KIT_VERSION) {
    config.windowsKitVersion = process.env.STARQUERY_MSIX_WINDOWS_KIT_VERSION;
  }

  if (process.env.STARQUERY_MSIX_WINDOWS_KIT_PATH) {
    config.windowsKitPath = process.env.STARQUERY_MSIX_WINDOWS_KIT_PATH;
  }

  return config;
}

function buildMacSignConfig() {
  if (!isDarwin || !readBooleanEnv('STARQUERY_MAC_SIGN', false)) {
    return undefined;
  }

  const config = {
    hardenedRuntime: true,
    gatekeeperAssess: false,
    continueOnError: false,
  };

  const identity = process.env.APPLE_SIGN_IDENTITY || process.env.CSC_NAME;
  if (identity) {
    config.identity = identity;
  }

  return config;
}

function buildMacNotarizeConfig() {
  if (!isDarwin || !readBooleanEnv('STARQUERY_MAC_NOTARIZE', false)) {
    return undefined;
  }

  const appleApiKey = process.env.APPLE_API_KEY;
  const appleApiKeyId = process.env.APPLE_API_KEY_ID;
  const appleApiIssuer = process.env.APPLE_API_ISSUER;

  if (appleApiKey && appleApiKeyId && appleApiIssuer) {
    return {
      appleApiKey,
      appleApiKeyId,
      appleApiIssuer,
    };
  }

  const appleId = process.env.APPLE_ID;
  const appleIdPassword =
    process.env.APPLE_APP_SPECIFIC_PASSWORD || process.env.APPLE_PASSWORD;
  const teamId = process.env.APPLE_TEAM_ID;

  if (appleId && appleIdPassword && teamId) {
    return {
      appleId,
      appleIdPassword,
      teamId,
    };
  }

  return undefined;
}

const macSignConfig = buildMacSignConfig();
const macNotarizeConfig = buildMacNotarizeConfig();

module.exports = {
  packagerConfig: {
    icon: getPackagerIcon(),
    asar: true,
    protocols: [{ name: 'StarQuery', schemes: ['starquery'] }],
    appBundleId: process.env.STARQUERY_MAC_BUNDLE_ID || 'com.interaapps.starquery',
    appCategoryType:
      process.env.STARQUERY_MAC_APP_CATEGORY || 'public.app-category.developer-tools',
    afterCopy: [vendorRuntimeDependencies],
    ...(macSignConfig ? { osxSign: macSignConfig } : {}),
    ...(macNotarizeConfig ? { osxNotarize: macNotarizeConfig } : {}),
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        setupIcon: icoIconPath,
      },
    },
    {
      name: '@electron-forge/maker-msix',
      config: buildMsixMakerConfig(),
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
    {
      name: '@electron-forge/maker-deb',
      config: {
        options: {
          bin: 'StarQuery',
          icon: pngIconPath,
        },
      },
    },
    {
      name: '@electron-forge/maker-rpm',
      config: {
        options: {
          bin: 'StarQuery',
          icon: pngIconPath,
        },
      },
    },
  ],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    {
      name: '@electron-forge/plugin-vite',
      config: {
        // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
        // If you are familiar with Vite configuration, it will look really familiar.
        build: [
          {
            // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
            entry: 'src/main.js',
            config: 'vite.main.config.mjs',
            target: 'main',
          },
          {
            entry: 'src/preload.js',
            config: 'vite.preload.config.mjs',
            target: 'preload',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.mjs',
          },
        ],
      },
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
