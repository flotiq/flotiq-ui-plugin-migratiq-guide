import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolveObjectURL } from 'node:buffer';
import { bundle } from '../scripts/bundle.mjs';
import { KIT_FILES, kitModule, writtenModule } from '../scripts/kit.mjs';
import { editLink } from '../common/items.js';
import { kitFiles, mappingText } from '../common/kit/kit-files.js';
import { zip } from '../common/kit/zip.js';
import { PLUGIN } from '../common/plugin-info.js';
import { parseSettings } from '../common/settings-parser.js';
import { createDashboardSection } from '../plugins/dashboard-section/index.js';
import { checkCounts, firstOpen, isDone, isLocked, shownRows, stepsOf } from '../plugins/dashboard-section/lib/progress.js';

const ROOT = join(import.meta.dirname, '..');
const example = () => JSON.parse(readFileSync(join(ROOT, 'examples', 'settings.json'), 'utf8'));

// ---------------------------------------------------------------- A small stand-in for the page

class El {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.className = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.indeterminate = false;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  addEventListener(name, fn) {
    this.listeners[name] = fn;
  }
  focus() {
    page.focused = this;
  }
  click() {
    page.clicks.push(this);
  }
  querySelector(selector) {
    const [, name, value] = /^\[([\w-]+)="([\w-]+)"\]$/.exec(selector);
    return all(this, (el) => el.attrs[name] === value)[0] || null;
  }
  get textContent() {
    return this.children.map((child) => (typeof child === 'string' ? child : child.textContent)).join('');
  }
  set textContent(value) {
    this.children = [String(value)];
  }
}

/** `clicks`: links the script clicked by itself, which is how a page starts a download. */
const page = { focused: null, clicks: [] };

function all(el, match, found = []) {
  for (const child of el.children) {
    if (typeof child === 'string') continue;
    if (match(child)) found.push(child);
    all(child, match, found);
  }
  return found;
}

const button = (root, text) => all(root, (el) => (el.tag === 'button' || el.tag === 'a') && el.textContent.includes(text))[0];
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
/** The boxes of step 1 by their names: `g0` is the first group, `g0r2e1` the second entry of its third row. */
const boxes = (root, name = /./) => all(root, (el) => el.tag === 'input' && name.test(el.attrs['data-mq-box'] || ''));
const groupBoxes = (root) => boxes(root, /^g\d+$/);
const box = (root, name) => boxes(root, new RegExp(`^${name}$`))[0];
/** What a person does to a box: change it, and the page hears about it. */
const set = (input, on) => {
  input.checked = on;
  input.listeners.change();
};

const head = new El('head');
globalThis.document = {
  head,
  createElement: (tag) => new El(tag),
  getElementById: (id) => all(head, (el) => el.attrs.id === id)[0] || null,
};

const local = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (key) => (local.has(key) ? local.get(key) : null), setItem: (key, value) => local.set(key, value) },
});

/** Starts the section the way the plugin does and fires the dashboard event once. */
function run(settings, { saveFails = false, patchFails = false, noClient = false } = {}) {
  const saved = [];
  const patched = [];
  const globals = {
    getPluginSettings: () => (settings === null ? '' : typeof settings === 'string' ? settings : JSON.stringify(settings)),
    setPluginSettings: (text) => {
      if (saveFails) throw new Error('forbidden');
      saved.push(JSON.parse(text));
    },
    getSpaceId: () => 'space-1',
  };
  const client = noClient ? {} : {
    _plugin_settings: {
      patch: async (id, data) => {
        if (patchFails) return { ok: false, status: 403 };
        patched.push({ id, data });
        return { ok: true, body: data };
      },
    },
  };
  // The styles are added by plugins/index.js, which the test of the built script covers
  const listener = createDashboardSection(client, globals, () => {});
  const fire = () => listener({ rerender: () => {} });
  const section = fire();
  return { section, root: section && section.content, saved, patched, fire };
}

beforeEach(() => local.clear());

// ---------------------------------------------------------------- Settings

test('settings that are not a known migration give nothing', () => {
  assert.equal(parseSettings(''), null);
  assert.equal(parseSettings(undefined), null);
  assert.equal(parseSettings('not json'), null);
  assert.equal(parseSettings('[]'), null);
  // The first format carried ready sentences. Migratiq never wrote it.
  assert.equal(parseSettings(JSON.stringify({ ...example(), v: 1 })), null);
  assert.equal(parseSettings(JSON.stringify({ ...example(), v: 3 })), null);
  assert.equal(parseSettings(JSON.stringify({ ...example(), source: 'wordpress' })), null);
});

test('links that are not https are dropped', () => {
  const settings = example();
  settings.links.kit = 'javascript:alert(1)';
  settings.links.names = 'http://migratiq.example.com/names';
  const model = parseSettings(JSON.stringify(settings));
  assert.deepEqual(model.links, { kit: '', names: '' });
});

// ---------------------------------------------------------------- AI kit

const MAPPING = {
  migratiqMapping: 1,
  source: { cms: 'contentful' },
  types: [{ source: 'blogPost', label: 'Wpis na bloga', flotiq: 'blog_post', singleton: false, fields: [{ source: 'title', flotiq: 'title', shape: 'text', sourceMany: false }], notes: [] }],
  skippedTypes: [],
  skippedFiles: 0,
};

/** Reads a ZIP with stored files back, checking every size and checksum on the way. */
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = new TextDecoder('utf-8', { fatal: true });
  const files = {};
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    assert.equal(view.getUint16(at + 8, true), 0, 'stored, not compressed');
    const size = view.getUint32(at + 18, true);
    assert.equal(view.getUint32(at + 22, true), size);
    const nameLength = view.getUint16(at + 26, true);
    const name = text.decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    assert.equal(view.getUint32(at + 14, true), crcOf(data), `checksum of ${name}`);
    files[name] = text.decode(data);
    at += 30 + nameLength + size;
  }
  // The central directory lists the same number of files, and the end record points at it
  let listed = 0;
  const directory = at;
  while (view.getUint32(at, true) === 0x02014b50) {
    at += 46 + view.getUint16(at + 28, true);
    listed += 1;
  }
  assert.equal(view.getUint32(at, true), 0x06054b50);
  assert.equal(view.getUint16(at + 10, true), listed);
  assert.equal(view.getUint32(at + 16, true), directory);
  assert.equal(at + 22, bytes.length);
  assert.equal(listed, Object.keys(files).length);
  return files;
}

