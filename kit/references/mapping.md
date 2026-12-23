# `mapping.json`

Written by Migratiq for one migration. It holds names and shapes only, never keys or content.

```jsonc
{
  "migratiqMapping": 1,
  "source": { "cms": "contentful" },          // or "payload"
  "types": [
    {
      "source": "blogPost",                     // the old type ID (Contentful content type, Payload collection or global slug)
      "label": "Blog post",                     // its name in the old CMS
      "flotiq": "blog_post",                    // Flotiq API name: flotiq.content.blog_post
      "singleton": false,                       // true for a Payload global: the type has one object
      "fields": [
        { "source": "title", "flotiq": "title", "shape": "text", "sourceMany": false },
        { "source": "author", "flotiq": "author", "shape": "relation", "sourceMany": false, "relationTo": ["author"] },
        { "source": "seo.title", "flotiq": "seo_title", "shape": "text", "sourceMany": false },
        { "source": "faq", "flotiq": "faq", "shape": "rows", "sourceMany": true, "fields": [ … ] }
      ],
      "notes": [
        { "field": "body", "issue": "rich_text_simplified", "entries": 3 }
      ]
    }
  ],
  "skippedTypes": [{ "source": "experiment", "label": "Experiment", "reason": "left_out" }],
  "skippedFiles": 0
}
```

* `fields[].source` is the old path. A group that Flotiq has no match for was flattened: `seo.title` in the old CMS is `seo_title` in Flotiq.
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
| `relation` | Array of links; with `hydrate`, array of the related objects | Take `[0]` where `sourceMany` is false. Hydrate instead of fetching each one. `relationTo` lists the possible types; with more than one, tell them apart with `item.internal.contentType` or `flotiq.helpers.instanceOf(item, "<type>")`. |
| `rows` | Array of objects with the `fields` listed | Field names inside may differ, see `fields`. Payload blocks are rows with a `block_type` field holding the block's name. |
| `valueRows` | Array of `{ value }`, each shaped as `item` | A list of numbers or dates: read `row.value`. |

### Rich text

The HTML is the old document converted: headings, paragraphs, lists, links, quotes, tables and code keep their tags. An embedded entry became a link to `/api/v1/content/<type>/<id>`, an embedded image `<img src="/image/0x0/<id>.<ext>">`.

* Render it with `dangerouslySetInnerHTML` (or `html-react-parser` where the old renderer swapped elements for components, for example `next/link` for links).
* Prefix relative image addresses: `html.replaceAll('src="/image/', 'src="https://api.flotiq.com/image/')`.
* Links to `/api/v1/content/…` point at the API, not at a page: turn them into the site's own addresses if the old renderer did that for embedded entries, otherwise drop the link and keep its text.
* Keep the old styles: give the container the class the old renderer's output had, or style plain tags (`h2`, `p`, `ul`) inside it.

### Media

A media object (`_media`) has `id`, `fileName`, `extension`, `mimeType` and more; the generated `flotiq-api.d.ts` lists them all. The old title and description of a file were not moved: use the text of the object that shows the image (such as an article's title) as `alt`, or the alt text the code already had. Images inside rich text kept their `alt`.

## Notes and skipped items

| `issue` | Meaning |
|---|---|
| `ref_missing` | A link pointed at an entry or file that was missing or unpublished, so it is empty in Flotiq. |
| `field_unsupported` | The old field has no match in Flotiq, so it was left out. Code reading it gets nothing. |
| `field_as_json` | Nested too deep, so it became JSON text (`jsonText`). |
| `rich_text_simplified` | Some formatting had no HTML match and became plain text. |
| `value_invalid` | Some values didn't match their field and were left out. |

`entries` counts the entries it applies to; `null` means it is about the type's model. `skippedTypes` were not migrated at all: `left_out` by the user, or `failed` to be created. `skippedFiles` counts files that didn't reach Flotiq.
