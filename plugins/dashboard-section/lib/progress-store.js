/**
 * Where the migration is read from and where its progress is kept.
 *
 * Progress is kept in three places. In this browser, so it survives a reload whatever happens.
 * In the panel's memory, for the rest of this visit: that is all setPluginSettings does.
 * And in the plugin's object in Flotiq, so other people in the Space see the same ticks.
 */
import { PLUGIN } from '../../../common/plugin-info.js';
import { parseSettings } from '../../../common/settings-parser.js';
import { count, str } from '../../../common/values.js';

// Internal type that holds the plugins of a Space; the plugin's own object has the plugin ID
const SETTINGS_TYPE = '_plugin_settings';

/**
 * @param client the API client of the plugin
 * @param globals what the panel gives a plugin: `getPluginSettings`, `setPluginSettings`, `getSpaceId`
 */
export function createProgressStore(client, globals) {
  /** One copy per Space and migration, so a new migration starts with a clean list. */
  const localKey = (model) => {
    let space = '';
    try {
      space = (globals.getSpaceId && globals.getSpaceId()) || '';
    } catch {
      // No Space ID, one key for all
    }
    return `${PLUGIN.id}:${space}:${str(model.raw.migrationId, 80)}`;
  };

  /** The settings that wait to be written to Flotiq, and whether a write is on its way. */
  let waiting = null;
  let sending = false;

  /**
   * One write at a time, so an older state never lands after a newer one. Ticks made while a write is on
   * its way go together in the next one, so a long list ticked off quickly is not a write for each item.
   */
  const send = () => {
    if (sending || waiting === null) return;
    const text = waiting;
    waiting = null;
    sending = true;
    Promise.resolve()
      .then(() => client[SETTINGS_TYPE].patch(PLUGIN.id, { settings: text }))
      .then((result) => {
        if (result && result.ok === false) throw new Error(`HTTP ${result.status || 'error'}`);
      })
      .catch((error) => {
        // The person may not be allowed to change plugins; the copy in this browser still holds
        console.warn(`[${PLUGIN.id}] Progress is kept only in this browser: ${error && error.message}`);
      })
      .then(() => {
        sending = false;
        send();
      });
  };

  /** Writes the progress of the model to all three places. */
  const save = (model) => {
    model.progress.at = Date.now();
    const text = JSON.stringify({ ...model.raw, progress: model.progress });
    try {
      localStorage.setItem(localKey(model), JSON.stringify(model.progress));
    } catch {
      // Nowhere to keep them in this browser
    }
    try {
      globals.setPluginSettings(text);
    } catch {
      // The panel keeps the old settings until the page is reloaded
    }
    waiting = text;
    send();
  };

  /** The migration from the plugin settings, with the newest progress; null when there is no migration to show. */
  const load = () => {
    let text = '';
    try {
      text = globals.getPluginSettings();
    } catch {
      // No settings, no guide
    }
    let model = parseSettings(text);
    if (!model) return null;
    try {
      const kept = JSON.parse(localStorage.getItem(localKey(model)) || 'null');
      // The copy in this browser wins only when it is newer than the one in Flotiq
      if (kept && count(kept.at) > model.progress.at) model = parseSettings(JSON.stringify({ ...model.raw, progress: kept }));
    } catch {
      // Nothing kept in this browser
    }
    return model;
  };

  return { load, save };
}
