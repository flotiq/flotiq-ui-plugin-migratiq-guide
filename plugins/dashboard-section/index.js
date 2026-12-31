/**
 * The guide as a section of the dashboard: what it holds between two clicks, what a click does,
 * and what the panel gets back on `flotiq.dashboard.section::add`.
 */
import { h } from '../../common/elements.js';
import { KIT_FOLDER, MAPPING_FILE, kitFiles, mappingText } from '../../common/kit/kit-files.js';
import { saveFile } from '../../common/kit/save-file.js';
import { zip } from '../../common/kit/zip.js';
import { PLUGIN } from '../../common/plugin-info.js';
import { view } from './elements/view.js';
import { SHOWN, firstOpen, isDone } from './lib/progress.js';
import { createProgressStore } from './lib/progress-store.js';

/**
 * Makes the handler of `flotiq.dashboard.section::add` for one start of the plugin.
 *
 * @param client the API client of the plugin, to save progress in the plugin's own settings object
 * @param globals what the panel gives a plugin: `getPluginSettings`, `setPluginSettings`, `getSpaceId`
 * @param loadStyles adds the styles of the guide to the page; called only when the guide is shown
 */
export function createDashboardSection(client, globals, loadStyles) {
  const root = h('div', { class: 'mq-guide' });
  const ui = { open: null, shown: {} };
  const store = createProgressStore(client, globals);
  let model = null;
  let loaded = false;
  let redraw = null;
  // True from "Hide this guide" until the page is reloaded: the line with "Show it again" stays that long
  let hiddenHere = false;

  /** The settings are read once: after that the progress lives in `model` and is written out on every change. */
  const load = () => {
    if (loaded) return;
    loaded = true;
    model = store.load();
  };

  const save = () => store.save(model);

  /** Asks the panel to build the dashboard again; what it does with that is up to the panel. */
  const askPanel = () => {
    try {
      if (redraw) redraw();
    } catch {
      // The dashboard stays as it is until the page is reloaded
    }
  };

  const render = (step, box) => {
    root.replaceChildren(...view(model, ui, act).flat(Infinity).filter(Boolean));
    const find = (name, value) => (value && root.querySelector ? root.querySelector(`[${name}="${value}"]`) : null);
    // Everything is rebuilt on every change, so focus goes back to the box just used, to the box of its
    // group when the group folded, or to the header of the step
    const target = find('data-mq-box', box) || find('data-mq-box', box && /^g\d+/.exec(box)[0]) || find('data-mq-step', step);
    if (target && target.focus) target.focus();
  };

  /** After a change: save it, and when the open step got done, move on to the next one. */
  const changed = (step, box) => {
    save();
    const finished = isDone(model, step);
    if (finished) ui.open = firstOpen(model);
    render(ui.open || step, finished ? null : box);
  };

  const act = {
    open: (step) => {
      ui.open = step;
      render(step || undefined);
    },
    more: (id) => {
      ui.shown[id] = (ui.shown[id] || SHOWN) + SHOWN;
      render();
    },
    /** The box of a group: the whole group is one tick. Unticking it takes back the ticks of its items too. */
    check: (group, on, box) => {
      const { checked, items } = model.progress;
      model.progress.checked = on ? [...new Set([...checked, group.id])] : checked.filter((id) => id !== group.id);
      if (!on) model.progress.items = items.filter((tick) => !group.ticks.includes(tick));
      changed('check', box);
    },
    /** The box of one item. */
    tick: (tick, on, box) => {
      const { items } = model.progress;
      model.progress.items = on ? [...new Set([...items, tick])] : items.filter((one) => one !== tick);
      changed('check', box);
    },
    checkAll: () => {
      model.progress.checked = model.review.map((group) => group.id);
      changed('check');
    },
    kit: () => {
      // The link opens in a new tab by itself; here we only remember the click.
      // Redrawing waits a moment, so the link is still on the page while the browser follows it.
      model.progress.kit = true;
      setTimeout(() => changed('switch'), 0);
    },
    download: () => {
      // Only a mobile app: the list of names alone, as the step says. Otherwise the whole kit.
      if (model.audience === 'mobile') saveFile(MAPPING_FILE, new TextEncoder().encode(mappingText(model.mapping)), 'application/json');
      else saveFile(`${KIT_FOLDER}.zip`, zip(kitFiles(model.mapping)), 'application/zip');
      model.progress.kit = true;
      changed('switch');
    },
    switched: () => {
      model.progress.switched = true;
      changed('switch');
    },
    off: () => {
      model.progress.off = true;
      changed('off');
    },
    hide: () => {
      model.progress.hidden = true;
      hiddenHere = true;
      save();
      // The panel takes the section off the dashboard only after a reload. Until then its heading
      // stays, so it gets one line that says what happened and a way back.
      root.replaceChildren(h('div', { class: 'mq-go' },
        h('span', { class: 'mq-quiet', role: 'status' }, 'This guide is hidden. It won\u2019t be on the dashboard after you reload the page.'),
        h('button', { type: 'button', class: 'mq-link', onclick: act.show }, 'Show it again')));
      askPanel();
    },
    show: () => {
      model.progress.hidden = false;
      hiddenHere = false;
      save();
      render();
      askPanel();
    },
    copy: (text, status) => {
      Promise.resolve()
        .then(() => navigator.clipboard.writeText(text))
        .then(() => { status.textContent = 'Copied'; }, () => { status.textContent = 'Select the text and copy it by hand'; });
    },
  };

  return (data) => {
    redraw = data && typeof data.rerender === 'function' ? data.rerender : null;
    load();
    if (!model) return null;
    // `pinned: true` asks the panel to pin the guide above the other dashboard sections, out of the
    // dashboard customization. A panel that doesn't know the field ignores it and adds the guide at the end.
    const section = { id: PLUGIN.id, label: 'After migration', content: root, pinned: true };
    // The panel keeps the section in the dashboard once it was there, and shows "plugin disabled"
    // when it gets nothing for it. A hidden guide stays registered and only says it isn't visible.
    // A panel that pins the guide takes it off at once when it isn't visible, so a guide hidden
    // a moment ago stays visible until the reload: its one line with "Show it again" is the way back.
    if (model.progress.hidden) return { ...section, visible: hiddenHere };
    loadStyles();
    if (!ui.open) ui.open = firstOpen(model);
    render();
    // Field names read by the panel were found by test T0-18; Flotiq's docs don't describe them
    return { ...section, visible: true };
  };
}
