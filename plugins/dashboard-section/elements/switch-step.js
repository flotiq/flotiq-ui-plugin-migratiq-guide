import { h } from '../../../common/elements.js';
import { number } from '../../../common/format.js';

/** Step 2: the website or the app starts reading from Flotiq, with the AI kit where there is one. */
export function switchBody(model, act) {
  const { audience, sourceName, space, links, mapping, progress, webhooks } = model;
  const mobile = audience === 'mobile';
  const thing = { website: 'website', mobile: 'app', both: 'website and app' }[audience];
  const file = mobile ? 'the list of names' : 'the AI kit';
  const link = mobile ? links.names : links.kit;
  const again = mobile ? 'Download the list again' : 'Download the kit again';
  // Without mapping.json or a link in the settings the file comes from Migratiq, and we can't know it was downloaded
  const fileReady = !(mapping || link) || progress.kit;
  const prompt = `Switch this project from ${sourceName} to the Flotiq SDK.\nFollow the skill in migratiq-kit/SKILL.md.\nUse migratiq-kit/mapping.json for old and new names.\nRead the Flotiq key from FLOTIQ_API_KEY.`;
  const block = (title, ...children) => h('div', { class: 'mq-block' }, h('h4', {}, title), children);
  const copied = h('span', { class: 'mq-quiet', role: 'status' });

  return [
    h('p', {}, mobile
      ? `Your app still reads from ${sourceName}. We don\u2019t have an AI kit for mobile apps yet, so your developers switch it by hand.`
      : `Your website still reads from ${sourceName}. The AI kit lets your coding assistant switch it to the Flotiq SDK. It covers Next.js, other frameworks and static sites.`),
    block(mobile ? 'Download the list of names' : 'Download the AI kit',
      h('p', {}, mobile
        ? `It pairs every type and field in ${sourceName} with its name in Flotiq.`
        : 'It holds a skill for your coding assistant and the list of old and new names. Unpack it in your project.'),
      mapping
        // The file is put together on this page, from the skill in the plugin and mapping.json in the settings
        ? h('div', { class: 'mq-go' }, h('button', { type: 'button', class: `mq-btn${progress.kit ? ' mq-alt' : ''}`, onclick: act.download },
          progress.kit ? again : `Download ${file}`))
        : link
          ? h('div', { class: 'mq-go' }, h('a', { class: `mq-btn${progress.kit ? ' mq-alt' : ''}`, href: link, target: '_blank', rel: 'noopener noreferrer', onclick: act.kit },
            progress.kit ? again : `Download ${file}`))
          : h('p', { class: 'mq-quiet' }, `Download ${file} from your migration page in Migratiq.`)),
    block('Add a read-only key',
      h('p', {}, `Copy the read-only key of ${space} from API keys in the Flotiq menu and set it as `, h('span', { class: 'mq-mono' }, 'FLOTIQ_API_KEY'), ' in your project. Migratiq never sees this key.')),
    mobile ? null : block('Give this prompt to your coding assistant',
      h('div', { class: 'mq-code' }, prompt),
      h('div', { class: 'mq-go' },
        h('button', { type: 'button', class: 'mq-link', onclick: () => act.copy(prompt, copied) }, 'Copy the prompt'), copied)),
    audience === 'both' ? block('Switch your mobile app too',
      h('p', {}, 'There\u2019s no AI kit for mobile apps yet. Give your developers the list of names from the kit, ', h('span', { class: 'mq-mono' }, 'migratiq-kit/mapping.json'), '.')) : null,
    mobile
      ? block('Release and check', h('p', {}, 'Release the new version of your app and check that it shows the content from Flotiq.'))
      : block('Deploy and check', h('p', {}, 'Deploy your website and check that its pages show the content from Flotiq.')),
    webhooks ? block(webhooks === 1 ? 'Turn on your webhook' : `Turn on your ${number(webhooks)} webhooks`,
      h('p', {}, `${webhooks === 1 ? 'It\u2019s' : 'They\u2019re'} in Flotiq under Webhooks, switched off and without secrets. Fill in the address and headers${webhooks === 1 ? '' : ' of each one'}, then enable ${webhooks === 1 ? 'it' : 'them'}.`)) : null,
    h('div', { class: 'mq-go' },
      h('button', { type: 'button', class: 'mq-btn', disabled: !fileReady, onclick: act.switched },
        `My ${thing} ${audience === 'both' ? 'read' : 'reads'} from Flotiq`),
      fileReady ? null : h('span', { class: 'mq-quiet' }, `Download ${file} first`)),
  ];
}
