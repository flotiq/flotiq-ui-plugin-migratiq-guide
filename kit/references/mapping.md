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
      ],
      "skippedEntries": 1                       // entries of this type that are not in Flotiq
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

A media object (`_media`) has `id`, `fileName`, `extension`, `mimeType`, `alt`, `title` and more; the generated `flotiq-api.d.ts` lists them all. Two texts of the old file were moved:

* `alt` is the alternative text: `alt` of a Payload file; the description of a Contentful asset or, when it had none, its title.
* `title` is the text the old CMS kept with the file: the caption of a Payload file as plain text, one line for each paragraph, without its links and formatting; the title of a Contentful asset.

Either one is missing when the old file had no such text, and both are missing in a Space migrated before these texts were moved. So read them with a fallback: for `alt`, the text of the object that shows the image (such as an article's title); a caption is rendered only when `title` is set. Other texts of a file, such as custom fields of a Payload upload collection, were not moved. Images inside rich text kept their `alt`.

## Notes and skipped items

| `issue` | Meaning |
|---|---|
| `ref_missing` | A link pointed at an entry or file that was missing or unpublished, so it is empty in Flotiq. |
| `field_unsupported` | The old field has no match in Flotiq, so it was left out. Code reading it gets nothing. |
| `field_as_json` | Nested too deep, so it became JSON text (`jsonText`). |
| `rich_text_simplified` | Some formatting had no HTML match and became plain text. |
| `value_invalid` | Some values didn't match their field and were left out. |
| `field_blocked` | The field held text such as `${…}` or `{{…}}`, which the firewall in front of Flotiq stops, so those entries were saved without it. Code reading it gets nothing for them. |
| `value_other_language` | Those entries had no value in the main language, so the field holds the value of another language. |

`entries` counts the entries it applies to; `null` means it is about the type's model. `skippedTypes` were not migrated at all: `left_out` by the user, or `failed` to be created. `skippedFiles` counts files that didn't reach Flotiq.

`skippedEntries` counts the entries of a type that didn't reach Flotiq, although the type did. The file doesn't say which: compare a list with the old CMS when you need to know. A relation to such an entry is empty, and a copy of its data elsewhere (a search index, a list of links) may still point at it. A file written before this field existed has no `skippedEntries`: treat it as unknown, not as 0.

## Order and dates

`internal.createdAt` and `internal.updatedAt` are the time of the migration, not of the old entry, and many objects share the same second. Order lists by a date field of the content (such as `publishedAt`), not by `internal.createdAt`. Dates have no seconds, so two entries of the same minute can swap places: break ties in code (for example by `slug`) where the order must be stable.
