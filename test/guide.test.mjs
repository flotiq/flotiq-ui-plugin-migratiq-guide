import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

const page = { focused: null };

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

const { PLUGIN, parseSettings, stepsOf, isDone, isLocked, firstOpen, start } = createRequire(import.meta.url)('../plugins/index.js');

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
  assert.equal(parseSettings(JSON.stringify({ ...example(), v: 2 })), null);
  assert.equal(parseSettings(JSON.stringify({ ...example(), source: 'wordpress' })), null);
});

test('links that are not https are dropped', () => {
  const settings = example();
  settings.links.kit = 'javascript:alert(1)';
  settings.links.names = 'http://migratiq.example.com/names';
  settings.review[0].items[0].url = 'data:text/html,x';
  const model = parseSettings(JSON.stringify(settings));
  assert.deepEqual(model.links, { kit: '', names: '' });
  assert.equal(model.review[0].items[0].url, '');
  assert.match(model.review[0].items[1].url, /^https:\/\//);
});

test('wrong shapes in settings do not break the guide', () => {
  const model = parseSettings(JSON.stringify({
    v: 1, source: 'payload', usage: 'website', review: [null, { id: 'a' }, { id: 'b', label: 'B', skipped: -3, simplified: '7', items: 'x' }],
    webhooks: 'two', plan: { objects: 10, freeLimit: 1000 }, otherLocales: { left: [] }, links: 'x', progress: { checked: ['b', 'gone'], kit: 'yes' },
  }));
  assert.deepEqual(model.review, [{ id: 'b', label: 'B', skipped: 0, simplified: 0, items: [] }]);
  assert.equal(model.webhooks, 0);
  assert.equal(model.plan, null);
  assert.equal(model.locales, null);
  assert.equal(model.audience, 'website');
  assert.deepEqual(model.progress, { checked: ['b'], kit: false, switched: false, off: false, hidden: false, at: 0 });
});

test('the audience follows the answer about where the content is used', () => {
  const audience = (usage) => parseSettings(JSON.stringify({ ...example(), usage })).audience;
  assert.equal(audience(['mobile_app']), 'mobile');
  assert.equal(audience(['website', 'mobile_app']), 'both');
  assert.equal(audience(['other']), 'website');
  assert.equal(audience(undefined), 'website');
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
  assert.deepEqual(saved.at(-1).progress.checked, ['blogPost']);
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
  assert.equal(saved.at(-1).progress.checked.includes('_media'), false);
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
  assert.deepEqual(JSON.parse(patched[0].data.settings).progress.checked, ['blogPost']);
  const last = JSON.parse(patched[1].data.settings);
  assert.deepEqual(last.progress.checked, ['blogPost', '_media']);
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
  settings.review = [{ id: 'big', label: 'Big', skipped: 60, simplified: 0, items: Array.from({ length: 60 }, (_, i) => ({ title: 'Entry', code: `e-${i}`, text: 'Skipped.' })) }];
  const { root } = run(settings);
  assert.equal(all(root, (el) => el.className === 'mq-mono').length, 50);
  button(root, 'Show 10 more').listeners.click();
  assert.equal(all(root, (el) => el.className === 'mq-mono').length, 60);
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
