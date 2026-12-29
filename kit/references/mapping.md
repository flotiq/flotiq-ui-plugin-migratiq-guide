# `mapping.json`

Written by Migratiq for one migration. It holds names and shapes only, never keys or content.

```jsonc
{
  "migratiqMapping": 1,
  "source": { "cms": "contentful" },          // or "payload"
  "languages": {                               // only when more than one language was migrated
    "main": { "source": "en-US", "flotiq": "en" },
    "translations": [{ "source": "pl-PL", "flotiq": "pl" }]
  },
  "types": [
    {
      "source": "blogPost",                     // the old type ID (Contentful content type, Payload collection or global slug)
      "label": "Blog post",                     // its name in the old CMS
      "flotiq": "blog_post",                    // Flotiq API name: flotiq.content.blog_post
      "singleton": false,                       // true for a Payload global: the type has one object
      "fields": [
        { "source": "title", "flotiq": "title", "shape": "text", "sourceMany": false, "translated": true },
        { "source": "author", "flotiq": "author", "shape": "relation", "sourceMany": false, "relationTo": ["author"] },
        { "source": "seo.title", "flotiq": "seo_title", "shape": "text", "sourceMany": false },
        { "source": "faq", "flotiq": "faq", "shape": "rows", "sourceMany": true, "fields": [ … ] },
        { "source": "layout", "flotiq": "layout", "shape": "rows", "sourceMany": true,   // Payload blocks
          "fields": [
            { "source": "blockType", "flotiq": "block_type", "shape": "select", "sourceMany": false },
            { "source": "richText", "flotiq": "richText", "shape": "richtext", "sourceMany": false },
            { "source": "media", "flotiq": "media", "shape": "media", "sourceMany": false },
            { "source": "number:defaultValue", "flotiq": "number_defaultValue", "shape": "number", "sourceMany": false }
          ],
          "blocks": { "cta": ["richText"], "mediaBlock": ["media"], "number": ["number_defaultValue"] } }
      ],
      "notes": [
        { "field": "body", "issue": "rich_text_simplified", "entries": 3 }
      ],
      "skippedEntries": 1                       // entries of this type that are not in Flotiq
    }
  ],
  "skippedTypes": [{ "source": "experiment", "label": "Experiment", "reason": "left_out" }],
  "skippedFiles": 0
}
```

* `fields[].source` is the old path. A group that Flotiq has no match for was flattened: `seo.title` in the old CMS is `seo_title` in Flotiq. That holds at every level: a group inside a row (`link.type` in a row of `navItems`) is `link_type` on that row.
* Payload blocks are one `rows` field: `fields` lists the fields of **all** blocks together, and `blocks` says which of them (by `flotiq` name) each block's rows fill, next to `block_type`. A row holds only the fields of its own block. A `source` with a colon, `<block>:<field>`, is the field `<field>` of the block `<block>`: another block used the same name with another shape, so this one got its own column. A file written before `blocks` existed has none: read the block's old config for its fields.
* Object IDs changed too: a Flotiq object is `<flotiq type name>-<old entry ID>` (characters other than letters, digits, `_` and `-` become `_`). Prefer looking objects up by a field such as `slug`; use this rule only where the code stores old IDs.
* Every object also has `id` and `internal` (`internal.createdAt`, `internal.updatedAt`, `internal.contentType`).

## Shapes

How a field's value reads through the SDK (`flotiq.content.<type>.list()` or `.get()`). A field without a value is **missing** from the object, not `null`, so read every field as optional.

