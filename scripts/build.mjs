#!/usr/bin/env node
/**
 * Puts what a release holds into dist/: the plugin as one script and its manifest.
 *
 *   node scripts/build.mjs
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bundle } from './bundle.mjs';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST);
await writeFile(join(DIST, 'index.js'), await bundle());
await cp(join(ROOT, 'plugin-manifest.json'), join(DIST, 'plugin-manifest.json'));
console.log('Built dist/index.js and dist/plugin-manifest.json');
