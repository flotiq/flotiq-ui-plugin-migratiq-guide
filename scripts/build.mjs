#!/usr/bin/env node
/**
 * Puts what a release holds into dist/: the plugin script and its manifest.
 * The plugin is one file with no imports, so there is nothing to bundle.
 *
 *   node scripts/build.mjs
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST);
await cp(join(ROOT, 'plugins', 'index.js'), join(DIST, 'index.js'));
await cp(join(ROOT, 'plugin-manifest.json'), join(DIST, 'plugin-manifest.json'));
console.log('Built dist/index.js and dist/plugin-manifest.json');