| `shape` | Value in Flotiq | What usually changes in the code |
|---|---|---|
| `text`, `select` | `string` | Nothing. |
| `markdown` | `string`, Markdown as it was | Nothing, if the old field was long text too. |
| `richtext` | `string` of HTML | The old CMS gave a JSON document rendered by its own component. Render the HTML instead (see below). |
| `number` | `number` | Nothing. |
| `checkbox` | `boolean` | Nothing. |
| `dateTime` | `"YYYY-MM-DD"` or `"YYYY-MM-DDTHH:mm"` | No seconds and no zone. `new Date(value)` reads it as local time; format it the way the site did. |
| `geo` | `{ lat, lon }` | Contentful's location already had this shape. |
| `jsonText` | `string` holding JSON | `JSON.parse` it where the code read the object. Flotiq had no field for it, see `notes`. |
| `simpleList`, `selectMany` | `string[]` | Nothing. |
| `media` | Array of links to `_media`; with `hydrate: 1`, array of media objects | Take `[0]` where `sourceMany` is false. URL from `flotiq.helpers.getMediaUrl(media, { width, height })`. |
| `relation` | Array of links; with `hydrate`, array of the related objects | Take `[0]` where `sourceMany` is false. Hydrate instead of fetching each one. `relationTo` lists the possible types; with more than one, tell them apart with `flotiq.helpers.instanceOf(item, "<type>")`, which also narrows the TypeScript type; comparing `item.internal.contentType` works at run time but doesn't narrow. |
| `rows` | Array of objects with the `fields` listed | Field names inside may differ, see `fields`. Payload blocks are rows with a `block_type` field holding the block's name; `blocks` lists the fields of each. |
| `valueRows` | Array of `{ value }`, each shaped as `item` | A list of numbers or dates: read `row.value`. |

### Rich text

The HTML is the old document converted: headings, paragraphs, lists, links, quotes, tables and code keep their tags. Links to entries and files, and what the old document embedded, became these:

| In the old document | In the HTML |
|---|---|
| A link to an entry, inside text | `<a href="/api/v1/content/<type>/<id>">` around the link's own text |
| An entry embedded inside text (Contentful) | The same `<a>`, with the entry's title as its text |
| An entry embedded as a block | `<p><a href="/api/v1/content/<type>/<id>">the entry's title</a></p>`: a paragraph that holds this link and nothing else |
| An embedded image | `<p><img src="/image/0x0/<id>.<ext>" alt="…"></p>` |
| An embedded file that is not an image (audio, video, a PDF) | `<p><a href="/image/0x0/<id>.<ext>">the file's title</a></p>` |
| A link to a file, inside text | `<a href="/image/0x0/<id>.<ext>">` around the link's own text |

`<type>` and `<id>` are Flotiq's. Where the target was not migrated, a link keeps its text without the `<a>` and an embed leaves nothing (`ref_missing` in `notes`).

* Render it with `dangerouslySetInnerHTML` (or `html-react-parser` where the old renderer swapped elements for components, for example `next/link` for links).
* Prefix relative file addresses, in `src` and in `href`: `html.replace(/(src|href)="\/image\//g, '$1="https://api.flotiq.com/image/')`. A link to a file that keeps a relative `href` opens nothing on the site.
* Links to `/api/v1/content/<type>/<id>` point at the API, not at a page: turn them into the site's own addresses if the old renderer did that, otherwise drop the link and keep its text. Do it in the data layer, before the HTML reaches the component: collect the IDs of each type from the `href`s, read them with one request per type, and put the page's address in place.

  ```ts
  const ids = [...html.matchAll(/href="\/api\/v1\/content\/posts\/([^"]+)"/g)].map((match) => match[1]);
  const posts = ids.length ? (await flotiq.content.posts.list({ ids, limit: ids.length })).data : [];
  for (const post of posts) html = html.replaceAll(`href="/api/v1/content/posts/${post.id}"`, `href="/posts/${post.slug}"`);
  ```

  `ids` is a list option of the SDK: the objects with these IDs, in one request. A link whose object didn't come back keeps its text and loses the `<a>`.
* An embedded entry and a link to an entry are the same tag. Where the old renderer drew embedded entries as components (a card, a call to action) and links as links, tell them apart by where the link stands and by its type:
  * a paragraph that holds one link and nothing else was a block embed, when its type is one the old renderer had a component for: put that component in place of the whole `<p>…</p>`, with the object read by `ids`;
  * inside text, a link to a type the old renderer drew inline gets that rendering, and a link to a type with a page of its own becomes the site's address, as above;
  * a type the old content used both ways inside text can't be told apart in the HTML: treat it as a link and say so in your summary.

  ```ts
  // A paragraph that holds one link to an entry and nothing else: match[1] is the type, match[2] the ID.
  const BLOCK_EMBED = /<p>\s*<a href="\/api\/v1\/content\/([^"/]+)\/([^"]+)"[^>]*>[^<]*<\/a>\s*<\/p>/g;
  ```
