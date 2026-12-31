/**
 * Why an item was simplified or skipped, and what the user can do about it.
 *
 * Migratiq writes codes, never sentences. The sentences below are a copy of the ones in step 8 of
 * Migratiq (apps/web/src/steps/result/view.ts there), so a change in one place has to be made in both.
 */
import { plural } from './format.js';
import { str } from './values.js';

/** What happened to a field. The field ID keeps its case, also at the start of a sentence. */
const ISSUE_REASON = {
  ref_missing: (f) => `The link in ${f} is empty, because its target is missing or unpublished`,
  field_unsupported: (f) => `${f} has no match in Flotiq and was left out`,
  field_as_json: (f) => `${f} moved as JSON text`,
  rich_text_simplified: (f) => `Some formatting in ${f} became plain text`,
  value_invalid: (f) => `The value in ${f} doesn\u2019t match the field type`,
  // The firewall in front of the Flotiq API stopped the field, so the entry was saved without it
  field_blocked: (f) => `${f} was left out, because it contains text such as \${\u2026} or {{\u2026}}, which the firewall in front of Flotiq stops`,
  // Flotiq keeps the main language first, so a field that was empty there took the value of another language
  value_other_language: (f) => `${f} was empty in the main language, so it holds the value of another language`,
};
/** For an item that is in Flotiq, but not as it was. */
const ISSUE_HINT = {
  ref_missing: (f) => `Set ${f} in Flotiq once its target is there`,
  field_unsupported: (f) => `If you need ${f}, add it to the type in Flotiq and fill it in by hand`,
  field_as_json: (f) => `Check ${f} in Flotiq`,
  rich_text_simplified: (f) => `Check the formatting of ${f} in Flotiq`,
  value_invalid: (f) => `Fill in ${f} in Flotiq by hand`,
  field_blocked: (f) => `If you need ${f}, fill it in Flotiq by hand, with that text rewritten, for example without the braces`,
  value_other_language: (f) => `Translate ${f} into the main language in Flotiq`,
};
/** In Flotiq, but its links or its publication were refused. */
const REFUSED = { reason: 'Flotiq refused its links or its publication, so it may be unpublished or without links', hint: 'Open it in Flotiq, check its links and publish it' };
/** A code newer than this plugin. */
const UNKNOWN = { reason: 'It moved in a simpler form', hint: 'Check it in Flotiq' };
export const KIND_NAMES = { type: 'type', entry: 'entry', asset: 'file', webhook: 'webhook' };

// Codes come from the settings, so they are looked up as own keys only
const known = (table, key) => Object.prototype.hasOwnProperty.call(table, key);
/** "German (de)": the name of a language with its code, or the code alone where the browser has no name for it. */
export function languageName(code) {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code.split('-')[0]);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

/** A problem of a skipped item in a translation names its language, because the same field is fine in the others. */
export function issueOf(raw) {
  const locale = str(raw && raw.locale, 20);
  return { code: str(raw && raw.code, 40), field: `${str(raw && raw.fieldId, 120) || 'a field'}${locale ? ` (${languageName(locale)} translation)` : ''}` };
}

/** Why a skipped item did not move and what the user can do, as in step 8 of Migratiq. */
export function explainSkipped(item, cms) {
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

/** What happened to a simplified item and what the user can do, for the code of its reason. */
export function explainSimplified(issue) {
  if (issue.code === 'refused') return REFUSED;
  return known(ISSUE_REASON, issue.code) ? { reason: ISSUE_REASON[issue.code](issue.field), hint: ISSUE_HINT[issue.code](issue.field) } : UNKNOWN;
}

/** The kind of an item or of a reason; empty for one this plugin does not know. */
export function kindOf(raw) {
  const kind = str(raw && raw.kind, 20);
  return known(KIND_NAMES, kind) ? kind : '';
}
