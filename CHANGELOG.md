# CHANGELOG

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.8.0]

### Added

- The guide asks the panel for the place above the other dashboard sections, with `pinned: true` in the section it returns. A panel that knows the field pins the guide there and keeps it out of the dashboard customization. An older panel ignores the field and shows the guide after the other sections, as before

### Changed

- After "Hide this guide" the section stays visible until the page is reloaded, so the line with "Show it again" stays also in a panel that pins the guide. Before, the plugin said at once that the section isn't visible, and a panel that pins it would take the way back away with it
- Step 2 no longer says the AI kit is for a Next.js project only. The skill also covers other frameworks and static sites, which read through the same SDK, so the sentence now says so
- The source is split into modules, laid out as in other Flotiq plugins: `plugins/index.js` registers the plugin, `plugins/dashboard-section/` holds the guide and `common/` what does not depend on the page. esbuild, the only package, puts them into the same single script as before, not minified. Nothing changes in how the guide looks or works
- The version and the permissions of the plugin are read from `plugin-manifest.json`, so a release changes the version in two files, not three

## [0.7.0]

### Added

- An entry that has the same reason in several languages names them next to its ID, as codes of Flotiq with the main language first. Migratiq writes them into format 2 as `languages` of an item. The row then ends with "The codes next to an entry are the languages to check."
- The sentence for a field that was empty in the main language and holds the value of another one (`value_other_language`)
- A skipped item with a problem in a translation names the language in its sentence, as step 8 of Migratiq does

### Changed

- The skill of the AI kit is the one Migratiq gives out now. It reads the other languages of an object from `__translations`, answers what a trial run on the Payload demo had to guess (the fields of each block in `mapping.json`, captions, the Open Graph image), tells an embedded entry from a link in rich text and puts the address of Flotiq before links to files too, reads what lies deeper than two levels and every page of a list, and says that a site built to static files shows a change after its next build

### Fixed

- An entry with the same reason in several languages was listed once for each language, with the same link, and the row counted it as many times. It is listed and counted once now, also for settings Migratiq wrote before it grouped the languages

## [0.6.1]

### Changed

- The skill of the AI kit is the one Migratiq gives out now. It installs the Flotiq SDK alone, keeps the site's cache and gives 60 seconds to a cache only the old CMS used to clear, prepares a webhook for instant updates without creating it, and tells the user up front which types have fewer entries in Flotiq. Its guides also cover the alternative text and title of files, the order of lists and dates, and the notes `field_blocked` and `value_other_language`

## [0.6.0]

### Changed

- Dependabot updates: actions/checkout 7.0.1, actions/setup-node 7.2.0, actions/upload-artifact 7.0.2, actions/download-artifact 8.0.2, flotiq/check-changelog-and-version 1.1.2 #26360. Pinned actions stay pinned to a commit

## [0.5.0]

### Added

- Step 1 lists simplified entries one by one below their reason, as the guide in Migratiq does: each with its own box and the link "Edit in Flotiq", which opens the object in the Space the panel shows. Migratiq writes them into format 2 as `items` of a reason and `targetType` of a group
- Skipped items have their own boxes too. The box of a group ticks the whole group, and shows when only some of its items are ticked
- A counter of checked items, in the header of the step and below the list
- The sentence for a field the firewall in front of Flotiq stopped (`field_blocked`)

### Changed

- The look follows the mockup of the guide in Migratiq: items are apart by lines, with more room between groups, steps and blocks of text, and the content is no wider than 1120 px
- A row says what happened to the item: "Skipped entry", "Simplified type", "3 simplified entries". IDs stand in a box of their own, so an ID that is a number doesn't read as a count
- The guide has no border of its own, because the panel draws the card of a dashboard section
- Settings without the new fields still work: the list has a row for each reason with its count, and such a group is ticked off as a whole
- "Show more" adds 50 items at a time
- Ticks made while a write to Flotiq is on its way are sent together in the next one

### Fixed

- Space above the title, the lead and the list of steps was never applied: a reset of margins in the stylesheet won over it

## [0.4.0]

### Added

- The AI kit can be downloaded in step 2 without going back to Migratiq. Migratiq writes `mapping.json` of the migration into the settings as `mapping`, and the plugin packs it with its own copy of the skill into `migratiq-kit.zip`. A migration used only in a mobile app gets `mapping.json` alone
- `scripts/kit.mjs` copies the skill from the Migratiq repo into `kit/` and into the script

### Changed

- A version is released once. A push to `main` without a new version no longer replaces the archive of the current release
- The workflow only reads the repository, except the release job on `main`, and its actions are pinned to commits

## [0.3.0]

### Changed

- The plugin reads format 2 of the migration data, the one Migratiq writes: codes and numbers in place of ready sentences. Settings in format 1 are ignored
- The sentences for the codes are in the plugin, copied from step 8 of Migratiq
- A long group says how many skipped items are not listed

### Removed

- Links to the source CMS next to an item, because the migration data no longer carries them

## [0.2.2]

### Added

- "Hide this guide" is available from the start, with a note for people who finished the steps in Migratiq

## [0.2.1]

### Changed

- The release is made with the same action as in other Flotiq UI plugins
- Dependabot watches npm only, as in other Flotiq UI plugins

## [0.2.0]

### Changed

- The plugin ID is now `flotiq.migratiq-guide`
- The entry point moved to `plugins/index.js`
- The local server gives the object to write into a test Space, in place of the install script

### Added

- Description in the plugin info
- Issue templates, Dependabot and pull request workflows, as in other Flotiq UI plugins

## [0.1.0]

### Added

- The guide after a migration as a section on the dashboard of the Space: checking what needs a look, switching the website to Flotiq, turning off the old CMS
- Progress saved in the plugin settings and in the browser
- Local preview and a script that installs the plugin in a test Space
