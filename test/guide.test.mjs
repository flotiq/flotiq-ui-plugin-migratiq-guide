import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveObjectURL } from 'node:buffer';
import { KIT_FILES, kitBlock, scriptBlock } from '../scripts/kit.mjs';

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

const { PLUGIN, parseSettings, stepsOf, isDone, isLocked, firstOpen, start, kitFiles, zip, mappingText } = createRequire(import.meta.url)('../plugins/index.js');

/** Starts the plugin the way the panel does and fires the dashboard event once. */
function run(settings, { saveFails = false, patchFails = false, noClient = false } = {}) {
  const saved = [];
  const patched = [];
  let listener;
  const handler = { on: (event, fn) => { assert.equal(event, 'flotiq.dashboard.section::add'); listener = fn; } };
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
  start(handler, client, globals);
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
  assert.equal(await scriptBlock(), await kitBlock(), 'run: node scripts/kit.mjs');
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
    review: [null, 'x', { label: 'No id' }, { id: 'type:b', label: 'B', skipped: -3, simplified: '7', unit: 7, skippedItems: 'x', reasons: [null, { kind: 'banana' }], skippedMore: -1 }],
    webhooks: 'two', plan: { objects: 10, freeLimit: 1000 }, otherLocales: { left: [] }, links: 'x', progress: { checked: ['type:b', 'gone'], kit: 'yes' },
  }));
  assert.deepEqual(model.review, [{ id: 'type:b', label: 'B', skipped: 0, simplified: 0, unit: 'item', items: [], more: 0 }]);
  assert.equal(model.webhooks, 0);
  assert.equal(model.plan, null);
  assert.equal(model.locales, null);
  assert.equal(model.audience, 'website');
  assert.deepEqual(model.progress, { checked: ['type:b'], kit: false, switched: false, off: false, hidden: false, at: 0 });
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
  parseSettings(JSON.stringify({ v: 2, source, review: [{ id: 'type:post', label: 'Post', ...group }] })).review[0].items;
const skippedText = (item, source) => rows({ skippedItems: [{ sourceId: 'x', issues: [], error: null, ...item }] }, source)[0].text;

test('the example gives the sentences of step 8 of Migratiq', () => {
  const [post, files, landing, banner, homepage] = parseSettings(JSON.stringify(example())).review;
  assert.deepEqual(post.items[0], {
    title: 'Entry',
    code: 'post-broken',
    name: '',
    text: 'The value in readingMinutes doesn\u2019t match the field type. Correct readingMinutes in Contentful, then add this entry in Flotiq by hand.',
  });
  assert.deepEqual(post.items[2], {
    title: '3 entries',
    code: '',
    name: '',
    text: 'The link in author is empty, because its target is missing or unpublished. Set author in Flotiq once its target is there.',
  });
  assert.equal(files.label, 'Files');
  assert.equal(files.items[0].text, 'We couldn\u2019t download the file. Check that it opens in Contentful, then upload it to Flotiq by hand.');
  assert.equal(landing.items[0].text, 'Some formatting in body became plain text. Check the formatting of body in Flotiq.');
  assert.equal(banner.items[0].text, 'experiment has no match in Flotiq and was left out. If you need experiment, add it to the type in Flotiq and fill it in by hand.');
  assert.deepEqual([homepage.items[0].title, homepage.items[0].text], ['1 entry', 'layout.columns moved as JSON text. Check layout.columns in Flotiq.']);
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
  assert.deepEqual([webhook.title, webhook.code, webhook.name], ['Webhook', 'hook-1', 'Rebuild the site']);
});

test('simplified rows count their items, and a type alone is named', () => {
  const [refused, type, files] = rows({ reasons: [
    { code: 'refused', fieldId: null, kind: 'entry', count: 2 },
    { code: 'field_unsupported', fieldId: 'seo', kind: 'type', count: 1 },
    { code: 'ref_missing', fieldId: null, kind: 'asset', count: 1200 },
  ] });
  assert.deepEqual([refused.title, refused.text], ['2 entries', 'Flotiq refused its links or its publication, so it may be unpublished or without links. Open it in Flotiq, check its links and publish it.']);
  assert.deepEqual([type.title, type.code], ['Type', 'post']);
  assert.deepEqual([files.title, files.text], ['1,200 files', 'The link in a field is empty, because its target is missing or unpublished. Set a field in Flotiq once its target is there.']);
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
  assert.deepEqual(Object.keys(section).sort(), ['content', 'id', 'label', 'visible']);
  assert.equal(section.id, PLUGIN.id);
  assert.equal(section.visible, true);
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
  const boxes = all(root, (el) => el.tag === 'input');
  assert.equal(boxes.length, 5);
  boxes[0].checked = true;
  boxes[0].listeners.change();
  await tick();
  assert.deepEqual(saved.at(-1).progress.checked, ['type:blogPost']);
  assert.match(root.textContent, /4 groups left/);
  // A ticked group folds
  assert.doesNotMatch(root.textContent, /post-broken/);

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
  const boxes = all(root, (el) => el.tag === 'input');
  assert.equal(boxes.every((box) => box.checked), true);
  boxes[1].checked = false;
  boxes[1].listeners.change();
  await tick();
  assert.equal(saved.at(-1).progress.checked.includes('files'), false);
  assert.match(root.textContent, /1 group left/);
});

test('progress goes to the plugin object in Flotiq, in the order it was made', async () => {
  const settings = example();
  const { root, patched } = run(settings);
  const boxes = all(root, (el) => el.tag === 'input');
  boxes[0].checked = true;
  boxes[0].listeners.change();
  all(root, (el) => el.tag === 'input')[1].checked = true;
  all(root, (el) => el.tag === 'input')[1].listeners.change();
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
  assert.equal(fire().visible, false);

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
  // Until the page is reloaded the panel keeps the heading, so one line stays under it
  assert.match(root.textContent, /^This guide is hidden\./);
  // Nothing for a section the panel already knows makes it show "plugin disabled"
  assert.equal(fire().visible, false);
  const fresh = run({ ...example(), progress: { ...done, hidden: true } }).section;
  assert.equal(fresh.id, PLUGIN.id);
  assert.equal(fresh.visible, false);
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
  button(root, 'Show 10 more').listeners.click();
  assert.equal(all(root, (el) => el.className === 'mq-mono').length, 60);
  // Migratiq lists the first skipped items of a long group and counts the rest
  assert.match(root.textContent, /15 more skipped items are not listed here/);
});

test('text from settings never goes in as HTML', () => {
  const source = readFileSync(join(ROOT, 'plugins', 'index.js'), 'utf8');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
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
