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
| `where: { 'categories': { in: [id] } }` (by a relation) | `filters: { 'categories[*].dataUrl': { type: 'includes', filter: '/api/v1/content/<category type>/<category object id>' } }` |
| `where: { _status: { equals: 'published' } }`, `draft: false` | Not needed: the addon's middleware asks for published objects outside draft mode |
| `sort: '-publishedAt'` | `orderBy: 'publishedAt', orderDirection: 'desc'` (`internal.createdAt` for `createdAt`) |
| `limit`, `page` | `limit`, `page` (both the same) |
| `pagination: false` | Loop over pages while `current_page < total_pages`, `limit: 100` |
| `depth: 2` | `hydrate: 2` (at most 2); `hydrate: 1` for one level |
| `select: { title: true }`, `populate` | Not needed; Flotiq returns whole objects |
| `overrideAccess`, `user`, `req` | Remove; the read-only key decides what the site sees |
| `payload.findGlobal({ slug: 'header' })` or `GET /api/globals/header` | `singleton: true` in the mapping: `(await flotiq.content.<type>.list({ limit: 1, hydrate: 1 })).data[0]` |
| `doc.id` | `object.id` (`<type>-<old id>`) |
| `doc.createdAt`, `doc.updatedAt` | `object.internal.createdAt`, `object.internal.updatedAt` |
| `unstable_cache` / `revalidateTag` around Payload calls | Keep the wrapper and its tags, or move to the addon's tags `flotiq-content` and `flotiq-content-<type>` |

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
| `upload` (`{ url, alt, width, sizes }`) | Media array: `flotiq.helpers.getMediaUrl(object.<field>[0], { width })`; `alt` and `sizes` are gone, see the mapping reference |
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

* Custom `converters` for blocks inside rich text: those blocks are now plain links or text. Replace them with `html-react-parser` where the site needs a component, otherwise keep the text.
* Internal links (`linkType: 'internal'`, `doc.value.slug`) became links to `/api/v1/content/<type>/<id>`: turn them into the site's own addresses if the old converters did, otherwise keep their text.

## Preview, revalidation and images

* **Live preview and drafts** (`draft: true`, `livePreview`, `/next/preview` routes): with `@flotiq/nextjs-addon` the middleware reads drafts while Next.js draft mode is on. Keep the draft route but make it check `FLOTIQ_CLIENT_AUTH_KEY` (a random secret the user sets) instead of a Payload user. `RefreshRouteOnSave` and other live preview components stay only while Payload stays.
* **Revalidation** from Payload `afterChange` hooks: the hooks keep running in Payload, but Flotiq changes don't trigger them. Add a revalidate route for a Flotiq webhook that revalidates `flotiq-content`, and tell the user to set the webhook up.
* **Images**: add `api.flotiq.com`, path `/image/**`, to `images.remotePatterns`. Remove the Payload media host (its own domain, S3, Vercel Blob) only when no page shows Payload media any more.

## Variables

`PAYLOAD_SECRET`, `DATABASE_URI`, `NEXT_PUBLIC_SERVER_URL` and storage keys belong to Payload itself: keep them while Payload stays in the app. Remove only variables the site used to read Payload from another place, such as a Payload URL or API key, once nothing reads them.
