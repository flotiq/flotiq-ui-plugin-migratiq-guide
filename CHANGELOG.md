# CHANGELOG

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
