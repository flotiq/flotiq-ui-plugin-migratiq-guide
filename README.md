# Migratiq Guide Plugin

## Overview

After a migration made with Migratiq, this plugin shows on the dashboard of the Space the steps that are left to finish the move:

1. Check what needs a look: the list of simplified and skipped items.
2. Switch the website to Flotiq.
3. Turn off the old CMS.

It is the second place of the guide that Migratiq shows after a migration, with the same steps and texts.

Status: a working draft. It runs only with the script served from `localhost`. It isn't on the Flotiq plugin host yet, and Migratiq doesn't install it yet. On 22 December 2026, version 0.1.0 passed a trial in the production panel on a test Space: the section on the dashboard, saving progress and hiding the guide.

## How it works

1. After a migration, Migratiq writes one object of the type `_plugin_settings` into the customer's Space, with `enabled: true`, the address of the script and the `settings` field. An API key with read and write access may do this, and the plugin is enabled without a click in the panel.
2. The panel loads the script and the plugin reads `settings`. It detects nothing by itself: if `settings` holds no migration in a format it knows, it adds nothing to the dashboard.
3. Progress (ticked groups, confirmations) is saved in three places: in the browser, in the panel's memory (`setPluginSettings`) and in the plugin's own `_plugin_settings` object in Flotiq, through the API client the panel gives to plugins. The copy in Flotiq lets everyone in the Space see the same state. If Flotiq refuses the write, progress stays in that person's browser and the console gets a warning. On load, the newer copy wins.

The plugin uses the Flotiq API only through the panel's client and only to save its own settings. It calls no other server.

## Migration data

The `settings` field is JSON text. An example is in `examples/settings.json`. Migratiq writes this format at the end of an import (`packages/core/src/guide-plugin.ts` in the Migratiq repo).

| Field | Meaning |
|---|---|
| `v` | Version of the format, now `2`. The plugin ignores any other value |
| `source` | `contentful` or `payload` |
| `spaceName` | Name of the Space, used in the texts |
| `usage` | Where the content is used. `mobile_app` alone gives the version without the AI kit |
| `review` | Groups to check, described below. An empty list removes step 1 |
| `webhooks` | Number of webhooks that were moved. Zero hides the part about webhooks |
| `plan` | `objects` and `freeLimit`. The warning shows when there are more objects than the limit |
| `otherLocales` | `moved` and `left`: languages that stayed in the source |
| `mapping` | Optional. The `mapping.json` of the AI kit for this migration: old and new names of types and fields and the shape of each value, with `migratiqMapping: 1`. With it the plugin puts the kit together on the page and the user downloads it in step 2. Without it, or in another version, the guide sends the user to the migration page in Migratiq |
| `links` | Optional. `kit` and `names`: direct download addresses for the AI kit and the list of names. Migratiq does not write them. It writes no link to the migration either, because every API key of the Space can read plugin settings |
| `progress` | Written by the plugin: `checked`, `kit`, `switched`, `off`, `hidden` and `at` (time of the last change) |
| `migrationId`, `finishedAt` | Not shown. A new `migrationId` starts the progress from zero |

Rules:

- `settings` holds no keys, no content of entries and no link that opens anything, only identifiers, names of types and fields, codes and numbers. Checked on 22.12: a read-only API key of a Space reads `_plugin_settings`, so treat everything in `settings` as visible to whoever has any key of that Space.
- Anyone who can edit the Space can change the settings. So text from the settings goes onto the page only as text, and links must start with `https://`.
- Migratiq writes codes, and the plugin has the sentences for them ("Reasons" in `plugins/index.js`). They are a copy of the sentences of step 8 in Migratiq (`apps/web/src/steps/result/view.ts` there), so a change of a sentence has to be made in both places. A code the plugin does not know gets a general sentence.

One group of `review`:

| Field | Meaning |
|---|---|
| `id` | `files`, `webhooks` or `type:<ID of the type in the source>`. The plugin keeps ticks by this ID |
| `label` | Name of the type. Not used for `files` and `webhooks` |
| `skipped`, `simplified` | How many items of each kind the group has |
| `unit` | `entry` when `simplified` counts entries only, otherwise `item` |
| `skippedItems` | Skipped items, one by one: `kind` (`type`, `entry`, `asset`, `webhook`), `sourceId`, `error`, `issues` (`code`, `fieldId`), `name` of a webhook and `entries` of a type |
| `skippedMore` | Skipped items that are not in `skippedItems`, because Migratiq lists the first 200 of a group |
| `reasons` | Why items were simplified: `code` (a code of an issue, or `refused`), `fieldId`, `kind` and `count` |

## Development

### Quick start

The plugin is one file, `plugins/index.js`, with no packages, so there is nothing to install. It is written by hand, except the text of the AI kit skill (see "The AI kit"). Node 22 or newer.

1. `yarn start` - serves the plugin and a preview page from `http://localhost:3053`
2. `yarn test` - runs the tests
3. `yarn build` - production build

`npm start`, `npm test` and `npm run build` do the same.

### Output

The build copies the plugin to `dist/index.js` and the manifest to `dist/plugin-manifest.json`.

### Preview

With `yarn start` running, `http://localhost:3053/` shows a page that stands in for the dashboard, with a choice of migrations and a dark mode.

### Loading the plugin

The plugin shows nothing without a migration in its settings, so loading it from the manifest alone is not enough. To see it in the panel, write the same object that Migratiq writes. With `yarn start` running, the local server gives that object with the example migration at `/plugin-object.json`.

