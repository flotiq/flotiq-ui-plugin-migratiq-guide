/**
 * Migratiq guide: a Flotiq UI plugin that shows, on the dashboard of a Space, the steps left after
 * a migration made with Migratiq. It follows the mockup of the guide in the Migratiq repo (UX.7).
 *
 * The plugin detects nothing by itself. Migratiq writes the plugin into the Space after a migration
 * and puts what to show into the plugin settings, as JSON text (an example is in examples/settings.json).
 * Without valid settings the plugin adds nothing to the dashboard.
 *
 * This file only registers the plugin. The guide itself is in dashboard-section/, and what does not
 * depend on the page (settings, texts, the AI kit) is in ../common/. `yarn build` puts it all into one
 * script, dist/index.js. Text from settings goes in through textContent only, and links must be https.
 */
import { h } from '../common/elements.js';
import { PLUGIN } from '../common/plugin-info.js';
import { createDashboardSection } from './dashboard-section/index.js';
import css from './styles/style.css';

const STYLE_ID = 'migratiq-guide-style';

/** Adds the styles of the guide to the page, once. */
function loadStyles() {
  if (document.getElementById(STYLE_ID)) return;
  document.head.append(h('style', { id: STYLE_ID }, css));
}

function start(handler, client, globals) {
  handler.on('flotiq.dashboard.section::add', createDashboardSection(client, globals, loadStyles));
}

// Same convention as Flotiq's plain-js template: register now, or queue until the panel is ready
if (window.FlotiqPlugins && window.FlotiqPlugins.add) window.FlotiqPlugins.add(PLUGIN, start);
else (window.initFlotiqPlugins = window.initFlotiqPlugins || []).push({ pluginInfo: PLUGIN, callback: start });
