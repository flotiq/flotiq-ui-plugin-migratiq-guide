#!/usr/bin/env node
/**
 * The AI kit inside the plugin. The skill is a copy of `packages/ai-kit/kit` of the Migratiq repo and
 * lives here in kit/, as files a person can read and compare. The plugin packs them into the archive
 * the user downloads, so the same text is also written into common/kit/skill.js, as a module.
 *
 *   node scripts/kit.mjs                    writes kit/ into common/kit/skill.js
 *   node scripts/kit.mjs <path to the kit>  first copies the skill from Migratiq into kit/
 *
 * A test fails when kit/ and the module differ, so a change in kit/ without this command is caught.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const KIT = join(ROOT, 'kit');
const MODULE = join(ROOT, 'common', 'kit', 'skill.js');

/** The files of the skill, as `KIT_FILES` in packages/ai-kit/src/kit.ts of Migratiq lists them. */
export const KIT_FILES = ['SKILL.md', 'references/mapping.md', 'references/contentful.md', 'references/payload.md', 'references/mobile.md'];

/** Line ends as in the archive the user gets, whatever the checkout on this machine made of them. */
const lf = (text) => text.replace(/\r\n/g, '\n');

/** The text of common/kit/skill.js for the files now in kit/. */
export async function kitModule() {
  const lines = [
    '/**',
    ' * The skill of the AI kit, a copy of packages/ai-kit/kit of Migratiq. The readable files are in kit/',
    ' * of this repo; `node scripts/kit.mjs` writes them here, and a test fails when the two differ.',
    ' * Do not edit by hand.',
    ' */',
    'export const KIT_FILES = {',
  ];
  for (const file of KIT_FILES) {
    const text = lf(await readFile(join(KIT, file), 'utf8'));
    lines.push(`  ${JSON.stringify(file)}: ${JSON.stringify(text)},`);
  }
  lines.push('};', '');
  return lines.join('\n');
}

/** What common/kit/skill.js holds now, with `\n` line ends. Null when the file is missing. */
export async function writtenModule() {
  try {
    return lf(await readFile(MODULE, 'utf8'));
  } catch {
    return null;
  }
}

async function copyFrom(source) {
  for (const file of KIT_FILES) {
    const target = join(KIT, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, lf(await readFile(join(source, file), 'utf8')));
  }
}

async function write() {
  // Keeps the line ends the checkout gave the file, so the command changes only what changed in kit/
  const old = await readFile(MODULE, 'utf8').catch(() => '');
  const eol = old.includes('\r\n') ? '\r\n' : '\n';
  await mkdir(dirname(MODULE), { recursive: true });
  await writeFile(MODULE, (await kitModule()).split('\n').join(eol));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const source = process.argv[2];
  if (source) await copyFrom(resolve(source));
  await write();
  console.log(`${source ? 'Copied the skill into kit/ and wrote' : 'Wrote'} ${KIT_FILES.length} files into common/kit/skill.js`);
}