/** CRC-32 computed apart from the plugin, bit by bit. */
function crcOf(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test('the skill in the script is the one in kit/', async () => {
  assert.equal(await writtenModule(), await kitModule(), 'run: node scripts/kit.mjs');
});

test('the kit is an archive with the skill and the mapping.json of this migration', () => {
  const files = unzip(zip(kitFiles(MAPPING), new Date(2026, 11, 22, 10, 0, 0)));
  assert.deepEqual(Object.keys(files), [...KIT_FILES.map((file) => `migratiq-kit/${file}`), 'migratiq-kit/mapping.json']);
  for (const file of KIT_FILES) {
    assert.equal(files[`migratiq-kit/${file}`], readFileSync(join(ROOT, 'kit', file), 'utf8').replace(/\r\n/g, '\n'));
  }
  assert.match(files['migratiq-kit/SKILL.md'], /^---\nname: /);
  // The same text as the file Migratiq gives for download, Polish letters included
  assert.equal(files['migratiq-kit/mapping.json'], `${JSON.stringify(MAPPING, null, 2)}\n`);
  assert.equal(mappingText(MAPPING), files['migratiq-kit/mapping.json']);
});

test('only a mapping.json in the version the skill describes is taken', () => {
  const mappingOf = (mapping) => parseSettings(JSON.stringify({ ...example(), mapping })).mapping;
  assert.deepEqual(mappingOf(MAPPING), MAPPING);
  for (const other of [undefined, null, 'text', [], {}, { ...MAPPING, migratiqMapping: 2 }]) assert.equal(mappingOf(other), null);
});

test('step 2 puts the kit together on the page and holds the confirmation until it is downloaded', async () => {
  page.clicks.length = 0;
  const { root, saved } = run({ ...example(), review: [], links: {}, mapping: MAPPING });
  assert.equal(button(root, 'My website reads from Flotiq').disabled, true);
  assert.match(root.textContent, /Download the AI kit first/);
  const download = button(root, 'Download the AI kit');
  assert.equal(download.tag, 'button');
  download.listeners.click();

  assert.equal(page.clicks.length, 1);
  assert.equal(page.clicks[0].attrs.download, 'migratiq-kit.zip');
  const blob = resolveObjectURL(page.clicks[0].attrs.href);
  assert.equal(blob.type, 'application/zip');
  const files = unzip(new Uint8Array(await blob.arrayBuffer()));
  assert.equal(files['migratiq-kit/mapping.json'], mappingText(MAPPING));
  assert.equal(Object.keys(files).length, KIT_FILES.length + 1);

  assert.equal(saved.at(-1).progress.kit, true);
  // The mapping stays in the settings when the progress is saved
  assert.deepEqual(saved.at(-1).mapping, MAPPING);
  assert.equal(button(root, 'My website reads from Flotiq').disabled, false);
  assert.ok(button(root, 'Download the kit again'));
  // Nothing on the page leads back to Migratiq
  assert.equal(all(root, (el) => el.tag === 'a').length, 0);
});

test('only a mobile app: the list of names is the mapping.json alone', async () => {
  page.clicks.length = 0;
  const { root } = run({ ...example(), review: [], usage: ['mobile_app'], links: {}, mapping: MAPPING });
  button(root, 'Download the list of names').listeners.click();
  assert.equal(page.clicks[0].attrs.download, 'mapping.json');
  const blob = resolveObjectURL(page.clicks[0].attrs.href);
  assert.equal(blob.type, 'application/json');
  assert.equal(await blob.text(), mappingText(MAPPING));
});

test('without a mapping.json the kit stays in Migratiq', () => {
  const { root } = run({ ...example(), review: [], links: {}, mapping: { ...MAPPING, migratiqMapping: 2 } });
  assert.match(root.textContent, /Download the AI kit from your migration page in Migratiq/);
  assert.equal(button(root, 'My website reads from Flotiq').disabled, false);
});

test('wrong shapes in settings do not break the guide', () => {
  const model = parseSettings(JSON.stringify({
    v: 2, source: 'payload', usage: 'website',
    review: [null, 'x', { label: 'No id' }, { id: 'type:b', label: 'B', targetType: 7, skipped: -3, simplified: '7', unit: 7, skippedItems: 'x', reasons: [null, { kind: 'banana', items: 'x' }], skippedMore: -1 }],
    webhooks: 'two', plan: { objects: 10, freeLimit: 1000 }, otherLocales: { left: [] }, links: 'x', progress: { checked: ['type:b', 'gone'], items: 'x', kit: 'yes' },
  }));
  assert.deepEqual(model.review, [{ id: 'type:b', label: 'B', skipped: 0, simplified: 0, unit: 'item', rows: [], ticks: [], size: 0, unlisted: 0 }]);
  assert.equal(model.webhooks, 0);
  assert.equal(model.plan, null);
  assert.equal(model.locales, null);
  assert.equal(model.audience, 'website');
  assert.deepEqual(model.progress, { checked: ['type:b'], items: [], kit: false, switched: false, off: false, hidden: false, at: 0 });

  // Listed entries of any shape: the ones without an ID are left out, and the row still counts them
  const [row] = parseSettings(JSON.stringify({ v: 2, source: 'payload', review: [{ id: 'type:b', simplified: 4, reasons: [
    { code: 'ref_missing', kind: 'entry', count: 4, items: [null, 'x', {}, { sourceId: 7 }, { sourceId: 'b-1', targetId: ['x'], languages: 'de' }] },
  ] }] })).review[0].rows;
  assert.equal(row.title, '4 simplified entries');
  assert.deepEqual(row.entries, [{ tick: 'item:entry:b:b-1', id: 'b-1', link: '', languages: [] }]);
});

test('the audience follows the answer about where the content is used', () => {
  const audience = (usage) => parseSettings(JSON.stringify({ ...example(), usage })).audience;
  assert.equal(audience(['mobile_app']), 'mobile');
  assert.equal(audience(['website', 'mobile_app']), 'both');
  assert.equal(audience(['other']), 'website');
  assert.equal(audience(undefined), 'website');
});

// ---------------------------------------------------------------- Reasons

const rows = (group, source = 'contentful') =>
  parseSettings(JSON.stringify({ v: 2, source, review: [{ id: 'type:post', label: 'Post', ...group }] })).review[0].rows;
const skippedText = (item, source) => rows({ skippedItems: [{ sourceId: 'x', issues: [], error: null, ...item }] }, source)[0].text;

test('the example gives the sentences of step 8 of Migratiq', () => {
  const [post, files, landing, banner, homepage] = parseSettings(JSON.stringify(example())).review;
  assert.deepEqual(post.rows[0], {
    title: 'Skipped entry',
    code: 'post-broken',
    name: '',
    text: 'The value in readingMinutes doesn\u2019t match the field type. Correct readingMinutes in Contentful, then add this entry in Flotiq by hand.',
    tick: 'item:entry:blogPost:post-broken',
    entries: [],
  });
  const { entries, ...shared } = post.rows[2];
  assert.deepEqual(shared, {
    title: '3 simplified entries',
    code: '',
    name: '',
    text: 'The link in author is empty, because its target is missing or unpublished. Set author in Flotiq once its target is there.',
    tick: '',
  });
  assert.deepEqual(entries.map((entry) => entry.id), ['post-summer-sale', 'post-team-update', 'post-roadmap']);
  assert.equal(files.label, 'Files');
  assert.equal(files.rows[0].text, 'We couldn\u2019t download the file. Check that it opens in Contentful, then upload it to Flotiq by hand.');
  assert.equal(landing.rows[0].text, 'Some formatting in body became plain text. Check the formatting of body in Flotiq.');
  assert.equal(banner.rows[0].text, 'experiment has no match in Flotiq and was left out. If you need experiment, add it to the type in Flotiq and fill it in by hand.');
  assert.deepEqual([homepage.rows[0].title, homepage.rows[0].text], ['1 simplified entry', 'layout.columns moved as JSON text. Check layout.columns in Flotiq.']);
});

test('a field the firewall stopped has its own sentence', () => {
  const [row] = rows({ reasons: [{ code: 'field_blocked', fieldId: 'snippet', kind: 'entry', count: 1 }] });
  assert.equal(row.text, 'snippet was left out, because it contains text such as ${\u2026} or {{\u2026}}, which the firewall in front of Flotiq stops. If you need snippet, fill it in Flotiq by hand, with that text rewritten, for example without the braces.');
});

test('a skipped type says why, and counts the entries that stayed behind with it', () => {
  assert.equal(skippedText({ kind: 'type', entries: 5 }), 'You left it out before the transfer, together with its 5 entries. To move it later, start a new migration in Migratiq and choose only this type.');
  assert.equal(skippedText({ kind: 'type', entries: 0 }), 'You left it out before the transfer. To move it later, start a new migration in Migratiq and choose only this type.');
  assert.match(skippedText({ kind: 'type', entries: 1, error: 'TGT_TYPE_EXISTS' }), /already had a type with this name.*together with its 1 entry\. Start a new migration in Migratiq and give this type another name\./);
  assert.match(skippedText({ kind: 'type', entries: 2, error: 'ITEM_INVALID' }), /^Flotiq refused this type, so it was skipped, together with its 2 entries\./);
});

test('skipped entries, files and webhooks get the advice for their error', () => {
  assert.match(skippedText({ kind: 'entry', error: 'ITEM_TOO_LARGE' }, 'payload'), /^The entry is too large for Flotiq\. Shorten it in Payload/);
  assert.match(skippedText({ kind: 'asset', error: 'ITEM_TOO_LARGE' }), /^The file is larger than your Flotiq plan allows\./);
  assert.match(skippedText({ kind: 'entry', error: 'ITEM_BLOCKED' }), /^The firewall in front of Flotiq stopped this entry/);
  assert.equal(skippedText({ kind: 'entry', error: 'ITEM_INVALID' }), 'Flotiq refused this entry. Add this entry in Flotiq by hand.');
  assert.match(skippedText({ kind: 'asset', error: 'ITEM_INVALID' }), /^Flotiq refused this file\. Check that its name ends with an extension/);
  assert.match(skippedText({ kind: 'webhook', error: 'SRC_NOT_FOUND' }, 'payload'), /^Payload didn\u2019t show this webhook during the transfer\./);
  assert.match(skippedText({ kind: 'webhook', error: 'ITEM_INVALID' }), /^Its address or events don\u2019t fit Flotiq\. If you still need it, add it in Flotiq by hand\./);
  const [webhook] = rows({ skippedItems: [{ kind: 'webhook', sourceId: 'hook-1', name: 'Rebuild the site', error: 'ITEM_INVALID', issues: [] }] });
  assert.deepEqual([webhook.title, webhook.code, webhook.name], ['Skipped webhook', 'hook-1', 'Rebuild the site']);
});

test('simplified rows count their items, and a type alone is named', () => {
  const [refused, type, files] = rows({ reasons: [
    { code: 'refused', fieldId: null, kind: 'entry', count: 2 },
    { code: 'field_unsupported', fieldId: 'seo', kind: 'type', count: 1 },
    { code: 'ref_missing', fieldId: null, kind: 'asset', count: 1200 },
  ] });
  assert.deepEqual([refused.title, refused.text], ['2 simplified entries', 'Flotiq refused its links or its publication, so it may be unpublished or without links. Open it in Flotiq, check its links and publish it.']);
  assert.deepEqual([type.title, type.code], ['Simplified type', 'post']);
  assert.deepEqual([files.title, files.text], ['1,200 simplified files', 'The link in a field is empty, because its target is missing or unpublished. Set a field in Flotiq once its target is there.']);
});

test('an entry with one reason in several languages stands once, with the languages next to it', () => {
  const settings = { v: 2, source: 'contentful', review: [{ id: 'type:article', label: 'Article', targetType: 'article', simplified: 3, unit: 'entry', reasons: [
    { code: 'rich_text_simplified', fieldId: 'body', kind: 'entry', count: 3, items: [
      { sourceId: 'article-001', targetId: 'article-article-001', languages: ['en', 'de'] },
      { sourceId: 'article-002', targetId: 'article-article-002', languages: ['de', 'de', 7, ''] },
      { sourceId: 'article-003', targetId: 'article-article-003', languages: ['en'] },
    ] },
    // No translation has this one, so it names no languages
    { code: 'ref_missing', fieldId: 'author', kind: 'entry', count: 1, items: [{ sourceId: 'article-003', targetId: 'article-article-003' }] },
  ] }] };
  const [body, author] = parseSettings(JSON.stringify(settings)).review[0].rows;
  assert.equal(body.title, '3 simplified entries');
  assert.equal(body.text, 'Some formatting in body became plain text. Check the formatting of body in Flotiq. The codes next to an entry are the languages to check.');
  assert.deepEqual(body.entries.map((entry) => [entry.id, entry.languages]), [['article-001', ['en', 'de']], ['article-002', ['de']], ['article-003', ['en']]]);
  assert.equal(author.text, 'The link in author is empty, because its target is missing or unpublished. Set author in Flotiq once its target is there.');
  assert.deepEqual(author.entries.map((entry) => entry.languages), [[]]);

  const { root } = run(settings);
  const tags = all(root, (el) => el.tag === 'abbr').map((el) => [el.textContent, el.attrs.title]);
  assert.deepEqual(tags, [['en', 'English (en)'], ['de', 'German (de)'], ['de', 'German (de)'], ['en', 'English (en)']]);
  // The tags are a part of the name of the box, after the ID
  assert.equal(box(root, 'g0r0e0').tag, 'input');
  assert.match(root.textContent, /article-001ende/);
});

test('settings that list an entry once for each language show it once and count it once', () => {
  // What Migratiq wrote before it grouped the languages: 2 entries, one of them in two languages
  const settings = { v: 2, source: 'contentful', review: [{ id: 'type:article', label: 'Article', targetType: 'article', simplified: 2, unit: 'entry', reasons: [
    { code: 'rich_text_simplified', fieldId: 'body', kind: 'entry', count: 3, items: [
      { sourceId: 'article-001', targetId: 'article-article-001' },
      { sourceId: 'article-001', targetId: 'article-article-001' },
      { sourceId: 'article-002', targetId: 'article-article-002' },
    ] },
  ] }] };
  const [group] = parseSettings(JSON.stringify(settings)).review;
  assert.equal(group.rows[0].title, '2 simplified entries');
  assert.deepEqual(group.rows[0].entries.map((entry) => entry.id), ['article-001', 'article-002']);
  assert.deepEqual([group.size, group.ticks.length, group.unlisted], [2, 2, 0]);
  const { root } = run(settings);
  assert.equal(boxes(root, /^g0r0e\d+$/).length, 2);
  assert.equal(all(root, (el) => el.tag === 'a' && el.textContent === 'Edit in Flotiq').length, 2);
  // A long list is cut by Migratiq, so the entries past it stay in the count
  const cut = parseSettings(JSON.stringify({ v: 2, source: 'contentful', review: [{ id: 'type:article', simplified: 300, unit: 'entry', reasons: [
    { code: 'rich_text_simplified', fieldId: 'body', kind: 'entry', count: 400, items: [{ sourceId: 'a' }, { sourceId: 'a' }, { sourceId: 'b' }] },
  ] }] })).review[0];
  assert.equal(cut.rows[0].title, '399 simplified entries');
});

test('a field filled from another language and a skipped item with a problem in a translation have their sentences', () => {
  const [row] = rows({ reasons: [{ code: 'value_other_language', fieldId: 'title', kind: 'entry', count: 1 }] });
  assert.equal(row.text, 'title was empty in the main language, so it holds the value of another language. Translate title into the main language in Flotiq.');
  assert.equal(
    skippedText({ kind: 'entry', error: 'ITEM_INVALID', issues: [{ code: 'value_invalid', fieldId: 'price' }, { code: 'value_invalid', fieldId: 'price', locale: 'de-DE' }] }),
    'The value in price doesn\u2019t match the field type. The value in price (German (de-DE) translation) doesn\u2019t match the field type. Correct price in Contentful, then add this entry in Flotiq by hand.',
  );
});

test('a code this plugin does not know gets a general sentence, also when it is a name every object has', () => {
  for (const code of ['brand_new', 'constructor', 'toString', '__proto__', '']) {
    const [row] = rows({ reasons: [{ code, fieldId: 'body', kind: 'entry', count: 1 }] });
    assert.equal(row.text, 'It moved in a simpler form. Check it in Flotiq.', code);
  }
  assert.equal(skippedText({ kind: 'entry', error: 'BRAND_NEW', issues: [{ code: 'constructor', fieldId: 'x' }] }), 'Flotiq refused this entry. Add this entry in Flotiq by hand.');
  // A kind this plugin does not know is left out, and the counts of the group still show it
  assert.deepEqual(rows({ skipped: 1, skippedItems: [{ kind: 'constructor', sourceId: 'x' }], reasons: [{ code: 'ref_missing', kind: 'toString' }] }), []);
});

test('groups of files and webhooks are named by the plugin, and a type without a label still shows', () => {
  const labels = parseSettings(JSON.stringify({ v: 2, source: 'payload', review: [{ id: 'files', label: 'x' }, { id: 'webhooks' }, { id: 'type:post' }] })).review.map((group) => group.label);
  assert.deepEqual(labels, ['Files', 'Webhooks', 'Entries']);
});

test('simplified items that are not all entries are called items', () => {
  const settings = { ...example(), review: [{ id: 'files', skipped: 0, simplified: 2, unit: 'item', reasons: [{ code: 'refused', kind: 'asset', count: 2 }] }] };
  assert.match(run(settings).root.textContent, /2 items were simplified\./);
});

// ---------------------------------------------------------------- Steps

test('a migration with nothing to check has two steps', () => {
  const model = parseSettings(JSON.stringify({ ...example(), review: [] }));
  assert.deepEqual(stepsOf(model), ['switch', 'off']);
  assert.equal(firstOpen(model), 'switch');
});

test('turning off the old CMS waits for the switch, not for the list', () => {
  const model = parseSettings(JSON.stringify(example()));
  assert.equal(isLocked(model, 'off'), true);
  assert.equal(isLocked(model, 'switch'), false);
  model.progress.switched = true;
  assert.equal(isLocked(model, 'off'), false);
  assert.equal(isDone(model, 'check'), false);
  assert.equal(firstOpen(model), 'check');
});

// ---------------------------------------------------------------- Plugin

test('no migration in settings: nothing on the dashboard', () => {
  assert.equal(run(null).section, null);
  assert.equal(run('{"other":"plugin"}').section, null);
});

test('the section has the fields the panel reads', () => {
  const { section, root } = run(example());
  assert.deepEqual(Object.keys(section).sort(), ['content', 'id', 'label', 'pinned', 'visible']);
  assert.equal(section.id, PLUGIN.id);
  assert.equal(section.visible, true);
  // Asks the panel for the place above the other dashboard sections
  assert.equal(section.pinned, true);
  const text = root.textContent;
  assert.match(text, /Step 1 of 3/);
  assert.match(text, /Finish your move to Flotiq/);
  assert.match(text, /29 entries were simplified and 3 items were skipped/);
  assert.match(text, /My Space is too big for the Free plan/);
  assert.match(text, /It holds 1,240 objects and the Free plan allows 1,000/);
  assert.match(text, /Blog post2 skipped3 simplified/);
  assert.match(text, /After step 2/);
});

test('ticking the last group finishes step 1, opens step 2 and saves it', async () => {
  const settings = example();
  const { root, saved } = run(settings);
  assert.equal(groupBoxes(root).length, 5);
  assert.match(root.textContent, /Check what needs a look32 items/);
  assert.match(root.textContent, /0 of 32 checked, 32 left/);
  set(groupBoxes(root)[0], true);
  await tick();
  // The whole group is one tick, however many items it has
  assert.deepEqual(saved.at(-1).progress.checked, ['type:blogPost']);
  assert.deepEqual(saved.at(-1).progress.items, []);
  assert.match(root.textContent, /5 of 32 checked, 27 left/);
  assert.match(root.textContent, /Check what needs a look27 left/);
  // A ticked group folds
  assert.doesNotMatch(root.textContent, /post-broken/);
  assert.equal(page.focused.attrs['data-mq-box'], 'g0');

  button(root, 'I\u2019ve checked everything').listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.checked.length, 5);
  assert.equal(saved.at(-1).migrationId, settings.migrationId, 'the migration data stays in the settings');
  assert.match(root.textContent, /Step 2 of 3/);
  assert.match(root.textContent, /Download the AI kit/);
  assert.equal(page.focused.attrs['data-mq-step'], 'switch');
});

