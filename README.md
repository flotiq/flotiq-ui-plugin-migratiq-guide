<a href="https://flotiq.com/">
    <img src="https://editor.flotiq.com/fonts/fq-logo.svg" alt="Flotiq logo" title="Flotiq" align="right" height="60" />
</a>

# Migratiq Guide Plugin

## Overview

After a migration made with Migratiq, this plugin shows on the dashboard of the Space the steps that are left to finish the move:

1. Check what needs a look: simplified and skipped items, ticked off one by one or a whole group at once.
2. Switch the website to Flotiq, with the AI kit for a coding assistant.
3. Turn off the old CMS.

Migratiq enables the plugin at the end of an import and writes the migration into the plugin settings. Without a migration in its settings the plugin shows nothing. An example of the settings is in `examples/settings.json`.

Progress is saved in the plugin settings, so everyone in the Space sees the same state. The settings hold no keys and no content of entries, and the plugin calls no server other than Flotiq.

## Development

Node 22 or newer. The only package is esbuild, which puts the modules into the one script the panel loads.

1. `yarn install --frozen-lockfile --ignore-scripts` - installs esbuild in the version from `yarn.lock`
2. `yarn start` - serves the plugin and a preview page from `http://localhost:3053`
3. `yarn test` - runs the tests
4. `yarn build` - builds `dist/index.js` and `dist/plugin-manifest.json`

The code is laid out as in other Flotiq plugins: `plugins/index.js` registers the plugin, `plugins/dashboard-section/` holds the guide, and `common/` holds what does not depend on the page (settings, texts, the AI kit). After a change in `kit/`, run `node scripts/kit.mjs`.

## Releases

Every push to `main` runs the tests and the build, and attaches `<version>.tar.gz` to the GitHub release of the version from `plugin-manifest.json`. A version is released once.

To release a new version, change the version in `plugin-manifest.json` and `package.json`, and add an entry to `CHANGELOG.md`.

## Collaborating

If you found a bug, please open an issue in this repository. For questions and ideas, use the [Flotiq Discord server](https://discord.gg/FwXcHnX).
