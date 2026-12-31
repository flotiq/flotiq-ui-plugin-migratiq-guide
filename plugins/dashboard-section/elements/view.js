/**
 * The guide as the user sees it: a heading, the steps as a list that folds, and the open step below its title.
 */
import { h } from '../../../common/elements.js';
import { number, plural } from '../../../common/format.js';
import { checkCounts, isDone, isLocked, stepsOf } from '../lib/progress.js';
import { checkBody } from './check-step.js';
import { offBody } from './off-step.js';
import { switchBody } from './switch-step.js';

const TITLES = {
  check: () => 'Check what needs a look',
  switch: (model) =>
    ({ website: 'Switch your website to Flotiq', mobile: 'Switch your mobile app to Flotiq', both: 'Switch your website and app to Flotiq' })[model.audience],
  off: (model) => `Turn off ${model.sourceName}`,
};

/** Everything inside the section, built from the current state. */
export function view(model, ui, act) {
  const steps = stepsOf(model);
  const finished = steps.every((step) => isDone(model, step));
  const open = ui.open && steps.includes(ui.open) && !isLocked(model, ui.open) ? ui.open : null;
  const thing = { website: 'website', mobile: 'app', both: 'website and app' }[model.audience];
  const review = checkCounts(model);

  const status = (step) => {
    if (isDone(model, step)) return 'Done';
    if (isLocked(model, step)) return `After step ${steps.indexOf('switch') + 1}`;
    // The progress shows when the step is folded too: "32 items", then "18 left"
    if (step === 'check') return review.done ? `${number(review.all - review.done)} left` : plural(review.all, 'item', 'items');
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
