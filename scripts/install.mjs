#!/usr/bin/env node
/**
 * Writes this plugin into a TEST Space, the same way Migratiq will after a migration: one object of
 * the internal type _plugin_settings, enabled, with the migration in its settings. Test T0-18 in
 * the Migratiq repo showed that an API key may do this.
 *
 *   node scripts/install.mjs                     write the plugin with examples/settings.json
 *   node scripts/install.mjs --settings <file>   use another settings file
 *   node scripts/install.mjs --remove            delete the plugin from the Space
 *
 * Needs FLOTIQ_API_KEY (read and write key of the test Space) in the environment.
 * FLOTIQ_API_URL is optional. The key is never printed.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const ROOT = join(import.meta.dirname, '..');
const API = (process.env.FLOTIQ_API_URL || 'https://api.flotiq.com').replace(/\/+$/, '');
const KEY = process.env.FLOTIQ_API_KEY || '';
const TYPE = '/api/v1/content/_plugin_settings';

const args = process.argv.slice(2);
const REMOVE = args.includes('--remove');
const settingsArg = args.indexOf('--settings');
const SETTINGS_FILE = settingsArg >= 0 ? args[settingsArg + 1] : join(ROOT, 'examples', 'settings.json');

const redact = (text) => (KEY ? String(text).split(KEY).join('<hidden>') : String(text));

async function request(method, path, json) {
  const headers = { Accept: 'application/json', 'X-AUTH-TOKEN': KEY };
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${API}${path}`, {
    method,
    headers,
    body: json === undefined ? undefined : JSON.stringify(json),
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  return { ok: response.ok, status: response.status, text: redact(text).slice(0, 400) };
}

async function main() {
  if (!KEY) throw new Error('Set FLOTIQ_API_KEY: a read and write key of the TEST Space.');
  if (!URL.canParse(API) || new URL(API).protocol !== 'https:') throw new Error('FLOTIQ_API_URL must start with https://');
  if (!SETTINGS_FILE) throw new Error('Give a file after --settings.');

  const manifest = JSON.parse(await readFile(join(ROOT, 'plugin-manifest.json'), 'utf8'));
  const path = `${TYPE}/${manifest.id}`;

  const context = await request('GET', '/api/auth-context');
  let space;
  try {
    space = JSON.parse(context.text).space;
  } catch {
    // Handled below
  }
  if (!context.ok || !space || !space.id) throw new Error(`Flotiq didn't accept the key or didn't name the Space (HTTP ${context.status}).`);

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await terminal.question(
    `${REMOVE ? 'Delete' : 'Write'} the plugin "${manifest.id}" ${REMOVE ? 'from' : 'in'} the Space "${space.name}"? Type yes: `,
  )).trim().toLowerCase();
  terminal.close();
  if (answer !== 'yes') return console.log('Nothing changed.');

  if (REMOVE) {
    const removed = await request('DELETE', path);
    if (!removed.ok && removed.status !== 404) throw new Error(`Delete failed: HTTP ${removed.status} ${removed.text}`);
    return console.log(removed.status === 404 ? 'The plugin was not there.' : 'Plugin deleted.');
  }

  const settings = JSON.parse(await readFile(SETTINGS_FILE, 'utf8'));
  settings.spaceName = space.name;
  // Every write is a new migration for the plugin, so progress kept in a browser starts clean
  settings.migrationId = `${settings.migrationId || 'trial'}-${Date.now()}`;
  delete settings.progress;
  const data = {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    version: manifest.version,
    url: manifest.url,
    enabled: true,
    manifest: JSON.stringify(manifest),
    settings: JSON.stringify(settings),
  };

  const existing = await request('GET', path);
  const saved = existing.ok ? await request('PUT', path, data) : await request('POST', TYPE, data);
  if (!saved.ok) throw new Error(`Write failed: HTTP ${saved.status} ${saved.text}`);

  console.log(`Plugin ${existing.ok ? 'updated' : 'written'} and enabled. Script address: ${manifest.url}`);
  console.log('Now run "node scripts/dev.mjs" and reload the dashboard of the Space in a browser on this computer.');
  console.log('When you finish, run this script with --remove.');
}

main().catch((error) => {
  console.error(redact(error.message));
  process.exitCode = 1;
});
