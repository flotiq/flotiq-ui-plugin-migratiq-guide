import { h } from '../../../common/elements.js';
import { number, plural } from '../../../common/format.js';
import { languageName } from '../../../common/reasons.js';
import { SHOWN, checkCounts, groupDone, shownRows, tickedOf } from '../lib/progress.js';

/**
 * Step 1: everything that was simplified or skipped, to be ticked off item by item or a whole group at
 * once, as in the guide in Migratiq. Every box has a name, so focus finds it again after a change.
 */
export function checkBody(model, ui, act) {
  const { review } = model;
  const single = tickedOf(model);
  const { all, done } = checkCounts(model);
  const skipped = review.reduce((sum, group) => sum + group.skipped, 0);
  const simplified = review.reduce((sum, group) => sum + group.simplified, 0);
  const onlyEntries = review.every((group) => !group.simplified || group.unit === 'entry');
  const parts = [
    simplified && `${onlyEntries ? plural(simplified, 'entry was', 'entries were') : plural(simplified, 'item was', 'items were')} simplified`,
    skipped && `${plural(skipped, 'item was', 'items were')} skipped`,
  ].filter(Boolean);
  const box = (name, tick) => {
    const input = h('input', { type: 'checkbox', 'data-mq-box': name, checked: single.has(tick), onchange: () => act.tick(tick, input.checked, name) });
    return input;
  };

  return [
    h('p', {}, `${parts.join(' and ')}. Fix what matters in Flotiq and tick off each item, or a whole group at once.`),
    h('ul', { class: 'mq-groups' }, review.map((group, g) => {
      const checked = groupDone(model, group, single);
      // Some of its items are ticked off: neither on nor off. A click ticks off the rest.
      const some = !checked && group.ticks.some((tick) => single.has(tick));
      const { rows, hidden } = shownRows(group.rows, ui.shown[group.id] || SHOWN);
      const input = h('input', { type: 'checkbox', 'data-mq-box': `g${g}`, checked, indeterminate: some, onchange: () => act.check(group, input.checked, `g${g}`) });
      return h('li', { class: `mq-group${checked ? ' mq-checked' : ''}` },
        h('div', { class: 'mq-group-row' },
          h('label', { class: 'mq-check' }, input, h('span', {}, group.label)),
          group.skipped ? h('span', { class: 'mq-tag mq-no' }, `${number(group.skipped)} skipped`) : null,
          group.simplified ? h('span', { class: 'mq-tag' }, `${number(group.simplified)} simplified`) : null),
        // A ticked group folds, as in the mockup
        checked ? null : h('ul', { class: 'mq-items' }, rows.map(({ row, entries }, r) => {
          const what = h('span', {}, row.title, row.code ? [' ', h('span', { class: 'mq-mono' }, row.code)] : null, row.name ? ` ${row.name}` : null);
          return h('li', {},
            row.tick ? h('label', { class: 'mq-check' }, box(`g${g}r${r}`, row.tick), what) : what,
            h('span', {}, row.text),
            entries ? h('ul', { class: 'mq-each' }, row.entries.slice(0, entries).map((entry, e) =>
              h('li', {},
                h('label', { class: 'mq-check' }, box(`g${g}r${r}e${e}`, entry.tick), h('span', { class: 'mq-mono' }, entry.id),
                  // One object in Flotiq holds every language, so the entry stands once and names them
                  entry.languages.length
                    ? h('span', { class: 'mq-langs' }, entry.languages.map((code) => h('abbr', { title: languageName(code) }, code)))
                    : null),
                // Opens next to the dashboard, so the list stays where it was
                entry.link ? h('a', { class: 'mq-link', href: entry.link, target: '_blank', rel: 'noopener noreferrer' }, 'Edit in Flotiq') : null))) : null);
        })),
        !checked && hidden
          ? h('button', { type: 'button', class: 'mq-link', onclick: () => act.more(group.id) }, `Show more (${number(hidden)} left)`)
          : null,
        !checked && group.unlisted
          ? h('p', { class: 'mq-quiet' }, `${plural(group.unlisted, 'item is', 'items are')} not listed one by one, so tick the whole group when you\u2019ve checked ${group.unlisted === 1 ? 'it' : 'them'}.`)
          : null);
    })),
    h('div', { class: 'mq-go' },
      h('button', { type: 'button', class: 'mq-btn', onclick: act.checkAll }, 'I\u2019ve checked everything'),
      h('span', { class: 'mq-quiet', role: 'status' },
        done === all ? `All ${number(all)} checked` : `${number(done)} of ${number(all)} checked, ${number(all - done)} left`)),
  ];
}