test('the switch is confirmed only after the kit was downloaded', async () => {
  const { root, saved } = run({ ...example(), review: [] });
  assert.match(root.textContent, /Step 1 of 2/);
  assert.equal(button(root, 'My website reads from Flotiq').disabled, true);
  assert.match(root.textContent, /Turn on your 2 webhooks/);

  const kit = button(root, 'Download the AI kit');
  assert.equal(kit.attrs.href, 'https://migratiq.example.com/demo/ai-kit');
  assert.equal(kit.attrs.rel, 'noopener noreferrer');
  kit.listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.kit, true);

  const confirm = button(root, 'My website reads from Flotiq');
  assert.equal(confirm.disabled, false);
  confirm.listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.switched, true);
  assert.match(root.textContent, /Step 2 of 2/);
  assert.match(root.textContent, /2 languages are still only in Contentful/);
  assert.match(root.textContent, /de-DE and pl-PL stayed behind/);

  button(root, 'I\u2019ve turned it off').listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.off, true);
  assert.match(root.textContent, /All done/);
  assert.match(root.textContent, /You\u2019ve moved to Flotiq/);
});

test('without a download link the confirmation is not held back', () => {
  const { root } = run({ ...example(), review: [], links: {} });
  assert.match(root.textContent, /Download the AI kit from your migration page in Migratiq/);
  assert.equal(button(root, 'My website reads from Flotiq').disabled, false);
});

