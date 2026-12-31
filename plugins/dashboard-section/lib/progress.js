/**
 * The steps of the guide and how far the user is with them. No page here: only the model made from the
 * settings (see common/settings-parser.js) goes in.
 */

/** Items of one group shown at first; "Show more" adds as many again, as in the guide in Migratiq. */
export const SHOWN = 50;

/** Step 1 exists only when something was simplified or skipped. */
export const stepsOf = (model) => (model.review.length ? ['check', 'switch', 'off'] : ['switch', 'off']);

export const tickedOf = (model) => new Set(model.progress.items);

/** A group is ticked off as a whole, or item by item when every item of it has a tick of its own. */
export function groupDone(model, group, single = tickedOf(model)) {
  if (model.progress.checked.includes(group.id)) return true;
  return group.unlisted === 0 && group.ticks.length > 0 && group.ticks.every((tick) => single.has(tick));
}

/** How many items need a look, and how many are ticked off: one by one, or with their whole group. */
export function checkCounts(model) {
  const single = tickedOf(model);
  let all = 0;
  let done = 0;
  for (const group of model.review) {
    all += group.size;
    done += groupDone(model, group, single) ? group.size : group.ticks.filter((tick) => single.has(tick)).length;
  }
  return { all, done };
}

/**
 * The first `shown` items of a group, row by row, and how many are left for "Show more". A row of entries
 * may be cut in the middle: `entries` says how many of them fit.
 */
export function shownRows(rows, shown) {
  const sizeOf = (row) => row.entries.length || 1;
  const fit = [];
  let left = shown;
  for (const row of rows) {
    if (left <= 0) break;
    fit.push({ row, entries: Math.min(left, row.entries.length) });
    left -= sizeOf(row);
  }
  return { rows: fit, hidden: Math.max(0, rows.reduce((total, row) => total + sizeOf(row), 0) - shown) };
}

export function isDone(model, step) {
  if (step === 'check') {
    const single = tickedOf(model);
    return model.review.every((group) => groupDone(model, group, single));
  }
  return step === 'switch' ? model.progress.switched : model.progress.off;
}

/** The old CMS can go only after the website reads from Flotiq. Steps 1 and 2 don't wait for each other. */
export const isLocked = (model, step) => step === 'off' && !model.progress.switched;

export const firstOpen = (model) => stepsOf(model).find((step) => !isDone(model, step) && !isLocked(model, step)) || null;
