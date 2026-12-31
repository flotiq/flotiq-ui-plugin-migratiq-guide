import { h } from '../../../common/elements.js';
import { plural } from '../../../common/format.js';

/** Step 3: the old CMS can go. */
export function offBody(model, act) {
  const { sourceName, source, audience, locales } = model;
  const thing = { website: 'website', mobile: 'app', both: 'website and app' }[audience];
  return [
    locales ? h('div', { class: 'mq-msg' },
      h('b', {}, `${plural(locales.left.length, 'language is', 'languages are')} still only in ${sourceName}`),
      h('span', {}, `${locales.moved ? `We moved ${locales.moved}. ` : ''}${locales.left.join(' and ')} stayed behind, so keep ${sourceName} until you\u2019ve copied ${locales.left.length === 1 ? 'it' : 'them'}.`)) : null,
    h('div', { class: 'mq-block' },
      h('p', {}, `Your ${thing} ${audience === 'both' ? 'read' : 'reads'} from Flotiq, so nothing needs ${sourceName} anymore. ${source === 'payload' ? 'Shut it down' : 'Downgrade or cancel it'} when you\u2019re ready.`),
      audience === 'website' ? null : h('p', {}, `Older versions of your app keep reading from ${sourceName} until people update them.`),
      h('p', { class: 'mq-quiet' }, source === 'payload'
        ? 'Migratiq has already deleted the access you gave it. To be sure, delete the account you created for the migration.'
        : 'Migratiq has already deleted the access you gave it. To be sure, remove Migratiq from the authorized apps in Contentful.')),
    h('div', { class: 'mq-go' }, h('button', { type: 'button', class: 'mq-btn', onclick: act.off }, 'I\u2019ve turned it off')),
  ];
}