test('only a mobile app: the list of names, no AI kit and no prompt', () => {
  const { root } = run({ ...example(), review: [], usage: ['mobile_app'] });
  const text = root.textContent;
  assert.match(text, /Switch your mobile app to Flotiq/);
  assert.match(text, /Download the list of names/);
  assert.doesNotMatch(text, /coding assistant switch|Copy the prompt/);
  assert.equal(button(root, 'My app reads from Flotiq').disabled, true);
});

test('Payload gets its own name and its own advice', () => {
  const { root } = run({ ...example(), source: 'payload', review: [], otherLocales: null, progress: { switched: true } });
  const text = root.textContent;
  assert.match(text, /Turn off Payload/);
  assert.match(text, /Shut it down when you\u2019re ready/);
  assert.match(text, /delete the account you created for the migration/);
  assert.doesNotMatch(text, /Contentful/);
});

test('saved progress comes back, and a done step can be opened again', async () => {
  const settings = { ...example(), progress: { checked: example().review.map((group) => group.id), kit: true, switched: true } };
  const { root, saved } = run(settings);
  assert.match(root.textContent, /Step 3 of 3/);
  all(root, (el) => el.attrs['data-mq-step'] === 'check')[0].listeners.click();
  assert.match(root.textContent, /All 32 checked/);
  assert.equal(boxes(root).length, 5, 'ticked groups are folded');
  assert.equal(boxes(root).every((one) => one.checked), true);
  set(groupBoxes(root)[1], false);
  await tick();
  assert.equal(saved.at(-1).progress.checked.includes('files'), false);
  assert.match(root.textContent, /31 of 32 checked, 1 left/);
});

