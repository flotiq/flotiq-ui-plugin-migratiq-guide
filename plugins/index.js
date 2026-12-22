/**
 * Migratiq guide: a Flotiq UI plugin that shows, on the dashboard of a Space, the steps left after
 * a migration made with Migratiq. It follows the mockup of the guide in the Migratiq repo (UX.7).
 *
 * The plugin detects nothing by itself. Migratiq writes the plugin into the Space after a migration
 * and puts what to show into the plugin settings, as JSON text (see README, "Migration data").
 * Without valid settings the plugin adds nothing to the dashboard.
 *
 * One plain script, no build step and no packages. Text from settings goes in through textContent
 * only, and links must be https.
 */
(function () {
  'use strict';

  const PLUGIN = {
    id: 'flotiq.migratiq-guide',
    name: 'Migratiq Guide',
    description: 'Shows the steps left after a migration made with Migratiq on the dashboard of the Space.',
    version: '0.3.0',
    // The plugin saves progress in its own settings object; the same entry is in plugin-manifest.json
    permissions: [{ type: 'CO', ctdName: '_plugin_settings', canUpdate: true }],
  };
  const SETTINGS_VERSION = 2;
  // Internal type that holds the plugins of a Space; the plugin's own object has the plugin ID
  const SETTINGS_TYPE = '_plugin_settings';
  const SOURCES = { contentful: 'Contentful', payload: 'Payload' };
  // Rows shown in one group before "Show more", as in step 8 of Migratiq
  const SHOWN = 50;

  // ---------------------------------------------------------------- Settings

  const str = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
  const list = (value) => (Array.isArray(value) ? value : []);

  /** Settings can be changed by anyone who can edit the Space, so a link must be plain https. */
  function safeUrl(value) {
    if (typeof value !== 'string') return '';
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  }

  // ---------------------------------------------------------------- Reasons

  // Migratiq writes codes, never sentences. The sentences below are a copy of the ones in step 8 of
  // Migratiq (apps/web/src/steps/result/view.ts there), so a change in one place has to be made in both.

  /** What happened to a field. The field ID keeps its case, also at the start of a sentence. */
  const ISSUE_REASON = {
    ref_missing: (f) => `The link in ${f} is empty, because its target is missing or unpublished`,
    field_unsupported: (f) => `${f} has no match in Flotiq and was left out`,
    field_as_json: (f) => `${f} moved as JSON text`,
    rich_text_simplified: (f) => `Some formatting in ${f} became plain text`,
    value_invalid: (f) => `The value in ${f} doesn\u2019t match the field type`,
  };
  /** For an item that is in Flotiq, but not as it was. */
  const ISSUE_HINT = {
    ref_missing: (f) => `Set ${f} in Flotiq once its target is there`,
    field_unsupported: (f) => `If you need ${f}, add it to the type in Flotiq and fill it in by hand`,
    field_as_json: (f) => `Check ${f} in Flotiq`,
    rich_text_simplified: (f) => `Check the formatting of ${f} in Flotiq`,
    value_invalid: (f) => `Fill in ${f} in Flotiq by hand`,
  };
  /** In Flotiq, but its links or its publication were refused. */
  const REFUSED = { reason: 'Flotiq refused its links or its publication, so it may be unpublished or without links', hint: 'Open it in Flotiq, check its links and publish it' };
  /** A code newer than this plugin. */
  const UNKNOWN = { reason: 'It moved in a simpler form', hint: 'Check it in Flotiq' };
  const KIND_LABELS = { type: 'Type', entry: 'Entry', asset: 'File', webhook: 'Webhook' };
  const KIND_NAMES = { type: 'type', entry: 'entry', asset: 'file', webhook: 'webhook' };
  const COUNTED = { type: ['type', 'types'], entry: ['entry', 'entries'], asset: ['file', 'files'], webhook: ['webhook', 'webhooks'] };

  // Codes come from the settings, so they are looked up as own keys only
  const known = (table, key) => Object.prototype.hasOwnProperty.call(table, key);
  const issueOf = (raw) => ({ code: str(raw && raw.code, 40), field: str(raw && raw.fieldId, 120) || 'a field' });
  const sentences = (parts) => `${parts.join('. ')}.`;

  /** Why a skipped item did not move and what the user can do, as in step 8 of Migratiq. */
  function explainSkipped(item, cms) {
    const issues = item.issues.filter((issue) => known(ISSUE_REASON, issue.code)).map((issue) => ISSUE_REASON[issue.code](issue.field));
    const kind = KIND_NAMES[item.kind];

    if (item.kind === 'type') {
      // A skipped type takes its entries with it, and they are not listed apart
      const withEntries = item.entries > 0 ? `, together with its ${plural(item.entries, 'entry', 'entries')}` : '';
      if (!item.issues.length && !item.error) {
        return { reasons: [`You left it out before the transfer${withEntries}`], hint: 'To move it later, start a new migration in Migratiq and choose only this type' };
      }
      if (item.error === 'TGT_TYPE_EXISTS') {
        return {
          reasons: [`Your Space already had a type with this name, and Migratiq never changes existing types. It was skipped${withEntries}`],
          hint: 'Start a new migration in Migratiq and give this type another name',
        };
      }
      return { reasons: [...issues, `Flotiq refused this type, so it was skipped${withEntries}`], hint: 'Create the type in Flotiq by hand, or start a new migration for it' };
    }

    if (item.kind === 'webhook') {
      const reason = item.error === 'SRC_NOT_FOUND'
        ? `${cms} didn\u2019t show this webhook during the transfer`
        : item.error === 'ITEM_INVALID' ? 'Its address or events don\u2019t fit Flotiq' : `Flotiq refused this ${kind}`;
      return { reasons: [reason], hint: 'If you still need it, add it in Flotiq by hand' };
    }

    const invalid = item.issues.find((issue) => issue.code === 'value_invalid');
    switch (item.error) {
      case 'ASSET_FETCH_FAILED':
        return { reasons: [...issues, 'We couldn\u2019t download the file'], hint: `Check that it opens in ${cms}, then upload it to Flotiq by hand` };
      case 'ITEM_TOO_LARGE':
        return item.kind === 'asset'
          ? { reasons: [...issues, 'The file is larger than your Flotiq plan allows'], hint: 'Make it smaller or change the plan, then upload it to Flotiq by hand' }
          : { reasons: [...issues, 'The entry is too large for Flotiq'], hint: `Shorten it in ${cms}, then add it in Flotiq by hand` };
      // The firewall in front of the Flotiq API stopped it, not Flotiq
      case 'ITEM_BLOCKED':
        return {
          reasons: [...issues, 'The firewall in front of Flotiq stopped this entry before it reached Flotiq, because it contains text such as ${\u2026} or {{\u2026}}'],
          hint: `Rewrite that text in ${cms}, for example without the braces, then add this entry in Flotiq by hand`,
        };
      default: {
        const reasons = issues.length ? issues : [`Flotiq refused this ${kind}`];
        if (item.kind === 'asset') return { reasons, hint: 'Check that its name ends with an extension such as .jpg or .pdf, then upload it to Flotiq by hand' };
        return { reasons, hint: invalid ? `Correct ${invalid.field} in ${cms}, then add this entry in Flotiq by hand` : 'Add this entry in Flotiq by hand' };
      }
    }
  }

  /** Every skipped item has its own row, because each one has to be found and fixed. */
  function skippedRow(raw, cms) {
    const kind = str(raw && raw.kind, 20);
    if (!known(KIND_LABELS, kind)) return null;
    const { reasons, hint } = explainSkipped({ kind, error: str(raw.error, 40), issues: list(raw.issues).map(issueOf), entries: count(raw.entries) }, cms);
    return { title: KIND_LABELS[kind], code: str(raw.sourceId, 120), name: str(raw.name, 120), text: `${sentences(reasons)} ${hint}.` };
  }

  /** Simplified items share a row for each reason, with the number of items it concerns. */
  function simplifiedRow(raw, groupId) {
    const kind = str(raw && raw.kind, 20);
    if (!known(KIND_LABELS, kind)) return null;
    const issue = issueOf(raw);
    const { reason, hint } = issue.code === 'refused'
      ? REFUSED
      : known(ISSUE_REASON, issue.code) ? { reason: ISSUE_REASON[issue.code](issue.field), hint: ISSUE_HINT[issue.code](issue.field) } : UNKNOWN;
    // A type has a row of its own only when none of its entries shares the reason
    const alone = kind === 'type';
    return {
      title: alone ? KIND_LABELS.type : plural(count(raw.count) || 1, ...COUNTED[kind]),
      code: alone && groupId.startsWith('type:') ? groupId.slice('type:'.length) : '',
      name: '',
      text: `${reason}. ${hint}.`,
    };
  }

  /** Turns the settings text into what the guide shows; null when it is not a migration we know. */
  function parseSettings(text) {
    if (typeof text !== 'string' || !text) return null;
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return null;
    }
    if (!raw || typeof raw !== 'object' || raw.v !== SETTINGS_VERSION || !SOURCES[raw.source]) return null;

    const review = list(raw.review)
      .filter((group) => group && typeof group === 'object')
      .map((group) => {
        const id = str(group.id, 120);
        return {
          id,
          label: id === 'files' ? 'Files' : id === 'webhooks' ? 'Webhooks' : str(group.label, 120) || 'Entries',
          skipped: count(group.skipped),
          simplified: count(group.simplified),
          // What `simplified` counts: entries only, or anything else too
          unit: group.unit === 'entry' ? 'entry' : 'item',
          items: [
            ...list(group.skippedItems).map((item) => skippedRow(item, SOURCES[raw.source])),
            ...list(group.reasons).map((reason) => simplifiedRow(reason, id)),
          ].filter(Boolean),
          // Skipped items past the ones Migratiq listed
          more: count(group.skippedMore),
        };
      })
      .filter((group) => group.id);

    const usage = list(raw.usage).filter((entry) => typeof entry === 'string');
    const mobile = usage.includes('mobile_app');
    const other = usage.some((entry) => entry !== 'mobile_app');
    const plan = raw.plan && count(raw.plan.objects) > count(raw.plan.freeLimit) && count(raw.plan.freeLimit)
      ? { objects: raw.plan.objects, freeLimit: raw.plan.freeLimit }
      : null;
    const left = list(raw.otherLocales && raw.otherLocales.left).map((code) => str(code, 20)).filter(Boolean);
    const links = raw.links && typeof raw.links === 'object' ? raw.links : {};
    const progress = raw.progress && typeof raw.progress === 'object' ? raw.progress : {};

    return {
      raw,
      source: raw.source,
      sourceName: SOURCES[raw.source],
      space: str(raw.spaceName, 80) || 'this Space',
      // Only a mobile app: no AI kit. A website and an app: the website version with a note.
      audience: mobile && !other ? 'mobile' : mobile ? 'both' : 'website',
      review,
      webhooks: count(raw.webhooks),
      plan,
      locales: left.length ? { moved: str(raw.otherLocales.moved, 20), left } : null,
      links: { kit: safeUrl(links.kit), names: safeUrl(links.names) },
      progress: {
        checked: list(progress.checked).filter((id) => review.some((group) => group.id === id)),
        kit: progress.kit === true,
        switched: progress.switched === true,
        off: progress.off === true,
        hidden: progress.hidden === true,
        // When the progress was last changed, to tell a newer copy from an older one
        at: count(progress.at),
      },
    };
  }

  /** Step 1 exists only when something was simplified or skipped. */
  const stepsOf = (model) => (model.review.length ? ['check', 'switch', 'off'] : ['switch', 'off']);

  function isDone(model, step) {
    if (step === 'check') return model.review.every((group) => model.progress.checked.includes(group.id));
    return step === 'switch' ? model.progress.switched : model.progress.off;
  }

  /** The old CMS can go only after the website reads from Flotiq. Steps 1 and 2 don't wait for each other. */
  const isLocked = (model, step) => step === 'off' && !model.progress.switched;

  const firstOpen = (model) => stepsOf(model).find((step) => !isDone(model, step) && !isLocked(model, step)) || null;

  // ---------------------------------------------------------------- Elements

  const number = (value) => Number(value).toLocaleString('en-US');
  const plural = (value, one, many) => `${number(value)} ${value === 1 ? one : many}`;

  /** Small element builder. Strings become text, so nothing from settings is read as HTML. */
  function h(tag, props, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') element.className = value;
      else if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
      else if (key === 'checked' || key === 'disabled') element[key] = true;
      else element.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat(Infinity)) {
      if (child !== null && child !== undefined && child !== false) element.append(child);
    }
    return element;
  }

  const STYLE_ID = 'migratiq-guide-style';
  const STYLE = `
.mq-guide{--mq-blue:#1c70e8;--mq-ink:#101828;--mq-body:#364153;--mq-muted:#4a5565;--mq-line:#dfe8f5;--mq-tint:#e7f1fe;--mq-bg:#fff;--mq-warn:#fef9c3;--mq-warn-ink:#713f12;--mq-no:#fee4e2;--mq-no-ink:#912018;
  background:var(--mq-bg);color:var(--mq-body);border:1px solid var(--mq-line);border-radius:12px;padding:24px;font:15px/1.5 Inter,"Segoe UI",system-ui,sans-serif;text-align:left}
.dark .mq-guide{--mq-ink:#f3f6fb;--mq-body:#d5dbe6;--mq-muted:#a6b0c0;--mq-line:#33415a;--mq-tint:#1b2a44;--mq-bg:#111a2b;--mq-warn:#4a3b0a;--mq-warn-ink:#fde68a;--mq-no:#4a1512;--mq-no-ink:#fecaca}
.mq-guide *{box-sizing:border-box}
.mq-guide h2,.mq-guide h3,.mq-guide h4,.mq-guide p,.mq-guide ol,.mq-guide ul{margin:0;padding:0}
.mq-guide ol,.mq-guide ul{list-style:none}
.mq-count{font-size:13px;font-weight:600;color:var(--mq-muted)}
.mq-title{font-size:22px;line-height:1.25;font-weight:700;color:var(--mq-ink);margin-top:4px}
.mq-lead{margin-top:6px;max-width:90ch}
.mq-msg{margin-top:16px;padding:12px 14px;border-radius:8px;background:var(--mq-warn);color:var(--mq-warn-ink);display:grid;gap:2px}
.mq-steps{margin-top:20px;counter-reset:mq}
.mq-step{counter-increment:mq;border-top:1px solid var(--mq-line)}
.mq-step:last-child{border-bottom:1px solid var(--mq-line)}
.mq-head{display:flex;align-items:center;gap:12px;width:100%;padding:14px 0;border:0;background:none;font:inherit;font-size:17px;font-weight:600;color:var(--mq-ink);text-align:left;cursor:pointer}
.mq-head[disabled]{color:var(--mq-muted);cursor:default}
.mq-head::before{content:counter(mq);flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:14px;background:var(--mq-tint);color:var(--mq-blue)}
.mq-done>.mq-row>.mq-head::before{content:"\\2713";background:var(--mq-blue);color:#fff}
.mq-head small{margin-left:auto;font-size:13px;font-weight:500;color:var(--mq-muted);white-space:nowrap}
.mq-head:focus-visible,.mq-btn:focus-visible,.mq-link:focus-visible,.mq-guide input:focus-visible{outline:3px solid var(--mq-blue);outline-offset:2px;border-radius:4px}
.mq-body{display:grid;gap:22px;padding:2px 0 26px 40px}
.mq-block{display:grid;gap:6px}
.mq-block h4{font-size:15px;font-weight:600;color:var(--mq-ink)}
.mq-groups{display:grid;gap:18px}
.mq-group{display:grid;gap:8px}
.mq-group-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.mq-check{display:flex;gap:10px;margin-right:auto;cursor:pointer;font-weight:600;color:var(--mq-ink)}
.mq-check input{width:18px;height:18px;margin:2px 0 0;flex:none;accent-color:var(--mq-blue)}
.mq-checked .mq-check{color:var(--mq-muted)}
.mq-tag{font-size:12.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--mq-warn);color:var(--mq-warn-ink)}
.mq-tag.mq-no{background:var(--mq-no);color:var(--mq-no-ink)}
.mq-items{display:grid;gap:8px;padding-left:28px}
.mq-items li{display:grid;grid-template-columns:minmax(120px,220px) minmax(0,1fr);gap:4px 16px}
.mq-mono{font-family:ui-monospace,"Cascadia Mono",Menlo,Consolas,monospace;font-size:13.5px;overflow-wrap:anywhere}
.mq-go{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px}
.mq-btn{display:inline-flex;align-items:center;min-height:38px;padding:0 16px;border-radius:8px;border:1px solid var(--mq-blue);background:var(--mq-blue);color:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.mq-btn.mq-alt{background:none;color:var(--mq-blue)}
.mq-btn[disabled]{opacity:.5;cursor:default}
.mq-link{padding:0;border:0;background:none;font:inherit;font-weight:600;color:var(--mq-blue);text-decoration:underline;text-underline-offset:3px;cursor:pointer;justify-self:start}
.mq-quiet{color:var(--mq-muted);font-size:14px}
.mq-foot{margin-top:16px}
.mq-code{white-space:pre-wrap;padding:12px 14px;border-radius:8px;background:var(--mq-tint);color:var(--mq-ink);font-family:ui-monospace,"Cascadia Mono",Menlo,Consolas,monospace;font-size:13.5px}
@media (max-width:640px){.mq-guide{padding:16px}.mq-body{padding-left:0}.mq-items{padding-left:0}.mq-items li{grid-template-columns:minmax(0,1fr)}}
`;

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    document.head.append(h('style', { id: STYLE_ID }, STYLE));
  }

  // ---------------------------------------------------------------- Steps

  const TITLES = {
    check: () => 'Check what needs a look',
    switch: (model) =>
      ({ website: 'Switch your website to Flotiq', mobile: 'Switch your mobile app to Flotiq', both: 'Switch your website and app to Flotiq' })[model.audience],
    off: (model) => `Turn off ${model.sourceName}`,
  };

  function checkBody(model, ui, act) {
    const { review, progress } = model;
    const skipped = review.reduce((sum, group) => sum + group.skipped, 0);
    const simplified = review.reduce((sum, group) => sum + group.simplified, 0);
    const onlyEntries = review.every((group) => !group.simplified || group.unit === 'entry');
    const parts = [
      simplified && `${onlyEntries ? plural(simplified, 'entry was', 'entries were') : plural(simplified, 'item was', 'items were')} simplified`,
      skipped && `${plural(skipped, 'item was', 'items were')} skipped`,
    ].filter(Boolean);
    const left = review.length - progress.checked.length;

    return [
      h('p', {}, `${parts.join(' and ')}. Go through each group, fix what matters in Flotiq and tick it off.`),
      h('ul', { class: 'mq-groups' }, review.map((group) => {
        const checked = progress.checked.includes(group.id);
        const all = ui.more[group.id];
        const rows = all ? group.items : group.items.slice(0, SHOWN);
        const input = h('input', { type: 'checkbox', checked, onchange: () => act.check(group.id, input.checked) });
        return h('li', { class: `mq-group${checked ? ' mq-checked' : ''}` },
          h('div', { class: 'mq-group-row' },
            h('label', { class: 'mq-check' }, input, h('span', {}, group.label)),
            group.skipped ? h('span', { class: 'mq-tag mq-no' }, `${number(group.skipped)} skipped`) : null,
            group.simplified ? h('span', { class: 'mq-tag' }, `${number(group.simplified)} simplified`) : null),
          // A ticked group folds, as in the mockup
          checked ? null : h('ul', { class: 'mq-items' }, rows.map((item) =>
            h('li', {},
              h('span', {}, item.title, item.code ? [' ', h('span', { class: 'mq-mono' }, item.code)] : null, item.name ? ` ${item.name}` : null),
              h('span', {}, item.text)))),
          !checked && group.items.length > rows.length
            ? h('button', { type: 'button', class: 'mq-link', onclick: () => act.more(group.id) }, `Show ${number(group.items.length - rows.length)} more`)
            : null,
          !checked && group.more
            ? h('p', { class: 'mq-quiet' }, `${plural(group.more, 'more skipped item is', 'more skipped items are')} not listed here.`)
            : null);
      })),
      h('div', { class: 'mq-go' },
        h('button', { type: 'button', class: 'mq-btn', onclick: act.checkAll }, 'I\u2019ve checked everything'),
        h('span', { class: 'mq-quiet', role: 'status' }, left ? `${plural(left, 'group', 'groups')} left` : '')),
    ];
  }

  function switchBody(model, act) {
    const { audience, sourceName, space, links, progress, webhooks } = model;
    const mobile = audience === 'mobile';
    const thing = { website: 'website', mobile: 'app', both: 'website and app' }[audience];
    const file = mobile ? 'the list of names' : 'the AI kit';
    const link = mobile ? links.names : links.kit;
    // Without a link in the settings the file comes from Migratiq, and we can't know it was downloaded
    const fileReady = !link || progress.kit;
    const prompt = `Switch this project from ${sourceName} to the Flotiq SDK.\nFollow the skill in migratiq-kit/SKILL.md.\nUse migratiq-kit/mapping.json for old and new names.\nRead the Flotiq key from FLOTIQ_API_KEY.`;
    const block = (title, ...children) => h('div', { class: 'mq-block' }, h('h4', {}, title), children);
    const copied = h('span', { class: 'mq-quiet', role: 'status' });

    return [
      h('p', {}, mobile
        ? `Your app still reads from ${sourceName}. We don\u2019t have an AI kit for mobile apps yet, so your developers switch it by hand.`
        : `Your website still reads from ${sourceName}. The AI kit lets your coding assistant switch a Next.js project to the Flotiq SDK.`),
      block(mobile ? 'Download the list of names' : 'Download the AI kit',
        h('p', {}, mobile
          ? `It pairs every type and field in ${sourceName} with its name in Flotiq.`
          : 'It holds a skill for your coding assistant and the list of old and new names. Unpack it in your project.'),
        link
          ? h('div', { class: 'mq-go' }, h('a', { class: `mq-btn${progress.kit ? ' mq-alt' : ''}`, href: link, target: '_blank', rel: 'noopener noreferrer', onclick: act.kit },
            progress.kit ? (mobile ? 'Download the list again' : 'Download the kit again') : `Download ${file}`))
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

  function offBody(model, act) {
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

  /** Everything inside the section, built from the current state. */
  function view(model, ui, act) {
    const steps = stepsOf(model);
    const finished = steps.every((step) => isDone(model, step));
    const open = ui.open && steps.includes(ui.open) && !isLocked(model, ui.open) ? ui.open : null;
    const thing = { website: 'website', mobile: 'app', both: 'website and app' }[model.audience];
    const review = model.review.reduce((sum, group) => sum + group.skipped + group.simplified, 0);

    const status = (step) => {
      if (isDone(model, step)) return 'Done';
      if (isLocked(model, step)) return `After step ${steps.indexOf('switch') + 1}`;
      if (step === 'check') return plural(review, 'item', 'items');
      return step === 'switch' && model.progress.kit ? (model.audience === 'mobile' ? 'List downloaded' : 'Kit downloaded') : 'To do';
    };

    return [
      // The panel prints the label of the section, "After migration", as a heading above it
      h('p', { class: 'mq-count' },
        finished ? 'All done' : open ? `Step ${steps.indexOf(open) + 1} of ${steps.length}` : `${plural(steps.filter((step) => !isDone(model, step)).length, 'step', 'steps')} left`),
      finished
        ? [h('h2', { class: 'mq-title' }, 'You\u2019ve moved to Flotiq'),
          h('p', { class: 'mq-lead' }, `Your ${thing} ${model.audience === 'both' ? 'read' : 'reads'} from ${model.space} and ${model.sourceName} is off.`),
          h('div', { class: 'mq-go', style: 'margin-top:14px' }, h('button', { type: 'button', class: 'mq-btn mq-alt', onclick: act.hide }, 'Hide this guide'))]
        : [h('h2', { class: 'mq-title' }, 'Finish your move to Flotiq'),
          h('p', { class: 'mq-lead' }, `Your content is in ${model.space}. These steps finish the move, so you can turn off ${model.sourceName}.`)],
      model.plan && !finished ? h('div', { class: 'mq-msg' },
        h('b', {}, `${model.space} is too big for the Free plan`),
        h('span', {}, `It holds ${number(model.plan.objects)} objects and the Free plan allows ${number(model.plan.freeLimit)}. Choose a plan before your trial ends.`)) : null,
      h('ol', { class: 'mq-steps' }, steps.map((step) => {
        const locked = isLocked(model, step);
        const isOpen = open === step;
        return h('li', { class: `mq-step${isDone(model, step) ? ' mq-done' : ''}` },
          h('h3', { class: 'mq-row' },
            h('button', { type: 'button', class: 'mq-head', 'data-mq-step': step, 'aria-expanded': isOpen ? 'true' : 'false', disabled: locked, onclick: () => act.open(isOpen ? null : step) },
              h('span', {}, TITLES[step](model)), h('small', {}, status(step)))),
          isOpen ? h('div', { class: 'mq-body' },
            step === 'check' ? checkBody(model, ui, act) : step === 'switch' ? switchBody(model, act) : offBody(model, act)) : null);
      })),
      // The same steps are in Migratiq, and ticks made there don't reach this list
      finished ? null : h('div', { class: 'mq-go mq-foot' },
        h('span', { class: 'mq-quiet' }, 'Already done these steps in Migratiq? Then this list is out of date.'),
        h('button', { type: 'button', class: 'mq-link', onclick: act.hide }, 'Hide this guide')),
    ];
  }

  // ---------------------------------------------------------------- Plugin

  function start(handler, client, globals) {
    const root = h('div', { class: 'mq-guide' });
    const ui = { open: null, more: {} };
    let model = null;
    let loaded = false;
    let redraw = null;

    /** One copy per Space and migration, so a new migration starts with a clean list. */
    const localKey = () => {
      let space = '';
      try {
        space = (globals.getSpaceId && globals.getSpaceId()) || '';
      } catch {
        // No Space ID, one key for all
      }
      return `${PLUGIN.id}:${space}:${str(model.raw.migrationId, 80)}`;
    };
    let sending = Promise.resolve();

    /**
     * Progress is kept in three places. In this browser, so it survives a reload whatever happens.
     * In the panel's memory, for the rest of this visit: that is all setPluginSettings does.
     * And in the plugin's object in Flotiq, so other people in the Space see the same ticks.
     */
    const save = () => {
      model.progress.at = Date.now();
      const text = JSON.stringify({ ...model.raw, progress: model.progress });
      try {
        localStorage.setItem(localKey(), JSON.stringify(model.progress));
      } catch {
        // Nowhere to keep them in this browser
      }
      try {
        globals.setPluginSettings(text);
      } catch {
        // The panel keeps the old settings until the page is reloaded
      }
      // One write at a time, so an older state never lands after a newer one
      sending = sending
        .then(() => client[SETTINGS_TYPE].patch(PLUGIN.id, { settings: text }))
        .then((result) => {
          if (result && result.ok === false) throw new Error(`HTTP ${result.status || 'error'}`);
        })
        .catch((error) => {
          // The person may not be allowed to change plugins; the copy in this browser still holds
          console.warn(`[${PLUGIN.id}] Progress is kept only in this browser: ${error && error.message}`);
        });
    };

    const load = () => {
      if (loaded) return;
      loaded = true;
      let text = '';
      try {
        text = globals.getPluginSettings();
      } catch {
        // No settings, no guide
      }
      model = parseSettings(text);
      if (!model) return;
      try {
        const kept = JSON.parse(localStorage.getItem(localKey()) || 'null');
        // The copy in this browser wins only when it is newer than the one in Flotiq
        if (kept && count(kept.at) > model.progress.at) model = parseSettings(JSON.stringify({ ...model.raw, progress: kept }));
      } catch {
        // Nothing kept in this browser
      }
    };

    /** Asks the panel to build the dashboard again; what it does with that is up to the panel. */
    const askPanel = () => {
      try {
        if (redraw) redraw();
      } catch {
        // The dashboard stays as it is until the page is reloaded
      }
    };

    const render = (focus) => {
      root.replaceChildren(...view(model, ui, act).flat(Infinity).filter(Boolean));
      // The step header is rebuilt on every change, so focus goes back to the one just used
      const target = focus && root.querySelector && root.querySelector(`[data-mq-step="${focus}"]`);
      if (target && target.focus) target.focus();
    };

    /** After a change: save it, and when the open step got done, move on to the next one. */
    const changed = (step) => {
      save();
      if (isDone(model, step)) ui.open = firstOpen(model);
      render(ui.open || step);
    };

    const act = {
      open: (step) => {
        ui.open = step;
        render(step || undefined);
      },
      more: (id) => {
        ui.more[id] = true;
        render();
      },
      check: (id, on) => {
        const { checked } = model.progress;
        model.progress.checked = on ? [...new Set([...checked, id])] : checked.filter((entry) => entry !== id);
        changed('check');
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

    handler.on('flotiq.dashboard.section::add', (data) => {
      redraw = data && typeof data.rerender === 'function' ? data.rerender : null;
      load();
      if (!model) return null;
      // The panel keeps the section in the dashboard once it was there, and shows "plugin disabled"
      // when it gets nothing for it. A hidden guide stays registered and only says it isn't visible.
      if (model.progress.hidden) return { id: PLUGIN.id, label: 'After migration', content: root, visible: false };
      addStyle();
      if (!ui.open) ui.open = firstOpen(model);
      render();
      // Field names read by the panel were found by test T0-18; Flotiq's docs don't describe them
      return { id: PLUGIN.id, label: 'After migration', content: root, visible: true };
    });
  }

  // Same convention as Flotiq's plain-js template: register now, or queue until the panel is ready
  if (typeof window !== 'undefined') {
    if (window.FlotiqPlugins && window.FlotiqPlugins.add) window.FlotiqPlugins.add(PLUGIN, start);
    else (window.initFlotiqPlugins = window.initFlotiqPlugins || []).push({ pluginInfo: PLUGIN, callback: start });
  }

  // For the tests only; the browser has no module
  if (typeof module === 'object' && module && module.exports) {
    module.exports = { PLUGIN, parseSettings, stepsOf, isDone, isLocked, firstOpen, start };
  }
})();
