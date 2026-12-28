# From Payload to the Flotiq SDK

`<type>` below is a type's `flotiq` name and `<field>` a field's `flotiq` name from `mapping.json`. Payload collection and global slugs are the `source` names.

## Where the front end is

Payload 3 usually lives in the same Next.js app as the site: the admin panel and API in `src/app/(payload)`, the site in `src/app/(frontend)` or similar. Change **only the site's reads**. Leave `(payload)`, `payload.config.ts`, collections, hooks and the database settings as they are, unless the user asks you to remove Payload; then say what else depends on it (forms, search, users, jobs) before deleting anything.

A separate front end reads Payload over REST (`/api/<slug>`) or GraphQL (`/api/graphql`); the same tables apply.

Only one language was migrated. Drop the `locale` and `fallbackLocale` arguments.

## Local API and REST

| Payload | Flotiq SDK |
|---|---|
| `const payload = await getPayload({ config })` | The shared `flotiq` client (`new Flotiq()`, key from `FLOTIQ_API_KEY`) |
| `payload.find({ collection: 'posts' })` or `GET /api/posts` | `flotiq.content.<type>.list()` → `{ data, total_count, total_pages, current_page }` (`docs` → `data`, `totalDocs` → `total_count`, `totalPages` → `total_pages`, `page` → `current_page`) |
| `payload.findByID({ collection: 'posts', id })` | `flotiq.content.<type>.get('<type>-' + id)`; better, look it up by a field such as `slug` |
| `where: { slug: { equals: slug } }` | `filters: { slug: { type: 'equals', filter: slug } }` |
| `where: { 'categories': { in: [id] } }` (by a relation) | `filters: { 'categories[*].dataUrl': { type: 'includes', filter: '/api/v1/content/<category type>/<category object id>' } }`. For several IDs, one request per ID, merged by `id` |
| `where: { title: { like: text } }` | `filters: { title: { type: 'contains', filter: text } }` (case-insensitive) |
| `where: { or: [ … ] }` over several fields | Fields of one `filters` object are joined with "and". Run one request per field and merge the results by `id`, or use full-text search: `flotiq.content.<type>.search({ q: text })` |
| `where: { _status: { equals: 'published' } }`, `draft: false` | Not needed: Flotiq returns published objects only |
| `sort: '-publishedAt'` | `orderBy: 'publishedAt', orderDirection: 'desc'` |
| `sort: '-createdAt'` | `internal.createdAt` is the time of the migration: order by a date field of the content instead, see "Order and dates" in the mapping reference |
| `limit`, `page` | `limit`, `page` (both the same) |
| `pagination: false` | Loop over pages while `current_page < total_pages`, `limit: 100` |
| `depth: 2` | `hydrate: 2` (at most 2); `hydrate: 1` for one level |
| `select: { title: true }`, `populate` | Not needed; Flotiq returns whole objects |
| `overrideAccess`, `user`, `req` | Remove; the read-only key decides what the site sees |
| `payload.findGlobal({ slug: 'header' })` or `GET /api/globals/header` | `singleton: true` in the mapping: `(await flotiq.content.<type>.list({ limit: 1, hydrate: 1 })).data[0]` |
| `doc.id` | `object.id` (`<type>-<old id>`) |
| `doc.createdAt`, `doc.updatedAt` | `object.internal.createdAt`, `object.internal.updatedAt` |
| `unstable_cache` / `revalidateTag` around Payload calls | Keep the wrapper and its tags, read inside it with the shared client and add `revalidate: 60` to its options when it has no time of its own (SKILL.md, step 3). The tags alone were cleared only by Payload hooks, so the cache would never refresh |

The generated `payload-types.ts` (`Post`, `Media`, `Page`) describes the old shapes. Use the Flotiq types from `flotiq-api.d.ts` for new reads; keep `payload-types.ts` while Payload stays in the app.

## Fields

| Payload field | Flotiq |
|---|---|
| `text`, `email`, `code`, `select`, `radio` | `string` |
| `text` or `select` with `hasMany` | `string[]` |
| `textarea` | `string` (`markdown` shape, text as it was) |
| `number`, `checkbox`, `point` | Same values; `point` is `{ lat, lon }` instead of `[lon, lat]` |
| `date` | `"YYYY-MM-DD"` or `"YYYY-MM-DDTHH:mm"` |
| `json` | JSON text: `JSON.parse(object.<field>)` |
| `group` | Flattened: `seo.title` became `seo_title` on the object itself |
| Named `tabs` | Flattened like groups: `<tab>.<field>` became `<tab>_<field>` |
| `upload` (`{ url, alt, caption, width, sizes }`) | Media array: `flotiq.helpers.getMediaUrl(object.<field>[0], { width })`; `alt` is `media.alt`, `caption` is `media.title` as plain text (render it as text, not with `<RichText>`), both may be missing, see the mapping reference; `sizes` are gone |
| `relationship` to one collection | Array of objects with `hydrate`, `[0]` where `sourceMany` is false |
| `relationship` to several collections (`{ relationTo, value }`) | Array of the objects themselves: tell them apart with `item.internal.contentType` |
| `relationship` to `users` or another collection that wasn't migrated | Not in Flotiq: leave a `TODO(migratiq)` |
| `array` | `rows`: array of objects with the fields in the mapping |
| `blocks` (`blockType`) | `rows` with `block_type` holding the block's slug: `switch (row.block_type)` instead of `switch (block.blockType)`. Fields two blocks name the same with different shapes are `<block>_<field>` |
| `richText` (Lexical) | HTML string, see below |
| `join`, `ui`, virtual fields | Not migrated: compute them in the front end or leave a `TODO(migratiq)` |