// ---------------------------------------------------------------- Items one by one

test('a simplified entry is ticked off on its own, and the counter follows', async () => {
  const { root, saved } = run(example());
  // Blog post: two skipped entries, then the three entries that share a reason
  assert.deepEqual(boxes(root, /^g0r/).map((one) => one.attrs['data-mq-box']), ['g0r0', 'g0r1', 'g0r2e0', 'g0r2e1', 'g0r2e2']);
  assert.match(root.textContent, /3 simplified entries.*post-summer-sale.*Edit in Flotiq.*post-team-update/);
  set(box(root, 'g0r2e1'), true);
  await tick();
  assert.deepEqual(saved.at(-1).progress.items, ['item:entry:blogPost:post-team-update']);
  assert.deepEqual(saved.at(-1).progress.checked, []);
  assert.match(root.textContent, /1 of 32 checked, 31 left/);
  assert.match(root.textContent, /Check what needs a look31 left/);
  assert.equal(box(root, 'g0r2e1').checked, true);
  // Focus stays on the box that was used, so the keyboard goes on from there
  assert.equal(page.focused.attrs['data-mq-box'], 'g0r2e1');
  // Some of the group is ticked off: its box is neither on nor off
  assert.deepEqual([box(root, 'g0').checked, box(root, 'g0').indeterminate], [false, true]);
  assert.equal(box(root, 'g1').indeterminate, false);

  set(box(root, 'g0r2e1'), false);
  await tick();
  assert.deepEqual(saved.at(-1).progress.items, []);
  assert.match(root.textContent, /0 of 32 checked, 32 left/);
});

