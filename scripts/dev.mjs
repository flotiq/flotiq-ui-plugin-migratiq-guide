#!/usr/bin/env node
/**
 * Local server for the plugin. Serves the script for the Flotiq panel and a preview page that
 * stands in for the dashboard, so the guide can be seen without Flotiq.
 *
 *   node scripts/dev.mjs
 *
 * Listens on localhost only. The port matches the address in plugin-manifest.json.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const PORT = 3053;
const ROOT = join(import.meta.dirname, '..');

const FILES = {
  '/': ['preview/index.html', 'text/html; charset=utf-8'],
  '/index.js': ['src/index.js', 'text/javascript; charset=utf-8'],
  '/plugin-manifest.json': ['plugin-manifest.json', 'application/json; charset=utf-8'],
  '/settings.json': ['examples/settings.json', 'application/json; charset=utf-8'],
};

// The panel is on another origin and on https, so the browser asks before it reads from localhost
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Cache-Control': 'no-store',
};

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return res.writeHead(204, HEADERS).end();
  const file = FILES[pathname];
  if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return res.writeHead(404, HEADERS).end('Not found');
  try {
    const body = await readFile(join(ROOT, file[0]));
    res.writeHead(200, { ...HEADERS, 'Content-Type': file[1] }).end(req.method === 'HEAD' ? undefined : body);
    console.log(`${new Date().toLocaleTimeString()} ${req.method} ${pathname}`);
  } catch (error) {
    res.writeHead(500, HEADERS).end('Cannot read the file');
    console.error(`Cannot read ${file[0]}: ${error.message}`);
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is taken. Stop the other program and try again.` : error.message);
  process.exitCode = 1;
});

server.listen(PORT, 'localhost', () => {
  console.log(`Preview:        http://localhost:${PORT}/`);
  console.log(`Plugin script:  http://localhost:${PORT}/index.js`);
  console.log('Stop with Ctrl+C.');
});