Use a test Space and a key with read and write access, set as `FLOTIQ_API_KEY` in your terminal:

```bash
curl -s http://localhost:3053/plugin-object.json | curl -s -X POST "https://api.flotiq.com/api/v1/content/_plugin_settings" -H "X-AUTH-TOKEN: $FLOTIQ_API_KEY" -H "Content-Type: application/json" --data-binary @-
```

Then open the dashboard of that Space in a browser on the same computer and reload the page. To remove the plugin:

```bash
curl -s -X DELETE "https://api.flotiq.com/api/v1/content/_plugin_settings/flotiq.migratiq-guide" -H "X-AUTH-TOKEN: $FLOTIQ_API_KEY"
```

To start over with clean progress, remove the plugin and write it again. This works only on the computer that runs the local server. Other people in that Space won't get the script.

### The AI kit

The kit the user downloads in step 2 is `migratiq-kit.zip`: the skill for a coding assistant and `mapping.json` from the settings. For a migration used only in a mobile app the download is `mapping.json` alone.

The skill is a copy of `packages/ai-kit/kit` of the Migratiq repo. It is here twice: as readable files in `kit/`, and as text inside `plugins/index.js` between the lines `kit:start` and `kit:end`, because the plugin is one script. After a change of the skill in Migratiq:

```bash
node scripts/kit.mjs <path to the Migratiq repo>/packages/ai-kit/kit
```

That copies the files into `kit/` and writes them into the script. `node scripts/kit.mjs` alone writes `kit/` into the script. A test fails when the two differ. The skill describes version 1 of `mapping.json`; a new version in Migratiq needs a new copy of the skill and a new `MAPPING_VERSION` in the script.

### Tests

The tests cover reading the settings, the order and locks of the steps, what the buttons do and the archive of the AI kit, on a stand-in for the page. They don't open a browser.

### Releases

Every push to `main` runs the tests, builds `dist/` and attaches `<version>.tar.gz` to the GitHub release tagged with the version from `plugin-manifest.json`. The archive holds `index.js` and `plugin-manifest.json`.

To release a new version, change the version in `plugin-manifest.json`, `package.json` and `plugins/index.js` (a test checks that they match) and add an entry to `CHANGELOG.md`. A version is released once: a push without a new version runs the tests and the build and leaves the release as it is, because Spaces load the script of the version they were given.

The workflow reads the repository and nothing more, except its `release` job, which runs only on `main`, runs no code from the repository and may write releases. Its actions are pinned to commits. The file alone does not protect a release: someone with write access can still change the workflow on a branch or replace a release by hand. That needs settings of the repository: a protected `main` with a review by a second person, and a rule that keeps tags and releases from being changed.

## What we learned about the panel

None of this is in the plugin documentation; it comes from trials in the production panel.

- **Dashboard section.** The panel reads `id`, `label`, `content` and `visible` from what the handler of `flotiq.dashboard.section::add` returns. `content` may be an HTML element. The panel prints `label` as a heading above the section.
- **Saving settings.** `setPluginSettings` alone doesn't survive a page reload. `client['_plugin_settings'].patch(id, { settings })` does; it worked for the owner of the Space, at that time without any entry in `permissions`. The manifest now asks for the right to update `_plugin_settings`, as the AI Integration plugin does.
- **Hiding.** The panel remembers a section once it was on the dashboard. If the plugin then returns nothing for it, the panel shows "This plugin is disabled" with a button to remove the panel. So a hidden guide returns the section with `visible: false`. The panel takes it off only after a reload and keeps the heading until then, which is why one sentence and "Show it again" stay under it.
- **Removing the plugin.** A user who had the section on the dashboard sees the same "plugin disabled" message after the plugin is removed from the Space.

## Not verified and open

- **Script host.** Production loads plugins only from a few hosts, among them Flotiq's own plugin host and `localhost`. For the plugin to work for customers the script has to be served from the Flotiq plugin host. The registry there serves plugins as `https://plugins.flotiq.com/files/<id>/<version>/index.js` and puts that address into the manifest it gives out, so `url` in this repository stays local. On 22 December 2026 the registry didn't list this plugin; a release on GitHub alone doesn't add it.
- **The plugin ID with a dot.** The trial used the ID `migratiq-guide`, also as the ID of the object. `flotiq.migratiq-guide` as an object ID, and the commands in "Loading the plugin", were not tried yet.
- **The permission in the manifest.** Added after the trial, so not tried in the panel yet.
- **Downloading the AI kit.** The download made on the page was tried only in the tests and with `unzip`, not in a browser inside the Flotiq panel. The texts for a migration used only in a mobile app still say there is no AI kit for mobile apps, while the skill now has a guide for them; that part of the plugin was not updated. Without `mapping` in the settings the plugin sends the user to the migration page in Migratiq and doesn't hold back the confirmation.
- **Progress shared with Migratiq.** Ticks in the plugin and in the guide in Migratiq are separate. The plugin says so under the list and lets the user hide the guide at any time.
- **Saving progress as a regular user.** Not tried for a user of the Space without administrator rights.
- **Bringing a hidden guide back.** After a reload there is no way to show it again other than writing the plugin anew.
- **Dark mode.** The styles assume the class `dark` on the panel's page.
- **A second migration into the same Space.** A new write replaces the settings together with the progress.
- **Small screens.** Not looked at on a phone.
- **Licence.** No licence file yet. Other Flotiq UI plugins use MIT.

## Collaborating

If you found a bug, please open an issue in this repository. For questions and ideas, use the [Flotiq Discord server](https://discord.gg/FwXcHnX).