test('a skipped item has a tick of its own too', async () => {
  const { root, saved } = run(example());
  set(box(root, 'g1r0'), true);
  await tick();
  assert.deepEqual(saved.at(-1).progress.items, ['item:asset::asset-team-photo']);
  // The only item of Files: the group is done and folds, and focus goes to its box
  assert.equal(box(root, 'g1').checked, true);
  assert.doesNotMatch(root.textContent, /asset-team-photo/);
  assert.equal(page.focused.attrs['data-mq-box'], 'g1');
  assert.match(root.textContent, /1 of 32 checked, 31 left/);
});

test('an entry with two reasons is under both and has one tick', async () => {
  const { root, saved } = run(example());
  const both = () => boxes(root, /^g2r/).filter((one) => one.checked).map((one) => one.attrs['data-mq-box']);
  assert.match(root.textContent, /Landing page18 simplified/);
  set(box(root, 'g2r1e0'), true);
  await tick();
  assert.deepEqual(saved.at(-1).progress.items, ['item:entry:landingPage:landing-03']);
  assert.deepEqual(both(), ['g2r0e2', 'g2r1e0']);
  assert.match(root.textContent, /1 of 32 checked, 31 left/);
});

test('ticking every item of every group finishes step 1 without a tick of a group', async () => {
  const { root, saved } = run(example());
  for (let left = 32; left > 0; left -= 1) {
    const [next] = boxes(root, /^g\d+r/).filter((one) => !one.checked);
    set(next, true);
  }
  await tick();
  assert.deepEqual(saved.at(-1).progress.checked, []);
  assert.equal(saved.at(-1).progress.items.length, 32);
  assert.match(root.textContent, /Step 2 of 3/);
  assert.match(root.textContent, /Check what needs a lookDone/);
  assert.equal(page.focused.attrs['data-mq-step'], 'switch');
});

test('unticking a group takes back the ticks of its items', async () => {
  const settings = { ...example(), progress: { items: ['item:entry:blogPost:post-roadmap', 'item:asset::asset-team-photo', 'item:entry:gone:x'] } };
  const { root, saved } = run(settings);
  // A tick of an item this migration does not have is dropped
  assert.match(root.textContent, /2 of 32 checked, 30 left/);
  set(box(root, 'g0'), true);
  await tick();
  assert.deepEqual(saved.at(-1).progress.checked, ['type:blogPost']);
  assert.match(root.textContent, /6 of 32 checked, 26 left/);
  set(box(root, 'g0'), false);
  await tick();
  assert.deepEqual(saved.at(-1).progress, { ...saved.at(-1).progress, checked: [], items: ['item:asset::asset-team-photo'] });
  assert.match(root.textContent, /1 of 32 checked, 31 left/);
  assert.equal(box(root, 'g0r2e2').checked, false);
});

test('a simplified type is ticked off on its own only when no entry stands for it', () => {
  const alone = parseSettings(JSON.stringify({ v: 2, source: 'payload', review: [{ id: 'type:post', simplified: 1, reasons: [{ code: 'field_unsupported', fieldId: 'seo', kind: 'type', count: 1, items: [] }] }] })).review[0];
  assert.deepEqual([alone.rows[0].tick, alone.ticks, alone.unlisted], ['item:type::post', ['item:type::post'], 0]);
  const withEntries = parseSettings(JSON.stringify({ v: 2, source: 'payload', review: [{ id: 'type:post', simplified: 1, reasons: [
    { code: 'field_unsupported', fieldId: 'seo', kind: 'type', count: 1, items: [] },
    { code: 'ref_missing', fieldId: 'author', kind: 'entry', count: 1, items: [{ sourceId: 'p-1', targetId: 'post-p-1' }] },
  ] }] })).review[0];
  assert.deepEqual([withEntries.rows[0].tick, withEntries.ticks, withEntries.unlisted], ['', ['item:entry:post:p-1'], 0]);
});

test('the link opens the object in the Space the panel shows', (t) => {
  const settings = { v: 2, source: 'contentful', review: [{ id: 'type:blogPost', targetType: 'blog post/2', simplified: 3, unit: 'entry', reasons: [
    { code: 'ref_missing', fieldId: 'author', kind: 'entry', count: 3, items: [{ sourceId: 'a', targetId: 'blog_post-a?x' }, { sourceId: 'b', targetId: null }, { sourceId: 'c' }] },
  ] }] };
  const links = () => all(run(settings).root, (el) => el.tag === 'a').map((el) => el.attrs);

  t.after(() => delete globalThis.location);
  globalThis.location = { pathname: '/s/my-space' };
  // Only the entry whose place in Flotiq the settings give has a link. Names go in as parts of an address.
  assert.deepEqual(links(), [{ href: '/s/my-space/content-type-objects/edit/blog%20post%2F2/blog_post-a%3Fx', target: '_blank', rel: 'noopener noreferrer' }]);
  globalThis.location = { pathname: '/s/other/content-type-objects/edit/x/y' };
  assert.equal(editLink('post', 'post-1'), '/s/other/content-type-objects/edit/post/post-1');
  // Outside a Space the panel opens the one used last
  globalThis.location = { pathname: '/' };
  assert.equal(editLink('post', 'post-1'), '/s/__default/content-type-objects/edit/post/post-1');
  delete globalThis.location;
  assert.equal(editLink('post', 'post-1'), '/s/__default/content-type-objects/edit/post/post-1');
  assert.equal(editLink('', 'post-1'), '');
  assert.equal(editLink('post', ''), '');
  assert.equal(editLink('post', '\ud800'), '');
});