## Rich text (`@payloadcms/richtext-lexical`)

`<RichText data={doc.content} converters={…} />` and `convertLexicalToHTML` go away; the field is already HTML:

```tsx
const html = (post.content ?? "").replaceAll('src="/image/', 'src="https://api.flotiq.com/image/');
return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
```

* Blocks inside rich text (custom `converters`) are HTML elements marked with `data-block-type`:

  | Block | HTML |
  |---|---|
  | `banner` | `<div data-block-type="banner" class="banner banner-<style>">…its rich text…</div>` |
  | `mediaBlock` | `<figure data-block-type="mediaBlock"><img src="/image/…"></figure>`, without the caption: it is `title` of that media object |
  | `code` | `<pre><code class="language-<language>">…</code></pre>` |
  | any other | An empty `<div>` (or `<span>` for an inline block) with `data-block-type="<slug>"` and the block's fields as JSON in `data-block-json` |

  Style the first three with CSS on those selectors, to look as the old components did. Use `html-react-parser` only where the site needs a component, such as a block that kept its fields in `data-block-json`.
* Internal links (`linkType: 'internal'`, `doc.value.slug`) became links to `/api/v1/content/<type>/<id>`: turn them into the site's own addresses if the old converters did, otherwise keep their text.

## Plugins of the website template

* **Search (`@payloadcms/plugin-search`).** Never read its `search` collection in Flotiq, whether it is in `types` or in `skippedTypes`. It is a copy of titles and descriptions that Payload hooks refreshed on every save; nothing refreshes it in Flotiq, so after the first edit the results show old texts and link to pages that are gone. Search the content types the index was built from (usually posts):
  * the same fields the old query used (`title`, `slug`, `meta_title`, `meta_description`), with `contains` filters, one request per field, merged by `id`; or `flotiq.content.<type>.search({ q })`;
  * map each result with the mapper the lists of that type already use, so result cards keep their props;
  * keep the search page dynamic, as it was: the client caches nothing, so a result is never older than the content. Don't wrap these reads in `unstable_cache`.

  If the Flotiq Space still has the migrated `search` type, tell the user in your summary that the site doesn't use it and they can delete it.
* **Form submissions (`form-submissions`).** What visitors sent through forms, not content of the site: don't read it in the front end. If the type is in Flotiq, say so in your summary: it may hold personal data, and new submissions still go to Payload only.
* **Forms (`@payloadcms/plugin-form-builder`).** The form's fields come from Flotiq, but submissions still go to Payload (`POST /api/form-submissions`), which needs the form's old ID: the part of the Flotiq object ID after `<type>-`. A read-only Flotiq key can't take submissions, so the form works only while Payload runs. Fields that blocks name the same with different shapes are `<block>_<field>` (`text_defaultValue`, `select_defaultValue`). A form block whose form is not in Flotiq (`skippedEntries` of the forms type): render the rest of the block and leave a `// TODO(migratiq):`.
* **Redirects (`@payloadcms/plugin-redirects`).** Read like any other type; `to.reference` is a relation to a page or post.
* **The seed fallback** (`homeStatic` in `[slug]/page.tsx`) is typed as a Payload page: remove it, or give it the site's own type.

## Preview, revalidation and images

* **Live preview and drafts** (`draft: true`, `livePreview`, `/next/preview` routes): the site reads published Flotiq objects only, so the preview button in the Payload panel no longer shows Payload edits. While Payload stays in the app, leave its preview route as it is and tell the user. When they ask for preview from Flotiq, make the draft route check `FLOTIQ_CLIENT_AUTH_KEY` (a random secret the user sets) instead of a Payload user, and read with a second client while `(await draftMode()).isEnabled`: one whose middleware adds the `x-mode: preview` header and `cache: "no-store"`. `RefreshRouteOnSave` and other live preview components stay only while Payload stays.
* **Revalidation** from Payload `afterChange` hooks: the hooks keep running in Payload, but Flotiq changes don't trigger them. That is why the pages and `unstable_cache` wrappers they cleared get 60 seconds (SKILL.md, step 3). Pages with their own time, such as the posts list with `revalidate = 600`, keep it. For the optional webhook (SKILL.md, "Webhook for instant updates") don't put the route under `/api`: with Payload in the app, `/api/[...slug]` belongs to Payload. Use a path next to the site's other routes, such as `/next/flotiq-revalidate`.
* **Images**: add `api.flotiq.com`, path `/image/**`, to `images.remotePatterns`. Remove the Payload media host (its own domain, S3, Vercel Blob) only when no page shows Payload media any more.

## Variables

`PAYLOAD_SECRET`, `DATABASE_URI`, `NEXT_PUBLIC_SERVER_URL` and storage keys belong to Payload itself: keep them while Payload stays in the app. Remove only variables the site used to read Payload from another place, such as a Payload URL or API key, once nothing reads them.
