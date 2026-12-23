# A mobile app: Flotiq over REST, without the website SDK

Use this guide when the project is a mobile app: React Native or Expo, iOS (Swift), Android (Kotlin or Java) or Flutter. It replaces steps 2, 3, 6 and 7 of the workflow in [`SKILL.md`](../SKILL.md); the rules, the inventory, the shape changes and the summary stay the same.

The Flotiq SDK and `@flotiq/nextjs-addon` are made for websites: they read `process.env` on a server and hook into Next.js. Don't install them in a mobile app. Call the REST API with the HTTP client the app already uses (`fetch`, `URLSession`, OkHttp or Retrofit, `http` or `dio`), behind one small module, and keep the app's screens, models and navigation as they are.

## The key ships with the app

Everything inside an app can be read by anyone who installs it, so the key the app holds is public.

* Ask the user to create a **user-defined API key** in Flotiq (API keys page) that can only **read** the migrated types and `_media`. Never put the Space's read-write key in the app, and prefer the scoped key to the Space-wide read-only one.
* Pass it at build time under the name `FLOTIQ_API_KEY`, the way the project already passes its old CMS key, and keep it out of git:

| Platform | Where `FLOTIQ_API_KEY` goes | How the code reads it |
|---|---|---|
| Expo | `EXPO_PUBLIC_FLOTIQ_API_KEY` in `.env` (in `.gitignore`), or EAS environment variables | `process.env.EXPO_PUBLIC_FLOTIQ_API_KEY` |
| React Native without Expo | The project's config library (`react-native-config` or similar) | Its getter, as for the old key |
| iOS | An `.xcconfig` that git ignores, referenced from `Info.plist` as `$(FLOTIQ_API_KEY)` | `Bundle.main.object(forInfoDictionaryKey: "FLOTIQ_API_KEY")` |
| Android | `local.properties` (git ignores it), into `buildConfigField` in `build.gradle` | `BuildConfig.FLOTIQ_API_KEY` |
| Flutter | `--dart-define=FLOTIQ_API_KEY=…` or `--dart-define-from-file` with an ignored file | `const String.fromEnvironment('FLOTIQ_API_KEY')` |

Add the variable, empty and with a comment, wherever the project lists the old one (`.env.example`, a sample `.xcconfig`, its README). If the app already fetched content through its own backend, keep that and change the backend instead, following [`SKILL.md`](../SKILL.md).

## Requests

Every call is a `GET` to `https://api.flotiq.com` with two headers:

* `X-AUTH-TOKEN: <the key>`; never put the key in the URL, which ends up in logs;
* `x-visibility: public`, so only published objects come back, the same as the website SDK does outside draft mode.

| What | Request |
|---|---|
| List a type | `/api/v1/content/<type>?limit=20&page=1` → `{ total_count, total_pages, current_page, count, data }` |
| One object | `/api/v1/content/<type>/<id>`; better, list with a filter on a field such as `slug` |
| Filter | `filters=` the JSON `{"slug":{"type":"equals","filter":"hello"}}`, URL-encoded. Types: `equals`, `notEqual`, `contains`, `notContains`, `startsWith`, `endsWith`, `lessThan`, `lessThanOrEqual`, `greaterThan`, `greaterThanOrEqual`, `inRange`, `empty`, `notEmpty`, `overlaps`, `includes` |
| Order | `order_by=<field>&order_direction=desc` (`internal.createdAt`, `internal.updatedAt` for dates of the object) |
| Linked objects | `hydrate=1`, or `2` for a relation of a relation |
| Changed since a date | `filters={"internal.updatedAt":{"type":"greaterThan","filter":"<last sync>"}}` |
| An image | `https://api.flotiq.com/image/<width>x<height>/<id>.<extension>` of the media object; `0` keeps the proportions (`400x0`). Needs no key |
| The original file, also a PDF | `https://api.flotiq.com/image/0x0/<id>.<extension>`, the address rich text links files with |

The tables in [`contentful.md`](contentful.md) and [`payload.md`](payload.md) show the website SDK. Its options are the same query parameters: `orderBy` is `order_by`, `orderDirection` is `order_direction`, `filters` is the JSON above, and `flotiq.helpers.getMediaUrl(media, { width })` is the image address above. Use those tables for what each old call becomes, and this one for how to send it.