test('settings written before 0.5.0 list no simplified entries, so their group is ticked off as a whole', async () => {
  const old = example();
  for (const group of old.review) {
    delete group.targetType;
    for (const reason of group.reasons) delete reason.items;
  }
  old.review[2].reasons.pop();
  const { root, saved } = run(old);
  const model = parseSettings(JSON.stringify(old));
  assert.deepEqual(model.review.map((group) => [group.id, group.ticks.length, group.unlisted]), [['type:blogPost', 2, 3], ['files', 1, 0], ['type:landingPage', 0, 18], ['type:promoBanner', 0, 7], ['type:homepage', 0, 1]]);
  assert.deepEqual(checkCounts(model), { all: 32, done: 0 });
  assert.equal(all(root, (el) => el.tag === 'a').length, 0);
  assert.match(root.textContent, /3 simplified entriesThe link in author is empty/);
  assert.match(root.textContent, /3 items are not listed one by one, so tick the whole group when you\u2019ve checked them\./);
  assert.match(root.textContent, /1 item is not listed one by one, so tick the whole group when you\u2019ve checked it\./);

  // The skipped entries still have their ticks, but they are not the whole group
  set(box(root, 'g0r0'), true);
  set(box(root, 'g0r1'), true);
  await tick();
  assert.equal(box(root, 'g0').checked, false);
  assert.match(root.textContent, /2 of 32 checked, 30 left/);
  set(box(root, 'g0'), true);
  await tick();
  assert.match(root.textContent, /5 of 32 checked, 27 left/);

  button(root, 'I\u2019ve checked everything').listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.checked.length, 5);
  assert.match(root.textContent, /Step 2 of 3/);
});

test('a long list of entries is cut in the middle of a row, and "Show more" adds fifty', () => {
  const entries = (count) => Array.from({ length: count }, (_, i) => ({ sourceId: `e-${i}`, targetId: `big-e-${i}` }));
  const settings = { ...example(), review: [{ id: 'type:big', label: 'Big', targetType: 'big', skipped: 1, simplified: 120, unit: 'entry',
    skippedItems: [{ kind: 'entry', sourceId: 'broken', error: 'ITEM_INVALID', issues: [] }],
    reasons: [{ code: 'ref_missing', fieldId: 'author', kind: 'entry', count: 120, items: entries(120) }] }] };
  const model = parseSettings(JSON.stringify(settings));
  assert.deepEqual(shownRows(model.review[0].rows, 50).rows.map((fit) => fit.entries), [0, 49]);
  assert.equal(shownRows(model.review[0].rows, 50).hidden, 71);

  const { root } = run(settings);
  assert.equal(boxes(root, /^g0r/).length, 50);
  button(root, 'Show more (71 left)').listeners.click();
  assert.equal(boxes(root, /^g0r/).length, 100);
  button(root, 'Show more (21 left)').listeners.click();
  assert.equal(boxes(root, /^g0r/).length, 121);
  assert.doesNotMatch(root.textContent, /Show more|not listed one by one/);
});

test('entries past the ones Migratiq listed are counted, and the group waits for its own tick', () => {
  const [group] = parseSettings(JSON.stringify({ v: 2, source: 'contentful', review: [{ id: 'type:big', simplified: 1200, unit: 'entry',
    reasons: [{ code: 'ref_missing', fieldId: 'author', kind: 'entry', count: 1200, items: [{ sourceId: 'e-1', targetId: 'big-e-1' }, { sourceId: 'e-2', targetId: 'big-e-2' }] }] }] })).review;
  assert.equal(group.rows[0].title, '1,200 simplified entries');
  assert.deepEqual([group.size, group.ticks.length, group.unlisted], [1200, 2, 1198]);
});

test('ticks made while a write is on its way go to Flotiq together', async () => {
  const { root, patched } = run(example());
  for (const name of ['g0r0', 'g0r1', 'g0r2e0', 'g0r2e1']) set(box(root, name), true);
  await tick();
  assert.equal(patched.length, 2);
  assert.equal(JSON.parse(patched[0].data.settings).progress.items.length, 1);
  assert.equal(JSON.parse(patched[1].data.settings).progress.items.length, 4);
});

test('progress goes to the plugin object in Flotiq, in the order it was made', async () => {
  const settings = example();
  const { root, patched } = run(settings);
  set(groupBoxes(root)[0], true);
  set(groupBoxes(root)[1], true);
  await tick();
  assert.equal(patched.length, 2);
  assert.equal(patched[0].id, PLUGIN.id);
  assert.deepEqual(Object.keys(patched[0].data), ['settings']);
  assert.deepEqual(JSON.parse(patched[0].data.settings).progress.checked, ['type:blogPost']);
  const last = JSON.parse(patched[1].data.settings);
  assert.deepEqual(last.progress.checked, ['type:blogPost', 'files']);
  assert.equal(last.review.length, settings.review.length, 'the migration data stays in the settings');
});

test('when Flotiq does not take the progress, it stays in this browser', async (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (text) => warnings.push(text));
  for (const options of [{ saveFails: true, patchFails: true }, { noClient: true }]) {
    local.clear();
    const first = run({ ...example(), review: [], links: {} }, options);
    button(first.root, 'My website reads from Flotiq').listeners.click();
    await tick();
    assert.equal(JSON.parse(local.get('flotiq.migratiq-guide:space-1:demo-0001')).switched, true);

    // After a reload Flotiq still gives the settings without progress
    const second = run({ ...example(), review: [], links: {} });
    assert.match(second.root.textContent, /Step 2 of 2/);
  }
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /kept only in this browser: HTTP 403/);
});