* A paragraph that holds one link to `/image/…` and nothing else was an embedded file that is not an image. Where the old renderer drew a player or a download button for it, read the file (`flotiq.content._media.list({ ids, limit: ids.length })`; the ID is in the address, before the extension) and render by its `mimeType`.
* Keep the old styles: give the container the class the old renderer's output had, or style plain tags (`h2`, `p`, `ul`) inside it.

### Media

A media object (`_media`) has `id`, `fileName`, `extension`, `mimeType`, `alt`, `title` and more; the generated `flotiq-api.d.ts` lists them all. Two texts of the old file were moved:

* `alt` is the alternative text: `alt` of a Payload file; the description of a Contentful asset or, when it had none, its title.
* `title` is the text the old CMS kept with the file: the caption of a Payload file as plain text, one line for each paragraph, without its links and formatting; the title of a Contentful asset.

Either one is missing when the old file had no such text, and both are missing in a Space migrated before these texts were moved. So read them with a fallback: for `alt`, the text of the object that shows the image (such as an article's title); a caption is rendered only when `title` is set. Other texts of a file, such as custom fields of a Payload upload collection, were not moved. Images inside rich text kept their `alt`, but the HTML has no caption: where the old site showed one, read `title` of those files (the ID is in the address, `/image/0x0/<id>.<ext>`) with `flotiq.content._media.list({ ids, limit: ids.length })` and add it in the data layer; the Payload reference has the code.

Image sizes the old CMS made on upload (Payload `sizes`, a Contentful preset) are not in Flotiq: ask for the size in the address, `getMediaUrl(media, { width, height })`, with the numbers the old size had. An image has `width` and `height` of the file as uploaded.

`getMediaUrl(media)` ends the address with the file's name as it was uploaded, `/image/0x0/<id>/<fileName>`, and doesn't encode it. With `omitFileName: true` the address ends with `/<id>.<ext>`, the form rich text uses: take that one wherever your code writes the address into HTML itself, so a name with a space can't break it.

## Deeper than two levels

`hydrate: 2` gives the related objects of an object, and theirs. One level further a relation or media field still holds links, each `{ "type": "internal", "dataUrl": "/api/v1/content/<type>/<id>" }`: the last part of `dataUrl` is the object's ID and the part before it its type (`_media` for a file).

* **In a page or a data function**: collect the IDs of those links, read them with one request per type (hydrated again, if they have relations the page shows) and put the objects in place in the mapper.

  ```ts
  const page = (await flotiq.content.page.list({ filters: { slug: { type: "equals", filter: slug } }, hydrate: 2, limit: 1 })).data[0];
  // page.sections and their cards are objects; the image of a card is still a link.
  const cards = page?.sections?.flatMap((section) => section.cards ?? []) ?? [];
  const idOf = (link: { dataUrl: string }) => link.dataUrl.split("/").pop()!;
  const ids = [...new Set(cards.flatMap((card) => card.image ?? []).map(idOf))];
  const images = ids.length ? (await flotiq.content._media.list({ ids, limit: ids.length })).data : [];
  const imageById = new Map(images.map((image) => [image.id, image]));
  // In the mapper of a card: imageById.get(idOf(card.image[0]))
  ```

* **In a build that reads whole types anyway** (a site built to static files, a sitemap, a search index): read each type once without `hydrate`, every page of it (`listAll` in the reference of the old CMS), keep every object under its address and follow `dataUrl` to any depth.

  ```ts
  const byAddress = new Map(objects.map((object) => [`/api/v1/content/${object.internal.contentType}/${object.id}`, object]));
  const follow = <T>(links?: { dataUrl: string }[]) => (links ?? []).flatMap((link) => (byAddress.has(link.dataUrl) ? [byAddress.get(link.dataUrl) as T] : []));
  ```

  Files are objects of the type `_media`: list them the same way.

## Languages

Without `languages` one language was migrated: the one the user chose. Drop the code that asks for a language, keep a language switcher off and say so in your summary. The file doesn't name that language. Where the site needs its code (a `lang` attribute, a prefix in its addresses, a list of locales with one left), keep the code the site had as its default; if it had several and no default, ask the user.

With `languages`, every object holds the main language (`languages.main`) in its own fields and the other languages in `__translations`:

```jsonc
{
  "id": "blog_post-abc",
  "title": "Hello",
  "views": 12,
  "__translations": [
    { "__language": "pl", "title": "Cześć", "views": 12 }
  ]
}
```

* `__language` is the Flotiq code (`languages.translations[].flotiq`). The old CMS named the language `source`, so map the site's language codes with this list: `pl-PL` in the old code is `pl` here.
* A row repeats **every** field of the object. Fields with `"translated": true` hold the value of that language; where the entry had no value of its own in that language, and in all other fields, the row holds the value of the main language.
* An object has no row for a language in which the entry had nothing of its own, and a type without a translated field has no `__translations` at all. So read with a fallback to the object itself:

  ```ts
  function inLanguage<T extends { __translations?: (Partial<T> & { __language: string })[] }>(object: T, code: string): T {
    const row = object.__translations?.find((translation) => translation.__language === code);
    return row ? { ...object, ...row } : object;
  }
  ```

* A filter or a sort by a field (such as `slug`) reads the object's own field, so the main language. To find an object by a translated value (such as a translated `slug`), list the type and compare the rows in code, and say so in your summary.
* Languages that are in neither list were not migrated. `value_other_language` in `notes` marks fields of the main language that hold the text of another language.

## Notes and skipped items

| `issue` | Meaning |
|---|---|
| `ref_missing` | A link pointed at an entry or file that was missing or unpublished, so it is empty in Flotiq. |
| `field_unsupported` | The old field has no match in Flotiq, so it was left out. Code reading it gets nothing. |
| `field_as_json` | Nested too deep, so it became JSON text (`jsonText`). |
| `rich_text_simplified` | Some formatting had no HTML match and became plain text. An embedded entry and an embedded file that is not an image count here too: they became links (see "Rich text"), which the site can draw again the way it did. |
| `value_invalid` | Some values didn't match their field and were left out. |
| `field_blocked` | The field held text such as `${…}` or `{{…}}`, which the firewall in front of Flotiq stops, so those entries were saved without it. Code reading it gets nothing for them. |
| `value_other_language` | Those entries had no value in the main language, so the field holds the value of another language. |

`entries` counts the entries it applies to; `null` means it is about the type's model. `skippedTypes` were not migrated at all: `left_out` by the user, or `failed` to be created. `skippedFiles` counts files that didn't reach Flotiq.

`skippedEntries` counts the entries of a type that didn't reach Flotiq, although the type did. The file doesn't say which: compare a list with the old CMS when you need to know. A relation to such an entry is empty, and a copy of its data elsewhere (a search index, a list of links) may still point at it. A file written before this field existed has no `skippedEntries`: treat it as unknown, not as 0.

## Order and dates

`internal.createdAt` and `internal.updatedAt` are the time of the migration, not of the old entry, and many objects share the same second. After the migration `internal.updatedAt` changes with every edit in Flotiq, so from then on it is the true time of the last change.

* **Order lists by a date field of the content** (such as `publishedAt`), not by `internal.createdAt`. That also replaces the old CMS's default order of a list that named none (newest first by creation time). A type with no date field can't be put in the old order: order it by a field the site shows, and say so in your summary.
* **Ties.** Dates have no seconds, so entries of the same minute come in no fixed order, and a request orders by one field only. Where the order must be stable, sort the result in code by a second key that doesn't change (`slug`, or `id`). That won't bring back the old order of entries with the same date, and it sorts within one page of results only: say so in your summary rather than fetching every page to sort.
* **A date shown to visitors** ("published on") comes from a field of the content. `internal.updatedAt` suits what means "last changed", such as `lastmod` in a sitemap or a cache key: it is the day of the migration at first, then follows the edits.
