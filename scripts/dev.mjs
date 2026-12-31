#!/usr/bin/env node
/**
 * Local server for the plugin. Serves the script for the Flotiq panel and a preview page that
 * stands in for the dashboard, so the guide can be seen without Flotiq.
 *
 *   yarn start        (or: node scripts/dev.mjs)
 *
 * Listens on localhost only. The port matches the address in plugin-manifest.json.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bundle } from './bundle.mjs';

const PORT = 3053;
const ROOT = join(import.meta.dirname, '..');

const FILES = {
  '/': ['preview/index.html', 'text/html; charset=utf-8'],
  '/plugin-manifest.json': ['plugin-manifest.json', 'application/json; charset=utf-8'],
  '/settings.json': ['examples/settings.json', 'application/json; charset=utf-8'],
};

// The panel is on another origin and on https, so the browser asks before it reads from localhost
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Cache-Control': 'no-store',
};

const json = async (path) => JSON.parse(await readFile(join(ROOT, path), 'utf8'));

/**
 * The object Migratiq writes into a Space after a migration, here with the example migration.
 * Every request gets a new migration ID, so progress kept in a browser starts clean.
 */
async function pluginObject() {
  const manifest = await json('plugin-manifest.json');
  const settings = await json('examples/settings.json');
  settings.migrationId = `${settings.migrationId || 'trial'}-${Date.now()}`;
  return JSON.stringify({
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    version: manifest.version,
    url: manifest.url,
    enabled: true,
    manifest: JSON.stringify(manifest),
    settings: JSON.stringify(settings),
  });
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return res.writeHead(204, HEADERS).end();
  const file = FILES[pathname];
  // Made on request: the script is built again each time, so a reload shows the last saved change
  const made = { '/index.js': [bundle, 'text/javascript; charset=utf-8'], '/plugin-object.json': [pluginObject, 'application/json; charset=utf-8'] }[pathname];
  if (!(file || made) || (req.method !== 'GET' && req.method !== 'HEAD')) return res.writeHead(404, HEADERS).end('Not found');
  try {
    const body = file ? await readFile(join(ROOT, file[0])) : await made[0]();
    const type = file ? file[1] : made[1];
    res.writeHead(200, { ...HEADERS, 'Content-Type': type }).end(req.method === 'HEAD' ? undefined : body);
    console.log(`${new Date().toLocaleTimeString()} ${req.method} ${pathname}`);
  } catch (error) {
    res.writeHead(500, HEADERS).end('Cannot read the file');
    console.error(`Cannot serve ${pathname}: ${error.message}`);
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is taken. Stop the other program and try again.` : error.message);
  process.exitCode = 1;
});

server.listen(PORT, 'localhost', () => {
  console.log(`Preview:        http://localhost:${PORT}/`);
  console.log(`Plugin script:  http://localhost:${PORT}/index.js`);
  console.log(`Manifest:       http://localhost:${PORT}/plugin-manifest.json`);
  console.log('Stop with Ctrl+C.');
});