test('between this browser and Flotiq the newer progress wins', () => {
  const settings = { ...example(), review: [], links: {} };
  local.set('flotiq.migratiq-guide:space-1:demo-0001', JSON.stringify({ switched: true, at: 2000 }));
  assert.match(run({ ...settings, progress: { at: 1000 } }).root.textContent, /Step 2 of 2/);
  assert.match(run({ ...settings, progress: { at: 3000 } }).root.textContent, /Step 1 of 2/);
});

test('a new migration does not inherit progress kept in this browser', () => {
  local.set('flotiq.migratiq-guide:space-1:demo-0001', JSON.stringify({ switched: true, at: 2000 }));
  const { root } = run({ ...example(), migrationId: 'demo-0002', review: [], links: {} });
  assert.match(root.textContent, /Step 1 of 2/);
});

test('the guide can be hidden from the start, for people who finished in Migratiq', async () => {
  const { root, saved, fire } = run(example());
  assert.match(root.textContent, /Already done these steps in Migratiq\? Then this list is out of date\./);
  button(root, 'Hide this guide').listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.hidden, true);
  assert.deepEqual(saved.at(-1).progress.checked, [], 'hiding ticks nothing off');
  assert.match(root.textContent, /^This guide is hidden\./);
  // A panel that pins the guide would take it off at once, and "Show it again" with it
  assert.equal(fire().visible, true);

  button(root, 'Show it again').listeners.click();
  await tick();
  assert.match(root.textContent, /Step 1 of 3/);
});

test('a hidden guide stays registered, but not visible', async () => {
  const done = { checked: example().review.map((group) => group.id), kit: true, switched: true, off: true };
  const { root, saved, fire } = run({ ...example(), progress: done });
  assert.doesNotMatch(root.textContent, /Already done these steps in Migratiq/);
  button(root, 'Hide this guide').listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.hidden, true);
  // Until the page is reloaded one line stays under the heading, so the section is still visible
  assert.match(root.textContent, /^This guide is hidden\./);
  const hiddenNow = fire();
  assert.equal(hiddenNow.visible, true);
  assert.equal(hiddenNow.pinned, true);
  // Nothing for a section the panel already knows makes it show "plugin disabled"
  const fresh = run({ ...example(), progress: { ...done, hidden: true } }).section;
  assert.equal(fresh.id, PLUGIN.id);
  assert.equal(fresh.visible, false);
  assert.equal(fresh.pinned, true);
  assert.equal(fresh.content.textContent, '');

  button(root, 'Show it again').listeners.click();
  await tick();
  assert.equal(saved.at(-1).progress.hidden, false);
  assert.match(root.textContent, /You\u2019ve moved to Flotiq/);
  assert.equal(fire().visible, true);
});

test('more than 50 rows in a group wait behind "Show more"', () => {
  const settings = example();
  settings.review = [{ id: 'type:big', label: 'Big', skipped: 75, simplified: 0, skippedItems: Array.from({ length: 60 }, (_, i) => ({ kind: 'entry', sourceId: `e-${i}`, error: 'ITEM_INVALID', issues: [] })), skippedMore: 15 }];
  const { root } = run(settings);
  assert.equal(all(root, (el) => el.className === 'mq-mono').length, 50);
  button(root, 'Show more (10 left)').listeners.click();
  assert.equal(all(root, (el) => el.className === 'mq-mono').length, 60);
  // Migratiq lists the first skipped items of a long group and counts the rest
  assert.match(root.textContent, /15 items are not listed one by one, so tick the whole group/);
});

test('text from settings never goes in as HTML', () => {
  // Every file that ends up in the script of the plugin
  const files = ['plugins', 'common'].flatMap((folder) =>
    readdirSync(join(ROOT, folder), { recursive: true }).filter((name) => name.endsWith('.js')).map((name) => join(ROOT, folder, name)));
  assert.ok(files.length > 10);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, file);
  }
});

test('the built script registers the plugin, adds the section and its styles', async () => {
  const script = await bundle();
  /** Runs the script as the panel does (`runPluginCode` in flotiq-frontend), with `window` as given. */
  const load = (window) => {
    window.window = window;
    new Function(`with (this) {\n${script}\n}`).call(window);
  };
  // The script is strict inside, also where the panel wraps it in `with`
  assert.match(script, /^\(function \(\) \{\n'use strict';/);

  // The panel is ready: the plugin registers at once
  const added = [];
  load({ FlotiqPlugins: { add: (pluginInfo, callback) => added.push({ pluginInfo, callback }) } });
  assert.equal(added.length, 1);

  // The panel is not ready yet: the plugin waits in the queue
  const queue = [];
  load({ initFlotiqPlugins: queue });
  assert.equal(queue.length, 1);
  assert.deepEqual(queue[0].pluginInfo, PLUGIN);
  assert.deepEqual(added[0].pluginInfo, PLUGIN);

  const events = {};
  const globals = { getPluginSettings: () => JSON.stringify(example()), setPluginSettings: () => {}, getSpaceId: () => 'space-1' };
  queue[0].callback({ on: (event, fn) => { events[event] = fn; } }, {}, globals);
  assert.deepEqual(Object.keys(events), ['flotiq.dashboard.section::add']);

  assert.equal(document.getElementById('migratiq-guide-style'), null);
  const section = events['flotiq.dashboard.section::add']({ rerender: () => {} });
  assert.equal(section.id, PLUGIN.id);
  assert.match(section.content.textContent, /Finish your move to Flotiq/);
  assert.match(document.getElementById('migratiq-guide-style').textContent, /\.mq-guide \{/);
  // Shown again, the styles are not added a second time
  events['flotiq.dashboard.section::add']({ rerender: () => {} });
  assert.equal(head.children.length, 1);
});

test('the manifest matches the plugin', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'plugin-manifest.json'), 'utf8'));
  assert.equal(manifest.id, PLUGIN.id);
  assert.equal(manifest.name, PLUGIN.name);
  assert.equal(manifest.description, PLUGIN.description);
  assert.equal(manifest.version, PLUGIN.version);
  assert.deepEqual(manifest.permissions, PLUGIN.permissions);
  assert.equal(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version, PLUGIN.version);
});
