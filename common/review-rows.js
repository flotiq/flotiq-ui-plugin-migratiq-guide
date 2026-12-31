/**
 * The rows of step 1: one for every skipped item, and one for every reason items were simplified for.
 */
import { plural } from './format.js';
import { editLink, tickOf } from './items.js';
import { KIND_NAMES, explainSimplified, explainSkipped, issueOf, kindOf } from './reasons.js';
import { count, list, str } from './values.js';

// A row starts with what happened to the item. An ID alone doesn't say it: in Payload it is a number,
// and "Entry 1" next to "1 entry" told nobody which was which.
const SIMPLIFIED = {
  type: ['simplified type', 'simplified types'],
  entry: ['simplified entry', 'simplified entries'],
  asset: ['simplified file', 'simplified files'],
  webhook: ['simplified webhook', 'simplified webhooks'],
};

/** Ends the text of a row whose entries name languages, as in the guide in Migratiq. */
const LANGUAGES_HINT = 'The codes next to an entry are the languages to check.';
const sentences = (parts) => `${parts.join('. ')}.`;

/** Every skipped item has its own row and its own tick, because each one has to be found and fixed. */
export function skippedRow(raw, cms, typeId) {
  const kind = kindOf(raw);
  if (!kind) return null;
  const sourceId = str(raw.sourceId, 120);
  const { reasons, hint } = explainSkipped({ kind, error: str(raw.error, 40), issues: list(raw.issues).map(issueOf), entries: count(raw.entries) }, cms);
  return {
    title: `Skipped ${KIND_NAMES[kind]}`,
    code: sourceId,
    name: str(raw.name, 120),
    text: `${sentences(reasons)} ${hint}.`,
    tick: sourceId ? tickOf(kind, typeId, sourceId) : '',
    entries: [],
  };
}

/**
 * Simplified items share a row for each reason, with the number of items it concerns. Below it are the
 * items Migratiq listed, each with its own tick and the page where it is edited. An item with two
 * reasons is under both, with the same tick. Settings written before 0.5.0 list none.
 *
 * An entry with the reason in several languages is listed once, with the codes of those languages: a
 * translation is the same object in Flotiq. Migratiq used to list such an entry once for each language,
 * so repeats are dropped here and taken off the count.
 */
export function simplifiedRow(raw, typeId, targetType, typeAlone) {
  const kind = kindOf(raw);
  if (!kind) return null;
  const issue = issueOf(raw);
  const { reason, hint } = explainSimplified(issue);
  // A type has a row of its own only when none of its entries shares the reason
  const alone = kind === 'type';
  const byTick = new Map();
  let repeats = 0;
  for (const one of alone ? [] : list(raw.items)) {
    const id = str(one && one.sourceId, 120);
    if (!id) continue;
    const tick = tickOf(kind, typeId, id);
    if (byTick.has(tick)) repeats += 1;
    else {
      const languages = [...new Set(list(one.languages).map((code) => str(code, 20)).filter(Boolean))].slice(0, 20);
      byTick.set(tick, { tick, id, link: editLink(targetType, str(one.targetId, 200)), languages });
    }
  }
  const entries = [...byTick.values()];
  const inLanguages = entries.some((entry) => entry.languages.length > 0);
  return {
    title: alone ? 'Simplified type' : plural(Math.max((count(raw.count) || 1) - repeats, entries.length), ...SIMPLIFIED[kind]),
    code: alone ? typeId : '',
    name: '',
    text: `${reason}. ${hint}.${inLanguages ? ` ${LANGUAGES_HINT}` : ''}`,
    // Entries carry the problems of their type, so it is ticked off on its own only when none stands for it
    tick: alone && typeAlone && typeId ? tickOf('type', '', typeId) : '',
    entries,
  };
}