**Models.** Write the app's models from the `shape` of each field in `mapping.json` ([`mapping.md`](mapping.md)), with every field optional. Where the project generates its API code from OpenAPI, Flotiq publishes a schema of the Space at `/api/v1/open-api-schema.json?hydrate=1&user_only=1`, with the key in the header. Ask the user to download it rather than fetching it with the key yourself, and don't commit it if the project doesn't commit generated code.

## What changes in a mobile app

* **Old versions stay on phones.** People keep using older releases for months, and those still read from the old CMS. The old CMS must stay on, with its content and keys, after the new release is out. If the app has a minimum-version check or remote config, tell the user it can retire the old versions later; don't remove anything from it now.
* **Stored IDs.** Look for old entry IDs the app keeps: an offline cache or database, favorites, bookmarks, deep links, push notification payloads, analytics events. Flotiq IDs are `<flotiq type name>-<old entry ID>` ([`mapping.md`](mapping.md)): translate stored IDs on first launch of the new version, or bump the cache's version so it fills again from Flotiq. Deep links and pushes that carry only an old ID keep working if the app adds the prefix before it asks Flotiq.
* **Sync.** Contentful's Sync API (`sync({ initial: true })`, `nextSyncToken`) has no counterpart. Fetch what changed since the last run with the `internal.updatedAt` filter, and to drop objects deleted in Flotiq, compare the IDs the app has with a full list now and then. An app that just refreshes on start needs none of this.
* **Rich text** is HTML (see [`mapping.md`](mapping.md)). Render it with what the platform has: `react-native-render-html` or a `WebView` in React Native, `NSAttributedString` from HTML or a `WKWebView` on iOS, `HtmlCompat.fromHtml` or a `WebView` on Android, `flutter_html` or `flutter_widget_from_html` in Flutter. Add `https://api.flotiq.com` before relative image addresses (`/image/…`). Don't add a library for it if the app already shows HTML somewhere.
* **Images.** Build the address from the media object as above instead of the old CDN's address and its parameters (`images.ctfassets.net/…?w=400&fm=webp`). Ask for the size the screen shows. Keep the app's image cache library.
* **Request limits.** Every phone calls Flotiq, and every call counts against the Space's plan. Use `hydrate` instead of one call per linked object, ask for a page at a time, keep what the app already caches, and retry a `429` later with a growing pause instead of at once.
* **Offline and errors.** Keep the app's behavior when the network fails. A field that has no value is missing from the object, so a model that required it must make it optional instead of failing to decode.

## Old CMS libraries

Look for these in the inventory. Remove them only once nothing imports them.

| Platform | Contentful | Payload |
|---|---|---|
| React Native, Expo | `contentful` (npm), `@contentful/rich-text-react-native-renderer` or similar, Apollo with `graphql.contentful.com` | `fetch` or Apollo calls to `<server>/api/<slug>` or `/api/graphql` |
| iOS | `Contentful` (contentful.swift), `ContentfulPersistence`, `RichTextRenderer` | `URLSession` or Apollo iOS calls to the Payload server |
| Android | `com.contentful.java:java-sdk` (`CDAClient`), `vault` | Retrofit, OkHttp or Apollo Kotlin calls to the Payload server |
| Flutter | `contentful`-named pub packages, `graphql_flutter` with `graphql.contentful.com` | `http`, `dio` or `graphql_flutter` calls to the Payload server |

`ContentfulPersistence` and `vault` keep a local copy of the space through the Sync API: replace the sync as described above and keep the app's local database where it can.

## Verify

Build the app the way the project does (`npx expo start` is interactive, so use `npx expo export` or the project's build and test scripts; `xcodebuild`, `./gradlew assembleDebug`, `flutter build`), and run its tests. Open each changed screen in a simulator if one is available, or tell the user which screens to check: lists have the same number of items as before, detail screens open from a list and from a deep link, and images load from `api.flotiq.com`.

In your summary, also tell the user:

* to create the scoped read-only key and where to set `FLOTIQ_API_KEY` for their builds;
* to keep the old CMS running until people have moved off the older versions of the app;
* which stored IDs, deep links or push payloads you translated, and which you could not find.
