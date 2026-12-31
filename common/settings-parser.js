/**
 * Reads the plugin settings, which Migratiq writes as JSON text after a migration
 * (an example is in examples/settings.json).
 */
import { typeOf } from './items.js';
import { MAPPING_VERSION } from './kit/kit-files.js';
import { kindOf } from './reasons.js';
import { simplifiedRow, skippedRow } from './review-rows.js';
import { count, list, safeUrl, str } from './values.js';

/** The format of the settings this plugin reads. Migratiq writes it as `v`. */
const SETTINGS_VERSION = 2;
/** The systems Migratiq moves content from, by the name it writes as `source`. */
const SOURCES = { contentful: 'Contentful', payload: 'Payload' };

/** Turns the settings text into what the guide shows; null when it is not a migration we know. */
export function parseSettings(text) {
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
      const typeId = typeOf(id);
      const reasons = list(group.reasons);
      const typeAlone = !reasons.some((reason) => kindOf(reason) && kindOf(reason) !== 'type');
      const rows = [
        ...list(group.skippedItems).map((item) => skippedRow(item, SOURCES[raw.source], typeId)),
        ...reasons.map((reason) => simplifiedRow(reason, typeId, str(group.targetType, 120), typeAlone)),
      ].filter(Boolean);
      const ticks = [...new Set(rows.flatMap((row) => [row.tick, ...row.entries.map((entry) => entry.tick)]).filter(Boolean))];
      const skipped = count(group.skipped);
      const simplified = count(group.simplified);
      const size = Math.max(skipped + simplified, ticks.length);
      return {
        id,
        label: id === 'files' ? 'Files' : id === 'webhooks' ? 'Webhooks' : str(group.label, 120) || 'Entries',
        skipped,
        simplified,
        // What `simplified` counts: entries only, or anything else too
        unit: group.unit === 'entry' ? 'entry' : 'item',
        rows,
        // Every tick of the group once, also of the items below "Show more"
        ticks,
        // How many items the group has, for the counter
        size,
        // Items without a tick of their own: past the ones Migratiq listed, or every simplified one in
        // settings written before 0.5.0. With any of them the group is ticked off only as a whole.
        unlisted: size - ticks.length,
      };
    })
    .filter((group) => group.id);
  const ticks = new Set(review.flatMap((group) => group.ticks));

  const usage = list(raw.usage).filter((entry) => typeof entry === 'string');
  const mobile = usage.includes('mobile_app');
  const other = usage.some((entry) => entry !== 'mobile_app');
  const plan = raw.plan && count(raw.plan.objects) > count(raw.plan.freeLimit) && count(raw.plan.freeLimit)
    ? { objects: raw.plan.objects, freeLimit: raw.plan.freeLimit }
    : null;
  const left = list(raw.otherLocales && raw.otherLocales.left).map((code) => str(code, 20)).filter(Boolean);
  const links = raw.links && typeof raw.links === 'object' ? raw.links : {};
  // mapping.json of this migration, when Migratiq wrote it and in the version the skill here describes
  const mapping = raw.mapping && typeof raw.mapping === 'object' && !Array.isArray(raw.mapping) && raw.mapping.migratiqMapping === MAPPING_VERSION
    ? raw.mapping
    : null;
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
    mapping,
    progress: {
      // Groups ticked off as a whole, and items ticked off one by one
      checked: list(progress.checked).filter((id) => review.some((group) => group.id === id)),
      items: [...new Set(list(progress.items).filter((tick) => ticks.has(tick)))],
      kit: progress.kit === true,
      switched: progress.switched === true,
      off: progress.off === true,
      hidden: progress.hidden === true,
      // When the progress was last changed, to tell a newer copy from an older one
      at: count(progress.at),
    },
  };
}
