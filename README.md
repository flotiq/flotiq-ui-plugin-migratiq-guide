# Migratiq guide: a Flotiq UI plugin

After a migration made with Migratiq, this plugin shows on the dashboard of the Space the steps that are left to finish the move: checking the list of simplified and skipped items, switching the website to Flotiq and turning off the old CMS. It is the second place of the guide that Migratiq shows after a migration, with the same steps and texts.

Status: a working draft. It runs only with the script served from `localhost`. It isn't on the Flotiq plugin host yet, and Migratiq doesn't install it yet. On 22 December 2026 it passed a trial in the production panel on a test Space: the section on the dashboard, saving progress and hiding the guide.

## How it works

1. After a migration, Migratiq writes one object of the type `_plugin_settings` into the customer's Space, with `enabled: true`, the address of the script and the `settings` field. An API key with read and write access may do this, and the plugin is enabled without a click in the panel.
2. The panel loads the script and the plugin reads `settings`. It detects nothing by itself: if `settings` holds no migration in a format it knows, it adds nothing to the dashboard.
3. Progress (ticked groups, confirmations) is saved in three places: in the browser, in the panel's memory (`setPluginSettings`) and in the plugin's own `_plugin_settings` object in Flotiq, through the API client the panel gives to plugins. The copy in Flotiq lets everyone in the Space see the same state. If Flotiq refuses the write, progress stays in that person's browser and the console gets a warning. On load, the newer copy wins.

The plugin is one file, `src/index.js`, with no build step and no packages. It uses the Flotiq API only through the panel's client and only to save its own settings. It calls no other server.

## Settings

The `settings` field is JSON text. An example is in `examples/settings.json`. This is also the format Migratiq is going to write.

| Field | Meaning |
|---|---|
| `v` | Version of the format, now `1`. The plugin ignores any other value |
| `source` | `contentful` or `payload` |
| `spaceName` | Name of the Space, used in the texts |
| `usage` | Where the content is used. `mobile_app` alone gives the version without the AI kit |
| `review` | Groups to check: `id`, `label`, `skipped`, `simplified` and `items` (`title`, `code`, `text`, `url`). An empty list removes step 1 |
| `webhooks` | Number of webhooks that were moved. Zero hides the part about webhooks |
| `plan` | `objects` and `freeLimit`. The warning shows when there are more objects than the limit |
| `otherLocales` | `moved` and `left`: languages that stayed in the source |
| `links` | `kit` and `names`: where to download the AI kit and the list of names |
| `progress` | Written by the plugin: `checked`, `kit`, `switched`, `off`, `hidden` and `at` (time of the last change) |
| `migrationId`, `finishedAt` | Not shown. A new `migrationId` starts the progress from zero |

Rules:

- `settings` holds no keys and no content of entries, only identifiers, numbers and ready sentences.
- Anyone who can edit the Space can change the settings. So text from the settings goes onto the page only as text, and links must start with `https://`.
- The reasons (`items[].text`) come ready from Migratiq.

## Running it

Node 22 or newer. Nothing to install.

**Preview without Flotiq**

```bash
node scripts/dev.mjs
```

`http://localhost:3053/` shows a page that stands in for the dashboard, with a choice of migrations and a dark mode.

**In the real panel, on a test Space**

1. Set `FLOTIQ_API_KEY` in your terminal: a read and write key of a test Space. The script never prints it.
2. Install the plugin with the example settings:

   ```bash
   node scripts/install.mjs
   ```

3. Run `node scripts/dev.mjs`, open the dashboard of that Space in a browser on the same computer and reload the page.
4. When you finish, remove the plugin: `node scripts/install.mjs --remove`.

This works only on the computer that runs the local server. Other people in that Space won't get the script.

## Tests

```bash
node --test
```

The tests cover reading the settings, the order and locks of the steps, and what the buttons do, on a stand-in for the page. They don't open a browser.

## Releases

Every push to `main` runs the tests, builds `dist/` and attaches `<version>.tar.gz` to the GitHub release tagged with the version from `plugin-manifest.json`, the same way other Flotiq UI plugins do. The archive holds `index.js` and `plugin-manifest.json`.

To release a new version, change the version in `plugin-manifest.json`, `package.json` and `src/index.js` (a test checks that they match) and add an entry to `CHANGELOG.md`. A push without a new version replaces the archive of the current release.

## What we learned about the panel

None of this is in the plugin documentation; it comes from trials in the production panel.

- **Dashboard section.** The panel reads `id`, `label`, `content` and `visible` from what the handler of `flotiq.dashboard.section::add` returns. `content` may be an HTML element. The panel prints `label` as a heading above the section.
- **Saving settings.** `setPluginSettings` alone doesn't survive a page reload. `client['_plugin_settings'].patch(id, { settings })` does; it worked for the owner of the Space, at that time without any entry in `permissions`. The manifest now asks for the right to update `_plugin_settings`, as the AI Integration plugin does.
- **Hiding.** The panel remembers a section once it was on the dashboard. If the plugin then returns nothing for it, the panel shows "This plugin is disabled" with a button to remove the panel. So a hidden guide returns the section with `visible: false`. The panel takes it off only after a reload and keeps the heading until then, which is why one sentence and "Show it again" stay under it.
- **Removing the plugin.** A user who had the section on the dashboard sees the same "plugin disabled" message after the plugin is removed from the Space.

## Not verified and open

- **Script host.** Production loads plugins only from a few hosts, among them Flotiq's own plugin host and `localhost`. For the plugin to work for customers the script has to be served from the Flotiq plugin host. Then `url` in `plugin-manifest.json` changes.
- **Downloading the AI kit.** Everyone in the Space can see the address in `links.kit`. If the download needs a private link to the migration, it has to be decided whether such a link may sit in plugin settings. Without an address the plugin sends the user to the migration page in Migratiq and doesn't hold back the confirmation.
- **Progress shared with Migratiq.** Ticks in the plugin and in the guide in Migratiq are separate for now.
- **Saving progress as a regular user.** Not tried for a user of the Space without administrator rights.
- **The permission in the manifest.** Added after the trial, so not tried in the panel yet.
- **Bringing a hidden guide back.** After a reload there is no way to show it again other than installing the plugin anew.
- **Dark mode.** The styles assume the class `dark` on the panel's page.
- **A second migration into the same Space.** A new write replaces the settings together with the progress.
- **Small screens.** Not looked at on a phone.
- **Licence.** No licence file yet.
